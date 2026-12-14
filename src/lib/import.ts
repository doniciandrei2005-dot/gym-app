import { supabase } from './supabase';
import { USER_TABLES } from './tables';
import { shrink, uploadPhoto } from './photo';
import { uuid } from './dates';

/** Tables an import may write. edit_history and health_tokens are never imported. */
const IMPORTABLE = USER_TABLES.filter((t) => t !== 'edit_history' && t !== 'health_tokens');
const BATCH = 500;

export interface ImportResult { table: string; rows: number }

/**
 * Loads a file in the app's export format ({format:'gym-app-export', tables:{...}}).
 * Rows are inserted with their ids; rows whose id already exists are skipped, never overwritten,
 * so running the same file twice is safe and never undoes edits made in the app.
 */
export async function importFile(file: File, onProgress: (msg: string) => void): Promise<ImportResult[]> {
  const data = JSON.parse(await file.text());
  if (data?.format === 'gym-app-photos') return importPhotos(data.photos ?? [], onProgress);
  if (data?.format !== 'gym-app-export' || typeof data.tables !== 'object') {
    throw new Error('Not a gym app export/import file.');
  }
  const results: ImportResult[] = [];
  for (const table of IMPORTABLE) {
    const rows: Record<string, unknown>[] = (data.tables[table] ?? []).map(
      // user_id is always set by the database to the signed-in user.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      ({ user_id: _u, created_at: _c, updated_at: _up, ...r }: Record<string, unknown>) => r,
    );
    for (let i = 0; i < rows.length; i += BATCH) {
      onProgress(`${table}: ${Math.min(i + BATCH, rows.length)} / ${rows.length}`);
      const { error } = await supabase!.from(table).upsert(rows.slice(i, i + BATCH), { onConflict: 'id', ignoreDuplicates: true, defaultToNull: false });
      if (error) throw new Error(`${table}: ${error.message}`);
    }
    if (rows.length) results.push({ table, rows: rows.length });
  }
  return results;
}

interface PhotoItem { date: string; pose: string; note: string | null; mime: string; b64: string }

/**
 * Loads progress photos from a photo import file ({format:'gym-app-photos', photos:[{date,pose,note,b64}]}).
 * Each photo is redrawn (metadata removed), uploaded to the private bucket and linked to that day's check-in
 * (created if missing). A photo already imported for that date and pose is skipped, so a second run adds nothing.
 */
async function importPhotos(items: PhotoItem[], onProgress: (msg: string) => void): Promise<ImportResult[]> {
  const sb = supabase!;
  const [ph, ci] = await Promise.all([
    sb.from('photos').select('date,pose').eq('source', 'import').is('deleted_at', null),
    sb.from('checkins').select('id,date,photos_taken').eq('skipped', false).is('deleted_at', null),
  ]);
  if (ph.error) throw new Error(ph.error.message);
  if (ci.error) throw new Error(ci.error.message);
  const have = new Set((ph.data ?? []).map((x) => `${x.date}|${x.pose}`));
  const checkins = new Map((ci.data ?? []).map((x) => [x.date, x]));
  let n = 0;
  for (const [i, it] of items.entries()) {
    onProgress(`photos: ${i + 1} / ${items.length}`);
    if (have.has(`${it.date}|${it.pose}`)) continue;
    let c = checkins.get(it.date);
    if (!c) {
      c = { id: uuid(), date: it.date, photos_taken: true };
      const r = await sb.from('checkins').insert({ id: c.id, date: it.date, tape: 'none', photos_taken: true, source: 'import' });
      if (r.error) throw new Error(r.error.message);
      checkins.set(it.date, c);
    } else if (!c.photos_taken) {
      await sb.from('checkins').update({ photos_taken: true }).eq('id', c.id);
      c.photos_taken = true;
    }
    const bytes = Uint8Array.from(atob(it.b64), (ch) => ch.charCodeAt(0));
    const small = await shrink(new Blob([bytes], { type: it.mime || 'image/jpeg' }));
    const id = uuid();
    const path = await uploadPhoto(small.blob, it.date, it.pose, id);
    const r = await sb.from('photos').insert({ id, checkin_id: c.id, date: it.date, pose: it.pose, path, width: small.width, height: small.height, bytes: small.blob.size, source: 'import', note: it.note });
    if (r.error) throw new Error(r.error.message);
    have.add(`${it.date}|${it.pose}`);
    n++;
  }
  return [{ table: 'photos', rows: n }];
}
