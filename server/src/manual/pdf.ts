/**
 * Downloadable PDF manuals, typeset from the same articles as the in-app Help & User Manual
 * (server/assets/manual/articles.json, built by `npm run manual`).
 * Cover, clickable contents, bookmarks, running headers and page numbers.
 */
import fs from 'node:fs';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFHexString, PDFName, rgb, type PDFFont, type PDFPage, type PDFRef } from 'pdf-lib';
import { fontPath } from '../cards/pdf.js';

export type ManualAudience = 'teacher' | 'student' | 'admin' | 'all';

interface Article {
  id: string;
  audience: 'teacher' | 'student' | 'admin';
  title: string;
  keywords: string;
  html: string;
}

export function loadArticles(): Article[] {
  const p = fontPath('DejaVuSans.ttf').replace(/fonts[\\/]DejaVuSans\.ttf$/, path.join('manual', 'articles.json'));
  return (JSON.parse(fs.readFileSync(p, 'utf8')) as { articles: Article[] }).articles;
}

/* ───────────── A small reader for the manual's HTML (p, h3, ul, ol, li, b, i, code, kbd) ───────────── */

interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  mono?: boolean;
  kbd?: boolean;
}
export interface Block {
  kind: 'p' | 'h3' | 'li';
  depth: number;
  marker?: string;
  runs: Run[];
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#x27': "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => ENT[e] ?? (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : m));

export function parseManualHtml(html: string): Block[] {
  const blocks: Block[] = [];
  const style = { bold: 0, italic: 0, mono: 0, kbd: 0 };
  const lists: { ordered: boolean; n: number }[] = [];
  let cur: Block | null = null;
  const open = (kind: Block['kind'], marker?: string) => {
    cur = { kind, depth: lists.length, marker, runs: [] };
    blocks.push(cur);
  };
  const kbdStack: boolean[] = [];
  for (const m of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
    if (m[4] !== undefined) {
      const text = decode(m[4]);
      if (!text.trim() && !cur) continue;
      if (!cur) open('p');
      cur!.runs.push({ text, bold: style.bold > 0, italic: style.italic > 0, mono: style.mono > 0, kbd: style.kbd > 0 });
      continue;
    }
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    switch (tag) {
      case 'p':
      case 'h3':
      case 'h2':
        if (closing) cur = null;
        else open(tag === 'p' ? 'p' : 'h3');
        break;
      case 'ul':
      case 'ol':
        if (closing) lists.pop();
        else lists.push({ ordered: tag === 'ol', n: 0 });
        cur = null;
        break;
      case 'li':
        if (closing) cur = null;
        else {
          const l = lists[lists.length - 1];
          l.n++;
          open('li', l.ordered ? `${l.n}.` : lists.length > 1 ? '◦' : '•');
          cur!.depth = lists.length - 1;
        }
        break;
      case 'b':
      case 'strong':
        style.bold += closing ? -1 : 1;
        break;
      case 'i':
      case 'em':
        style.italic += closing ? -1 : 1;
        break;
      case 'code':
        style.mono += closing ? -1 : 1;
        break;
      case 'span': {
        if (closing) {
          if (kbdStack.pop()) style.kbd--;
        } else {
          const isKbd = /class="[^"]*\bkbd\b/.test(m[3]);
          kbdStack.push(isKbd);
          if (isKbd) style.kbd++;
        }
        break;
      }
      case 'br':
        (cur as Block | null)?.runs.push({ text: '\n' });
        break;
    }
  }
  // Tidy whitespace and drop empty blocks.
  for (const b of blocks) {
    b.runs = b.runs.map((r) => ({ ...r, text: r.text.replace(/[ \t\r\n]+/g, ' ') }));
    if (b.runs.length) b.runs[0].text = b.runs[0].text.replace(/^ +/, '');
    if (b.runs.length) b.runs[b.runs.length - 1].text = b.runs[b.runs.length - 1].text.replace(/ +$/, '');
  }
  return blocks.filter((b) => b.runs.some((r) => r.text.trim()));
}

/* ───────────── Typesetting ───────────── */

const A4: [number, number] = [595.28, 841.89];
const M = 60;
const INK = rgb(0.07, 0.09, 0.16);
const MUTED = rgb(0.42, 0.46, 0.54);
const BRAND = rgb(0.376, 0.031, 0.843); // #6008d7
const LINE = rgb(0.86, 0.88, 0.93);

const TITLES: Record<ManualAudience, string> = {
  teacher: 'Teacher manual',
  student: 'Student manual',
  admin: 'Administrator manual',
  all: 'Complete user manual',
};
const INTROS: Record<ManualAudience, string> = {
  teacher:
    'How to prepare and teach interactive lessons: classes and students, presentations and media, questions, response cards, student activities, quizzes and reports.',
  student: 'How to join lessons, answer questions, work on activities, play quizzes and see your progress.',
  admin: 'How to set up the school: accounts, classes, settings, usage reports and the activity log.',
  all: 'Every guide for teachers, students and administrators.',
};

export async function manualPdf(audience: ManualAudience, schoolName: string, version: string) {
  const all = loadArticles();
  const order: Article['audience'][] = audience === 'all' ? ['teacher', 'student', 'admin'] : [audience];
  const articles = order.flatMap((a) => all.filter((x) => x.audience === a));

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const load = (n: string) => doc.embedFont(fs.readFileSync(fontPath(n)), { subset: true });
  const F = { regular: await load('DejaVuSans.ttf'), bold: await load('DejaVuSans-Bold.ttf'), italic: await load('DejaVuSans-Oblique.ttf'), mono: await load('DejaVuSansMono.ttf') };
  const title = `Conek: ${TITLES[audience]}`;
  doc.setTitle(title);
  doc.setAuthor(schoolName);
  doc.setSubject(INTROS[audience]);
  doc.setKeywords(['manual', 'help', audience]);
  doc.setCreator('Conek');
  doc.setProducer('Conek');
  doc.setLanguage('en');
  // Show the title (not the file name) in the viewer's window.
  doc.catalog.set(PDFName.of('ViewerPreferences'), doc.context.obj({ DisplayDocTitle: true }));

  const W = A4[0],
    H = A4[1];
  const width = W - 2 * M;

  /* Cover */
  const cover = doc.addPage(A4);
  // The Conek logo exactly as supplied, centred on a white cover, as on the brand sheet.
  const logo = await doc.embedPng(fs.readFileSync(fontPath('DejaVuSans.ttf').replace(/fonts[\\/]DejaVuSans\.ttf$/, 'conek-logo.png')));
  const lw = 230,
    lh = (logo.height / logo.width) * lw;
  cover.drawImage(logo, { x: (W - lw) / 2, y: H - 70 - lh, width: lw, height: lh });
  const PURPLE = rgb(0.145, 0.047, 0.345); // #250c58
  const centre = (t: string, size: number, y: number, font = F.regular, color = PURPLE) => cover.drawText(t, { x: (W - font.widthOfTextAtSize(t, size)) / 2, y, size, font, color });
  centre(TITLES[audience], 24, H - 110 - lh, F.bold);
  centre(schoolName, 13, H - 134 - lh, F.regular, rgb(0.376, 0.031, 0.843));
  cover.drawRectangle({ x: (W - 60) / 2, y: H - 156 - lh, width: 60, height: 4, color: rgb(0.996, 0.698, 0.008) }); // orange rule
  let cy = H - 196 - lh;
  for (const line of wrapPlain(F.regular, INTROS[audience], 13, width)) {
    cover.drawText(line, { x: M, y: cy, size: 13, font: F.regular, color: INK });
    cy -= 20;
  }
  cy -= 10;
  for (const line of wrapPlain(
    F.regular,
    'This manual is the same as Help & User Manual inside the app, where you can also search it and open the ? help next to each feature. The app contains no AI: every result is worked out by fixed, visible rules, and teachers make every decision.',
    10.5,
    width,
  )) {
    cover.drawText(line, { x: M, y: cy, size: 10.5, font: F.regular, color: MUTED });
    cy -= 16;
  }
  const month = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  cover.drawText(`Version ${version} · ${month}`, { x: M, y: M, size: 9, font: F.regular, color: MUTED });

  /* Contents: reserve pages now, fill them in once page numbers are known. */
  const tocLine = 19;
  const perTocPage = Math.floor((H - 2 * M - 60) / tocLine);
  const groups = order.length > 1 ? order.length : 0;
  const tocPages = Array.from({ length: Math.max(1, Math.ceil((articles.length + groups * 2) / perTocPage)) }, () => doc.addPage(A4));

  /* Articles */
  let page: PDFPage = doc.addPage(A4);
  let y = H - M;
  const starts: { article: Article; page: PDFPage; y: number }[] = [];
  const groupStarts: { audience: Article['audience']; page: PDFPage; y: number }[] = [];
  const newPage = () => {
    page = doc.addPage(A4);
    y = H - M;
  };
  const need = (h: number) => {
    if (y - h < M + 24) newPage();
  };

  let lastAudience: string | null = null;
  for (const a of articles) {
    if (order.length > 1 && a.audience !== lastAudience) {
      if (lastAudience) newPage();
      lastAudience = a.audience;
      groupStarts.push({ audience: a.audience, page, y });
      page.drawText(TITLES[a.audience], { x: M, y: y - 26, size: 26, font: F.bold, color: BRAND });
      y -= 52;
    }
    need(110);
    starts.push({ article: a, page, y });
    page.drawText(a.title, { x: M, y: y - 18, size: 17, font: F.bold, color: INK });
    y -= 26;
    page.drawLine({ start: { x: M, y }, end: { x: M + 60, y }, thickness: 2, color: BRAND });
    y -= 14;
    for (const b of parseManualHtml(a.html)) {
      const size = b.kind === 'h3' ? 12.5 : 10.5;
      const lead = size * 1.5;
      const indent = b.kind === 'li' ? 18 + b.depth * 18 : 0;
      const lines = layoutRuns(F, b.runs, size, width - indent, b.kind === 'h3');
      if (b.kind === 'h3') {
        need(lead * 2 + 20);
        y -= 6;
      } else need(lead);
      lines.forEach((line, li) => {
        need(lead);
        if (li === 0 && b.marker) page.drawText(b.marker, { x: M + indent - 14 - (b.marker.length > 2 ? 4 : 0), y: y - size, size, font: F.regular, color: BRAND });
        let x = M + indent;
        for (const w of line) {
          const f = pick(F, w, b.kind === 'h3');
          const s = w.mono || w.kbd ? size * 0.92 : size;
          const tw = f.widthOfTextAtSize(w.text, s);
          if (w.kbd && w.text.trim()) page.drawRectangle({ x: x - 2, y: y - size - 3, width: tw + 4, height: size + 5, color: rgb(0.94, 0.95, 0.97), borderColor: LINE, borderWidth: 0.7 });
          page.drawText(w.text, { x, y: y - size, size: s, font: f, color: w.mono ? rgb(0.55, 0.1, 0.35) : INK });
          x += tw;
        }
        y -= lead;
      });
      y -= b.kind === 'li' ? 2 : 6;
    }
    y -= 14;
  }

  /* Fill in the contents with page numbers and links. */
  const pages = doc.getPages();
  const pageNo = (p: PDFPage) => pages.indexOf(p) + 1;
  let ti = 0;
  let ty = H - M;
  tocPages[0].drawText('Contents', { x: M, y: ty - 22, size: 22, font: F.bold, color: INK });
  ty -= 48;
  const tocEntry = (text: string, target: { page: PDFPage; y: number }, bold: boolean, indent: number) => {
    if (ty < M + 30) {
      ti++;
      ty = H - M;
    }
    const tp = tocPages[ti];
    const font = bold ? F.bold : F.regular;
    const n = String(pageNo(target.page));
    const nx = W - M - F.regular.widthOfTextAtSize(n, 11);
    const label = fitText(font, text, 11, nx - M - indent - 30);
    tp.drawText(label, { x: M + indent, y: ty - 11, size: 11, font, color: INK });
    const lw = font.widthOfTextAtSize(label, 11);
    // Dot leader
    for (let dx = M + indent + lw + 8; dx < nx - 8; dx += 5) tp.drawText('.', { x: dx, y: ty - 11, size: 9, font: F.regular, color: LINE });
    tp.drawText(n, { x: nx, y: ty - 11, size: 11, font: F.regular, color: MUTED });
    addLink(doc, tp, [M, ty - 15, W - M, ty + 3], target.page.ref, target.y);
    ty -= tocLine;
  };
  for (const a of order) {
    const g = groupStarts.find((x) => x.audience === a);
    if (g) {
      ty -= 6;
      tocEntry(TITLES[a], g, true, 0);
    }
    for (const s of starts.filter((x) => x.article.audience === a)) tocEntry(s.article.title, s, false, g ? 14 : 0);
  }

  /* Bookmarks (the side panel in PDF viewers). */
  addOutline(
    doc,
    order.length > 1
      ? order.map((a) => ({
          title: TITLES[a],
          page: groupStarts.find((g) => g.audience === a)!.page.ref,
          y: H - M,
          children: starts.filter((s) => s.article.audience === a).map((s) => ({ title: s.article.title, page: s.page.ref, y: s.y })),
        }))
      : starts.map((s) => ({ title: s.article.title, page: s.page.ref, y: s.y })),
  );

  /* Running header and page numbers (not on the cover). */
  pages.forEach((p, i) => {
    if (i === 0) return;
    p.drawText(title, { x: M, y: H - 34, size: 8, font: F.regular, color: MUTED });
    p.drawLine({ start: { x: M, y: H - 40 }, end: { x: W - M, y: H - 40 }, thickness: 0.5, color: LINE });
    const n = `${i + 1} / ${pages.length}`;
    p.drawText(n, { x: W - M - F.regular.widthOfTextAtSize(n, 8), y: 30, size: 8, font: F.regular, color: MUTED });
    p.drawText(schoolName, { x: M, y: 30, size: 8, font: F.regular, color: MUTED });
  });

  return Buffer.from(await doc.save());
}

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont; mono: PDFFont };
const pick = (F: Fonts, r: Run, heading: boolean) => (r.mono || r.kbd ? F.mono : r.bold || heading ? F.bold : r.italic ? F.italic : F.regular);

/** Breaks styled runs into lines of words that fit the width. */
function layoutRuns(F: Fonts, runs: Run[], size: number, width: number, heading: boolean): Run[][] {
  const words: Run[] = [];
  for (const r of runs)
    for (const part of r.text.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) words.push({ ...r, text: ' ' });
      else words.push({ ...r, text: part });
    }
  const lines: Run[][] = [[]];
  let w = 0;
  for (const word of words) {
    const f = pick(F, word, heading);
    const ww = f.widthOfTextAtSize(word.text, word.mono || word.kbd ? size * 0.92 : size);
    if (word.text === ' ') {
      if (lines[lines.length - 1].length) {
        lines[lines.length - 1].push(word);
        w += ww;
      }
      continue;
    }
    if (w + ww > width && lines[lines.length - 1].length) {
      const last = lines[lines.length - 1];
      while (last.length && last[last.length - 1].text === ' ') last.pop();
      lines.push([]);
      w = 0;
    }
    lines[lines.length - 1].push(word);
    w += ww;
  }
  return lines.filter((l) => l.length);
}

function wrapPlain(font: PDFFont, text: string, size: number, max: number) {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(/\s+/)) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > max && line) {
      out.push(line);
      line = w;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

function fitText(font: PDFFont, text: string, size: number, max: number) {
  if (font.widthOfTextAtSize(text, size) <= max) return text;
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}…`, size) > max) t = t.slice(0, -1);
  return `${t}…`;
}

function addLink(doc: PDFDocument, page: PDFPage, rect: number[], target: PDFRef, y: number) {
  const annot = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: rect,
    Border: [0, 0, 0],
    Dest: [target, 'XYZ', null, y, null],
  });
  page.node.addAnnot(doc.context.register(annot));
}

interface OutlineItem {
  title: string;
  page: PDFRef;
  y: number;
  children?: OutlineItem[];
}

function addOutline(doc: PDFDocument, items: OutlineItem[]) {
  const ctx = doc.context;
  const rootRef = ctx.nextRef();
  const build = (list: OutlineItem[], parent: PDFRef): { first: PDFRef; last: PDFRef; count: number } => {
    const refs = list.map(() => ctx.nextRef());
    let count = list.length;
    list.forEach((it, i) => {
      const dict = ctx.obj({
        Title: PDFHexString.fromText(it.title),
        Parent: parent,
        Dest: [it.page, 'XYZ', null, it.y, null],
      });
      if (i > 0) dict.set(PDFName.of('Prev'), refs[i - 1]);
      if (i < list.length - 1) dict.set(PDFName.of('Next'), refs[i + 1]);
      if (it.children?.length) {
        const c = build(it.children, refs[i]);
        dict.set(PDFName.of('First'), c.first);
        dict.set(PDFName.of('Last'), c.last);
        dict.set(PDFName.of('Count'), ctx.obj(c.count));
        count += c.count;
      }
      ctx.assign(refs[i], dict);
    });
    return { first: refs[0], last: refs[refs.length - 1], count };
  };
  if (!items.length) return;
  const top = build(items, rootRef);
  ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: top.first, Last: top.last, Count: top.count }));
  doc.catalog.set(PDFName.of('Outlines'), rootRef);
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}
