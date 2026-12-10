import { useEffect, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type PdfDoc = Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;

const cache = new Map<string, Promise<PdfDoc>>();

export function loadPdf(url: string) {
  let p = cache.get(url);
  if (!p) {
    p = pdfjs.getDocument({ url, withCredentials: true }).promise;
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

export function usePdf(url: string | null) {
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    setDoc(null);
    setError(null);
    loadPdf(url)
      .then((d) => live && setDoc(d))
      .catch(() => live && setError('This document could not be loaded. Check your connection and refresh the page.'));
    return () => {
      live = false;
    };
  }, [url]);
  return { doc, error };
}

/** Renders one PDF page into a canvas at the given CSS size, at device resolution. */
export async function renderPdfPage(doc: PdfDoc, pageNumber: number, canvas: HTMLCanvasElement, cssWidth: number) {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  let dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  // Keep very large (zoomed or cropped) pages within browser canvas limits.
  const cssHeight = (cssWidth / base.width) * base.height;
  const maxPixels = 24e6;
  if (cssWidth * cssHeight * dpr * dpr > maxPixels) dpr = Math.sqrt(maxPixels / (cssWidth * cssHeight));
  dpr = Math.min(dpr, 8000 / cssWidth, 8000 / cssHeight);
  const viewport = page.getViewport({ scale: (cssWidth / base.width) * dpr });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d')!;
  const task = page.render({ canvas, canvasContext: ctx, viewport });
  return task;
}

export async function pageAspect(doc: PdfDoc, pageNumber: number) {
  const page = await doc.getPage(pageNumber);
  const v = page.getViewport({ scale: 1 });
  return v.width / v.height;
}

/* ───────── Content bounds (for Presentation mode) ───────── */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const FULL: Box = { x: 0, y: 0, w: 1, h: 1 };
const boxCache = new Map<string, Promise<Box>>();

/**
 * Finds the area of a page that has content, as fractions of the page, so margins can be hidden.
 * Rendered at low resolution; every device computes the same result from the same PDF.
 */
export function contentBox(doc: PdfDoc, key: string, pageNumber: number): Promise<Box> {
  const k = `${key}#${pageNumber}`;
  let p = boxCache.get(k);
  if (!p) {
    p = (async () => {
      const canvas = document.createElement('canvas');
      const page = await doc.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 360 / base.width });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let minX = width,
        minY = height,
        maxX = -1,
        maxY = -1;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          if (data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < 0) return FULL;
      const pad = 0.025;
      let x = Math.max(0, minX / width - pad);
      let y = Math.max(0, minY / height - pad);
      let w = Math.min(1, (maxX + 1) / width + pad) - x;
      let h = Math.min(1, (maxY + 1) / height + pad) - y;
      // Never zoom in so far that a nearly empty page becomes huge.
      if (w < 0.35) {
        x = Math.max(0, x - (0.35 - w) / 2);
        w = Math.min(0.35, 1 - x);
      }
      if (h < 0.2) {
        y = Math.max(0, y - (0.2 - h) / 2);
        h = Math.min(0.2, 1 - y);
      }
      return { x, y, w, h };
    })().catch(() => FULL);
    boxCache.set(k, p);
  }
  return p;
}

/* ───────── Links inside the PDF ───────── */

export interface PdfLink {
  x: number;
  y: number;
  w: number;
  h: number;
  url?: string;
  page?: number;
}

export async function pageLinks(doc: PdfDoc, pageNumber: number): Promise<PdfLink[]> {
  const page = await doc.getPage(pageNumber);
  const [vx0, vy0, vx1, vy1] = page.view;
  const vw = vx1 - vx0;
  const vh = vy1 - vy0;
  const annots = (await page.getAnnotations()) as { subtype: string; rect: number[]; url?: string; unsafeUrl?: string; dest?: unknown }[];
  const out: PdfLink[] = [];
  for (const a of annots) {
    if (a.subtype !== 'Link') continue;
    const [x1, y1, x2, y2] = a.rect;
    const link: PdfLink = {
      x: (Math.min(x1, x2) - vx0) / vw,
      y: (vy1 - Math.max(y1, y2)) / vh,
      w: Math.abs(x2 - x1) / vw,
      h: Math.abs(y2 - y1) / vh,
    };
    const url = a.url ?? a.unsafeUrl;
    if (url && /^(https?:|mailto:)/i.test(url)) link.url = url;
    else if (a.dest) {
      try {
        const dest = typeof a.dest === 'string' ? await doc.getDestination(a.dest) : (a.dest as unknown[]);
        if (dest && dest[0]) {
          const ref = dest[0];
          link.page = typeof ref === 'number' ? ref + 1 : (await doc.getPageIndex(ref as Parameters<PdfDoc['getPageIndex']>[0])) + 1;
        }
      } catch {
        /* ignore broken destinations */
      }
    }
    if (link.url || link.page) out.push(link);
  }
  return out;
}
