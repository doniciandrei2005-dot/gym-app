// Barcode scanner sheet: back camera, reads EAN/UPC codes, or the number typed by hand.
import { useEffect, useRef, useState } from 'preact/hooks';
import { barcodeDetector, validBarcode } from '../data/barcode';
import { Sheet } from './ui';

export function ScanSheet({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [msg, setMsg] = useState('Starting the camera…');
  const [typed, setTyped] = useState('');
  const done = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
        if (stopped) return;
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const det = await barcodeDetector();
        setMsg('Point at the barcode');
        const tick = async () => {
          if (stopped || done.current) return;
          try {
            if (v.readyState >= 2) {
              const found = (await det.detect(v)).map((b) => b.rawValue).find(validBarcode);
              if (found && !done.current) { done.current = true; navigator.vibrate?.(30); onCode(found); return; }
            }
          } catch { /* a frame that can't be read: try the next one */ }
          timer = window.setTimeout(tick, 200);
        };
        tick();
      } catch (e) {
        setMsg((e as Error).name === 'NotAllowedError'
          ? 'Camera access is off. Allow it in Settings > Safari > Camera, or type the number below.'
          : 'The camera could not start. Type the number under the barcode below.');
      }
    })();
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);

  const ok = validBarcode(typed.trim());
  return (
    <Sheet title="Scan barcode" onClose={onClose} closeLabel="Cancel">
      <div class="scan-box">
        <video ref={video} playsInline muted autoPlay />
        <div class="scan-line" aria-hidden="true" />
      </div>
      <p class="muted small center-text">{msg}</p>
      <div class="add-row">
        <input type="text" inputMode="numeric" placeholder="Or type the number" aria-label="Barcode number" value={typed} onInput={(e) => setTyped((e.target as HTMLInputElement).value.replace(/\D/g, ''))} />
        <button class="primary" disabled={!ok} onClick={() => { done.current = true; onCode(typed.trim()); }}>Look up</button>
      </div>
      {typed.length >= 8 && !ok && <p class="warn-text small">That number doesn't look like a complete barcode.</p>}
    </Sheet>
  );
}
