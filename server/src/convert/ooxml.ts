/**
 * Reads PowerPoint (.pptx) and Word (.docx) packages to find what a PDF rendering cannot show:
 * speaker notes, embedded video/audio, hidden slides, animations, transitions, fonts and more.
 * Uses targeted pattern matching on the Office Open XML parts; it never executes document content.
 */
import { unzipSync, strFromU8 } from 'fflate';
import path from 'node:path';

export type Zip = Record<string, Uint8Array>;

export function readZip(buf: Uint8Array): Zip {
  return unzipSync(buf, {
    // Skip very large parts we never read (e.g. media) until asked for; they are still listed.
    filter: (f) => f.originalSize < 400 * 1024 * 1024,
  });
}

export function text(zip: Zip, name: string): string | null {
  const f = zip[name];
  return f ? strFromU8(f) : null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function decodeXml(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? m;
  });
}

export function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\s${name.replace(':', '\\:')}="([^"]*)"`));
  return m ? decodeXml(m[1]) : null;
}

export interface Rel {
  type: string;
  target: string;
  external: boolean;
}

/** Parses a .rels part. Targets are resolved to package paths unless external. */
export function rels(zip: Zip, partName: string): Record<string, Rel> {
  const dir = path.posix.dirname(partName);
  const relsName = `${dir}/_rels/${path.posix.basename(partName)}.rels`;
  const xml = text(zip, relsName);
  const out: Record<string, Rel> = {};
  if (!xml) return out;
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id');
    const target = attr(m[0], 'Target');
    if (!id || target === null) continue;
    const external = attr(m[0], 'TargetMode') === 'External';
    out[id] = {
      type: (attr(m[0], 'Type') ?? '').split('/').pop() ?? '',
      external,
      target: external ? target : target.startsWith('/') ? target.slice(1) : path.posix.normalize(path.posix.join(dir, target)),
    };
  }
  return out;
}

/** Collects the visible text of <a:p> paragraphs, one line per paragraph. */
function drawingText(xml: string) {
  const lines: string[] = [];
  for (const p of xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
    let line = '';
    for (const t of p[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/>/g)) line += t[1] !== undefined ? decodeXml(t[1]) : '\n';
    lines.push(line);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Splits XML into top-level <p:sp> blocks (shapes). */
function shapes(xml: string) {
  return [...xml.matchAll(/<p:sp\b[^>]*>([\s\S]*?)<\/p:sp>/g)].map((m) => m[0]);
}

export interface PptxMedia {
  kind: 'video' | 'audio';
  /** Package path of embedded media, or null for linked media. */
  part: string | null;
  /** External link target (URL or file path) for linked media. */
  link: string | null;
  posterPart: string | null;
  name: string;
  /** Position on the slide as fractions of the slide size. */
  x: number;
  y: number;
  w: number;
  h: number;
  inGroup: boolean;
}

export interface PptxSlide {
  number: number;
  hidden: boolean;
  title: string;
  notes: string;
  media: PptxMedia[];
  animations: number;
  transition: boolean;
  smartArt: number;
  charts: number;
  tables: number;
  ole: number;
  equations: number;
  linkedMedia: number;
}

export interface PptxInfo {
  slides: PptxSlide[];
  fonts: string[];
  embeddedFonts: boolean;
  slideSize: { cx: number; cy: number };
}

function groupRanges(xml: string): [number, number][] {
  const ranges: [number, number][] = [];
  const stack: number[] = [];
  for (const m of xml.matchAll(/<p:grpSp>|<\/p:grpSp>/g)) {
    if (m[0] === '<p:grpSp>') stack.push(m.index!);
    else {
      const start = stack.pop();
      if (start !== undefined && stack.length === 0) ranges.push([start, m.index!]);
    }
  }
  return ranges;
}

function collectFonts(xml: string, into: Set<string>) {
  for (const m of xml.matchAll(/<a:latin\b[^>]*typeface="([^"]*)"/g)) {
    const f = decodeXml(m[1]).trim();
    if (f && !f.startsWith('+')) into.add(f);
  }
}

export function inspectPptx(zip: Zip): PptxInfo {
  const pres = text(zip, 'ppt/presentation.xml');
  if (!pres) throw new Error('This is not a valid PowerPoint file (presentation.xml is missing).');
  const presRels = rels(zip, 'ppt/presentation.xml');
  const sz = pres.match(/<p:sldSz\b[^>]*>/)?.[0] ?? '';
  const slideSize = { cx: Number(attr(sz, 'cx')) || 9144000, cy: Number(attr(sz, 'cy')) || 6858000 };
  const order = [...(pres.match(/<p:sldIdLst>([\s\S]*?)<\/p:sldIdLst>/)?.[1] ?? '').matchAll(/<p:sldId\b[^>]*>/g)]
    .map((m) => presRels[attr(m[0], 'r:id') ?? '']?.target)
    .filter((t): t is string => !!t && !!zip[t]);

  const fonts = new Set<string>();
  for (const name of Object.keys(zip)) {
    if (/^ppt\/(slides|slideLayouts|slideMasters)\/[^/]+\.xml$/.test(name)) collectFonts(text(zip, name)!, fonts);
  }
  const theme = Object.keys(zip).find((n) => /^ppt\/theme\/theme\d*\.xml$/.test(n));
  if (theme) {
    const t = text(zip, theme)!;
    for (const sect of ['majorFont', 'minorFont']) {
      const m = t.match(new RegExp(`<a:${sect}>([\\s\\S]*?)</a:${sect}>`));
      if (m) collectFonts(m[1], fonts);
    }
  }

  const slides: PptxSlide[] = order.map((part, i) => {
    const xml = text(zip, part)!;
    const r = rels(zip, part);
    const sldTag = xml.match(/<p:sld\b[^>]*>/)?.[0] ?? '';
    const hidden = attr(sldTag, 'show') === '0';

    let title = '';
    for (const sp of shapes(xml)) {
      if (/<p:ph\b[^>]*type="(title|ctrTitle)"/.test(sp)) {
        title = drawingText(sp).replace(/\s+/g, ' ').trim();
        break;
      }
    }

    let notes = '';
    const notesRel = Object.values(r).find((x) => x.type === 'notesSlide');
    if (notesRel && zip[notesRel.target]) {
      const nx = text(zip, notesRel.target)!;
      notes = shapes(nx)
        .filter((sp) => /<p:ph\b[^>]*type="body"/.test(sp))
        .map(drawingText)
        .join('\n')
        .trim();
    }

    const groups = groupRanges(xml);
    const media: PptxMedia[] = [];
    let linkedMedia = 0;
    for (const m of xml.matchAll(/<p:pic>([\s\S]*?)<\/p:pic>/g)) {
      const block = m[0];
      const vf = block.match(/<a:(videoFile|audioFile|quickTimeFile)\b[^>]*>/);
      if (!vf) continue;
      const kind = vf[1] === 'audioFile' ? 'audio' : 'video';
      const embedId = block.match(/<p14:media\b[^>]*r:embed="([^"]*)"/)?.[1];
      const linkId = attr(vf[0], 'r:link') ?? attr(vf[0], 'r:embed');
      const embedRel = embedId ? r[embedId] : undefined;
      const linkRel = linkId ? r[linkId] : undefined;
      let part: string | null = null;
      let link: string | null = null;
      if (embedRel && !embedRel.external && zip[embedRel.target]) part = embedRel.target;
      else if (linkRel && !linkRel.external && zip[linkRel.target]) part = linkRel.target;
      else if (linkRel?.external) link = linkRel.target;
      if (!part && !link) continue;
      if (link) linkedMedia++;
      const off = block.match(/<a:off\b[^>]*>/)?.[0] ?? '';
      const ext = block.match(/<a:ext\b[^>]*cx="[^"]*"[^>]*>/)?.[0] ?? '';
      const posterId = block.match(/<a:blip\b[^>]*r:embed="([^"]*)"/)?.[1];
      const idx = m.index!;
      media.push({
        kind,
        part,
        link,
        posterPart: posterId && r[posterId] && !r[posterId].external ? r[posterId].target : null,
        name: decodeXml(block.match(/<p:cNvPr\b[^>]*name="([^"]*)"/)?.[1] ?? '') || (kind === 'video' ? 'Video' : 'Audio'),
        x: (Number(attr(off, 'x')) || 0) / slideSize.cx,
        y: (Number(attr(off, 'y')) || 0) / slideSize.cy,
        w: (Number(attr(ext, 'cx')) || slideSize.cx * 0.5) / slideSize.cx,
        h: (Number(attr(ext, 'cy')) || slideSize.cy * 0.5) / slideSize.cy,
        inGroup: groups.some(([a, b]) => idx > a && idx < b),
      });
    }

    const timing = xml.match(/<p:timing>[\s\S]*<\/p:timing>/)?.[0] ?? '';
    return {
      number: i + 1,
      hidden,
      title,
      notes,
      media,
      animations: (timing.match(/presetClass="(entr|exit|emph|path)"/g) ?? []).length,
      transition: /<p:transition\b/.test(xml),
      smartArt: (xml.match(/drawingml\/2006\/diagram"/g) ?? []).length,
      charts: (xml.match(/drawingml\/2006\/chart"|drawing\/2014\/chartex"/g) ?? []).length,
      tables: (xml.match(/drawingml\/2006\/table"/g) ?? []).length,
      ole: (xml.match(/<p:oleObj\b/g) ?? []).length,
      equations: (xml.match(/<a14:m\b|<m:oMath\b/g) ?? []).length,
      linkedMedia,
    };
  });

  return { slides, fonts: [...fonts].sort(), embeddedFonts: /<p:embeddedFont\b/.test(pres), slideSize };
}

export interface DocxInfo {
  tables: number;
  images: number;
  charts: number;
  smartArt: number;
  equations: number;
  textBoxes: number;
  comments: number;
  trackedChanges: number;
  embeddedObjects: number;
  hyperlinks: number;
  media: number;
  fonts: string[];
}

export function inspectDocx(zip: Zip): DocxInfo {
  const doc = text(zip, 'word/document.xml');
  if (!doc) throw new Error('This is not a valid Word file (document.xml is missing).');
  const parts = Object.keys(zip)
    .filter((n) => /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(n))
    .map((n) => text(zip, n)!);
  const all = parts.join('\n');
  const count = (re: RegExp) => (all.match(re) ?? []).length;
  const fonts = new Set<string>();
  const styles = text(zip, 'word/styles.xml') ?? '';
  for (const src of [all, styles]) {
    for (const m of src.matchAll(/<w:rFonts\b[^>]*>/g)) {
      for (const a of ['w:ascii', 'w:hAnsi']) {
        const f = attr(m[0], a);
        if (f) fonts.add(f);
      }
    }
  }
  const theme = text(zip, 'word/theme/theme1.xml');
  if (theme) {
    for (const sect of ['majorFont', 'minorFont']) {
      const m = theme.match(new RegExp(`<a:${sect}>([\\s\\S]*?)</a:${sect}>`));
      if (m) collectFonts(m[1], fonts);
    }
  }
  const comments = text(zip, 'word/comments.xml');
  return {
    tables: count(/<w:tbl>/g),
    images: count(/<pic:pic\b/g) + count(/<v:imagedata\b/g),
    charts: count(/drawingml\/2006\/chart"/g),
    smartArt: count(/drawingml\/2006\/diagram"/g),
    equations: count(/<m:oMath\b/g),
    textBoxes: count(/<wps:txbx\b|<v:textbox\b/g),
    comments: comments ? (comments.match(/<w:comment\b/g) ?? []).length : 0,
    trackedChanges: count(/<w:ins\b|<w:del\b/g),
    embeddedObjects: count(/<w:object\b/g),
    hyperlinks: count(/<w:hyperlink\b/g),
    media: Object.keys(zip).filter((n) => /^word\/media\/.*\.(mp4|m4v|mov|wmv|avi|mp3|wav|wma|m4a)$/i.test(n)).length,
    fonts: [...fonts].sort(),
  };
}

/** LibreOffice ships metric-compatible replacements for common Microsoft fonts. */
export const METRIC_COMPATIBLE: Record<string, string> = {
  calibri: 'Carlito',
  cambria: 'Caladea',
  arial: 'Liberation Sans',
  helvetica: 'Liberation Sans',
  'times new roman': 'Liberation Serif',
  'courier new': 'Liberation Mono',
  'arial narrow': 'Liberation Sans Narrow',
};
