// Progress photos: shrink before upload (also drops location and every other metadata, because the image is
// redrawn), upload to the private bucket, short-lived signed links, and a store-only ZIP for "Download all".
import { supabase } from './supabase';

export const MAX_EDGE = 1600;
export const QUALITY = 0.82;

/** Redraws an image (file or video frame) at most MAX_EDGE px on the long side as a JPEG. */
export async function shrink(src: Blob | HTMLVideoElement, edge = MAX_EDGE, quality = QUALITY): Promise<{ blob: Blob; width: number; height: number }> {
  let img: CanvasImageSource, w: number, h: number;
  if (src instanceof Blob) {
    const bmp = await createImageBitmap(src, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    img = bmp; w = bmp.width; h = bmp.height;
  } else {
    img = src; w = src.videoWidth; h = src.videoHeight;
  }
  const k = Math.min(1, edge / Math.max(w, h));
  const cw = Math.round(w * k), ch = Math.round(h * k);
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  c.getContext('2d')!.drawImage(img, 0, 0, cw, ch);
  const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Could not encode the photo'))), 'image/jpeg', quality));
  return { blob, width: cw, height: ch };
}

/** Uploads to "<user id>/<date>_<pose>_<id>.jpg". Needs a connection. Files are never overwritten. */
export async function uploadPhoto(blob: Blob, date: string, pose: string, id: string): Promise<string> {
  const sb = supabase!;
  const { data } = await sb.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) throw new Error('Not signed in');
  const path = `${uid}/${date}_${pose}_${id.slice(0, 8)}.jpg`;
  const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

const urls = new Map<string, { url: string; until: number }>();
/** A link valid for 10 minutes, kept in memory only. */
export async function photoUrl(path: string): Promise<string> {
  const hit = urls.get(path);
  if (hit && hit.until > Date.now()) return hit.url;
  const { data, error } = await supabase!.storage.from('photos').createSignedUrl(path, 600);
  if (error || !data) throw new Error(error?.message ?? 'No link');
  urls.set(path, { url: data.signedUrl, until: Date.now() + 540_000 });
  return data.signedUrl;
}

// ---------------------------------------------------------------- ZIP (store only: JPEGs don't compress)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** A ZIP file (no compression) of the given files. */
export function zip(files: { name: string; data: Uint8Array }[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((n, x) => n + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)] as BlobPart[], { type: 'application/zip' });
}

/** Saves a file: the share sheet on iPhone ("Save to Files"), a download elsewhere. */
export async function saveFile(blob: Blob, name: string): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
