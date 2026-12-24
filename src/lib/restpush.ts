// Rest-over alert with the phone locked: this phone subscribes to web push once (Settings), then every rest timer
// tells the server when it ends; a database job and the rest-push function send the notification then.
import { supabase, publishableKey } from './supabase';

const KEY = 'gym:rest-push';
const fnUrl = () => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/rest-push`;

export type PushState = 'unsupported' | 'install' | 'off' | 'on' | 'denied';

/** iPhone only allows push for the app added to the Home Screen. */
export function pushState(): PushState {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') {
    const standalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone);
    return standalone ? 'unsupported' : 'install';
  }
  if (Notification.permission === 'denied') return 'denied';
  return localStorage.getItem(KEY) === 'on' && Notification.permission === 'granted' ? 'on' : 'off';
}

/** base64url text to the bytes the push subscription needs. */
export function keyBytes(b64: string): Uint8Array {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Asks for notifications, subscribes this phone and saves its push address. Throws with a readable reason. */
export async function enableRestPush(): Promise<void> {
  if (!supabase) throw new Error('No database.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are not allowed for this app.');
  const r = await fetch(fnUrl(), { headers: { apikey: publishableKey } });
  if (!r.ok) throw new Error('The rest-push function is not set up yet (see the setup steps).');
  const { publicKey } = await r.json();
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) as BufferSource });
  const j = sub.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert({ endpoint: sub.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth, revoked_at: null }, { onConflict: 'endpoint' });
  if (error) throw new Error(error.message.includes('push_subscriptions') ? 'Run migration 0018 first.' : error.message);
  localStorage.setItem(KEY, 'on');
}

export async function disableRestPush(): Promise<void> {
  localStorage.setItem(KEY, 'off');
  const reg = await navigator.serviceWorker?.ready;
  const sub = await reg?.pushManager.getSubscription();
  if (sub && supabase) await supabase.from('push_subscriptions').update({ revoked_at: new Date().toISOString() }).eq('endpoint', sub.endpoint);
}

/** Tells the server when the current rest ends (null = no rest running). Best effort: without signal, no alert. */
export async function setRestAlert(endsAt: number | null, label?: string): Promise<void> {
  if (!supabase || localStorage.getItem(KEY) !== 'on') return;
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) return;
  await supabase.from('rest_alerts').upsert({
    user_id: uid, ends_at: endsAt ? new Date(endsAt).toISOString() : null, label: label ?? null, sent_at: null, updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' }).then(() => {}, () => {});
}

/** The rest of the ride's lock-screen alerts, replacing any set before; an empty list cancels them (needs migration 0036). */
export async function setRideAlerts(alerts: { at: string; title: string; body: string }[]): Promise<void> {
  if (!supabase || localStorage.getItem(KEY) !== 'on') return;
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) return;
  await supabase.from('ride_alerts').upsert({ user_id: uid, alerts, sent: 0, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }).then(() => {}, () => {});
}

/** Puts a test notification in the outbox; the server sends it within a few seconds (needs migration 0020). */
export async function sendTestPush(): Promise<void> {
  if (!supabase) throw new Error('No database.');
  const { error } = await supabase.from('push_outbox').insert({ title: 'Gym', body: 'Notifications work.', tag: 'test' });
  if (error) throw new Error(error.message.includes('push_outbox') ? 'Run migration 0020 first.' : error.message);
}
