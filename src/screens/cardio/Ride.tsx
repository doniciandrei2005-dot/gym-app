// The interval timer: a full-screen countdown for the 4x4 or the 30/15, with beeps, target watts and arm help.
// The clock is worked out from the start time, so closing the app or a reload doesn't lose the ride.
import { useEffect, useRef, useState } from 'preact/hooks';
import { beep, unlockAudio } from '../../lib/beep';
import { useWakeLock } from '../../lib/wakelock';
import { pushState, setRideAlerts } from '../../lib/restpush';
import { rideAlerts, timerAt, totalSec, intervalWindows, type Step } from '../../rules/cardioplan';

const KEY = 'gym:ride';
/** max = the max heart rate test. */
export type RideKind = '4x4' | 'short' | 'max';
export interface RideState {
  kind: RideKind; watts: number | null; check: number | null; steps: Step[];
  startedAt: number; /** ms added by skipping, taken off by pausing. */ offset: number; pausedAt: number | null;
  arm: number[]; /** Step index -> when it began. */ began: Record<number, number>;
}
export interface RideResult {
  kind: RideKind; watts: number | null; from: number; to: number;
  intervals: { n: number; from: number; to: number; arm_help: boolean }[];
  check: { watts: number; from: number; to: number } | null;
}
export function savedRide(): RideState | null { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } }
const store = (r: RideState | null) => (r ? localStorage.setItem(KEY, JSON.stringify(r)) : localStorage.removeItem(KEY));

export function startRide(kind: RideKind, watts: number | null, check: number | null, steps: Step[]): RideState {
  unlockAudio();
  const now = Date.now();
  const r: RideState = { kind, watts, check, steps, startedAt: now, offset: 0, pausedAt: null, arm: [], began: { 0: now } };
  store(r);
  return r;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function Ride({ ride, onChange, onFinish, onDiscard }: {
  ride: RideState; onChange: (r: RideState) => void; onFinish: (r: RideResult) => void; onDiscard: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [ending, setEnding] = useState(false);
  useWakeLock(true);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    const vis = () => setNow(Date.now());
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, []);
  const set = (ch: Partial<RideState>) => { const r = { ...ride, ...ch }; store(r); onChange(r); };
  const elapsed = ((ride.pausedAt ?? Math.max(now, ride.startedAt)) - ride.startedAt + ride.offset) / 1000;
  const at = timerAt(ride.steps, elapsed);
  const step = ride.steps[at.i];
  const next = ride.steps[at.i + 1];
  const seen = useRef(at.i);
  useEffect(() => {
    if (ride.began[at.i] === undefined) {
      // After a reload several steps may have passed: fill in when each one began.
      const began = { ...ride.began };
      let t = Date.now() - (step.sec - at.left) * 1000;
      for (let i = at.i; i >= 0 && began[i] === undefined; i--) { began[i] = t; t -= (ride.steps[i - 1]?.sec ?? 0) * 1000; }
      set({ began });
    }
    if (seen.current !== at.i || at.done) { seen.current = at.i; beep(); }
  }, [at.i, at.done]);

  // The lock-screen alerts follow every pause and skip; one request after the other, so an old list never lands last.
  const sending = useRef<Promise<void>>(Promise.resolve());
  const alerts = (l: ReturnType<typeof rideAlerts>) => { sending.current = sending.current.then(() => setRideAlerts(l)).catch(() => {}); };
  useEffect(() => { alerts(ride.pausedAt ? [] : rideAlerts(ride.steps, ride.startedAt - ride.offset, Date.now())); }, [ride.offset, ride.pausedAt, ride.startedAt]);

  function result(): RideResult {
    const to = Date.now(), reached = at.done ? ride.steps.length : at.i;
    const ci = ride.steps.findIndex((s) => s.kind === 'check');
    const cEnd = ci >= 0 && reached > ci ? ride.began[ci + 1] ?? to : null;
    return {
      kind: ride.kind, watts: ride.watts, from: ride.startedAt, to,
      intervals: ride.kind === 'max' ? [] : intervalWindows(ride.steps, ride.began, to, reached).map((w) => ({ ...w, arm_help: ride.arm.includes(w.n) })),
      // A skipped check is not a check.
      check: cEnd !== null && ride.check && cEnd - ride.began[ci] >= ride.steps[ci].sec * 900 ? { watts: ride.check, from: ride.began[ci], to: cEnd } : null,
    };
  }
  const finish = () => { const r = result(); store(null); alerts([]); onFinish(r); };
  const skip = () => { unlockAudio(); set({ offset: ride.offset + at.left * 1000 + 10 }); };
  const pause = () => { unlockAudio(); ride.pausedAt ? set({ offset: ride.offset - (Date.now() - ride.pausedAt), pausedAt: null }) : set({ pausedAt: Date.now() }); };

  // Arm help belongs to the interval you are in, or the one just finished.
  const n = step.n ?? [...ride.steps.slice(0, at.i)].reverse().find((s) => s.n)?.n ?? null;
  const arms = n !== null && ride.kind !== 'max', arm = n !== null && ride.arm.includes(n);
  const left = Math.max(0, Math.ceil(totalSec(ride.steps) - elapsed));
  return (
    <div class={`ride ${step.kind}`} role="dialog" aria-modal="true" aria-label="Interval timer">
      <div class="ride-top"><span>{ride.kind === 'short' ? '30/15 ride' : ride.kind === 'max' ? 'Max heart rate test' : '4x4 ride'}</span><span>{at.done ? 'Finished' : `${clock(left)} to go`}</span></div>
      <div class="ride-main">
        <div class="ride-label">{at.done ? 'Done, well ridden' : step.label}</div>
        {!at.done && <div class="ride-clock" aria-live="off">{clock(at.left)}</div>}
        {!at.done && <div class="ride-watts">{step.watts ? `${step.watts} W` : step.kind === 'hard' ? 'Hard' : 'Light'}</div>}
        {!at.done && next && <div class="ride-next">Next: {next.label}{next.watts ? `, ${next.watts} W` : ''}</div>}
      </div>
      <div class="ride-dots" aria-hidden="true">{[...new Set(ride.steps.filter((s) => s.kind === 'hard').map((s) => s.n!))].map((k) => <i class={k === step.n ? 'on' : at.done || ride.steps.slice(at.i).every((s) => s.n !== k) ? 'done' : ''} />)}</div>
      {ending ? (
        <div class="ride-btns">
          <button class="primary" onClick={finish}>Save ride</button>
          <button class="secondary" onClick={() => setEnding(false)}>Keep going</button>
          <button class="secondary danger" onClick={() => { store(null); alerts([]); onDiscard(); }}>Discard</button>
        </div>
      ) : at.done ? <div class="ride-btns"><button class="primary" onClick={finish}>Save ride</button></div> : (
        <div class="ride-btns">
          {arms && <button class={arm ? 'toggle on' : 'toggle'} aria-pressed={arm} onClick={() => set({ arm: arm ? ride.arm.filter((x) => x !== n) : [...ride.arm, n!] })}>{arm ? '✓ ' : ''}Arm help on {ride.kind === 'short' ? 'set' : 'interval'} {n}</button>}
          <div class="row-gap">
            <button class="secondary" onClick={pause}>{ride.pausedAt ? 'Resume' : 'Pause'}</button>
            <button class="secondary" onClick={skip}>{ride.kind === 'max' && step.n === 4 ? 'I\'m done' : 'Skip step'}</button>
            <button class="secondary" onClick={() => setEnding(true)}>End</button>
          </div>
        </div>
      )}
      <p class="ride-hint">{pushState() === 'on' ? 'Beeps play while this screen is open. With the phone locked, a notification tells you each change.' : 'Keep this screen open: the beeps stop when the phone is locked. Turn on notifications in Settings to get each change on the lock screen.'}</p>
    </div>
  );
}
