import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export const EBOOK_EXTS = new Set(['.epub', '.pdf', '.cbz', '.cbr', '.mobi', '.azw3']);
export const AUDIOBOOK_EXTS = new Set(['.m4b']);

export interface EbookProbeDetails {
  title: string;
  author: string;
  publisher: string;
  year: string;
  description: string;
  language: string;
  pageCount: number | null;
  chaptersCount: number | null;
  hasCover: boolean;
}

export interface EpubContentBlock {
  tag: 'h1' | 'h2' | 'h3' | 'p' | 'blockquote' | 'li';
  text: string;
}

export interface EpubChapterItem {
  index: number;
  id: string;
  title: string;
  href: string;
  blocks: EpubContentBlock[];
}

export interface CbzPageEntry {
  index: number;
  name: string;
  filename: string;
}

function resolvePythonBin(): string {
  return process.platform === 'win32' ? 'python' : 'python3';
}

const PY_PROBE_SCRIPT = `
import json, os, posixpath, re, sys, zipfile
import xml.etree.ElementTree as ET

file_path = sys.argv[1]
ext = os.path.splitext(file_path)[1].lower()
IMG_EXTS = ('.jpg', '.jpeg', '.png', '.webp', '.gif')

def clean_html_text(raw):
    if not raw:
        return ''
    txt = re.sub(r'<[^>]+>', ' ', raw)
    return re.sub(r'\\s+', ' ', txt).strip()

out = {
    "title": "",
    "author": "",
    "publisher": "",
    "year": "",
    "description": "",
    "language": "",
    "pageCount": None,
    "chaptersCount": None,
    "hasCover": False,
}

try:
    if ext == '.cbz':
        with zipfile.ZipFile(file_path, 'r') as zf:
            imgs = sorted([
                n for n in zf.namelist()
                if not n.endswith('/') and '__MACOSX' not in n and os.path.splitext(n)[1].lower() in IMG_EXTS
            ])
            out["pageCount"] = len(imgs)
            out["hasCover"] = len(imgs) > 0
            out["title"] = os.path.splitext(os.path.basename(file_path))[0]
    elif ext == '.epub':
        with zipfile.ZipFile(file_path, 'r') as zf:
            names = set(zf.namelist())
            opf_path = ''
            if 'META-INF/container.xml' in names:
                croot = ET.fromstring(zf.read('META-INF/container.xml'))
                for elem in croot.iter():
                    if elem.tag.endswith('rootfile') and elem.attrib.get('full-path'):
                        opf_path = elem.attrib['full-path']
                        break
            if not opf_path:
                opfs = [n for n in names if n.lower().endswith('.opf')]
                opf_path = opfs[0] if opfs else ''
            if opf_path and opf_path in names:
                oroot = ET.fromstring(zf.read(opf_path))
                for elem in oroot.iter():
                    t = elem.tag.split('}')[-1].lower()
                    val = (elem.text or '').strip()
                    if t == 'title' and val and not out['title']:
                        out['title'] = val
                    elif t == 'creator' and val and not out['author']:
                        out['author'] = val
                    elif t == 'publisher' and val and not out['publisher']:
                        out['publisher'] = val
                    elif t == 'date' and val and not out['year']:
                        out['year'] = val[:10]
                    elif t == 'description' and val and not out['description']:
                        out['description'] = clean_html_text(val)
                    elif t == 'language' and val and not out['language']:
                        out['language'] = val
                cover_id = None
                for elem in oroot.iter():
                    t = elem.tag.split('}')[-1].lower()
                    if t == 'meta' and elem.attrib.get('name', '').lower() == 'cover':
                        cover_id = elem.attrib.get('content')
                        break
                spine_count = 0
                manifest_imgs = []
                has_cover = False
                for elem in oroot.iter():
                    t = elem.tag.split('}')[-1].lower()
                    if t == 'itemref':
                        spine_count += 1
                    elif t == 'item':
                        mt = elem.attrib.get('media-type', '').lower()
                        props = elem.attrib.get('properties', '').lower()
                        iid = elem.attrib.get('id', '')
                        href = elem.attrib.get('href', '')
                        if 'cover-image' in props or (cover_id and iid == cover_id):
                            has_cover = True
                        if mt.startswith('image/') or os.path.splitext(href)[1].lower() in IMG_EXTS:
                            manifest_imgs.append(href)
                out['chaptersCount'] = spine_count if spine_count > 0 else None
                out['hasCover'] = bool(has_cover or len(manifest_imgs) > 0)
except Exception:
    pass

print(json.dumps(out))
`;

const PY_EXTRACT_COVER_SCRIPT = `
import os, posixpath, sys, zipfile
import xml.etree.ElementTree as ET

file_path = sys.argv[1]
dest_path = sys.argv[2]
ext = os.path.splitext(file_path)[1].lower()
IMG_EXTS = ('.jpg', '.jpeg', '.png', '.webp', '.gif')

def resolve_zip_member(base_dir, href, names_set):
    if not href:
        return None
    joined = posixpath.normpath(posixpath.join(base_dir, href)) if base_dir else posixpath.normpath(href)
    if joined in names_set:
        return joined
    low = joined.lower()
    for n in names_set:
        if n.lower() == low:
            return n
    return None

target_member = None
with zipfile.ZipFile(file_path, 'r') as zf:
    names = zf.namelist()
    names_set = set(names)
    if ext == '.cbz':
        imgs = sorted([
            n for n in names
            if not n.endswith('/') and '__MACOSX' not in n and os.path.splitext(n)[1].lower() in IMG_EXTS
        ])
        if imgs:
            target_member = imgs[0]
    elif ext == '.epub':
        opf_path = ''
        if 'META-INF/container.xml' in names_set:
            croot = ET.fromstring(zf.read('META-INF/container.xml'))
            for elem in croot.iter():
                if elem.tag.endswith('rootfile') and elem.attrib.get('full-path'):
                    opf_path = elem.attrib['full-path']
                    break
        if not opf_path:
            opfs = [n for n in names if n.lower().endswith('.opf')]
            opf_path = opfs[0] if opfs else ''
        if opf_path and opf_path in names_set:
            opf_dir = posixpath.dirname(opf_path)
            oroot = ET.fromstring(zf.read(opf_path))
            cover_id = None
            for elem in oroot.iter():
                if elem.tag.split('}')[-1].lower() == 'meta' and elem.attrib.get('name', '').lower() == 'cover':
                    cover_id = elem.attrib.get('content')
                    break
            items = []
            for elem in oroot.iter():
                if elem.tag.split('}')[-1].lower() == 'item':
                    items.append(elem.attrib)
            for attr in items:
                if 'cover-image' in attr.get('properties', '').lower():
                    target_member = resolve_zip_member(opf_dir, attr.get('href', ''), names_set)
                    if target_member:
                        break
            if not target_member and cover_id:
                for attr in items:
                    if attr.get('id') == cover_id:
                        target_member = resolve_zip_member(opf_dir, attr.get('href', ''), names_set)
                        if target_member:
                            break
            if not target_member:
                for attr in items:
                    href = attr.get('href', '')
                    mt = attr.get('media-type', '').lower()
                    if mt.startswith('image/') or os.path.splitext(href)[1].lower() in IMG_EXTS:
                        cand = resolve_zip_member(opf_dir, href, names_set)
                        if cand and 'cover' in cand.lower():
                            target_member = cand
                            break
                if not target_member:
                    for attr in items:
                        href = attr.get('href', '')
                        mt = attr.get('media-type', '').lower()
                        if mt.startswith('image/') or os.path.splitext(href)[1].lower() in IMG_EXTS:
                            target_member = resolve_zip_member(opf_dir, href, names_set)
                            if target_member:
                                break
    if target_member:
        data = zf.read(target_member)
        with open(dest_path, 'wb') as out_f:
            out_f.write(data)
        print("OK")
`;

const PY_CBZ_LIST_SCRIPT = `
import json, os, sys, zipfile

file_path = sys.argv[1]
IMG_EXTS = ('.jpg', '.jpeg', '.png', '.webp', '.gif')
with zipfile.ZipFile(file_path, 'r') as zf:
    imgs = sorted([
        n for n in zf.namelist()
        if not n.endswith('/') and '__MACOSX' not in n and os.path.splitext(n)[1].lower() in IMG_EXTS
    ])
pages = [{"index": i, "name": n, "filename": os.path.basename(n)} for i, n in enumerate(imgs)]
print(json.dumps(pages))
`;

const PY_CBZ_PAGE_SCRIPT = `
import os, sys, zipfile

file_path = sys.argv[1]
idx = int(sys.argv[2])
IMG_EXTS = ('.jpg', '.jpeg', '.png', '.webp', '.gif')
with zipfile.ZipFile(file_path, 'r') as zf:
    imgs = sorted([
        n for n in zf.namelist()
        if not n.endswith('/') and '__MACOSX' not in n and os.path.splitext(n)[1].lower() in IMG_EXTS
    ])
    if idx < 0 or idx >= len(imgs):
        sys.exit(2)
    member = imgs[idx]
    sys.stdout.buffer.write(zf.read(member))
`;

const PY_EPUB_CHAPTERS_SCRIPT = `
import html, json, os, posixpath, re, sys, urllib.parse, zipfile
import xml.etree.ElementTree as ET
from html.parser import HTMLParser

file_path = sys.argv[1]

class BlockExtractor(HTMLParser):
    def __init__(self):
        super().__init__()
        self.skip_depth = 0
        self.blocks = []
        self.cur_tag = None
        self.buf = []
        self.title_hint = ''
        self.in_title = False

    def flush(self):
        if self.cur_tag and self.buf:
            text = re.sub(r'\\s+', ' ', ''.join(self.buf)).strip()
            if text:
                self.blocks.append({"tag": self.cur_tag, "text": text})
        self.cur_tag = None
        self.buf = []

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t in ('script', 'style', 'head', 'svg', 'noscript'):
            self.skip_depth += 1
            if t == 'title':
                self.in_title = True
            return
        if t == 'title':
            self.in_title = True
            return
        if self.skip_depth > 0:
            return
        if t in ('h1', 'h2', 'h3', 'h4', 'p', 'blockquote', 'li'):
            self.flush()
            self.cur_tag = 'h3' if t == 'h4' else t
        elif t == 'br':
            self.buf.append(' ')

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in ('script', 'style', 'head', 'svg', 'noscript'):
            self.skip_depth = max(0, self.skip_depth - 1)
            return
        if t == 'title':
            self.in_title = False
            return
        if self.skip_depth > 0:
            return
        if t in ('h1', 'h2', 'h3', 'h4', 'p', 'blockquote', 'li'):
            self.flush()

    def handle_data(self, data):
        if self.in_title and not self.title_hint:
            txt = data.strip()
            if txt:
                self.title_hint = txt
        if self.skip_depth > 0:
            return
        if not self.cur_tag:
            if data.strip():
                self.cur_tag = 'p'
        if self.cur_tag:
            self.buf.append(html.unescape(data))

def resolve_member(base_dir, href, names_set):
    if not href:
        return None
    clean_href = urllib.parse.unquote(href.split('#')[0])
    joined = posixpath.normpath(posixpath.join(base_dir, clean_href)) if base_dir else posixpath.normpath(clean_href)
    if joined in names_set:
        return joined
    low = joined.lower()
    for n in names_set:
        if n.lower() == low:
            return n
    return None

chapters = []
with zipfile.ZipFile(file_path, 'r') as zf:
    names = zf.namelist()
    names_set = set(names)
    opf_path = ''
    if 'META-INF/container.xml' in names_set:
        croot = ET.fromstring(zf.read('META-INF/container.xml'))
        for elem in croot.iter():
            if elem.tag.endswith('rootfile') and elem.attrib.get('full-path'):
                opf_path = elem.attrib['full-path']
                break
    if not opf_path:
        opfs = [n for n in names if n.lower().endswith('.opf')]
        opf_path = opfs[0] if opfs else ''
    if opf_path and opf_path in names_set:
        opf_dir = posixpath.dirname(opf_path)
        oroot = ET.fromstring(zf.read(opf_path))
        manifest = {}
        spine_ids = []
        ncx_href = ''
        for elem in oroot.iter():
            t = elem.tag.split('}')[-1].lower()
            if t == 'item':
                iid = elem.attrib.get('id', '')
                href = elem.attrib.get('href', '')
                mt = elem.attrib.get('media-type', '')
                if iid:
                    manifest[iid] = {"href": href, "mt": mt}
                if 'dtbncx' in mt.lower() or href.lower().endswith('.ncx'):
                    ncx_href = href
            elif t == 'itemref':
                idref = elem.attrib.get('idref', '')
                if idref:
                    spine_ids.append(idref)

        toc_map = {}
        if ncx_href:
            ncx_member = resolve_member(opf_dir, ncx_href, names_set)
            if ncx_member:
                try:
                    ncx_root = ET.fromstring(zf.read(ncx_member))
                    ncx_dir = posixpath.dirname(ncx_member)
                    for np in ncx_root.iter():
                        if np.tag.split('}')[-1].lower() == 'navpoint':
                            label = ''
                            src = ''
                            for child in np.iter():
                                ct = child.tag.split('}')[-1].lower()
                                if ct == 'text' and (child.text or '').strip() and not label:
                                    label = child.text.strip()
                                elif ct == 'content' and child.attrib.get('src') and not src:
                                    src = child.attrib['src']
                            resolved = resolve_member(ncx_dir, src, names_set)
                            if resolved and label and resolved not in toc_map:
                                toc_map[resolved] = label
                except Exception:
                    pass

        for idx, sid in enumerate(spine_ids[:150]):
            item = manifest.get(sid)
            if not item:
                continue
            member = resolve_member(opf_dir, item['href'], names_set)
            if not member:
                continue
            raw_html = zf.read(member).decode('utf-8', errors='replace')
            parser = BlockExtractor()
            parser.feed(raw_html)
            parser.flush()
            blocks = parser.blocks
            if not blocks:
                continue
            heading = toc_map.get(member)
            if not heading:
                first_h = next((b['text'] for b in blocks if b['tag'] in ('h1', 'h2', 'h3')), '')
                heading = first_h or parser.title_hint or f'Chapter {len(chapters) + 1}'
            chapters.append({
                "index": len(chapters),
                "id": sid,
                "title": heading[:140],
                "href": member,
                "blocks": blocks[:600],
            })

print(json.dumps(chapters))
`;

export async function probeEbookDetails(filePath: string): Promise<EbookProbeDetails> {
  const baseName = path.basename(filePath, path.extname(filePath));
  const fallback: EbookProbeDetails = {
    title: baseName,
    author: '',
    publisher: '',
    year: '',
    description: '',
    language: '',
    pageCount: null,
    chaptersCount: null,
    hasCover: false,
  };

  try {
    const { stdout } = await execFileAsync(resolvePythonBin(), ['-c', PY_PROBE_SCRIPT, filePath], {
      timeout: 5000,
    });
    const parsed = JSON.parse(stdout || '{}');
    return {
      title: String(parsed?.title || baseName).trim() || baseName,
      author: String(parsed?.author || '').trim(),
      publisher: String(parsed?.publisher || '').trim(),
      year: String(parsed?.year || '').trim(),
      description: String(parsed?.description || '').trim(),
      language: String(parsed?.language || '').trim(),
      pageCount: typeof parsed?.pageCount === 'number' ? parsed.pageCount : null,
      chaptersCount: typeof parsed?.chaptersCount === 'number' ? parsed.chaptersCount : null,
      hasCover: Boolean(parsed?.hasCover),
    };
  } catch {
    return fallback;
  }
}

export async function extractEbookCoverToCache(filePath: string, cacheDest: string): Promise<boolean> {
  try {
    fs.mkdirSync(path.dirname(cacheDest), { recursive: true });
    await execFileAsync(resolvePythonBin(), ['-c', PY_EXTRACT_COVER_SCRIPT, filePath, cacheDest], {
      timeout: 5000,
    });
    return fs.existsSync(cacheDest) && fs.statSync(cacheDest).size > 0;
  } catch {
    return false;
  }
}

export async function listCbzPages(filePath: string): Promise<CbzPageEntry[]> {
  const { stdout } = await execFileAsync(resolvePythonBin(), ['-c', PY_CBZ_LIST_SCRIPT, filePath], {
    timeout: 6000,
    maxBuffer: 2 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout || '[]');
  return Array.isArray(parsed) ? parsed : [];
}

export async function readCbzPageBuffer(
  filePath: string,
  pageIndex: number
): Promise<{ buffer: Buffer; mimeType: string; filename: string } | null> {
  try {
    const pages = await listCbzPages(filePath);
    const page = pages[pageIndex];
    if (!page) return null;
    const { stdout } = await execFileAsync(
      resolvePythonBin(),
      ['-c', PY_CBZ_PAGE_SCRIPT, filePath, String(pageIndex)],
      {
        encoding: 'buffer' as any,
        timeout: 6000,
        maxBuffer: 25 * 1024 * 1024,
      }
    );
    const ext = path.extname(page.filename).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
    };
    return {
      buffer: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout),
      mimeType: mimeMap[ext] || 'image/jpeg',
      filename: page.filename,
    };
  } catch {
    return null;
  }
}

export async function extractEpubChapters(filePath: string): Promise<EpubChapterItem[]> {
  const { stdout } = await execFileAsync(resolvePythonBin(), ['-c', PY_EPUB_CHAPTERS_SCRIPT, filePath], {
    timeout: 12000,
    maxBuffer: 20 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout || '[]');
  return Array.isArray(parsed) ? parsed : [];
}
