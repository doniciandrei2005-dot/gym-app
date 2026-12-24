// rest-push: sends "Rest over" to your phone when a rest timer ends, even with the phone locked, and (0020) the
// waiting rows of push_outbox: the morning and evening notifications, a ride's intervals (0036) and "Send a test".
// GET  -> { publicKey }: the app's push key (made and saved on first use).
// POST -> called every few seconds by the database job (migration 0018) when a rest has ended: sends each due alert
//         once to every phone you switched the alert on for. Needs the x-rest-push-token header the job sends.
// Deploy: Supabase Dashboard > Edge Functions > Deploy a new function > Via editor, name "rest-push",
// paste this file, then switch off "Verify JWT" for it (the token above protects it instead). See docs/REST_PUSH.md.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function config() {
  const { data, error } = await db.from('push_config').select('token, vapid_public, vapid_private').eq('id', 1).single();
  if (error || !data) throw new Error('push_config missing: run migration 0018');
  if (!data.vapid_public || !data.vapid_private) {
    const k = webpush.generateVAPIDKeys();
    // Only fills the keys if they are still empty, so two first calls can't end up with different keys.
    await db.from('push_config').update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).eq('id', 1).is('vapid_public', null);
    return config();
  }
  return data as { token: string; vapid_public: string; vapid_private: string };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const c = await config();
    if (req.method === 'GET') return json({ publicKey: c.vapid_public });
    if (req.headers.get('x-rest-push-token') !== c.token) return json({ error: 'not allowed' }, 401);

    // Claim the due alerts and notifications (mark them sent first, so a second run can't send them again).
    const now = new Date();
    const { data: due, error } = await db.from('rest_alerts')
      .update({ sent_at: now.toISOString() })
      .lte('ends_at', now.toISOString()).gt('ends_at', new Date(now.getTime() - 5 * 60000).toISOString()).is('sent_at', null)
      .select('user_id, label');
    if (error) throw error;
    // push_outbox exists from migration 0020 on; before that this read fails and only rest alerts go out.
    const { data: box } = await db.from('push_outbox')
      .update({ sent_at: now.toISOString() })
      .is('sent_at', null).gt('created_at', new Date(now.getTime() - 30 * 60000).toISOString())
      .select('user_id, title, body, tag');
    const out = [
      ...(due ?? []).map((a) => ({ user_id: a.user_id as string, ttl: 60, msg: { title: 'Rest over', body: a.label ? `Next: ${a.label}` : 'Time for your next set', tag: 'rest' } })),
      ...(box ?? []).map((b) => ({ user_id: b.user_id as string, ttl: b.tag === 'ride' ? 60 : 3600, msg: { title: b.title, body: b.body, tag: b.tag ?? 'note' } })),
    ];
    if (!out.length) return json({ sent: 0 });

    webpush.setVapidDetails('mailto:noreply@example.com', c.vapid_public, c.vapid_private);
    let sent = 0;
    for (const a of out) {
      const { data: subs } = await db.from('push_subscriptions').select('endpoint, p256dh, auth').eq('user_id', a.user_id).is('revoked_at', null);
      for (const s of subs ?? []) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify(a.msg), { TTL: a.ttl, urgency: 'high' });
          sent++;
        } catch (e) {
          // The phone dropped this address (app removed, permission off): stop using it.
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await db.from('push_subscriptions').update({ revoked_at: now.toISOString() }).eq('endpoint', s.endpoint);
        }
      }
    }
    return json({ sent });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
