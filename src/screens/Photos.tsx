// Body > Progress photos: take them in the app (last time's photo of the same pose shown faintly over the camera,
// 10 s timer) or pick from the camera roll; shrunk and stripped of metadata before upload to the private bucket.
// Shown blurred until tapped. Compare any two dates of one pose with a slider. Download all as one ZIP.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import { useBodyLog, type BodyLog, type PhotoRow, type Checkin } from '../data/bodylog';
import { save, patch } from '../data/outbox';
import { localDate, fmtDay, uuid } from '../lib/dates';
import { shrink, uploadPhoto, photoUrl, zip, saveFile } from '../lib/photo';
import { unlockAudio, beep } from '../lib/beep';
import { Sheet } from './ui';

type Pose = Settings['body']['checkin']['poses'][number];

/** Latest photo of a pose before `date`. */
const lastOf = (log: BodyLog, pose: string, before: string) =>
  [...log.photos].filter((p) => p.pose === pose && p.date < before).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;

export function Photos({ s }: { s: Settings }) {
  const [log, , update] = useBodyLog();
  const [taking, setTaking] = useState(false);
  const [compare, setCompare] = useState(false);
  const [busy, setBusy] = useState('');
  if (!log?.ready) return null;
  const dates = [...new Set(log.photos.map((p) => p.date))].sort().reverse();
  const latest = dates[0];
  const poses = s.body.checkin.poses;
  const label = (k: string) => poses.find((p) => p.key === k)?.label ?? k.replace(/_/g, ' ');

  async function downloadAll() {
    setBusy('Preparing…');
    try {
      const files = [];
      const list = [...log!.photos].sort((a, b) => a.date.localeCompare(b.date));
      for (const [i, p] of list.entries()) {
        setBusy(`Downloading ${i + 1} of ${list.length}…`);
        const r = await fetch(await photoUrl(p.path));
        if (!r.ok) throw new Error(`photo ${p.date} ${p.pose}: ${r.status}`);
        files.push({ name: `${p.date}_${p.pose}_${p.id.slice(0, 4)}.jpg`, data: new Uint8Array(await r.arrayBuffer()) });
      }
      setBusy('');
      await saveFile(zip(files), `progress-photos-${localDate()}.zip`);
    } catch (e) { setBusy(`Download failed: ${(e as Error).message}`); }
  }

  return (
    <section class="card">
      <h2 class="card-title">Progress photos</h2>
      {latest ? (
        <>
          <p class="muted small">Latest set: {fmtDay(latest, false)}. Tap a photo to unblur it.</p>
          <div class="photo-grid">
            {log.photos.filter((p) => p.date === latest).sort((a, b) => poses.findIndex((x) => x.key === a.pose) - poses.findIndex((x) => x.key === b.pose))
              .map((p) => <Thumb p={p} caption={label(p.pose)} />)}
          </div>
        </>
      ) : <p class="muted">No photos yet.</p>}
      <div class="row-gap" style="margin-top:0.75rem">
        <button class="primary" onClick={() => setTaking(true)}>Take photos</button>
        {dates.length >= 2 && <button class="secondary" onClick={() => setCompare(true)}>Compare</button>}
      </div>
      {log.photos.length > 0 && <button class="link center-link" disabled={!!busy && !busy.startsWith('Download failed')} onClick={downloadAll}>{busy || `Download all (${log.photos.length})`}</button>}
      <p class="hint">Private: only you can open them, through links that expire after 10 minutes. Photos are shrunk to {1600} px and location data is removed before upload.</p>
      {taking && <Session s={s} log={log} update={update} onClose={() => setTaking(false)} />}
      {compare && <Compare s={s} log={log} onClose={() => setCompare(false)} />}
    </section>
  );
}

/** A photo, blurred until tapped. */
export function Thumb({ p, caption, big }: { p: PhotoRow; caption?: string; big?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [err, setErr] = useState(false);
  useEffect(() => { photoUrl(p.path).then(setUrl).catch(() => setErr(true)); }, [p.path]);
  return (
    <button class={big ? 'thumb big' : 'thumb'} onClick={() => setShow(!show)} aria-label={show ? 'Blur photo' : 'Show photo'}>
      {url ? <img src={url} alt={caption ?? p.pose} class={show ? '' : 'blur'} loading="lazy" /> : <span class="thumb-empty">{err ? 'Offline' : '…'}</span>}
      {caption && <small>{caption}</small>}
    </button>
  );
}

/** Taking a set: one row per pose; each opens the camera or the camera roll. */
function Session({ s, log, update, onClose }: { s: Settings; log: BodyLog; update: (d: BodyLog) => void; onClose: () => void }) {
  const [date, setDate] = useState(localDate());
  const [pose, setPose] = useState<Pose | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const logRef = useRef(log);
  logRef.current = log;
  const taken = (k: string) => log.photos.some((p) => p.date === date && p.pose === k);

  async function store(blob: Blob, poseKey: string) {
    setBusy(true); setMsg('Saving…');
    try {
      const small = await shrink(blob);
      const id = uuid();
      const path = await uploadPhoto(small.blob, date, poseKey, id);
      let d = logRef.current;
      // One check-in per date: photos join the one there (a skipped one counts as done again).
      let ci: Checkin | undefined = d.checkins.find((c) => c.date === date);
      if (ci?.skipped) {
        patch('checkins', ci.id, { skipped: false, photos_taken: true });
        const un: Checkin = { ...ci, skipped: false, photos_taken: true };
        d = { ...d, checkins: d.checkins.map((c) => (c.id === un.id ? un : c)) };
        ci = un;
      } else if (!ci) {
        ci = { id: uuid(), date, skipped: false, tape: 'none', photos_taken: true, fasted: null, height_cm: null, navy_bf: null, weight_kg: null, note: null };
        save('checkins', { id: ci.id, date, skipped: false, tape: 'none', photos_taken: true });
        d = { ...d, checkins: [...d.checkins, ci] };
      } else if (!ci.photos_taken) {
        patch('checkins', ci.id, { photos_taken: true });
        d = { ...d, checkins: d.checkins.map((c) => (c.id === ci!.id ? { ...c, photos_taken: true } : c)) };
      }
      const row = { id, checkin_id: ci.id, date, pose: poseKey, path, width: small.width, height: small.height, bytes: small.blob.size, note: null };
      save('photos', row);
      update({ ...d, photos: [...d.photos, row] });
      setMsg(`Saved (${Math.round(small.blob.size / 1024)} KB).`);
      setPose(null);
    } catch (e) {
      setMsg(navigator.onLine ? `Not saved: ${(e as Error).message}` : 'Not saved: photos need a connection. Try again on wifi.');
    } finally { setBusy(false); }
  }

  if (pose) return <Camera pose={pose} ghost={lastOf(log, pose.key, date)} busy={busy} onShot={(b) => store(b, pose.key)} onClose={() => setPose(null)} />;
  return (
    <Sheet title="Progress photos" onClose={onClose} closeLabel="Done" full>
      <label>Date<input type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></label>
      <p class="muted small">Same light and spot each time, phone at chest height. The camera shows last time's photo faintly so you can match it.</p>
      {s.body.checkin.poses.map((p) => (
        <div class="pose-row">
          <span>{taken(p.key) ? '✓ ' : ''}{p.label}</span>
          <div class="row-gap">
            <button class="secondary small-btn" disabled={busy} onClick={() => { unlockAudio(); setPose(p); }}>Camera</button>
            <label class={busy ? 'secondary small-btn file-btn disabled' : 'secondary small-btn file-btn'}>Library
              <input type="file" accept="image/*" disabled={busy} onChange={(e) => {
                const f = (e.target as HTMLInputElement).files?.[0];
                (e.target as HTMLInputElement).value = '';
                if (f) void store(f, p.key);
              }} />
            </label>
          </div>
        </div>
      ))}
      {msg && <p class="note">{msg}</p>}
    </Sheet>
  );
}

/** Full-screen camera with last time's photo as a see-through guide and a 10 s self-timer. */
function Camera({ pose, ghost, busy, onShot, onClose }: { pose: Pose; ghost: PhotoRow | null; busy: boolean; onShot: (b: Blob) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [front, setFront] = useState(false);
  const [timer, setTimer] = useState(true);
  const [count, setCount] = useState(0);
  const [ghostUrl, setGhostUrl] = useState<string | null>(null);
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null);
  const [msg, setMsg] = useState('');

  useEffect(() => { if (ghost) photoUrl(ghost.path).then(setGhostUrl).catch(() => {}); }, [ghost?.path]);
  useEffect(() => {
    let stream: MediaStream | null = null, stopped = false;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: front ? 'user' : 'environment', width: { ideal: 1920 }, height: { ideal: 1920 } }, audio: false })
      .then(async (st) => { stream = st; if (stopped) return st.getTracks().forEach((t) => t.stop()); const v = video.current!; v.srcObject = st; await v.play(); setMsg(''); })
      .catch((e) => setMsg((e as Error).name === 'NotAllowedError' ? 'Camera access is off. Allow it in Settings > Safari > Camera, or use Library.' : 'The camera could not start. Use Library instead.'));
    return () => { stopped = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [front]);

  async function capture() {
    const v = video.current!;
    if (!v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d')!;
    if (front) { g.translate(c.width, 0); g.scale(-1, 1); } // save what you saw in the preview
    g.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
    if (blob) setShot({ blob, url: URL.createObjectURL(blob) });
  }
  function start() {
    if (!timer) { void capture(); return; }
    let n = 10;
    setCount(n);
    const id = setInterval(() => {
      n--;
      setCount(n);
      if (n === 0) { clearInterval(id); beep(); void capture(); }
    }, 1000);
  }

  return (
    <div class="camera">
      <div class="camera-top"><strong>{pose.label}</strong><button class="ghost" onClick={onClose}>Back</button></div>
      <div class="camera-view">
        {shot ? <img src={shot.url} alt="New photo" /> : <video ref={video} playsInline muted autoPlay class={front ? 'mirror' : ''} />}
        {!shot && ghostUrl && <img src={ghostUrl} class="ghost-img" alt="" aria-hidden="true" />}
        {count > 0 && <div class="countdown">{count}</div>}
      </div>
      {msg && <p class="note center-text">{msg}</p>}
      {shot ? (
        <div class="camera-bar">
          <button class="secondary" disabled={busy} onClick={() => { URL.revokeObjectURL(shot.url); setShot(null); }}>Retake</button>
          <button class="primary" disabled={busy} onClick={() => onShot(shot.blob)}>{busy ? 'Saving…' : 'Use photo'}</button>
        </div>
      ) : (
        <div class="camera-bar">
          <button class={timer ? 'toggle on' : 'toggle'} onClick={() => setTimer(!timer)}>10 s timer</button>
          <button class="shutter" disabled={count > 0} aria-label="Take photo" onClick={start} />
          <button class="toggle" onClick={() => setFront(!front)}>{front ? 'Back cam' : 'Front cam'}</button>
        </div>
      )}
      {!ghost && !shot && <p class="muted small center-text">No earlier photo of this pose to match.</p>}
    </div>
  );
}

/** Two dates of one pose, one over the other; drag the slider to wipe between them. */
function Compare({ s, log, onClose }: { s: Settings; log: BodyLog; onClose: () => void }) {
  const poses = s.body.checkin.poses.filter((p) => log.photos.some((x) => x.pose === p.key));
  const [pose, setPose] = useState(poses[0]?.key ?? '');
  const dates = [...new Set(log.photos.filter((p) => p.pose === pose).map((p) => p.date))].sort();
  const [a, setA] = useState(dates[0]);
  const [b, setB] = useState(dates[dates.length - 1]);
  const [pos, setPos] = useState(50);
  const [urls, setUrls] = useState<[string | null, string | null]>([null, null]);
  const [show, setShow] = useState(false);
  const [side, setSide] = useState(false);
  const pa = log.photos.find((p) => p.pose === pose && p.date === a), pb = log.photos.find((p) => p.pose === pose && p.date === b);
  useEffect(() => {
    setUrls([null, null]);
    Promise.all([pa ? photoUrl(pa.path) : null, pb ? photoUrl(pb.path) : null]).then((x) => setUrls(x as [string | null, string | null])).catch(() => {});
  }, [pa?.path, pb?.path]);
  useEffect(() => { setA(dates[0]); setB(dates[dates.length - 1]); }, [pose]);
  return (
    <Sheet title="Compare" onClose={onClose} full>
      <div class="chips">
        {poses.map((p) => <button class={p.key === pose ? 'chip on' : 'chip'} onClick={() => setPose(p.key)}>{p.label}</button>)}
      </div>
      <div class="row-gap">
        <label>Left<select value={a} onChange={(e) => setA((e.target as HTMLSelectElement).value)}>{dates.map((d) => <option value={d}>{fmtDay(d, false)}</option>)}</select></label>
        <label>Right<select value={b} onChange={(e) => setB((e.target as HTMLSelectElement).value)}>{dates.map((d) => <option value={d}>{fmtDay(d, false)}</option>)}</select></label>
      </div>
      <div class="segmented" role="group" aria-label="View">
        <button class={'seg' + (!side ? ' on' : '')} aria-pressed={!side} onClick={() => setSide(false)}>Slider</button>
        <button class={'seg' + (side ? ' on' : '')} aria-pressed={side} onClick={() => setSide(true)}>Side by side</button>
      </div>
      {side ? (
        <div class="compare-side" onClick={() => setShow(true)}>
          <figure>{urls[0] && <img src={urls[0]} alt={`${pose} ${a}`} class={show ? '' : 'blur'} />}<figcaption>{fmtDay(a, false)}</figcaption></figure>
          <figure>{urls[1] && <img src={urls[1]} alt={`${pose} ${b}`} class={show ? '' : 'blur'} />}<figcaption>{fmtDay(b, false)}</figcaption></figure>
        </div>
      ) : (
        <>
          <div class="compare" onClick={() => setShow(true)}>
            {urls[1] && <img src={urls[1]} alt={`${pose} ${b}`} class={show ? '' : 'blur'} />}
            {urls[0] && <img src={urls[0]} alt={`${pose} ${a}`} class={show ? 'top' : 'top blur'} style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} />}
            <div class="compare-line" style={{ left: `${pos}%` }} />
            {!show && <span class="compare-hint">Tap to show</span>}
          </div>
          <input type="range" min={0} max={100} value={pos} onInput={(e) => setPos(Number((e.target as HTMLInputElement).value))} aria-label="Wipe between the two photos" />
          <p class="muted small center-text">{fmtDay(a, false)} on the left, {fmtDay(b, false)} on the right</p>
        </>
      )}
      <CompareNumbers log={log} a={a} b={b} />
    </Sheet>
  );
}

/** What changed between the two photo dates: weeks, weight and tape (from the check-ins on or just before each date). */
export function CompareNumbers({ log, a, b }: { log: BodyLog; a: string; b: string }) {
  if (!a || !b || a === b) return null;
  const [x, y] = a < b ? [a, b] : [b, a];
  const near = (date: string) => [...log.checkins].filter((c) => c.date <= date && !c.skipped).sort((p, q) => q.date.localeCompare(p.date))[0] ?? null;
  const ca = near(x), cb = near(y);
  const site = (c: Checkin | null, k: string) => {
    if (!c) return null;
    const v = log.measurements.filter((m) => m.checkin_id === c.id && m.site === k).map((m) => m.value_cm);
    return v.length ? v.sort((p, q) => p - q)[Math.floor(v.length / 2)] : null;
  };
  const weeks = Math.round((Date.parse(y) - Date.parse(x)) / (7 * 864e5));
  const diff = (p: number | null | undefined, q: number | null | undefined, unit: string) => (p == null || q == null ? null : `${q - p > 0 ? '+' : ''}${(Math.round((q - p) * 10) / 10).toLocaleString('en-GB')} ${unit}`);
  const parts = [`${weeks} week${weeks === 1 ? '' : 's'} apart`, diff(ca?.weight_kg, cb?.weight_kg, 'kg'), (() => { const d = diff(site(ca, 'waist'), site(cb, 'waist'), 'cm waist'); return d; })(),
    diff(ca?.navy_bf, cb?.navy_bf, '% body fat')].filter(Boolean);
  return <p class="small center-text" style="margin:0.4rem 0 0">{parts.join(' · ')}</p>;
}
