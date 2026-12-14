// Barcode reading. Safari on iPhone has no built-in barcode reader, so this uses the open-source
// "barcode-detector" ponyfill (MIT; ZXing compiled to WebAssembly). The .wasm file is served by the
// app itself (never a CDN) and loaded only when the scanner opens.
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

let detector: Promise<Detector> | null = null;

export function barcodeDetector(): Promise<Detector> {
  detector ??= (async () => {
    const native = (globalThis as { BarcodeDetector?: new (o: object) => Detector }).BarcodeDetector;
    if (native) return new native({ formats: FORMATS });
    const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill');
    prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } });
    return new BarcodeDetector({ formats: FORMATS as never });
  })();
  return detector;
}

/** EAN/UPC check digit, so a misread is never looked up. */
export function validBarcode(code: string): boolean {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((a, d, i) => a + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}
