/**
 * Report exports: one report model written out as CSV (one table), Excel (one sheet per table)
 * or PDF (every section, with a chart). No outside services; everything is generated here.
 */
import fs from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { zipSync, strToU8 } from 'fflate';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { fontPath } from '../cards/pdf.js';

export type ColType = 'text' | 'int' | 'num' | 'pct' | 'date' | 'datetime';
export interface Column {
  key: string;
  label: string;
  type?: ColType;
  /** Relative width (characters, roughly). */
  width?: number;
}
/** Only the keys named by columns are read; other fields are ignored. */
export type Row = Record<string, unknown>;
type CellValue = string | number | null | undefined;
export interface Table {
  /** Sheet name and section heading. */
  name: string;
  columns: Column[];
  rows: Row[];
  note?: string;
}
export interface ChartPoint {
  label: string;
  value: number | null;
}
export interface Report {
  title: string;
  subtitle: string;
  summary: { label: string; value: string }[];
  tables: Table[];
  /** A single series over time: percentages (0–1) or counts. */
  chart?: { title: string; unit: 'pct' | 'count'; points: ChartPoint[] };
  notes?: string[];
  /** IANA time zone for dates. */
  timeZone: string;
}

export type Format = 'csv' | 'xlsx' | 'pdf';

export const MIME: Record<Format, string> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

/** Validated time zone (falls back to UTC). */
export function safeTimeZone(tz: unknown) {
  if (typeof tz !== 'string' || tz.length > 64) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

/** SQLite stores UTC as "YYYY-MM-DD HH:MM:SS". */
export function toDate(v: unknown): Date | null {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : v.replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? null : d;
}

function localParts(d: Date, tz: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return { y: +parts.year, m: +parts.month, d: +parts.day, h: +parts.hour, min: +parts.minute };
}

export function fmtDate(v: unknown, tz: string, withTime = false) {
  const d = toDate(v);
  if (!d) return '';
  const p = localParts(d, tz);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.y}-${pad(p.m)}-${pad(p.d)}${withTime ? ` ${pad(p.h)}:${pad(p.min)}` : ''}`;
}

/** Text shown for a cell in CSV and PDF. */
function display(c: Column, raw: unknown, tz: string): string {
  const v = raw as CellValue;
  if (v === null || v === undefined || v === '') return '';
  switch (c.type) {
    case 'pct':
      return typeof v === 'number' ? `${Math.round(v * 100)}%` : String(v);
    case 'num':
      return typeof v === 'number' ? String(Math.round(v * 10) / 10) : String(v);
    case 'date':
      return fmtDate(v, tz);
    case 'datetime':
      return fmtDate(v, tz, true);
    default:
      return String(v);
  }
}

/* ───────────── CSV ───────────── */

export function toCsv(t: Table, tz: string) {
  const cell = (s: string) => {
    // Keep spreadsheets from running text as a formula.
    const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = t.columns.map((c) => cell(c.type === 'pct' ? `${c.label} (%)` : c.label));
  const body = t.rows.map((r) =>
    t.columns
      .map((c) => {
        const v = r[c.key];
        if (c.type === 'pct' && typeof v === 'number') return String(Math.round(v * 1000) / 10);
        return cell(display(c, v, tz));
      })
      .join(','),
  );
  return Buffer.from('﻿' + [head.join(','), ...body].join('\r\n'), 'utf8');
}

/* ───────────── Excel (.xlsx, Office Open XML) ───────────── */

const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function colName(i: number) {
  let s = '';
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

/** Excel serial date in the report's time zone. */
function excelDate(v: unknown, tz: string) {
  const d = toDate(v);
  if (!d) return null;
  const p = localParts(d, tz);
  return (Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - Date.UTC(1899, 11, 30)) / 86400000;
}

function sheetName(name: string, used: Set<string>) {
  let n = name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Sheet';
  for (let i = 2; used.has(n.toLowerCase()); i++) n = `${n.slice(0, 28)} ${i}`;
  used.add(n.toLowerCase());
  return n;
}

// Styles: 0 normal, 1 bold header, 2 percent, 3 date, 4 date+time, 5 one decimal, 6 wrapped text, 7 title
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd hh:mm"/><numFmt numFmtId="166" formatCode="0.0"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8ECFF"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF9AA5C8"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function sheetXml(rows: string[][], cols: number[], opts: { freezeRow?: number; filterRef?: string }) {
  const colsXml = `<cols>${cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(8, w))}" customWidth="1"/>`).join('')}</cols>`;
  const pane = opts.freezeRow
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${opts.freezeRow}" topLeftCell="A${opts.freezeRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}${colsXml}<sheetData>${rows.map((cells, r) => `<row r="${r + 1}">${cells.join('')}</row>`).join('')}</sheetData>${
    opts.filterRef ? `<autoFilter ref="${opts.filterRef}"/>` : ''
  }</worksheet>`;
}

const strCell = (ref: string, s: string, style = 0) => `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t xml:space="preserve">${esc(s)}</t></is></c>`;
const numCell = (ref: string, n: number, style = 0) => `<c r="${ref}"${style ? ` s="${style}"` : ''}><v>${n}</v></c>`;

export function toXlsx(rep: Report) {
  const used = new Set<string>();
  const sheets: { name: string; xml: string }[] = [];

  // Summary sheet: title, subtitle, key figures and notes.
  const sum: string[][] = [];
  const add = (cells: (row: number) => string[]) => sum.push(cells(sum.length + 1));
  add((r) => [strCell(`A${r}`, rep.title, 7)]);
  add((r) => [strCell(`A${r}`, rep.subtitle)]);
  add(() => []);
  for (const s of rep.summary) add((r) => [strCell(`A${r}`, s.label, 1), strCell(`B${r}`, s.value)]);
  if (rep.notes?.length) add(() => []);
  for (const n of rep.notes ?? []) add((r) => [strCell(`A${r}`, n, 6)]);
  sheets.push({ name: sheetName('Summary', used), xml: sheetXml(sum, [34, 60], {}) });

  for (const t of rep.tables) {
    const rows: string[][] = [t.columns.map((c, i) => strCell(`${colName(i)}1`, c.label, 1))];
    t.rows.forEach((row, ri) => {
      rows.push(
        t.columns
          .map((c, ci) => {
            const ref = `${colName(ci)}${ri + 2}`;
            const v = row[c.key];
            if (v === null || v === undefined || v === '') return '';
            if (c.type === 'pct' && typeof v === 'number') return numCell(ref, Math.round(v * 10000) / 10000, 2);
            if ((c.type === 'int' || c.type === 'num') && typeof v === 'number') return numCell(ref, v, c.type === 'num' ? 5 : 0);
            if (c.type === 'date' || c.type === 'datetime') {
              const serial = excelDate(v, rep.timeZone);
              return serial === null ? strCell(ref, String(v)) : numCell(ref, Math.round(serial * 1e6) / 1e6, c.type === 'date' ? 3 : 4);
            }
            return strCell(ref, String(v));
          })
          .filter(Boolean),
      );
    });
    const widths = t.columns.map((c) =>
      Math.max(c.label.length + 2, c.width ?? 10, ...t.rows.slice(0, 200).map((row) => Math.min(50, display(c, row[c.key], rep.timeZone).length + 2))),
    );
    sheets.push({
      name: sheetName(t.name, used),
      xml: sheetXml(rows, widths, { freezeRow: 1, filterRef: `A1:${colName(t.columns.length - 1)}${Math.max(1, t.rows.length + 1)}` }),
    });
  }

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${sheets
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}</Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    ),
    'docProps/core.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(rep.title)}</dc:title><dc:creator>Conek</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`,
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
        .map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/styles.xml': strToU8(STYLES),
  };
  sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(s.xml)));
  return Buffer.from(zipSync(files, { level: 6 }));
}

/* ───────────── PDF ───────────── */

const INK = rgb(0.07, 0.09, 0.16);
const MUTED = rgb(0.4, 0.44, 0.52);
const LINE = rgb(0.85, 0.87, 0.92);
const HEAD_BG = rgb(0.91, 0.93, 1);
const ZEBRA = rgb(0.97, 0.975, 0.99);
const BRAND = rgb(0.376, 0.031, 0.843); // Conek purple #6008d7

function fit(font: PDFFont, text: string, size: number, max: number) {
  if (font.widthOfTextAtSize(text, size) <= max) return text;
  let lo = 0,
    hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (font.widthOfTextAtSize(text.slice(0, mid) + '…', size) <= max) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo) + '…';
}

function wrap(font: PDFFont, text: string, size: number, max: number) {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/)) {
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) > max && line) {
        out.push(line);
        line = w;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

export async function toPdf(rep: Report) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fs.readFileSync(fontPath('DejaVuSans.ttf')), { subset: true });
  const bold = await doc.embedFont(fs.readFileSync(fontPath('DejaVuSans-Bold.ttf')), { subset: true });
  doc.setTitle(rep.title);
  doc.setCreator('Conek');
  doc.setProducer('Conek');
  const W = 841.89,
    H = 595.28,
    M = 36;
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const newPage = () => {
    page = doc.addPage([W, H]);
    y = H - M;
  };
  const need = (h: number) => {
    if (y - h < M + 20) newPage();
  };

  // Title block
  page.drawText(fit(bold, rep.title, 18, W - 2 * M), { x: M, y: y - 18, size: 18, font: bold, color: INK });
  y -= 26;
  page.drawText(fit(font, rep.subtitle, 10, W - 2 * M), { x: M, y: y - 10, size: 10, font, color: MUTED });
  y -= 24;

  // Key figures as boxes
  if (rep.summary.length) {
    const per = Math.min(6, rep.summary.length);
    const bw = (W - 2 * M - (per - 1) * 10) / per;
    rep.summary.forEach((s, i) => {
      if (i && i % per === 0) y -= 58;
      const x = M + (i % per) * (bw + 10);
      page.drawRectangle({ x, y: y - 50, width: bw, height: 50, borderColor: LINE, borderWidth: 1, color: rgb(1, 1, 1) });
      page.drawText(fit(font, s.label, 8.5, bw - 16), { x: x + 8, y: y - 16, size: 8.5, font, color: MUTED });
      page.drawText(fit(bold, s.value, 15, bw - 16), { x: x + 8, y: y - 38, size: 15, font: bold, color: INK });
    });
    y -= 66;
  }

  // Chart: one series of percentages as columns, with a value on each (few points) or every few.
  const pts = rep.chart?.points ?? [];
  if (rep.chart && pts.some((p) => p.value !== null)) {
    const ch = 150;
    need(ch + 40);
    page.drawText(rep.chart.title, { x: M, y: y - 11, size: 11, font: bold, color: INK });
    y -= 20;
    const left = M + 30,
      right = W - M,
      top = y - 6,
      bottom = y - ch;
    const pct = rep.chart.unit === 'pct';
    const max = pct ? 1 : Math.max(1, ...pts.map((p) => p.value ?? 0));
    for (const g of [0, 0.5, 1]) {
      const gy = bottom + (top - bottom) * g;
      page.drawLine({ start: { x: left, y: gy }, end: { x: right, y: gy }, thickness: 0.5, color: LINE });
      page.drawText(pct ? `${g * 100}%` : String(Math.round(max * g * 10) / 10), { x: M, y: gy - 3, size: 7.5, font, color: MUTED });
    }
    const slot = (right - left) / pts.length;
    const bw = Math.max(2, Math.min(28, slot * 0.6));
    const labelEvery = Math.ceil(pts.length / 14);
    pts.forEach((p, i) => {
      const cx = left + slot * (i + 0.5);
      if (p.value !== null) {
        const h = Math.max(1, (top - bottom) * Math.max(0, Math.min(1, p.value / max)));
        page.drawRectangle({ x: cx - bw / 2, y: bottom, width: bw, height: h, color: BRAND });
        if (pts.length <= 20) {
          const t = pct ? `${Math.round(p.value * 100)}` : String(p.value);
          page.drawText(t, { x: cx - font.widthOfTextAtSize(t, 7) / 2, y: bottom + h + 2, size: 7, font, color: INK });
        }
      }
      if (i % labelEvery === 0) {
        const t = fit(font, p.label, 7, slot * labelEvery - 2);
        page.drawText(t, { x: cx - font.widthOfTextAtSize(t, 7) / 2, y: bottom - 10, size: 7, font, color: MUTED });
      }
    });
    y = bottom - 26;
  }

  // Tables, with the header repeated on each new page.
  const SIZE = 8.5;
  const ROW = 15;
  for (const t of rep.tables) {
    need(60);
    page.drawText(t.name, { x: M, y: y - 12, size: 12, font: bold, color: INK });
    y -= 20;
    if (t.note) {
      for (const line of wrap(font, t.note, 8.5, W - 2 * M)) {
        page.drawText(line, { x: M, y: y - 9, size: 8.5, font, color: MUTED });
        y -= 12;
      }
      y -= 4;
    }
    const weights = t.columns.map((c) => c.width ?? (c.type === 'text' || !c.type ? 18 : 9));
    const total = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => ((W - 2 * M) * w) / total);
    const numericCol = (c: Column) => c.type === 'int' || c.type === 'num' || c.type === 'pct';
    // Headings wrap onto two lines rather than being cut short.
    const headLines = t.columns.map((c, i) => {
      const lines = wrap(bold, c.label, SIZE, widths[i] - 8);
      return lines.length > 2 ? [lines[0], fit(bold, lines.slice(1).join(' '), SIZE, widths[i] - 8)] : lines;
    });
    const HEAD = headLines.some((l) => l.length > 1) ? ROW + 10 : ROW;
    const header = () => {
      page.drawRectangle({ x: M, y: y - HEAD, width: W - 2 * M, height: HEAD, color: HEAD_BG });
      let x = M;
      t.columns.forEach((c, i) => {
        headLines[i].forEach((line, li) => {
          const lx = numericCol(c) ? x + widths[i] - 4 - bold.widthOfTextAtSize(line, SIZE) : x + 4;
          page.drawText(line, { x: lx, y: y - 11 - li * 10, size: SIZE, font: bold, color: INK });
        });
        x += widths[i];
      });
      y -= HEAD;
    };
    header();
    if (!t.rows.length) {
      page.drawText('Nothing to show for this period.', { x: M + 4, y: y - ROW + 4, size: SIZE, font, color: MUTED });
      y -= ROW;
    }
    t.rows.forEach((r, ri) => {
      if (y - ROW < M + 20) {
        newPage();
        header();
      }
      if (ri % 2) page.drawRectangle({ x: M, y: y - ROW, width: W - 2 * M, height: ROW, color: ZEBRA });
      let x = M;
      t.columns.forEach((c, i) => {
        const txt = fit(font, display(c, r[c.key], rep.timeZone), SIZE, widths[i] - 8);
        const numeric = numericCol(c);
        page.drawText(txt, { x: numeric ? x + widths[i] - 4 - font.widthOfTextAtSize(txt, SIZE) : x + 4, y: y - ROW + 4.5, size: SIZE, font, color: INK });
        x += widths[i];
      });
      y -= ROW;
    });
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE });
    y -= 18;
  }

  for (const n of rep.notes ?? []) {
    const lines = wrap(font, n, 8, W - 2 * M);
    need(lines.length * 11 + 4);
    for (const line of lines) {
      page.drawText(line, { x: M, y: y - 8, size: 8, font, color: MUTED });
      y -= 11;
    }
    y -= 4;
  }

  // Footer with page numbers.
  const pages = doc.getPages();
  const stamp = `Conek · ${fmtDate(new Date().toISOString(), rep.timeZone, true)}`;
  pages.forEach((p, i) => {
    p.drawText(stamp, { x: M, y: 18, size: 7.5, font, color: MUTED });
    const n = `Page ${i + 1} of ${pages.length}`;
    p.drawText(n, { x: W - M - font.widthOfTextAtSize(n, 7.5), y: 18, size: 7.5, font, color: MUTED });
  });
  return Buffer.from(await doc.save());
}

/** File name safe for every operating system. */
export function fileName(title: string, ext: Format) {
  const base = title.replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'report';
  return `${base}.${ext}`;
}

export async function sendReport(res: import('express').Response, rep: Report, format: Format, csvTable?: string) {
  let body: Buffer;
  let name: string;
  if (format === 'csv') {
    const t = rep.tables.find((x) => x.name === csvTable) ?? rep.tables[0];
    body = toCsv(t, rep.timeZone);
    name = fileName(`${rep.title} - ${t.name}`, 'csv');
  } else {
    body = format === 'xlsx' ? toXlsx(rep) : await toPdf(rep);
    name = fileName(rep.title, format);
  }
  res.setHeader('Content-Type', MIME[format]);
  res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(body);
}
