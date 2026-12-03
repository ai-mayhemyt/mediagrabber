import http from 'http';
import https from 'https';
import net from 'net';

export interface RadioNowPlayingResult {
  streamUrl: string;
  resolvedStreamUrl: string;
  stationName: string;
  streamTitle: string;
  artist: string;
  trackTitle: string;
  artworkUrl: string;
  stationFavicon: string;
  genre: string;
  bitrate: number | null;
  contentType: string;
  icySupported: boolean;
  updatedAt: string;
}

interface CachedArtworkEntry {
  url: string;
  expiresAt: number;
}

const artworkCache = new Map<string, CachedArtworkEntry>();
const nowPlayingCache = new Map<string, { data: RadioNowPlayingResult; expiresAt: number }>();

function isBlockedMetadataHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'metadata.google.internal' || h === '169.254.169.254') return true;
  if (net.isIP(h) === 4 && h.startsWith('169.254.')) return true;
  return false;
}

export function validateRadioStreamUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (isBlockedMetadataHost(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function resolvePlaylistStreamUrl(targetUrl: string): Promise<string> {
  const lower = targetUrl.toLowerCase();
  if (!/\.(pls|m3u)(\?.*)?$/i.test(lower)) {
    return targetUrl;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(targetUrl, {
      headers: { 'User-Agent': 'MediaGrabber/2.3' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return targetUrl;
    const text = (await res.text()).slice(0, 65536);
    for (const rawLine of text.split(/[\r\n]+/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      if (/^File\d+=/i.test(line)) {
        const candidate = line.replace(/^File\d+=/i, '').trim();
        if (validateRadioStreamUrl(candidate)) return candidate;
      } else if (/^https?:\/\//i.test(line) && validateRadioStreamUrl(line)) {
        return line;
      }
    }
  } catch {
    // ignore playlist resolution failure and fall back to original URL
  }
  return targetUrl;
}

function parseIcyMetadataString(rawMeta: string): { streamTitle: string; streamUrl: string } {
  let streamTitle = '';
  let streamUrl = '';
  const titleMatch = rawMeta.match(/StreamTitle=['"]([^'"]*?)['"]\s*(?:;|$)/i) ||
    rawMeta.match(/StreamTitle=([^;]+)/i);
  if (titleMatch && titleMatch[1]) {
    streamTitle = titleMatch[1].replace(/\0/g, '').trim();
  }
  const urlMatch = rawMeta.match(/StreamUrl=['"]([^'"]*?)['"]\s*(?:;|$)/i);
  if (urlMatch && urlMatch[1]) {
    streamUrl = urlMatch[1].replace(/\0/g, '').trim();
  }
  return { streamTitle, streamUrl };
}

export function splitArtistAndTrack(streamTitle: string): { artist: string; trackTitle: string } {
  const cleaned = String(streamTitle || '').trim();
  if (!cleaned) return { artist: '', trackTitle: '' };

  for (const sep of [' - ', ' – ', ' — ']) {
    const idx = cleaned.indexOf(sep);
    if (idx > 0 && idx < cleaned.length - sep.length) {
      const artist = cleaned.slice(0, idx).trim();
      const trackTitle = cleaned.slice(idx + sep.length).trim();
      if (artist && trackTitle) {
        return { artist, trackTitle };
      }
    }
  }

  return { artist: '', trackTitle: cleaned };
}

interface ProbeIcyOutput {
  icySupported: boolean;
  stationName: string;
  genre: string;
  bitrate: number | null;
  contentType: string;
  streamTitle: string;
  streamArtworkUrl: string;
}

function probeIcyStreamOnce(streamUrl: string, redirectsLeft = 3): Promise<ProbeIcyOutput> {
  return new Promise((resolve) => {
    const fallback: ProbeIcyOutput = {
      icySupported: false,
      stationName: '',
      genre: '',
      bitrate: null,
      contentType: '',
      streamTitle: '',
      streamArtworkUrl: '',
    };

    const parsed = validateRadioStreamUrl(streamUrl);
    if (!parsed) {
      resolve(fallback);
      return;
    }

    const client = parsed.protocol === 'https:' ? https : http;
    let settled = false;
    const finish = (out: ProbeIcyOutput) => {
      if (settled) return;
      settled = true;
      resolve(out);
    };

    const req = client.request(
      parsed,
      {
        method: 'GET',
        headers: {
          'User-Agent': 'MediaGrabber/2.3 (OmniGrid Radio Engine)',
          'Icy-MetaData': '1',
          Accept: '*/*',
          Connection: 'close',
        },
        timeout: 4500,
      },
      (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          req.destroy();
          try {
            const nextUrl = new URL(res.headers.location, parsed).toString();
            void probeIcyStreamOnce(nextUrl, redirectsLeft - 1).then(finish);
          } catch {
            finish(fallback);
          }
          return;
        }

        const header = (key: string): string => {
          const val = res.headers[key];
          return Array.isArray(val) ? String(val[0] || '') : String(val || '');
        };

        const metaint = parseInt(header('icy-metaint'), 10);
        const stationName = header('icy-name').trim();
        const genre = header('icy-genre').trim();
        const rawBr = parseInt(header('icy-br'), 10);
        const bitrate = Number.isFinite(rawBr) && rawBr > 0 ? rawBr : null;
        const contentType = header('content-type').trim();

        const baseOut: ProbeIcyOutput = {
          icySupported: Number.isFinite(metaint) && metaint > 0,
          stationName,
          genre,
          bitrate,
          contentType,
          streamTitle: '',
          streamArtworkUrl: '',
        };

        if (!Number.isFinite(metaint) || metaint <= 0 || metaint > 1048576) {
          res.destroy();
          req.destroy();
          finish(baseOut);
          return;
        }

        let totalBytes = 0;
        const chunks: Buffer[] = [];
        const maxNeeded = metaint + 4096 + 16;

        const parseCollected = () => {
          const buf = Buffer.concat(chunks);
          if (buf.length <= metaint) {
            return baseOut;
          }
          const lenByte = buf[metaint];
          const metaLen = lenByte * 16;
          if (metaLen <= 0 || buf.length < metaint + 1 + metaLen) {
            return baseOut;
          }
          const rawMeta = buf.subarray(metaint + 1, metaint + 1 + metaLen).toString('utf8');
          const { streamTitle, streamUrl: metaImageUrl } = parseIcyMetadataString(rawMeta);
          const safeMetaArt =
            metaImageUrl && /\.(jpg|jpeg|png|webp)(\?.*)?$/i.test(metaImageUrl) && validateRadioStreamUrl(metaImageUrl)
              ? metaImageUrl
              : '';
          return {
            ...baseOut,
            streamTitle,
            streamArtworkUrl: safeMetaArt,
          };
        };

        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          totalBytes += chunk.length;

          if (totalBytes > metaint) {
            const combined = Buffer.concat(chunks);
            const lenByte = combined[metaint];
            const needed = metaint + 1 + lenByte * 16;
            if (combined.length >= needed) {
              const parsedOut = parseCollected();
              res.destroy();
              req.destroy();
              finish(parsedOut);
              return;
            }
          }

          if (totalBytes >= maxNeeded) {
            res.destroy();
            req.destroy();
            finish(parseCollected());
          }
        });

        res.on('end', () => finish(parseCollected()));
        res.on('close', () => finish(parseCollected()));
        res.on('error', () => finish(parseCollected()));
      }
    );

    const hardTimer = setTimeout(() => {
      try {
        req.destroy();
      } catch {
        // ignore
      }
      finish(fallback);
    }, 5000);

    req.on('timeout', () => {
      try {
        req.destroy();
      } catch {
        // ignore
      }
      finish(fallback);
    });
    req.on('error', () => finish(fallback));
    req.on('close', () => clearTimeout(hardTimer));
    req.end();
  });
}

async function lookupTrackCoverArt(artist: string, trackTitle: string, streamTitle: string): Promise<string> {
  const queryParts = [artist, trackTitle].filter(Boolean).join(' ').trim() || streamTitle.trim();
  if (!queryParts || queryParts.length < 3) return '';
  // Skip generic station ID announcements
  if (/^(commercial|station break|id|jingle|unknown)$/i.test(queryParts)) return '';

  const cacheKey = queryParts.toLowerCase();
  const cached = artworkCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(queryParts)}&entity=song&limit=1`,
      {
        headers: { 'User-Agent': 'MediaGrabber/2.3' },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    if (res.ok) {
      const json = (await res.json()) as any;
      const first = Array.isArray(json?.results) ? json.results[0] : null;
      const art100 = typeof first?.artworkUrl100 === 'string' ? first.artworkUrl100 : '';
      if (art100) {
        const hiRes = art100.replace(/100x100bb\.(jpg|png|webp)$/i, '600x600bb.$1');
        artworkCache.set(cacheKey, { url: hiRes, expiresAt: Date.now() + 30 * 60_000 });
        if (artworkCache.size > 500) {
          const oldest = artworkCache.keys().next().value;
          if (oldest) artworkCache.delete(oldest);
        }
        return hiRes;
      }
    }
  } catch {
    // ignore iTunes search network errors
  }

  artworkCache.set(cacheKey, { url: '', expiresAt: Date.now() + 10 * 60_000 });
  return '';
}

export async function resolveRadioNowPlaying(params: {
  url: string;
  name?: string;
  favicon?: string;
  bypassCache?: boolean;
}): Promise<RadioNowPlayingResult> {
  const rawUrl = String(params.url || '').trim();
  const stationNameFallback = String(params.name || '').trim();
  const stationFavicon = String(params.favicon || '').trim();

  const cacheKey = `${rawUrl}|${stationFavicon}`;
  if (!params.bypassCache) {
    const hit = nowPlayingCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.data;
    }
  }

  const resolvedStreamUrl = await resolvePlaylistStreamUrl(rawUrl);
  const icy = await probeIcyStreamOnce(resolvedStreamUrl);
  const { artist, trackTitle } = splitArtistAndTrack(icy.streamTitle);

  let artworkUrl = icy.streamArtworkUrl;
  if (!artworkUrl && (trackTitle || icy.streamTitle)) {
    artworkUrl = await lookupTrackCoverArt(artist, trackTitle, icy.streamTitle);
  }
  if (!artworkUrl) {
    artworkUrl = stationFavicon;
  }

  const result: RadioNowPlayingResult = {
    streamUrl: rawUrl,
    resolvedStreamUrl,
    stationName: icy.stationName || stationNameFallback || 'Live Radio Stream',
    streamTitle: icy.streamTitle,
    artist,
    trackTitle,
    artworkUrl,
    stationFavicon,
    genre: icy.genre,
    bitrate: icy.bitrate,
    contentType: icy.contentType,
    icySupported: icy.icySupported,
    updatedAt: new Date().toISOString(),
  };

  nowPlayingCache.set(cacheKey, { data: result, expiresAt: Date.now() + 10_000 });
  if (nowPlayingCache.size > 120) {
    const oldest = nowPlayingCache.keys().next().value;
    if (oldest) nowPlayingCache.delete(oldest);
  }

  return result;
}
