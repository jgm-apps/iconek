import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { unzipSync } from 'fflate';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { config } from '../config.js';
import { logActivity, type DB, type UserRow } from '../db.js';
import { HttpError, parse } from '../http.js';
import { enqueueConversion, removeEmbeddedMedia, youtubeId, type CompatibilityReport, type OfficeFormat } from '../convert/process.js';
import { findFfmpeg, findSoffice, transcode } from '../convert/tools.js';

export interface DocumentRow {
  id: number;
  owner_id: number;
  title: string;
  original_name: string;
  /** How the document is rendered: 'pdf' (PDF files and converted Office files) or 'image'. */
  kind: 'pdf' | 'image';
  mime: string;
  stored_name: string;
  size_bytes: number;
  page_count: number;
  created_at: string;
  source_format: string;
  render_name: string | null;
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  report: string | null;
  notes: string | null;
}

export interface MediaRow {
  id: number;
  document_id: number;
  page: number;
  source: 'embedded' | 'teacher';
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

type Sniffed =
  | { kind: 'pdf' | 'image'; mime: string; format: string }
  | { kind: 'office'; format: OfficeFormat; mime: string };

/** Detects the real file type from its contents instead of trusting the extension. */
export function sniffType(head: Buffer, filePath?: string, originalName = ''): Sniffed | null {
  const s = (a: number, b: number) => head.subarray(a, b).toString('latin1');
  if (s(0, 5) === '%PDF-') return { kind: 'pdf', mime: 'application/pdf', format: 'pdf' };
  if (head[0] === 0x89 && s(1, 4) === 'PNG') return { kind: 'image', mime: 'image/png', format: 'png' };
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: 'image', mime: 'image/jpeg', format: 'jpg' };
  if (s(0, 4) === 'GIF8') return { kind: 'image', mime: 'image/gif', format: 'gif' };
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP') return { kind: 'image', mime: 'image/webp', format: 'webp' };
  if (s(0, 4) === 'PK\x03\x04' && filePath) {
    // Office Open XML: look inside the zip for the main part.
    const names = new Set<string>();
    try {
      unzipSync(new Uint8Array(fs.readFileSync(filePath)), {
        filter: (f) => {
          names.add(f.name);
          return false;
        },
      });
    } catch {
      return null;
    }
    if (names.has('ppt/presentation.xml'))
      return { kind: 'office', format: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
    if (names.has('word/document.xml'))
      return { kind: 'office', format: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
    return null;
  }
  if (head.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) {
    // Legacy binary Office file; the container is the same for all, so use the extension.
    if (/\.(ppt|pps|pot)$/i.test(originalName)) return { kind: 'office', format: 'ppt', mime: 'application/vnd.ms-powerpoint' };
    if (/\.(doc|dot)$/i.test(originalName)) return { kind: 'office', format: 'doc', mime: 'application/msword' };
  }
  return null;
}

type MediaSniff = { kind: 'video' | 'audio'; mime: string; ext: string; web: boolean };

export function sniffMedia(head: Buffer): MediaSniff | null {
  const s = (a: number, b: number) => head.subarray(a, b).toString('latin1');
  if (s(4, 8) === 'ftyp') {
    const brand = s(8, 12);
    if (brand === 'qt  ') return { kind: 'video', mime: 'video/quicktime', ext: 'mov', web: false };
    if (brand.startsWith('M4A')) return { kind: 'audio', mime: 'audio/mp4', ext: 'm4a', web: true };
    return { kind: 'video', mime: 'video/mp4', ext: 'mp4', web: true };
  }
  if (head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return { kind: 'video', mime: 'video/webm', ext: 'webm', web: true };
  if (s(0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return { kind: 'audio', mime: 'audio/mpeg', ext: 'mp3', web: true };
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return { kind: 'audio', mime: 'audio/wav', ext: 'wav', web: true };
  if (s(0, 4) === 'OggS') return { kind: 'audio', mime: 'audio/ogg', ext: 'ogg', web: true };
  if (s(0, 4) === 'RIFF' && s(8, 11) === 'AVI') return { kind: 'video', mime: 'video/x-msvideo', ext: 'avi', web: false };
  if (head.subarray(0, 4).equals(Buffer.from([0x30, 0x26, 0xb2, 0x75]))) return { kind: 'video', mime: 'video/x-ms-asf', ext: 'wmv', web: false };
  return null;
}

function readHead(file: string) {
  const head = Buffer.alloc(16);
  const fd = fs.openSync(file, 'r');
  fs.readSync(fd, head, 0, 16, 0);
  fs.closeSync(fd);
  return head;
}

export function mediaJson(m: MediaRow) {
  return {
    id: m.id,
    page: m.page,
    source: m.source,
    kind: m.kind,
    title: m.title,
    src: m.kind === 'youtube' ? null : `/api/media/${m.id}/file`,
    youtubeId: m.kind === 'youtube' ? m.url : null,
    poster: m.poster_name ? `/api/media/${m.id}/poster` : null,
    rect: m.x === null ? null : { x: m.x, y: m.y!, w: m.w!, h: m.h! },
  };
}
export type MediaInfo = ReturnType<typeof mediaJson>;

export function documentJson(d: DocumentRow) {
  let warnings = 0;
  let problems = 0;
  if (d.report) {
    const r = JSON.parse(d.report) as CompatibilityReport;
    warnings = r.items.filter((i) => i.level === 'warn').length;
    problems = r.items.filter((i) => i.level === 'error').length;
  }
  return {
    id: d.id,
    title: d.title,
    originalName: d.original_name,
    kind: d.kind,
    sourceFormat: d.source_format,
    mime: d.kind === 'pdf' ? 'application/pdf' : d.mime,
    sizeBytes: d.size_bytes,
    pageCount: d.page_count,
    createdAt: d.created_at,
    status: d.status,
    error: d.error,
    hasReport: !!d.report,
    warnings,
    problems,
    fileUrl: `/api/documents/${d.id}/file`,
  };
}

export function documentMedia(db: DB, documentId: number) {
  return (db.prepare('SELECT * FROM document_media WHERE document_id = ? ORDER BY page, id').all(documentId) as MediaRow[]).map(mediaJson);
}

export function documentNotes(d: DocumentRow): string[] {
  return d.notes ? (JSON.parse(d.notes) as string[]) : [];
}

export function canViewDocument(db: DB, user: UserRow, doc: DocumentRow) {
  if (user.role === 'admin' || doc.owner_id === user.id) return true;
  if (user.role === 'student') {
    // Students can open a document only while it is being presented in an active session of one of their classes.
    // They can also open the pages of an activity set for one of their classes.
    return !!db
      .prepare(
        `SELECT 1 FROM sessions s JOIN class_students cs ON cs.class_id = s.class_id
         WHERE s.document_id = ? AND s.status = 'active' AND cs.student_id = ?
         UNION ALL
         SELECT 1 FROM assignments a JOIN class_students cs ON cs.class_id = a.class_id JOIN classes c ON c.id = a.class_id
         WHERE a.document_id = ? AND cs.student_id = ? AND c.archived = 0 LIMIT 1`,
      )
      .get(doc.id, user.id, doc.id, user.id);
  }
  return false;
}

const OFFICE_EXT = /\.(pptx?|pps|pot|docx?|dot)$/i;

export function documentRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth());

  const upload = multer({
    dest: path.join(config.uploadDir, 'tmp'),
    limits: { fileSize: config.maxUploadBytes, files: 1 },
  });

  const ownDoc = (req: AuthedRequest) => {
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id)) as DocumentRow | undefined;
    if (!doc || (doc.owner_id !== req.user!.id && req.user!.role !== 'admin')) throw new HttpError(404, 'Document not found.');
    return doc;
  };

  r.get('/capabilities', (_req, res) => {
    res.json({ office: !!findSoffice(), mediaConversion: !!findFfmpeg(), maxUploadBytes: config.maxUploadBytes });
  });

  r.get('/', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const rows = db.prepare('SELECT * FROM documents WHERE owner_id = ? ORDER BY created_at DESC, id DESC').all(req.user!.id) as DocumentRow[];
    const mediaCounts = new Map(
      (
        db
          .prepare('SELECT document_id, COUNT(*) n FROM document_media WHERE document_id IN (SELECT id FROM documents WHERE owner_id = ?) GROUP BY document_id')
          .all(req.user!.id) as { document_id: number; n: number }[]
      ).map((r) => [r.document_id, r.n]),
    );
    const questionCounts = new Map(
      (
        db
          .prepare('SELECT document_id, COUNT(*) n FROM placements WHERE document_id IN (SELECT id FROM documents WHERE owner_id = ?) GROUP BY document_id')
          .all(req.user!.id) as { document_id: number; n: number }[]
      ).map((r) => [r.document_id, r.n]),
    );
    res.json({
      documents: rows.map((d) => ({ ...documentJson(d), mediaCount: mediaCounts.get(d.id) ?? 0, questionCount: questionCounts.get(d.id) ?? 0 })),
      maxUploadBytes: config.maxUploadBytes,
    });
  });

  r.post('/', requireAuth('teacher', 'admin'), upload.single('file'), async (req: AuthedRequest, res) => {
    const file = req.file;
    if (!file) throw new HttpError(400, 'Choose a file to upload.');
    try {
      const type = sniffType(readHead(file.path), file.path, file.originalname);
      if (!type) {
        if (OFFICE_EXT.test(file.originalname))
          throw new HttpError(415, 'This Office file could not be read. It may be damaged or password-protected. Open it, save a fresh copy, and try again.');
        throw new HttpError(415, 'This file type is not supported. Upload a PowerPoint, Word, PDF or image file.');
      }
      if (type.kind === 'office' && !findSoffice()) {
        throw new HttpError(
          415,
          'This server cannot convert PowerPoint or Word files because LibreOffice is not installed. Ask your administrator to install it. In the meantime, save the file as PDF and upload the PDF.',
        );
      }

      let pageCount = 1;
      if (type.kind === 'pdf') {
        try {
          const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
          const task = getDocument({ data: new Uint8Array(fs.readFileSync(file.path)), disableFontFace: true });
          pageCount = (await task.promise).numPages;
          await task.destroy();
        } catch {
          throw new HttpError(422, 'This PDF could not be opened. It may be damaged or password-protected.');
        }
        if (pageCount < 1) throw new HttpError(422, 'This PDF has no pages.');
      }

      const storedName = `${crypto.randomUUID()}.${type.format}`;
      fs.renameSync(file.path, path.join(config.uploadDir, storedName));
      const title =
        (typeof req.body?.title === 'string' && req.body.title.trim().slice(0, 160)) ||
        file.originalname.replace(/\.[^.]+$/, '').slice(0, 160) ||
        'Untitled';
      const isOffice = type.kind === 'office';
      const info = db
        .prepare(
          `INSERT INTO documents (owner_id, title, original_name, kind, mime, stored_name, size_bytes, page_count, source_format, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          req.user!.id,
          title,
          file.originalname.slice(0, 255),
          isOffice ? 'pdf' : type.kind,
          type.mime,
          storedName,
          file.size,
          pageCount,
          type.format,
          isOffice ? 'processing' : 'ready',
        );
      const id = Number(info.lastInsertRowid);
      logActivity(db, req.user!.id, 'document_upload', `${title} (.${type.format})`);
      if (isOffice) enqueueConversion(db, id);
      const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as DocumentRow;
      res.status(201).json({ document: { ...documentJson(doc), mediaCount: 0 } });
    } finally {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    }
  });

  r.get('/:id', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    res.json({
      document: documentJson(doc),
      report: doc.report ? JSON.parse(doc.report) : null,
      notes: documentNotes(doc),
      media: documentMedia(db, doc.id),
    });
  });

  r.post('/:id/retry', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    if (!OFFICE_SOURCE.has(doc.source_format)) throw new HttpError(400, 'Only PowerPoint and Word files are converted.');
    if (doc.status === 'processing') return res.json({ document: documentJson(doc) });
    db.prepare("UPDATE documents SET status = 'processing', error = NULL WHERE id = ?").run(doc.id);
    enqueueConversion(db, doc.id);
    res.json({ document: documentJson({ ...doc, status: 'processing', error: null }) });
  });

  r.patch('/:id', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    const { title } = parse(z.object({ title: z.string().trim().min(1).max(160) }), req.body);
    db.prepare('UPDATE documents SET title = ? WHERE id = ?').run(title, doc.id);
    res.json({ document: documentJson({ ...doc, title }) });
  });

  r.delete('/:id', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    const inUse = db.prepare("SELECT 1 FROM sessions WHERE document_id = ? AND status = 'active'").get(doc.id);
    if (inUse) throw new HttpError(409, 'This document is being presented in a live session. End the session first.');
    const media = db.prepare('SELECT stored_name, poster_name FROM document_media WHERE document_id = ?').all(doc.id) as MediaRow[];
    db.prepare('DELETE FROM document_media WHERE document_id = ?').run(doc.id);
    db.prepare('DELETE FROM documents WHERE id = ?').run(doc.id);
    for (const f of [doc.stored_name, doc.render_name, ...media.flatMap((m) => [m.stored_name, m.poster_name])])
      if (f) fs.rmSync(path.join(config.uploadDir, f), { force: true });
    logActivity(db, req.user!.id, 'document_delete', doc.title);
    res.json({ ok: true });
  });

  /** The file to display: the PDF rendering for Office files, otherwise the upload itself. */
  r.get('/:id/file', (req: AuthedRequest, res) => {
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id)) as DocumentRow | undefined;
    if (!doc || !canViewDocument(db, req.user!, doc)) throw new HttpError(404, 'Document not found.');
    if (doc.status !== 'ready') throw new HttpError(409, 'This document is still being prepared.');
    const office = OFFICE_SOURCE.has(doc.source_format);
    res.setHeader('Content-Type', office ? 'application/pdf' : doc.mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path.join(config.uploadDir, office ? doc.render_name! : doc.stored_name));
  });

  /** Download the original upload, unchanged. */
  r.get('/:id/original', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    res.download(path.join(config.uploadDir, doc.stored_name), doc.original_name);
  });

  /* ───────── Video and audio attached to pages ───────── */

  r.get('/:id/media', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    res.json({ media: documentMedia(db, doc.id) });
  });

  r.post('/:id/media', requireAuth('teacher', 'admin'), upload.single('file'), async (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    const file = req.file;
    try {
      const body = parse(
        z.object({
          page: z.coerce.number().int().min(1, 'Choose a page.'),
          title: z.string().trim().max(160).optional(),
          url: z.string().trim().max(500).optional(),
        }),
        req.body ?? {},
      );
      if (doc.status !== 'ready') throw new HttpError(409, 'Wait until the document is ready before adding media.');
      if (body.page > doc.page_count) throw new HttpError(400, `This document has ${doc.page_count} page${doc.page_count === 1 ? '' : 's'}.`);
      let row: Omit<MediaRow, 'id' | 'document_id' | 'source'>;
      if (file) {
        const sniff = sniffMedia(readHead(file.path));
        if (!sniff) throw new HttpError(415, 'This file type is not supported. Upload an MP4 or WebM video, or an MP3, M4A, WAV or OGG audio file.');
        let src = file.path;
        let mime = sniff.mime;
        let ext = sniff.ext;
        if (!sniff.web) {
          const out = await transcode(file.path, sniff.kind);
          if (!out) throw new HttpError(415, `Browsers cannot play .${sniff.ext} files and this server cannot convert them. Save the clip as MP4 (video) or MP3 (audio) and try again.`);
          src = out.path;
          mime = out.mime;
          ext = sniff.kind === 'video' ? 'mp4' : 'mp3';
        }
        const stored = `${crypto.randomUUID()}.${ext}`;
        fs.copyFileSync(src, path.join(config.uploadDir, stored));
        if (src !== file.path) fs.rmSync(src, { force: true });
        row = {
          page: body.page,
          kind: sniff.kind,
          title: body.title || file.originalname.replace(/\.[^.]+$/, '').slice(0, 160),
          stored_name: stored,
          poster_name: null,
          mime,
          url: null,
          x: null,
          y: null,
          w: null,
          h: null,
        };
      } else if (body.url) {
        const id = youtubeId(body.url);
        if (!id) throw new HttpError(400, 'Paste a YouTube link, for example https://www.youtube.com/watch?v=…');
        row = { page: body.page, kind: 'youtube', title: body.title || 'YouTube video', stored_name: null, poster_name: null, mime: null, url: id, x: null, y: null, w: null, h: null };
      } else throw new HttpError(400, 'Choose a video or audio file, or paste a YouTube link.');

      const info = db
        .prepare(
          `INSERT INTO document_media (document_id, page, source, kind, title, stored_name, poster_name, mime, url, x, y, w, h)
           VALUES (?, ?, 'teacher', ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL)`,
        )
        .run(doc.id, row.page, row.kind, row.title, row.stored_name, row.poster_name, row.mime, row.url);
      logActivity(db, req.user!.id, 'media_add', `${row.title} → ${doc.title} p.${row.page}`);
      const m = db.prepare('SELECT * FROM document_media WHERE id = ?').get(info.lastInsertRowid) as MediaRow;
      res.status(201).json({ media: mediaJson(m) });
    } finally {
      if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path);
    }
  });

  r.delete('/:id/media/:mediaId', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    const m = db.prepare('SELECT * FROM document_media WHERE id = ? AND document_id = ?').get(Number(req.params.mediaId), doc.id) as MediaRow | undefined;
    if (!m) throw new HttpError(404, 'Media not found.');
    const inUse = db.prepare("SELECT 1 FROM sessions WHERE document_id = ? AND status = 'active'").get(doc.id);
    if (inUse) throw new HttpError(409, 'This document is being presented in a live session. End the session first.');
    db.prepare('DELETE FROM document_media WHERE id = ?').run(m.id);
    for (const f of [m.stored_name, m.poster_name]) if (f) fs.rmSync(path.join(config.uploadDir, f), { force: true });
    res.json({ ok: true });
  });

  return r;
}

const OFFICE_SOURCE = new Set(['pptx', 'ppt', 'docx', 'doc']);

/** Serves media files (with HTTP range support so videos can seek). */
export function mediaRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth());
  const load = (req: AuthedRequest) => {
    const m = db.prepare('SELECT * FROM document_media WHERE id = ?').get(Number(req.params.id)) as MediaRow | undefined;
    const doc = m && (db.prepare('SELECT * FROM documents WHERE id = ?').get(m.document_id) as DocumentRow | undefined);
    if (!m || !doc || !canViewDocument(db, req.user!, doc)) throw new HttpError(404, 'Media not found.');
    return m;
  };
  r.get('/:id/file', (req: AuthedRequest, res) => {
    const m = load(req);
    if (!m.stored_name) throw new HttpError(404, 'Media not found.');
    res.setHeader('Content-Type', m.mime ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(path.join(config.uploadDir, m.stored_name), { acceptRanges: true });
  });
  r.get('/:id/poster', (req: AuthedRequest, res) => {
    const m = load(req);
    if (!m.poster_name) throw new HttpError(404, 'No poster image.');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(path.join(config.uploadDir, m.poster_name));
  });
  return r;
}

export { removeEmbeddedMedia };
