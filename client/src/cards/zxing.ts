import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { recognize, type Detection } from './recognize';

let ready: Promise<unknown> | null = null;

/** Loads the QR decoder from this website (never from a third-party CDN). */
export function loadDecoder() {
  ready ??= prepareZXingModule({
    overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? wasmUrl : prefix + p) },
    fireImmediately: true,
  });
  return ready;
}

/** Finds every response card in an image. */
export async function detectCards(image: ImageData): Promise<Detection[]> {
  await loadDecoder();
  const results = await readBarcodes(image, { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 255 });
  return recognize(results as never);
}
