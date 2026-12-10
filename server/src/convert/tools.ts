import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from '../config.js';

/** Runs a program and resolves with stdout, or rejects with a readable error. */
export function run(cmd: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 20 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        const killed = (err as NodeJS.ErrnoException & { killed?: boolean }).killed;
        reject(new Error(killed ? `timed out after ${Math.round(timeoutMs / 1000)} s` : (stderr || err.message).toString().trim().slice(0, 500)));
      } else resolve(stdout.toString());
    });
  });
}

function firstExisting(candidates: (string | undefined)[]) {
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  return null;
}

function onPath(names: string[]) {
  const dirs = (process.env.PATH ?? '').split(path.delimiter);
  const exts = process.platform === 'win32' ? ['.exe', '.com', ''] : [''];
  for (const d of dirs) for (const n of names) for (const e of exts) {
    const p = path.join(d, n + e);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

let sofficeCache: string | null | undefined;
/** Finds LibreOffice. Set SOFFICE_PATH to override. */
export function findSoffice(): string | null {
  if (sofficeCache !== undefined) return sofficeCache;
  sofficeCache =
    firstExisting([process.env.SOFFICE_PATH]) ??
    onPath(['soffice', 'libreoffice']) ??
    firstExisting([
      '/Applications/LibreOffice.app/Contents/MacOS/soffice',
      'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
      'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    ]);
  return sofficeCache;
}

let ffmpegCache: string | null | undefined;
/** Finds FFmpeg (optional; used to convert non-web video and audio). Set FFMPEG_PATH to override. */
export function findFfmpeg(): string | null {
  if (ffmpegCache !== undefined) return ffmpegCache;
  ffmpegCache = firstExisting([process.env.FFMPEG_PATH]) ?? onPath(['ffmpeg']);
  return ffmpegCache;
}

let versionCache: string | undefined;
export async function sofficeVersion() {
  if (versionCache) return versionCache;
  const bin = findSoffice();
  if (!bin) return 'not installed';
  try {
    versionCache = (await run(bin, ['--version'], 30000)).trim().split(/\s+/).slice(0, 2).join(' ');
  } catch {
    versionCache = 'LibreOffice';
  }
  return versionCache;
}

let fontCache: Set<string> | undefined;
/** Font families installed on the server (used to warn about substituted fonts). Empty if fc-list is unavailable. */
export async function installedFonts(): Promise<Set<string>> {
  if (fontCache) return fontCache;
  fontCache = new Set();
  const fc = onPath(['fc-list']);
  if (!fc) return fontCache;
  try {
    const out = await run(fc, [':', 'family'], 20000);
    for (const line of out.split('\n')) for (const fam of line.split(',')) if (fam.trim()) fontCache.add(fam.trim().toLowerCase());
  } catch {
    /* ignore */
  }
  return fontCache;
}

/* ───────────── LibreOffice conversion queue ───────────── */

let chain: Promise<unknown> = Promise.resolve();

/**
 * Converts a file with LibreOffice and returns the output path. Runs one conversion at a time,
 * with a private LibreOffice profile so it never clashes with a desktop copy of LibreOffice.
 */
export function libreConvert(input: string, format: 'pdf' | 'pptx' | 'docx'): Promise<string> {
  const job = chain.then(async () => {
    const bin = findSoffice();
    if (!bin) throw new Error('LibreOffice is not installed on the server.');
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-conv-'));
    const profile = pathToFileURL(path.join(config.dataDir, 'libreoffice-profile')).href;
    const filter = format === 'pdf' ? 'pdf' : format === 'pptx' ? 'pptx:Impress MS PowerPoint 2007 XML' : 'docx:MS Word 2007 XML';
    await run(bin, [`-env:UserInstallation=${profile}`, '--headless', '--norestore', '--convert-to', filter, '--outdir', outDir, input], config.conversionTimeoutSec * 1000);
    const produced = fs.readdirSync(outDir).find((f) => f.toLowerCase().endsWith(`.${format}`));
    if (!produced) throw new Error('LibreOffice did not produce an output file. The file may be damaged or password-protected.');
    return path.join(outDir, produced);
  });
  chain = job.catch(() => {});
  return job;
}

/** Converts a video/audio file to a browser-friendly format. Returns null when FFmpeg is unavailable. */
export async function transcode(input: string, kind: 'video' | 'audio'): Promise<{ path: string; mime: string } | null> {
  const bin = findFfmpeg();
  if (!bin) return null;
  const out = path.join(os.tmpdir(), `ib-media-${Date.now()}-${Math.random().toString(36).slice(2)}.${kind === 'video' ? 'mp4' : 'mp3'}`);
  const args =
    kind === 'video'
      ? ['-y', '-i', input, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', out]
      : ['-y', '-i', input, '-vn', '-c:a', 'libmp3lame', '-q:a', '3', out];
  await run(bin, args, 15 * 60 * 1000);
  return { path: out, mime: kind === 'video' ? 'video/mp4' : 'audio/mpeg' };
}
