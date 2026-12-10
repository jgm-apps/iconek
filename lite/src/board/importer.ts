/**
 * Turns PDFs and pictures into sheets, in the browser. PowerPoint and Word files need converting first:
 * in PowerPoint or Word choose File → Save As (or Export) → PDF, then import the PDF.
 */
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { uid, type Sheet } from '../store';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_W = 1920;

function canvasToJpeg(c: HTMLCanvasElement) {
  return c.toDataURL('image/jpeg', 0.86);
}

async function pictureToDataUrl(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const r = Math.min(1, MAX_W / img.naturalWidth, 1080 / img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * r);
    c.height = Math.round(img.naturalHeight * r);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return canvasToJpeg(c);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function importFiles(files: File[], onProgress?: (done: number, total: number) => void): Promise<Sheet[]> {
  const out: Sheet[] = [];
  for (const f of files) {
    const name = f.name.toLowerCase();
    if (/\.(pptx?|docx?|odp|odt|key)$/.test(name))
      throw new Error(`“${f.name}” is a PowerPoint or Word file. Open it in PowerPoint or Word, choose File → Save As → PDF, then import the PDF.`);
    if (f.type === 'application/pdf' || name.endsWith('.pdf')) {
      const pdf = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const v1 = page.getViewport({ scale: 1 });
        const scale = Math.min(MAX_W / v1.width, 1080 / v1.height) * 1.0;
        const vp = page.getViewport({ scale });
        const c = document.createElement('canvas');
        c.width = Math.round(vp.width);
        c.height = Math.round(vp.height);
        await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp }).promise;
        out.push({ id: uid('s'), paper: 'blank', image: canvasToJpeg(c), items: [] });
        onProgress?.(i, pdf.numPages);
      }
    } else if (f.type.startsWith('image/')) {
      out.push({ id: uid('s'), paper: 'blank', image: await pictureToDataUrl(f), items: [] });
    } else throw new Error(`“${f.name}” cannot be imported. Use a PDF or a picture (PNG, JPEG).`);
  }
  return out;
}

/** A smaller copy of a page for sending to students' devices. */
export async function shrinkForStudents(dataUrl: string, maxW = 1280) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  if (img.naturalWidth <= maxW) return dataUrl;
  const r = maxW / img.naturalWidth;
  const c = document.createElement('canvas');
  c.width = maxW;
  c.height = Math.round(img.naturalHeight * r);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}
