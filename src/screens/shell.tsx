// App-wide bits around every screen: the offline / waiting-to-send bar and pull to refresh.
import { useEffect, useState } from 'preact/hooks';
import { usePending, useFailed, flush } from '../data/outbox';
import { refreshAnswers } from '../lib/netcache';

function useOnline(): boolean {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    addEventListener('online', up); addEventListener('offline', down);
    return () => { removeEventListener('online', up); removeEventListener('offline', down); };
  }, []);
  return on;
}

/** Shown only when offline or when changes are still waiting to be sent. */
export function NetBar() {
  const online = useOnline();
  const pending = usePending();
  const [failed, clearFailed] = useFailed();
  const [open, setOpen] = useState(false);
  if (online && !pending && failed.length) {
    const n = `${failed.length} change${failed.length === 1 ? '' : 's'}`;
    return (
      <div class="netbar" role="status">
        The database refused {n}, so {failed.length === 1 ? 'it was' : 'they were'} not saved.{' '}
        <button class="link" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Why'}</button>{' '}
        <button class="link" onClick={() => { clearFailed(); setOpen(false); }}>OK</button>
        {open && <small style="display:block">{failed.slice(0, 3).map((f) => `${f.table}: ${f.error}`).join(' · ')}</small>}
      </div>
    );
  }
  if (online && !pending) return null;
  const n = `${pending} change${pending === 1 ? '' : 's'}`;
  return (
    <div class={online ? 'netbar' : 'netbar off'} role="status">
      {!online
        ? (pending ? `Offline. ${n} saved on this phone, sent when you're back online.` : 'Offline. What you log is saved on this phone.')
        : <>Sending {n}… <button class="link" onClick={() => void flush()}>Retry now</button></>}
    </div>
  );
}

const TRIGGER = 70;

/** Pull down at the top of a screen to load its data again (the screen is redrawn from scratch).
 *  Off while a panel is open (the page is locked then). */
export function usePullToRefresh(): { key: number; pull: number } {
  const [key, setKey] = useState(0);
  const [pull, setPull] = useState(0);
  useEffect(() => {
    let y0: number | null = null, dist = 0;
    const locked = () => document.documentElement.style.overflow === 'hidden';
    const start = (e: TouchEvent) => { y0 = window.scrollY <= 0 && !locked() && e.touches.length === 1 ? e.touches[0].clientY : null; dist = 0; };
    const move = (e: TouchEvent) => {
      if (y0 === null) return;
      const d = e.touches[0].clientY - y0;
      if (d <= 0 || window.scrollY > 0) { if (dist) setPull(0); dist = 0; return; }
      dist = d * 0.5; // resistance
      setPull(dist);
    };
    const end = () => {
      if (y0 !== null && dist >= TRIGGER) { void flush(); refreshAnswers(); setKey((k) => k + 1); }
      y0 = null; dist = 0; setPull(0);
    };
    addEventListener('touchstart', start, { passive: true });
    addEventListener('touchmove', move, { passive: true });
    addEventListener('touchend', end);
    addEventListener('touchcancel', end);
    return () => {
      removeEventListener('touchstart', start); removeEventListener('touchmove', move);
      removeEventListener('touchend', end); removeEventListener('touchcancel', end);
    };
  }, []);
  return { key, pull };
}
