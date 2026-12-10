import { api } from '../api';

/* ───────────── Files ───────────── */

export interface UploadTarget {
  submissionId?: number;
  sessionId?: number;
}

export async function uploadWorkFile(blob: Blob, name: string, target: UploadTarget) {
  const form = new FormData();
  if (target.submissionId) form.append('submissionId', String(target.submissionId));
  if (target.sessionId) form.append('sessionId', String(target.sessionId));
  form.append('file', blob, name);
  return api.upload<{ file: string; url: string; mime: string }>('/api/work/files', form);
}

/** Shrinks a photo to a sensible size (phone photos are often 10+ MB) and keeps it the right way up. */
export async function prepareImage(file: File): Promise<{ blob: Blob; aspect: number; name: string }> {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error('That picture could not be opened. Try a PNG or JPG.');
  const max = 1600;
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const aspect = bmp.width / bmp.height;
  if (k === 1 && file.size < 3e6 && /^image\/(png|jpeg|gif|webp)$/.test(file.type)) return { blob: file, aspect, name: file.name };
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86));
  if (!blob) throw new Error('That picture could not be prepared.');
  return { blob, aspect, name: 'picture.jpg' };
}

