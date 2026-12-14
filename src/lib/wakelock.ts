import { useEffect } from 'preact/hooks';

/** Keeps the screen on while `on` is true (re-acquired when the app comes back to the foreground). */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const get = async () => { try { lock = await navigator.wakeLock.request('screen'); } catch { /* not allowed now */ } };
    const vis = () => { if (!document.hidden) void get(); };
    void get();
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); void lock?.release(); };
  }, [on]);
}
