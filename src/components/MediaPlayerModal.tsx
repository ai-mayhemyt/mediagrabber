import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Download,
  ExternalLink,
  FileText,
  Headphones,
  Info,
  ListMusic,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CbzPageEntry, EpubChapterItem, MediaPreviewItem, MediaPreviewTrack } from '../types';

type PlayerTab = 'tracks' | 'chapters' | 'lyrics' | 'info';
type RepeatMode = 'off' | 'all' | 'one';
type ReaderTheme = 'obsidian' | 'sepia' | 'paper';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const totalSec = Math.floor(seconds);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function buildFallbackTrackList(media: MediaPreviewItem): MediaPreviewTrack[] {
  if (Array.isArray(media.tracks) && media.tracks.length > 0) {
    return media.tracks;
  }
  return [
    {
      id: 'single-track',
      path: media.folderPath || media.filename,
      filename: media.filename,
      inlineUrl: media.inlineUrl,
      downloadUrl: media.downloadUrl,
      coverUrl: media.coverUrl,
      size_bytes: media.size_bytes,
      title: media.title || media.filename.replace(/\.[^.]+$/, ''),
      artist: media.artist || media.albumArtist || '',
      album: media.album || '',
      albumArtist: media.albumArtist || media.artist || '',
      trackNumber: 1,
      discNumber: 1,
      year: media.year || '',
      genre: media.genre || '',
      duration: media.duration ?? null,
      bitrate: media.bitrate ?? null,
      codec: media.codec || '',
      description: media.description || '',
      sourceUrl: media.sourceUrl,
      hasLyrics: false,
      lyricsType: 'none',
      lyricsLines: [],
      lyricsRaw: '',
    },
  ];
}

export const MediaPlayerModal: React.FC<{
  media: MediaPreviewItem | null;
  onClose: () => void;
}> = ({ media, onClose }) => {
  const tracks = useMemo(() => (media ? buildFallbackTrackList(media) : []), [media]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<PlayerTab>('tracks');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [shuffle, setShuffle] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [autoScrollLyrics, setAutoScrollLyrics] = useState(true);
  const [coverBroken, setCoverBroken] = useState(false);

  // E-Book & Comic Reader state
  const [epubChapters, setEpubChapters] = useState<EpubChapterItem[]>([]);
  const [epubChapterIdx, setEpubChapterIdx] = useState(0);
  const [epubLoading, setEpubLoading] = useState(false);
  const [epubError, setEpubError] = useState('');
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>('obsidian');
  const [readerFontPx, setReaderFontPx] = useState(16);

  const [cbzPages, setCbzPages] = useState<CbzPageEntry[]>([]);
  const [cbzPageIdx, setCbzPageIdx] = useState(0);
  const [cbzLoading, setCbzLoading] = useState(false);
  const [cbzError, setCbzError] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

  const isBookOrComic = media?.mediaType === 'ebook' || media?.mediaType === 'comic';
  const extLower = (media?.extension || media?.filename.split('.').pop() || '').toLowerCase();
  const chaptersList = useMemo(() => (Array.isArray(media?.chapters) ? media!.chapters! : []), [media]);

  // Reset player state when opening a new media item
  useEffect(() => {
    if (!media) return;
    const initialIdx =
      typeof media.activeIndex === 'number' &&
      media.activeIndex >= 0 &&
      media.activeIndex < tracks.length
        ? media.activeIndex
        : 0;
    setActiveIndex(initialIdx);
    setCurrentTime(0);
    setAudioDuration(tracks[initialIdx]?.duration || 0);
    setIsPlaying(false);
    setCoverBroken(false);
    setPlaybackRate(1);
    setEpubChapters([]);
    setEpubChapterIdx(0);
    setEpubError('');
    setCbzPages([]);
    setCbzPageIdx(0);
    setCbzError('');

    if (media.mediaType === 'audiobook' && Array.isArray(media.chapters) && media.chapters.length > 0 && tracks.length <= 1) {
      setActiveTab('chapters');
    } else if (tracks.length > 1) {
      setActiveTab('tracks');
    } else if (tracks[initialIdx]?.hasLyrics) {
      setActiveTab('lyrics');
    } else {
      setActiveTab('tracks');
    }
  }, [media, tracks]);

  // Fetch EPUB chapters or CBZ page list when opening an e-book or comic
  useEffect(() => {
    if (!media || !isBookOrComic || !media.folderPath) return;
    let cancelled = false;
    if (extLower === 'epub') {
      setEpubLoading(true);
      setEpubError('');
      fetch(`/api/books/epub/chapters?path=${encodeURIComponent(media.folderPath)}`, { cache: 'no-store' })
        .then(async (r) => {
          const data = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(data.error || 'Could not load EPUB chapters');
          if (!cancelled) {
            setEpubChapters(Array.isArray(data.chapters) ? data.chapters : []);
            setEpubChapterIdx(0);
          }
        })
        .catch((err: any) => {
          if (!cancelled) setEpubError(err?.message || 'Failed to parse EPUB');
        })
        .finally(() => {
          if (!cancelled) setEpubLoading(false);
        });
    } else if (extLower === 'cbz') {
      setCbzLoading(true);
      setCbzError('');
      fetch(`/api/books/cbz/pages?path=${encodeURIComponent(media.folderPath)}`, { cache: 'no-store' })
        .then(async (r) => {
          const data = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(data.error || 'Could not load comic pages');
          if (!cancelled) {
            setCbzPages(Array.isArray(data.pages) ? data.pages : []);
            setCbzPageIdx(0);
          }
        })
        .catch((err: any) => {
          if (!cancelled) setCbzError(err?.message || 'Failed to load comic archive');
        })
        .finally(() => {
          if (!cancelled) setCbzLoading(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [media?.folderPath, isBookOrComic, extLower]);

  const activeTrack = tracks[activeIndex] || tracks[0] || null;

  // Reset cover broken state whenever active track cover changes
  useEffect(() => {
    setCoverBroken(false);
  }, [activeTrack?.coverUrl, media?.coverUrl]);

  // Keep audio element volume & playback rate synced
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = muted ? 0 : volume;
    audio.muted = muted;
    audio.playbackRate = playbackRate;
  }, [volume, muted, playbackRate]);

  // Auto-play active track when activeIndex or media changes
  useEffect(() => {
    if (!media?.isAudio || !activeTrack) return;
    const audio = audioRef.current;
    if (!audio) return;
    setCurrentTime(0);
    setAudioDuration(activeTrack.duration || 0);
    audio.currentTime = 0;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  }, [media?.isAudio, activeTrack?.inlineUrl]);

  // OS / Lockscreen Media Session controls (iOS Control Center, Android, macOS, Windows, Linux MPRIS)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (!media?.isAudio || !activeTrack) {
      ms.playbackState = 'none';
      return;
    }

    const rawCover = activeTrack.coverUrl || media.coverUrl;
    let absCover = '';
    if (rawCover) {
      try {
        absCover = new URL(rawCover, window.location.origin).toString();
      } catch {
        absCover = '';
      }
    }

    if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title: activeTrack.title || media.filename,
        artist: activeTrack.artist || media.artist || media.albumArtist || 'MediaGrabber',
        album: activeTrack.album || media.album || '',
        artwork: absCover ? [{ src: absCover, sizes: '512x512', type: 'image/jpeg' }] : [],
      });
    }
    ms.playbackState = isPlaying ? 'playing' : 'paused';

    ms.setActionHandler('play', () => {
      const a = audioRef.current;
      if (a && a.paused) {
        void a.play().then(() => setIsPlaying(true)).catch(() => {});
      }
    });
    ms.setActionHandler('pause', () => {
      const a = audioRef.current;
      if (a && !a.paused) {
        a.pause();
        setIsPlaying(false);
      }
    });
    ms.setActionHandler('previoustrack', () => handlePreviousTrack());
    ms.setActionHandler('nexttrack', () => handleNextTrack());
    try {
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          handleSeek(details.seekTime);
        }
      });
    } catch {
      // ignore unsupported seekto in older browsers
    }

    return () => {
      try {
        ms.setActionHandler('play', null);
        ms.setActionHandler('pause', null);
        ms.setActionHandler('previoustrack', null);
        ms.setActionHandler('nexttrack', null);
        ms.setActionHandler('seekto', null);
      } catch {
        // ignore cleanup errors
      }
    };
  }, [media?.isAudio, activeTrack, media?.coverUrl, media?.artist, media?.albumArtist, media?.album, media?.filename, isPlaying, activeIndex, repeatMode, shuffle, tracks.length, audioDuration]);

  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const handleSelectTrack = (index: number) => {
    if (index < 0 || index >= tracks.length) return;
    if (index === activeIndex) {
      handleTogglePlay();
      return;
    }
    setActiveIndex(index);
  };

  const handlePreviousTrack = () => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    if (tracks.length <= 1) {
      if (audio) {
        audio.currentTime = 0;
        setCurrentTime(0);
      }
      return;
    }
    if (activeIndex > 0) {
      setActiveIndex(activeIndex - 1);
    } else if (repeatMode === 'all') {
      setActiveIndex(tracks.length - 1);
    } else if (audio) {
      audio.currentTime = 0;
      setCurrentTime(0);
    }
  };

  const handleNextTrack = () => {
    if (tracks.length <= 1) {
      if (repeatMode !== 'off' && audioRef.current) {
        audioRef.current.currentTime = 0;
        setCurrentTime(0);
        void audioRef.current.play();
      }
      return;
    }
    if (shuffle) {
      let nextIdx = activeIndex;
      for (let i = 0; i < 6 && nextIdx === activeIndex; i++) {
        nextIdx = Math.floor(Math.random() * tracks.length);
      }
      setActiveIndex(nextIdx);
      return;
    }
    if (activeIndex < tracks.length - 1) {
      setActiveIndex(activeIndex + 1);
    } else if (repeatMode === 'all') {
      setActiveIndex(0);
    }
  };

  const handleTrackEnded = () => {
    const audio = audioRef.current;
    if (repeatMode === 'one') {
      if (audio) {
        audio.currentTime = 0;
        setCurrentTime(0);
        void audio
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => setIsPlaying(false));
      }
      return;
    }

    if (tracks.length > 1) {
      if (shuffle) {
        let nextIdx = activeIndex;
        for (let i = 0; i < 6 && nextIdx === activeIndex; i++) {
          nextIdx = Math.floor(Math.random() * tracks.length);
        }
        setActiveIndex(nextIdx);
        return;
      }
      if (activeIndex < tracks.length - 1) {
        setActiveIndex(activeIndex + 1);
        return;
      }
      if (repeatMode === 'all') {
        setActiveIndex(0);
        return;
      }
    } else if (repeatMode === 'all' && audio) {
      audio.currentTime = 0;
      setCurrentTime(0);
      void audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
      return;
    }

    setIsPlaying(false);
  };

  const handleCycleRepeat = () => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  };

  const handleSeek = (nextSec: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(nextSec)) return;
    const clamped = Math.max(0, Math.min(nextSec, audioDuration || audio.duration || nextSec));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  };

  // Determine current active lyric index for synced LRC lines
  const lyricsLines = activeTrack?.lyricsLines || [];
  const isSyncedLyrics = activeTrack?.lyricsType === 'lrc' && lyricsLines.length > 0;
  const activeLyricIdx = useMemo(() => {
    if (!isSyncedLyrics) return -1;
    let found = -1;
    for (let i = 0; i < lyricsLines.length; i++) {
      const t = lyricsLines[i].time;
      if (t !== null && t <= currentTime + 0.15) {
        found = i;
      } else if (t !== null && t > currentTime + 0.15) {
        break;
      }
    }
    return found;
  }, [isSyncedLyrics, lyricsLines, currentTime]);

  useEffect(() => {
    if (activeTab === 'lyrics' && autoScrollLyrics && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIdx, activeTab, autoScrollLyrics]);

  // Keyboard shortcuts inside modal
  useEffect(() => {
    if (!media) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (isBookOrComic) {
        if (extLower === 'cbz' && cbzPages.length > 0) {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setCbzPageIdx((p) => Math.max(0, p - 1));
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            setCbzPageIdx((p) => Math.min(cbzPages.length - 1, p + 1));
          }
        } else if (extLower === 'epub' && epubChapters.length > 0) {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setEpubChapterIdx((c) => Math.max(0, c - 1));
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            setEpubChapterIdx((c) => Math.min(epubChapters.length - 1, c + 1));
          }
        }
        return;
      }
      if (!media.isAudio) return;
      if (e.code === 'Space' && tag !== 'button' && tag !== 'a') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSeek(currentTime - 5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSeek(currentTime + 5);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [media, currentTime, audioDuration, isBookOrComic, extLower, cbzPages.length, epubChapters.length]);

  if (!media) return null;

  // E-Book & Comic Reader Modal (.epub, .cbz, .pdf, etc.)
  if (isBookOrComic) {
    const activeEpubChapter = epubChapters[epubChapterIdx] || null;
    const readerPalette =
      readerTheme === 'sepia'
        ? { bg: '#f4ecd8', text: '#3b2f1e', muted: '#7a684e', border: '#dfd2b5' }
        : readerTheme === 'paper'
        ? { bg: '#f8fafc', text: '#0f172a', muted: '#475569', border: '#cbd5e1' }
        : { bg: '#0a0d14', text: '#f1f5f9', muted: '#94a3b8', border: '#1e293b' };

    return (
      <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-5">
        <div
          className="w-full max-w-5xl rounded-xl border flex flex-col overflow-hidden h-[90vh]"
          style={{ backgroundColor: 'var(--mg-card)', borderColor: 'var(--mg-border)' }}
        >
          <div
            className="flex items-center justify-between gap-3 px-4 py-3 border-b shrink-0"
            style={{ backgroundColor: 'var(--mg-sidebar)', borderColor: 'var(--mg-border)' }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <BookOpen className="w-4 h-4 shrink-0" style={{ color: '#8b5cf6' }} />
              <div className="min-w-0">
                <h3 className="font-display text-sm font-semibold truncate" style={{ color: 'var(--mg-text)' }}>
                  {media.title || media.filename}
                </h3>
                <p className="text-xs font-mono tabular-nums truncate" style={{ color: 'var(--mg-muted)' }}>
                  {[
                    media.author || media.artist || null,
                    extLower.toUpperCase(),
                    formatBytes(media.size_bytes),
                    extLower === 'cbz' && cbzPages.length > 0 ? `${cbzPages.length} pages` : null,
                    extLower === 'epub' && epubChapters.length > 0 ? `${epubChapters.length} chapters` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {extLower === 'epub' && (
                <div className="hidden sm:flex items-center gap-1.5 mr-1">
                  <div
                    className="inline-flex rounded-lg border p-0.5 text-[11px]"
                    style={{ backgroundColor: 'var(--mg-bg)', borderColor: 'var(--mg-border)' }}
                  >
                    {(['obsidian', 'sepia', 'paper'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setReaderTheme(mode)}
                        className="px-2 py-1 rounded capitalize font-medium"
                        style={{
                          backgroundColor: readerTheme === mode ? 'var(--mg-accent)' : 'transparent',
                          color: readerTheme === mode ? '#fff' : 'var(--mg-muted)',
                        }}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setReaderFontPx((s) => Math.max(13, s - 1))}
                    className="px-2 py-1 rounded border text-xs font-mono"
                    style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-text)' }}
                    aria-label="Decrease font size"
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    onClick={() => setReaderFontPx((s) => Math.min(24, s + 1))}
                    className="px-2 py-1 rounded border text-xs font-mono"
                    style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-text)' }}
                    aria-label="Increase font size"
                  >
                    A+
                  </button>
                </div>
              )}

              <a
                href={media.downloadUrl}
                download={media.filename}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'var(--mg-accent)' }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save {extLower.toUpperCase()}</span>
              </a>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg border"
                style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-text)' }}
                aria-label="Close reader"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {extLower === 'pdf' ? (
            <div className="flex-1 min-h-0 flex flex-col bg-[#07090f]">
              <iframe
                src={media.inlineUrl}
                title={media.title || media.filename}
                className="w-full flex-1 border-0"
              />
            </div>
          ) : extLower === 'cbz' ? (
            <div className="flex-1 min-h-0 flex flex-col bg-[#07090f]">
              {cbzLoading ? (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                  Loading comic pages...
                </div>
              ) : cbzError || cbzPages.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-2 p-6 text-center text-xs text-slate-400">
                  <p>{cbzError || 'No image pages found inside this CBZ archive.'}</p>
                </div>
              ) : (
                <>
                  <div className="flex-1 min-h-0 overflow-auto flex items-center justify-center p-3">
                    <img
                      src={`/api/books/cbz/page?path=${encodeURIComponent(media.folderPath || '')}&page=${cbzPageIdx}`}
                      alt={`Page ${cbzPageIdx + 1} of ${cbzPages.length}`}
                      className="max-h-full max-w-full object-contain rounded shadow-lg"
                    />
                  </div>
                  <div
                    className="flex items-center justify-between gap-3 px-4 py-2.5 border-t shrink-0"
                    style={{ backgroundColor: 'var(--mg-sidebar)', borderColor: 'var(--mg-border)' }}
                  >
                    <button
                      type="button"
                      disabled={cbzPageIdx <= 0}
                      onClick={() => setCbzPageIdx((p) => Math.max(0, p - 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium disabled:opacity-40"
                      style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-text)' }}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Previous</span>
                    </button>
                    <div className="flex items-center gap-2 text-xs font-mono tabular-nums" style={{ color: 'var(--mg-text)' }}>
                      <span>Page</span>
                      <select
                        value={cbzPageIdx}
                        onChange={(e) => setCbzPageIdx(Number(e.target.value))}
                        className="px-2 py-1 rounded border text-xs"
                        style={{ backgroundColor: 'var(--mg-bg)', borderColor: 'var(--mg-border)', color: 'var(--mg-text)' }}
                      >
                        {cbzPages.map((pg) => (
                          <option key={pg.index} value={pg.index}>
                            {pg.index + 1} / {cbzPages.length}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={cbzPageIdx >= cbzPages.length - 1}
                      onClick={() => setCbzPageIdx((p) => Math.min(cbzPages.length - 1, p + 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium disabled:opacity-40"
                      style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-text)' }}
                    >
                      <span>Next</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : extLower === 'epub' ? (
            <div className="grid grid-cols-1 md:grid-cols-12 flex-1 min-h-0">
              <aside
                className="md:col-span-4 border-b md:border-b-0 md:border-r flex flex-col max-h-48 md:max-h-none overflow-y-auto"
                style={{ backgroundColor: 'var(--mg-bg)', borderColor: 'var(--mg-border)' }}
              >
                <div
                  className="px-3.5 py-2.5 border-b text-xs font-semibold flex items-center justify-between"
                  style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-muted)' }}
                >
                  <span>Chapters ({epubChapters.length})</span>
                </div>
                <div className="divide-y" style={{ borderColor: 'var(--mg-border)' }}>
                  {epubChapters.map((ch, idx) => {
                    const active = idx === epubChapterIdx;
                    return (
                      <button
                        key={ch.id || idx}
                        type="button"
                        onClick={() => setEpubChapterIdx(idx)}
                        className="w-full text-left px-3.5 py-2.5 text-xs transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--mg-card)' : 'transparent',
                          color: active ? 'var(--mg-accent)' : 'var(--mg-text)',
                          borderColor: 'var(--mg-border)',
                        }}
                      >
                        <div className="font-medium truncate">{ch.title}</div>
                      </button>
                    );
                  })}
                </div>
              </aside>
              <div
                className="md:col-span-8 flex flex-col min-h-0"
                style={{ backgroundColor: readerPalette.bg, color: readerPalette.text }}
              >
                <div className="flex-1 overflow-y-auto px-6 py-6 sm:px-10">
                  {epubLoading ? (
                    <div className="text-xs" style={{ color: readerPalette.muted }}>
                      Extracting EPUB chapters...
                    </div>
                  ) : epubError ? (
                    <div className="text-xs text-red-400">{epubError}</div>
                  ) : activeEpubChapter ? (
                    <article className="max-w-2xl mx-auto flex flex-col gap-3.5">
                      {activeEpubChapter.blocks.map((blk, i) => {
                        if (blk.tag === 'h1') {
                          return (
                            <h1 key={i} className="font-display text-xl font-bold mt-2">
                              {blk.text}
                            </h1>
                          );
                        }
                        if (blk.tag === 'h2') {
                          return (
                            <h2 key={i} className="font-display text-lg font-semibold mt-2">
                              {blk.text}
                            </h2>
                          );
                        }
                        if (blk.tag === 'h3') {
                          return (
                            <h3 key={i} className="font-display text-base font-semibold mt-1">
                              {blk.text}
                            </h3>
                          );
                        }
                        if (blk.tag === 'blockquote') {
                          return (
                            <blockquote
                              key={i}
                              className="px-4 py-2.5 rounded-lg border italic opacity-90"
                              style={{ borderColor: readerPalette.border, fontSize: `${readerFontPx}px` }}
                            >
                              {blk.text}
                            </blockquote>
                          );
                        }
                        return (
                          <p
                            key={i}
                            className="leading-relaxed"
                            style={{ fontSize: `${readerFontPx}px`, lineHeight: 1.7 }}
                          >
                            {blk.text}
                          </p>
                        );
                      })}
                    </article>
                  ) : (
                    <div className="text-xs" style={{ color: readerPalette.muted }}>
                      No readable text chapters were found in this EPUB archive.
                    </div>
                  )}
                </div>
                {epubChapters.length > 0 && (
                  <div
                    className="flex items-center justify-between gap-3 px-4 py-2.5 border-t shrink-0"
                    style={{ borderColor: readerPalette.border }}
                  >
                    <button
                      type="button"
                      disabled={epubChapterIdx <= 0}
                      onClick={() => setEpubChapterIdx((c) => Math.max(0, c - 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium disabled:opacity-40"
                      style={{ borderColor: readerPalette.border, color: readerPalette.text }}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Prev Chapter</span>
                    </button>
                    <span className="text-xs font-mono tabular-nums" style={{ color: readerPalette.muted }}>
                      {epubChapterIdx + 1} / {epubChapters.length}
                    </span>
                    <button
                      type="button"
                      disabled={epubChapterIdx >= epubChapters.length - 1}
                      onClick={() => setEpubChapterIdx((c) => Math.min(epubChapters.length - 1, c + 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium disabled:opacity-40"
                      style={{ borderColor: readerPalette.border, color: readerPalette.text }}
                    >
                      <span>Next Chapter</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="p-8 flex flex-col sm:flex-row items-center gap-6 flex-1 overflow-y-auto">
              {media.coverUrl && (
                <img
                  src={media.coverUrl}
                  alt={media.title || media.filename}
                  referrerPolicy="no-referrer"
                  className="w-40 aspect-[2/3] object-cover rounded-xl border shrink-0"
                  style={{ borderColor: 'var(--mg-border)' }}
                />
              )}
              <div className="flex flex-col gap-2 text-xs">
                <h4 className="font-display text-lg font-semibold" style={{ color: 'var(--mg-text)' }}>
                  {media.title || media.filename}
                </h4>
                {(media.author || media.artist) && (
                  <p style={{ color: 'var(--mg-muted)' }}>Author: {media.author || media.artist}</p>
                )}
                {media.description && (
                  <p className="leading-relaxed max-w-xl" style={{ color: 'var(--mg-muted)' }}>
                    {media.description}
                  </p>
                )}
                <p className="mt-2" style={{ color: 'var(--mg-muted)' }}>
                  {extLower.toUpperCase()} archives are ready for direct download or opening in OmniGrid / external readers.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Video Preview Modal
  if (!media.isAudio) {
    return (
      <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
        <div
          className="w-full max-w-3xl rounded-xl border p-5 flex flex-col gap-4 max-h-[92vh] overflow-y-auto"
          style={{ backgroundColor: 'var(--mg-card)', borderColor: 'var(--mg-border)' }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display text-sm font-semibold flex items-center gap-2 truncate">
                <Play className="w-4 h-4 shrink-0" style={{ color: 'var(--mg-accent)' }} />
                <span className="truncate">{media.title || media.filename}</span>
              </h3>
              <p className="text-xs font-mono tabular-nums mt-0.5 truncate" style={{ color: 'var(--mg-muted)' }}>
                {[
                  formatBytes(media.size_bytes),
                  media.codec,
                  media.resolution,
                  media.duration ? formatDuration(media.duration) : null,
                  'signed 1h stream',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={media.downloadUrl}
                download={media.filename}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'var(--mg-accent)' }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save to Device</span>
              </a>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg border"
                style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-text)' }}
                aria-label="Close media preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="rounded-lg border overflow-hidden flex items-center justify-center p-1"
            style={{ backgroundColor: '#000000', borderColor: 'var(--mg-border)' }}
          >
            <video
              key={media.inlineUrl}
              src={media.inlineUrl}
              controls
              playsInline
              autoPlay
              className="w-full max-h-[65vh] rounded"
            />
          </div>

          {media.description && (
            <div
              className="p-3 rounded-lg border text-xs whitespace-pre-wrap max-h-36 overflow-y-auto"
              style={{
                backgroundColor: 'var(--mg-bg)',
                borderColor: 'var(--mg-border)',
                color: 'var(--mg-muted)',
              }}
            >
              {media.description}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Studio Music & Album Player Modal
  const displayCover = !coverBroken ? activeTrack?.coverUrl || media.coverUrl : undefined;
  const effectiveDuration = audioDuration || activeTrack?.duration || 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100)) : 0;

  const albumHeading =
    media.album || activeTrack?.album || activeTrack?.title || media.filename;
  const artistHeading =
    activeTrack?.artist || media.artist || media.albumArtist || 'Unknown Artist';
  const totalAlbumDuration =
    media.totalDuration ||
    tracks.reduce((sum, t) => sum + (typeof t.duration === 'number' ? t.duration : 0), 0);
  const albumDescription =
    activeTrack?.description?.trim() || media.description?.trim() || '';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`Music player: ${albumHeading}`}
    >
      <div
        className="w-full max-w-4xl rounded-xl border flex flex-col overflow-hidden max-h-[92vh]"
        style={{ backgroundColor: 'var(--mg-card)', borderColor: 'var(--mg-border)' }}
      >
        {/* Top Bar */}
        <div
          className="flex items-center justify-between gap-3 px-4 py-3 border-b"
          style={{ backgroundColor: 'var(--mg-sidebar)', borderColor: 'var(--mg-border)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Music className="w-4 h-4 shrink-0" style={{ color: 'var(--mg-accent)' }} />
            <div className="min-w-0">
              <div className="font-display text-sm font-semibold truncate" style={{ color: 'var(--mg-text)' }}>
                {albumHeading}
              </div>
              <div className="text-xs font-mono tabular-nums truncate" style={{ color: 'var(--mg-muted)' }}>
                {[
                  tracks.length > 1
                    ? `Track ${activeIndex + 1} of ${tracks.length}`
                    : 'Single Track',
                  activeTrack?.codec || media.codec,
                  activeTrack?.bitrate ? `${activeTrack.bitrate} kbps` : null,
                  activeTrack ? formatBytes(activeTrack.size_bytes) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {media.albumZipUrl && (
              <a
                href={media.albumZipUrl}
                download={media.albumFilename || 'album.zip'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: 'var(--mg-bg)',
                  borderColor: 'var(--mg-border)',
                  color: 'var(--mg-text)',
                }}
                title={`Download entire album (${tracks.length} tracks) as .zip`}
              >
                <Download className="w-3.5 h-3.5" style={{ color: 'var(--mg-accent)' }} />
                <span className="hidden sm:inline">Save Album (.zip)</span>
                <span className="sm:hidden">.zip</span>
              </a>
            )}
            {activeTrack && (
              <a
                href={activeTrack.downloadUrl}
                download={activeTrack.filename}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'var(--mg-accent)' }}
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Save Track</span>
                <span className="sm:hidden">Save</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg border"
              style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-text)' }}
              aria-label="Close music player"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Hidden native audio element controlled cleanly by custom studio deck */}
        {activeTrack && (
          <audio
            ref={audioRef}
            key={activeTrack.inlineUrl}
            src={activeTrack.inlineUrl}
            preload="metadata"
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setAudioDuration(d);
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={handleTrackEnded}
          />
        )}

        {/* Main 2-Column Body */}
        <div className="grid grid-cols-1 md:grid-cols-12 flex-1 min-h-0 overflow-y-auto md:overflow-hidden">
          {/* Left Column: Album Art & Playback Deck */}
          <div
            className="md:col-span-5 p-5 flex flex-col justify-between gap-4 border-b md:border-b-0 md:border-r"
            style={{ backgroundColor: 'var(--mg-bg)', borderColor: 'var(--mg-border)' }}
          >
            <div className="flex flex-col gap-4">
              {/* Square Album Cover */}
              <div
                className="w-full max-w-[260px] mx-auto aspect-square rounded-xl border overflow-hidden flex items-center justify-center relative"
                style={{ backgroundColor: 'var(--mg-card)', borderColor: 'var(--mg-border)' }}
              >
                {displayCover ? (
                  <img
                    src={displayCover}
                    alt={`${albumHeading} cover`}
                    referrerPolicy="no-referrer"
                    onError={() => setCoverBroken(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
                    <Disc3
                      className="w-16 h-16"
                      style={{ color: 'var(--mg-accent)' }}
                    />
                    <span className="text-xs font-medium truncate max-w-full" style={{ color: 'var(--mg-muted)' }}>
                      {albumHeading}
                    </span>
                  </div>
                )}
              </div>

              {/* Active Track Title & Metadata */}
              <div className="text-center px-1">
                <h3
                  className="font-display text-base font-semibold truncate"
                  style={{ color: 'var(--mg-text)' }}
                  title={activeTrack?.title || media.filename}
                >
                  {activeTrack?.title || media.filename}
                </h3>
                <p
                  className="text-xs mt-1 truncate"
                  style={{ color: 'var(--mg-muted)' }}
                >
                  {[
                    artistHeading,
                    activeTrack?.album || media.album,
                    activeTrack?.year || media.year,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>

            {/* Seek Scrubber & Transport Controls */}
            <div className="flex flex-col gap-3.5">
              {/* Scrubber */}
              <div className="flex flex-col gap-1.5">
                <div className="relative flex items-center">
                  <div
                    className="w-full h-1.5 rounded-full overflow-hidden pointer-events-none"
                    style={{ backgroundColor: 'var(--mg-border)' }}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${progressPct}%`,
                        backgroundColor: 'var(--mg-accent)',
                      }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={effectiveDuration > 0 ? effectiveDuration : 100}
                    step={0.25}
                    value={Math.min(currentTime, effectiveDuration || 100)}
                    onChange={(e) => handleSeek(parseFloat(e.target.value))}
                    aria-label="Seek track position"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>
                <div
                  className="flex items-center justify-between text-[11px] font-mono tabular-nums"
                  style={{ color: 'var(--mg-muted)' }}
                >
                  <span>{formatDuration(currentTime)}</span>
                  <span>{formatDuration(effectiveDuration)}</span>
                </div>
              </div>

              {/* Transport Buttons */}
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setShuffle((prev) => !prev)}
                  disabled={tracks.length <= 1}
                  title={shuffle ? 'Shuffle: On' : 'Shuffle: Off'}
                  aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
                  className="p-2 rounded-lg border transition-colors disabled:opacity-40"
                  style={{
                    backgroundColor: shuffle ? 'var(--mg-card)' : 'transparent',
                    borderColor: shuffle ? 'var(--mg-accent)' : 'var(--mg-border)',
                    color: shuffle ? 'var(--mg-accent)' : 'var(--mg-muted)',
                  }}
                >
                  <Shuffle className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handlePreviousTrack}
                  title="Previous track"
                  aria-label="Previous track"
                  className="p-2 rounded-lg border transition-colors"
                  style={{
                    backgroundColor: 'var(--mg-card)',
                    borderColor: 'var(--mg-border)',
                    color: 'var(--mg-text)',
                  }}
                >
                  <SkipBack className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handleTogglePlay}
                  title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-11 h-11 rounded-full flex items-center justify-center text-white transition-transform active:scale-95 shrink-0"
                  style={{ backgroundColor: 'var(--mg-accent)' }}
                >
                  {isPlaying ? (
                    <Pause className="w-5 h-5" />
                  ) : (
                    <Play className="w-5 h-5 translate-x-[1px]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleNextTrack}
                  disabled={tracks.length <= 1 && repeatMode === 'off'}
                  title="Next track"
                  aria-label="Next track"
                  className="p-2 rounded-lg border transition-colors disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--mg-card)',
                    borderColor: 'var(--mg-border)',
                    color: 'var(--mg-text)',
                  }}
                >
                  <SkipForward className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handleCycleRepeat}
                  title={
                    repeatMode === 'off'
                      ? 'Repeat: Off (click for Repeat Album)'
                      : repeatMode === 'all'
                      ? 'Repeat: All Tracks (click for Repeat One)'
                      : 'Repeat: Current Track (click for Off)'
                  }
                  aria-label={`Repeat mode: ${repeatMode}`}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border text-[11px] font-mono font-semibold whitespace-nowrap shrink-0 transition-colors"
                  style={{
                    backgroundColor: repeatMode !== 'off' ? 'var(--mg-card)' : 'transparent',
                    borderColor: repeatMode !== 'off' ? 'var(--mg-accent)' : 'var(--mg-border)',
                    color: repeatMode !== 'off' ? 'var(--mg-accent)' : 'var(--mg-muted)',
                  }}
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 className="w-4 h-4 shrink-0" />
                  ) : (
                    <Repeat className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {repeatMode === 'off' ? 'Off' : repeatMode === 'all' ? 'All' : 'One'}
                  </span>
                </button>
              </div>

              {/* Volume & Speed Control */}
              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setMuted((prev) => !prev)}
                  aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                  className="p-1.5 rounded-md border shrink-0"
                  style={{
                    borderColor: 'var(--mg-border)',
                    color: muted ? 'var(--mg-accent)' : 'var(--mg-muted)',
                  }}
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={muted ? 0 : volume}
                  onChange={(e) => {
                    const nextVol = parseFloat(e.target.value);
                    setVolume(nextVol);
                    if (muted && nextVol > 0) setMuted(false);
                  }}
                  aria-label="Volume"
                  className="flex-1 accent-[var(--mg-accent)] cursor-pointer h-1.5"
                />
                <span
                  className="text-[11px] font-mono tabular-nums w-9 text-right shrink-0"
                  style={{ color: 'var(--mg-muted)' }}
                >
                  {muted ? '0%' : `${Math.round(volume * 100)}%`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPlaybackRate((prev) =>
                      prev === 1 ? 1.25 : prev === 1.25 ? 1.5 : prev === 1.5 ? 2 : 1
                    )
                  }
                  title="Cycle playback speed"
                  className="px-2 py-1 rounded-md border text-[11px] font-mono tabular-nums shrink-0"
                  style={{
                    borderColor: playbackRate !== 1 ? 'var(--mg-accent)' : 'var(--mg-border)',
                    color: playbackRate !== 1 ? 'var(--mg-accent)' : 'var(--mg-muted)',
                  }}
                >
                  {playbackRate}x
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Tabbed Tracks, Chapters, Lyrics & Album Info */}
          <div className="md:col-span-7 flex flex-col min-h-[320px] md:min-h-0 md:max-h-[540px]">
            {/* Tab Bar */}
            <div
              className="flex items-center gap-1.5 px-4 py-2.5 border-b shrink-0 overflow-x-auto"
              style={{ borderColor: 'var(--mg-border)', backgroundColor: 'var(--mg-card)' }}
            >
              <button
                type="button"
                onClick={() => setActiveTab('tracks')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                style={{
                  backgroundColor: activeTab === 'tracks' ? 'var(--mg-accent)' : 'transparent',
                  color: activeTab === 'tracks' ? '#ffffff' : 'var(--mg-muted)',
                }}
              >
                <ListMusic className="w-3.5 h-3.5" />
                <span>Tracks ({tracks.length})</span>
              </button>

              {chaptersList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('chapters')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                  style={{
                    backgroundColor: activeTab === 'chapters' ? 'var(--mg-accent)' : 'transparent',
                    color: activeTab === 'chapters' ? '#ffffff' : 'var(--mg-muted)',
                  }}
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>Chapters ({chaptersList.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('lyrics')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                style={{
                  backgroundColor: activeTab === 'lyrics' ? 'var(--mg-accent)' : 'transparent',
                  color: activeTab === 'lyrics' ? '#ffffff' : 'var(--mg-muted)',
                }}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Lyrics</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('info')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                style={{
                  backgroundColor: activeTab === 'info' ? 'var(--mg-accent)' : 'transparent',
                  color: activeTab === 'info' ? '#ffffff' : 'var(--mg-muted)',
                }}
              >
                <Info className="w-3.5 h-3.5" />
                <span>Album Info</span>
              </button>
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto p-4">
              {activeTab === 'tracks' && (
                <div className="flex flex-col gap-3">
                  <div
                    className="flex items-center justify-between text-xs pb-2 border-b"
                    style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-muted)' }}
                  >
                    <span className="font-medium truncate">
                      {tracks.length > 1 ? `Album Tracklist · ${albumHeading}` : 'Track'}
                    </span>
                    <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                      {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
                      {totalAlbumDuration > 0 ? ` · ${formatDuration(totalAlbumDuration)}` : ''}
                    </span>
                  </div>

                  <div className="flex flex-col divide-y rounded-lg border overflow-hidden" style={{ borderColor: 'var(--mg-border)' }}>
                    {tracks.map((trk, idx) => {
                      const isActive = idx === activeIndex;
                      const displayNum = trk.trackNumber ?? idx + 1;
                      return (
                        <div
                          key={trk.id || `${trk.path}-${idx}`}
                          className="flex items-center gap-3 px-3 py-2.5 transition-colors"
                          style={{
                            backgroundColor: isActive ? 'var(--mg-bg)' : 'transparent',
                            borderColor: 'var(--mg-border)',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectTrack(idx)}
                            className="flex items-center gap-3 min-w-0 flex-1 text-left"
                          >
                            <span
                              className="w-6 text-center text-xs font-mono tabular-nums shrink-0 flex items-center justify-center"
                              style={{ color: isActive ? 'var(--mg-accent)' : 'var(--mg-muted)' }}
                            >
                              {isActive ? (
                                isPlaying ? (
                                  <Pause className="w-3.5 h-3.5" />
                                ) : (
                                  <Play className="w-3.5 h-3.5" />
                                )
                              ) : (
                                String(displayNum).padStart(2, '0')
                              )}
                            </span>

                            <div className="min-w-0 flex-1">
                              <div
                                className="text-xs font-semibold truncate"
                                style={{ color: isActive ? 'var(--mg-accent)' : 'var(--mg-text)' }}
                              >
                                {trk.title}
                              </div>
                              <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--mg-muted)' }}>
                                {[
                                  trk.artist || artistHeading,
                                  trk.hasLyrics ? 'Lyrics' : null,
                                  trk.codec,
                                  trk.bitrate ? `${trk.bitrate}k` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </div>

                            <span
                              className="text-xs font-mono tabular-nums shrink-0"
                              style={{ color: 'var(--mg-muted)' }}
                            >
                              {trk.duration ? formatDuration(trk.duration) : '—'}
                            </span>
                          </button>

                          <a
                            href={trk.downloadUrl}
                            download={trk.filename}
                            title={`Download ${trk.filename}`}
                            aria-label={`Download ${trk.title}`}
                            className="p-1.5 rounded-md border shrink-0 hover:opacity-80"
                            style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-muted)' }}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeTab === 'chapters' && chaptersList.length > 0 && (
                <div className="flex flex-col gap-3">
                  <div
                    className="flex items-center justify-between text-xs pb-2 border-b"
                    style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-muted)' }}
                  >
                    <span className="font-medium">Audiobook Chapters — click any chapter to jump</span>
                    <span className="font-mono tabular-nums">{chaptersList.length} chapters</span>
                  </div>
                  <div className="divide-y rounded-lg border overflow-hidden" style={{ borderColor: 'var(--mg-border)' }}>
                    {chaptersList.map((ch) => {
                      const isCurrentChapter = currentTime >= ch.startTime && currentTime < ch.endTime;
                      return (
                        <button
                          key={ch.index}
                          type="button"
                          onClick={() => {
                            handleSeek(ch.startTime);
                            const audio = audioRef.current;
                            if (audio && audio.paused) {
                              void audio.play().then(() => setIsPlaying(true)).catch(() => {});
                            }
                          }}
                          className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors"
                          style={{
                            backgroundColor: isCurrentChapter ? 'var(--mg-bg)' : 'transparent',
                            borderColor: 'var(--mg-border)',
                          }}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className="text-xs font-mono tabular-nums w-6 shrink-0"
                              style={{ color: isCurrentChapter ? 'var(--mg-accent)' : 'var(--mg-muted)' }}
                            >
                              {String(ch.index).padStart(2, '0')}
                            </span>
                            <span
                              className="text-xs font-medium truncate"
                              style={{ color: isCurrentChapter ? 'var(--mg-accent)' : 'var(--mg-text)' }}
                            >
                              {ch.title}
                            </span>
                          </div>
                          <span className="text-xs font-mono tabular-nums shrink-0" style={{ color: 'var(--mg-muted)' }}>
                            {formatDuration(ch.startTime)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeTab === 'lyrics' && (
                <div className="flex flex-col gap-3">
                  <div
                    className="flex items-center justify-between gap-2 pb-2 border-b text-xs"
                    style={{ borderColor: 'var(--mg-border)', color: 'var(--mg-muted)' }}
                  >
                    <span className="truncate font-medium">
                      {isSyncedLyrics
                        ? 'Synchronized Lyrics (.lrc) — click any line to seek'
                        : activeTrack?.lyricsType === 'plain'
                        ? 'Track Lyrics'
                        : 'No Lyrics Available'}
                    </span>
                    {isSyncedLyrics && (
                      <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                        <input
                          type="checkbox"
                          checked={autoScrollLyrics}
                          onChange={(e) => setAutoScrollLyrics(e.target.checked)}
                          className="accent-[var(--mg-accent)]"
                        />
                        <span>Auto-scroll</span>
                      </label>
                    )}
                  </div>

                  {activeTrack?.hasLyrics && lyricsLines.length > 0 ? (
                    <div className="flex flex-col gap-1 py-1">
                      {lyricsLines.map((line, i) => {
                        const isCurrent = isSyncedLyrics && i === activeLyricIdx;
                        const isPast = isSyncedLyrics && activeLyricIdx > i;
                        return line.time !== null ? (
                          <button
                            key={`${line.time}-${i}`}
                            ref={isCurrent ? activeLyricRef : undefined}
                            type="button"
                            onClick={() => handleSeek(line.time!)}
                            className="w-full text-left px-3 py-1.5 rounded-lg flex items-baseline gap-3 transition-colors"
                            style={{
                              backgroundColor: isCurrent ? 'var(--mg-bg)' : 'transparent',
                              borderLeft: isCurrent
                                ? '2px solid var(--mg-accent)'
                                : '2px solid transparent',
                              color: isCurrent
                                ? 'var(--mg-text)'
                                : isPast
                                ? 'var(--mg-muted)'
                                : 'var(--mg-muted)',
                              opacity: isCurrent ? 1 : isPast ? 0.65 : 0.85,
                            }}
                          >
                            <span
                              className="text-[11px] font-mono tabular-nums shrink-0 w-11"
                              style={{
                                color: isCurrent ? 'var(--mg-accent)' : 'var(--mg-muted)',
                              }}
                            >
                              {formatDuration(line.time)}
                            </span>
                            <span
                              className={`text-sm leading-relaxed ${
                                isCurrent ? 'font-semibold' : 'font-normal'
                              }`}
                            >
                              {line.text}
                            </span>
                          </button>
                        ) : (
                          <p
                            key={i}
                            className="px-3 py-1 text-sm leading-relaxed"
                            style={{ color: 'var(--mg-text)' }}
                          >
                            {line.text}
                          </p>
                        );
                      })}
                    </div>
                  ) : (
                    <div
                      className="p-8 rounded-lg border text-center flex flex-col items-center gap-2"
                      style={{ backgroundColor: 'var(--mg-bg)', borderColor: 'var(--mg-border)' }}
                    >
                      <FileText className="w-6 h-6" style={{ color: 'var(--mg-muted)' }} />
                      <p className="text-sm font-medium" style={{ color: 'var(--mg-text)' }}>
                        No .lrc or embedded lyrics found for "{activeTrack?.title || media.filename}"
                      </p>
                      <p className="text-xs max-w-sm" style={{ color: 'var(--mg-muted)' }}>
                        Enable "Generate .lrc lyrics" in Settings before downloading from Spotify, or place a matching .lrc file alongside the track.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'info' && (
                <div className="flex flex-col gap-4">
                  <div
                    className="rounded-lg border divide-y text-xs"
                    style={{ backgroundColor: 'var(--mg-bg)', borderColor: 'var(--mg-border)' }}
                  >
                    {[
                      { label: 'Album / Release', value: albumHeading },
                      {
                        label: 'Artist',
                        value: activeTrack?.artist || media.albumArtist || media.artist || 'Unknown Artist',
                      },
                      {
                        label: 'Album Artist',
                        value: media.albumArtist || activeTrack?.albumArtist || null,
                      },
                      {
                        label: 'Release Date',
                        value: activeTrack?.year || media.year || null,
                      },
                      {
                        label: 'Genre',
                        value: activeTrack?.genre || media.genre || null,
                      },
                      {
                        label: 'Tracks',
                        value: `${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}${
                          totalAlbumDuration > 0 ? ` (${formatDuration(totalAlbumDuration)} total)` : ''
                        }`,
                      },
                      {
                        label: 'Audio Format',
                        value: [
                          activeTrack?.codec || media.codec,
                          activeTrack?.bitrate ? `${activeTrack.bitrate} kbps` : null,
                          activeTrack ? formatBytes(activeTrack.size_bytes) : null,
                        ]
                          .filter(Boolean)
                          .join(' · '),
                      },
                      {
                        label: 'Library Folder',
                        value: media.folderPath || null,
                        mono: true,
                      },
                    ]
                      .filter((row) => row.value)
                      .map((row) => (
                        <div
                          key={row.label}
                          className="flex items-start justify-between gap-4 px-3.5 py-2.5"
                          style={{ borderColor: 'var(--mg-border)' }}
                        >
                          <span className="shrink-0 font-medium" style={{ color: 'var(--mg-muted)' }}>
                            {row.label}
                          </span>
                          <span
                            className={`text-right break-all ${row.mono ? 'font-mono text-[11px]' : 'font-medium'}`}
                            style={{ color: 'var(--mg-text)' }}
                          >
                            {row.value}
                          </span>
                        </div>
                      ))}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold" style={{ color: 'var(--mg-text)' }}>
                        Album &amp; Track Description
                      </h4>
                      {(activeTrack?.sourceUrl || media.sourceUrl) && (
                        <a
                          href={activeTrack?.sourceUrl || media.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium hover:underline whitespace-nowrap shrink-0"
                          style={{ color: 'var(--mg-accent)' }}
                        >
                          <span>Open Source</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    {albumDescription ? (
                      <div
                        className="p-3.5 rounded-lg border text-xs leading-relaxed whitespace-pre-wrap break-words"
                        style={{
                          backgroundColor: 'var(--mg-bg)',
                          borderColor: 'var(--mg-border)',
                          color: 'var(--mg-text)',
                        }}
                      >
                        {albumDescription}
                      </div>
                    ) : (
                      <div
                        className="p-4 rounded-lg border text-xs"
                        style={{
                          backgroundColor: 'var(--mg-bg)',
                          borderColor: 'var(--mg-border)',
                          color: 'var(--mg-muted)',
                        }}
                      >
                        No album or track description metadata is embedded in this release. You can add custom notes anytime from Utilities → Metadata &amp; Cover Editor.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
