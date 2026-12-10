import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../config.js';
import { logActivity, transaction, type DB } from '../db.js';
import { inspectDocx, inspectPptx, METRIC_COMPATIBLE, readZip, type PptxInfo } from './ooxml.js';
import { findFfmpeg, installedFonts, libreConvert, sofficeVersion, transcode } from './tools.js';

export type ReportLevel = 'ok' | 'info' | 'warn' | 'error';
export interface ReportItem {
  level: ReportLevel;
  feature: string;
  message: string;
  pages?: number[];
}
export interface CompatibilityReport {
  sourceFormat: string;
  converter: string;
  createdAt: string;
  stats: Record<string, number>;
  items: ReportItem[];
}

export const OFFICE_FORMATS = ['pptx', 'ppt', 'docx', 'doc'] as const;
export type OfficeFormat = (typeof OFFICE_FORMATS)[number];

const WEB_MEDIA: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
};
const IMAGE_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' };

export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    let id: string | null = null;
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else {
        const m = u.pathname.match(/^\/(embed|shorts|live|v)\/([^/?#]+)/);
        if (m) id = m[2];
      }
    }
    return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

async function countPdfPages(file: string): Promise<number> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(fs.readFileSync(file)), disableFontFace: true });
  const doc = await task.promise;
  const n = doc.numPages;
  await task.destroy();
  return n;
}

function store(fromPath: string, ext: string) {
  const name = `${crypto.randomUUID()}.${ext}`;
  fs.copyFileSync(fromPath, path.join(config.uploadDir, name));
  return name;
}
function storeBytes(bytes: Uint8Array, ext: string) {
  const name = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(config.uploadDir, name), bytes);
  return name;
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}
function pagesLabel(pages: number[]) {
  return pages.length === 1 ? `page ${pages[0]}` : `pages ${pages.join(', ')}`;
}

async function fontItems(fonts: string[]): Promise<ReportItem[]> {
  const installed = await installedFonts();
  if (!installed.size || !fonts.length) return [];
  const missing: string[] = [];
  const compatible: string[] = [];
  for (const f of fonts) {
    const key = f.toLowerCase();
    if (installed.has(key)) continue;
    const sub = METRIC_COMPATIBLE[key];
    if (sub && installed.has(sub.toLowerCase())) compatible.push(`${f} → ${sub}`);
    else missing.push(f);
  }
  const items: ReportItem[] = [];
  if (compatible.length)
    items.push({ level: 'info', feature: 'Fonts', message: `Shown with same-size replacement fonts, so line breaks stay the same: ${compatible.join('; ')}.` });
  if (missing.length)
    items.push({
      level: 'warn',
      feature: 'Fonts',
      message: `Not installed on the server and replaced with a similar font: ${missing.join(', ')}. Text may look slightly different or wrap differently. Check the preview.`,
    });
  return items;
}

interface MediaRow {
  page: number;
  kind: 'video' | 'audio' | 'youtube';
  title: string;
  stored_name: string | null;
  poster_name: string | null;
  mime: string | null;
  url: string | null;
  x: number | null;
  y: number | null;
  w: number | null;
  h: number | null;
}

async function processPptx(zipPath: string, pdfPages: number, report: CompatibilityReport) {
  const zip = readZip(fs.readFileSync(zipPath));
  const info: PptxInfo = inspectPptx(zip);
  const items = report.items;
  const visible = info.slides.filter((s) => !s.hidden);
  const hidden = info.slides.filter((s) => s.hidden);
  // LibreOffice leaves hidden slides out of the PDF, so page N is the Nth visible slide.
  let mapped = visible;
  if (pdfPages !== visible.length) {
    if (pdfPages === info.slides.length) mapped = info.slides;
    else
      items.push({
        level: 'warn',
        feature: 'Slide order',
        message: `The presentation has ${plural(info.slides.length, 'slide')} but ${plural(pdfPages, 'page')} were produced. Speaker notes and videos may be attached to the wrong slides. Check the preview.`,
      });
  }
  const pageOf = new Map<number, number>();
  mapped.slice(0, pdfPages).forEach((s, i) => pageOf.set(s.number, i + 1));
  report.stats.slides = info.slides.length;
  report.stats.pages = pdfPages;

  items.push({
    level: 'ok',
    feature: 'Slides',
    message: `${plural(pdfPages, 'slide')} converted with layouts, text formatting, images, shapes and tables. Text stays sharp at any zoom.`,
  });
  if (hidden.length)
    items.push({
      level: 'info',
      feature: 'Hidden slides',
      message: `${plural(hidden.length, 'hidden slide')} (slide ${hidden.map((s) => s.number).join(', ')}) left out, as in a PowerPoint slide show.`,
    });

  const pagesWith = (pred: (s: (typeof info.slides)[number]) => boolean) =>
    info.slides.filter((s) => pred(s) && pageOf.has(s.number)).map((s) => pageOf.get(s.number)!);

  const charts = pagesWith((s) => s.charts > 0);
  if (charts.length) items.push({ level: 'ok', feature: 'Charts', message: `Charts are shown as they appear in the file. They cannot be edited during a lesson.`, pages: charts });
  const smart = pagesWith((s) => s.smartArt > 0);
  if (smart.length)
    items.push({ level: 'warn', feature: 'SmartArt', message: `SmartArt is drawn from PowerPoint's saved picture of it. Colours or spacing can differ slightly. Check ${pagesLabel(smart)}.`, pages: smart });
  const eq = pagesWith((s) => s.equations > 0);
  if (eq.length) items.push({ level: 'warn', feature: 'Equations', message: `Check equations on ${pagesLabel(eq)}: complex equations can render with small differences.`, pages: eq });
  const ole = pagesWith((s) => s.ole > 0);
  if (ole.length)
    items.push({ level: 'warn', feature: 'Embedded objects', message: `Embedded objects (e.g. Excel sheets) show as a picture and cannot be opened from the slide.`, pages: ole });
  const anim = pagesWith((s) => s.animations > 0);
  if (anim.length)
    items.push({
      level: 'warn',
      feature: 'Animations',
      message: `${plural(anim.length, 'slide')} ${anim.length === 1 ? 'uses' : 'use'} animations. Animations do not play: each slide shows all of its content at once. If an animation reveals answers, move them to the next slide.`,
      pages: anim,
    });
  const trans = pagesWith((s) => s.transition);
  if (trans.length) items.push({ level: 'info', feature: 'Transitions', message: `Slide transitions are not played. Slides change instantly.`, pages: trans });

  const noteSlides = info.slides.filter((s) => s.notes && pageOf.has(s.number));
  if (noteSlides.length)
    items.push({ level: 'ok', feature: 'Speaker notes', message: `Speaker notes on ${plural(noteSlides.length, 'slide')} are shown to you in presenter view. Students never see them.` });

  // Media
  const notes: string[] = Array.from({ length: pdfPages }, () => '');
  for (const s of info.slides) if (pageOf.has(s.number)) notes[pageOf.get(s.number)! - 1] = s.notes;

  const media: MediaRow[] = [];
  const unsupported: string[] = [];
  const linked: string[] = [];
  let grouped = false;
  for (const s of info.slides) {
    const page = pageOf.get(s.number);
    if (!page) continue;
    for (const m of s.media) {
      if (m.inGroup) grouped = true;
      const rect = { x: clamp01(m.x), y: clamp01(m.y), w: Math.min(1, Math.max(0.03, m.w)), h: Math.min(1, Math.max(0.03, m.h)) };
      const poster = m.posterPart && zip[m.posterPart] ? posterFrom(zip[m.posterPart], m.posterPart) : null;
      if (m.link) {
        const yt = youtubeId(m.link);
        if (yt) media.push({ page, kind: 'youtube', title: m.name, stored_name: null, poster_name: poster, mime: null, url: yt, ...rect });
        else linked.push(`slide ${s.number} (${path.basename(m.link)})`);
        continue;
      }
      const ext = path.extname(m.part!).slice(1).toLowerCase();
      const bytes = zip[m.part!];
      if (WEB_MEDIA[ext]) {
        media.push({ page, kind: m.kind, title: m.name, stored_name: storeBytes(bytes, ext), poster_name: poster, mime: WEB_MEDIA[ext], url: null, ...rect });
        continue;
      }
      // Older formats such as .wmv, .avi, .mov, .wma need converting for browsers.
      const tmp = path.join(os.tmpdir(), `ib-${crypto.randomUUID()}.${ext}`);
      fs.writeFileSync(tmp, bytes);
      try {
        const out = await transcode(tmp, m.kind);
        if (out) {
          media.push({ page, kind: m.kind, title: m.name, stored_name: store(out.path, m.kind === 'video' ? 'mp4' : 'mp3'), poster_name: poster, mime: out.mime, url: null, ...rect });
          fs.rmSync(out.path, { force: true });
          items.push({ level: 'info', feature: 'Media', message: `“${m.name}” on slide ${s.number} was converted from .${ext} to a format every browser can play.`, pages: [page] });
        } else unsupported.push(`“${m.name}” (.${ext}, slide ${s.number})`);
      } catch {
        unsupported.push(`“${m.name}” (.${ext}, slide ${s.number})`);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
  }
  const vids = media.filter((m) => m.kind === 'video').length;
  const auds = media.filter((m) => m.kind === 'audio').length;
  const yts = media.filter((m) => m.kind === 'youtube').length;
  if (vids || auds)
    items.push({
      level: 'ok',
      feature: 'Video and audio',
      message: `${[vids && plural(vids, 'video'), auds && plural(auds, 'audio clip')].filter(Boolean).join(' and ')} will play on the slide. Play, pause and seeking are synchronised to students' devices.`,
      pages: [...new Set(media.filter((m) => m.kind !== 'youtube').map((m) => m.page))],
    });
  if (yts)
    items.push({
      level: 'info',
      feature: 'Online video',
      message: `${plural(yts, 'YouTube video')} will play on the slide. Online videos are not synchronised: each device controls its own playback.`,
      pages: [...new Set(media.filter((m) => m.kind === 'youtube').map((m) => m.page))],
    });
  if (unsupported.length)
    items.push({
      level: 'error',
      feature: 'Video and audio',
      message: `These clips use a format browsers cannot play and could not be converted${findFfmpeg() ? '' : ' (FFmpeg is not installed on the server)'}: ${unsupported.join(', ')}. Save them as MP4 or MP3 and add them with “Video & audio”.`,
    });
  if (linked.length)
    items.push({
      level: 'error',
      feature: 'Linked media',
      message: `These clips are linked from the author's computer and are not inside the file: ${linked.join(', ')}. Add the video files with “Video & audio”, or embed them in PowerPoint (Insert → Video → This Device).`,
    });
  if (grouped)
    items.push({ level: 'warn', feature: 'Video and audio', message: 'Some media is inside a grouped shape, so the player may sit slightly off its original position.' });

  items.push(...(await fontItems(info.fonts)));
  if (info.embeddedFonts) items.push({ level: 'info', feature: 'Fonts', message: 'The file contains embedded fonts. These are used where possible.' });
  items.push({ level: 'info', feature: 'Hyperlinks', message: 'Web links and links to other slides can be clicked during the lesson.' });

  return { notes, media };

  function posterFrom(bytes: Uint8Array, part: string) {
    const ext = path.extname(part).slice(1).toLowerCase();
    return IMAGE_EXT[ext] ? storeBytes(bytes, ext === 'jpeg' ? 'jpg' : ext) : null;
  }
}

function clamp01(n: number) {
  return Math.min(1, Math.max(0, n));
}

async function processDocx(zipPath: string, pdfPages: number, report: CompatibilityReport) {
  const info = inspectDocx(readZip(fs.readFileSync(zipPath)));
  const items = report.items;
  report.stats.pages = pdfPages;
  const kept = [
    'headings and text formatting',
    info.tables && plural(info.tables, 'table'),
    info.images && plural(info.images, 'image'),
    info.charts && plural(info.charts, 'chart'),
  ].filter(Boolean);
  items.push({ level: 'ok', feature: 'Pages', message: `${plural(pdfPages, 'page')} converted with the original page layout: ${kept.join(', ')}.` });
  items.push({ level: 'info', feature: 'Display modes', message: 'Use Document mode to show whole pages, or Presentation mode to hide the margins and show the text larger for the class.' });
  if (info.smartArt) items.push({ level: 'warn', feature: 'SmartArt', message: 'SmartArt diagrams are drawn from the saved picture and may look slightly different. Check the preview.' });
  if (info.equations) items.push({ level: 'warn', feature: 'Equations', message: `${plural(info.equations, 'equation')} found. Check them in the preview: complex equations can render with small differences.` });
  if (info.textBoxes) items.push({ level: 'info', feature: 'Text boxes', message: 'Text boxes and floating shapes may move slightly. Check the preview.' });
  if (info.comments) items.push({ level: 'info', feature: 'Comments', message: `${plural(info.comments, 'Word comment')} not shown. Use annotations during the lesson instead.` });
  if (info.trackedChanges)
    items.push({ level: 'warn', feature: 'Tracked changes', message: 'This document contains tracked changes, which may show as marked-up text. Accept or reject them in Word before uploading.' });
  if (info.embeddedObjects) items.push({ level: 'warn', feature: 'Embedded objects', message: 'Embedded objects are shown as a picture and cannot be opened.' });
  if (info.media) items.push({ level: 'warn', feature: 'Video and audio', message: 'Video or audio inside the Word file cannot be played. Add it with “Video & audio” instead.' });
  if (info.hyperlinks) items.push({ level: 'ok', feature: 'Hyperlinks', message: `${plural(info.hyperlinks, 'link')} can be clicked during the lesson.` });
  items.push(...(await fontItems(info.fonts)));
  return { notes: [] as string[], media: [] as MediaRow[] };
}

/** Converts and inspects an uploaded Office file. Updates the document row when finished. */
export async function processOfficeDocument(db: DB, documentId: number) {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId) as
    | { id: number; owner_id: number; title: string; stored_name: string; source_format: OfficeFormat }
    | undefined;
  if (!doc) return;
  const original = path.join(config.uploadDir, doc.stored_name);
  const temps: string[] = [];
  const report: CompatibilityReport = {
    sourceFormat: doc.source_format,
    converter: await sofficeVersion(),
    createdAt: new Date().toISOString(),
    stats: {},
    items: [],
  };
  try {
    const isPresentation = doc.source_format === 'pptx' || doc.source_format === 'ppt';
    // Older binary formats are first upgraded to the modern format so we can read notes and media.
    let modern = original;
    if (doc.source_format === 'ppt' || doc.source_format === 'doc') {
      modern = await libreConvert(original, isPresentation ? 'pptx' : 'docx');
      temps.push(path.dirname(modern));
      report.items.push({
        level: 'info',
        feature: 'File format',
        message: `This is an older .${doc.source_format} file. It was upgraded automatically. For the most accurate result, open it in ${isPresentation ? 'PowerPoint' : 'Word'} and save it as .${doc.source_format}x.`,
      });
    }
    const pdf = await libreConvert(original, 'pdf');
    temps.push(path.dirname(pdf));
    const pages = await countPdfPages(pdf);
    if (pages < 1) throw new Error('The converted document has no pages.');

    const result = isPresentation ? await processPptx(modern, pages, report) : await processDocx(modern, pages, report);
    const renderName = store(pdf, 'pdf');

    const still = db.prepare('SELECT id FROM documents WHERE id = ?').get(documentId);
    if (!still) {
      // Deleted while converting.
      fs.rmSync(path.join(config.uploadDir, renderName), { force: true });
      for (const m of result.media) for (const f of [m.stored_name, m.poster_name]) if (f) fs.rmSync(path.join(config.uploadDir, f), { force: true });
      return;
    }
    transaction(db, () => {
      removeEmbeddedMedia(db, documentId);
      const ins = db.prepare(
        `INSERT INTO document_media (document_id, page, source, kind, title, stored_name, poster_name, mime, url, x, y, w, h)
         VALUES (?, ?, 'embedded', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const m of result.media) ins.run(documentId, m.page, m.kind, m.title, m.stored_name, m.poster_name, m.mime, m.url, m.x, m.y, m.w, m.h);
      db.prepare(
        `UPDATE documents SET status = 'ready', error = NULL, render_name = ?, page_count = ?, report = ?, notes = ? WHERE id = ?`,
      ).run(renderName, pages, JSON.stringify(report), result.notes.some(Boolean) ? JSON.stringify(result.notes) : null, documentId);
    });
    logActivity(db, doc.owner_id, 'document_converted', `${doc.title} (${pages} pages)`);
  } catch (err) {
    const message = friendlyError((err as Error).message);
    db.prepare("UPDATE documents SET status = 'failed', error = ? WHERE id = ?").run(message, documentId);
  } finally {
    for (const t of temps) fs.rmSync(t, { recursive: true, force: true });
  }
}

function friendlyError(raw: string) {
  if (/timed out/.test(raw)) return 'Converting this file took too long. Try a smaller file, or save it as PDF and upload the PDF.';
  if (/not installed/.test(raw)) return raw;
  if (/not a valid/.test(raw)) return raw;
  return 'This file could not be converted. It may be damaged or password-protected. Open it, save a fresh copy and try again, or upload it as PDF.';
}

export function removeEmbeddedMedia(db: DB, documentId: number) {
  const old = db.prepare("SELECT stored_name, poster_name FROM document_media WHERE document_id = ? AND source = 'embedded'").all(documentId) as {
    stored_name: string | null;
    poster_name: string | null;
  }[];
  for (const o of old) for (const f of [o.stored_name, o.poster_name]) if (f) fs.rmSync(path.join(config.uploadDir, f), { force: true });
  db.prepare("DELETE FROM document_media WHERE document_id = ? AND source = 'embedded'").run(documentId);
}

/* ───────────── Background queue ───────────── */
let queue: Promise<void> = Promise.resolve();
const pending = new Set<number>();

export function enqueueConversion(db: DB, documentId: number) {
  if (pending.has(documentId)) return;
  pending.add(documentId);
  queue = queue
    .then(() => processOfficeDocument(db, documentId))
    .catch((e) => console.error('conversion failed', e))
    .finally(() => pending.delete(documentId));
}

/** Waits for queued conversions to finish (used by tests and graceful shutdown). */
export function conversionsIdle() {
  return queue;
}

/** Restarts conversions that were interrupted by a server restart. */
export function resumeConversions(db: DB) {
  const rows = db.prepare("SELECT id FROM documents WHERE status = 'processing'").all() as { id: number }[];
  for (const r of rows) enqueueConversion(db, r.id);
}
