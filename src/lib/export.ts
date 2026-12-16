import { supabase } from './supabase';
import { USER_TABLES } from './tables';
import { toCsv } from './csv';
import { APP_VERSION } from '../config/app';

const PAGE = 1000;

/** Reads every row of every table the user owns (soft-deleted rows included). */
export async function fetchAll(): Promise<Record<string, Record<string, unknown>[]>> {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const t of USER_TABLES) {
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase!.from(t).select('*').order('id').range(from, from + PAGE - 1);
      if (error && t === 'intake_logs') break; // before migration 0020
      if (error) throw new Error(`${t}: ${error.message}`);
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    out[t] = rows;
  }
  // Never export token hashes.
  out.health_tokens = out.health_tokens.map(({ token_hash: _h, ...r }) => r);
  const strip = (j: unknown) => { if (j && typeof j === 'object') { const { token_hash: _t, ...r } = j as Record<string, unknown>; return r; } return j; };
  out.edit_history = out.edit_history.map((r) => ({ ...r, old_row: strip(r.old_row), new_row: strip(r.new_row) }));
  return out;
}

function stamp() {
  return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
}

async function deliver(files: File[]) {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare && nav.canShare({ files })) {
    try {
      await navigator.share({ files });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  for (const f of files) {
    const url = URL.createObjectURL(f);
    const a = Object.assign(document.createElement('a'), { href: url, download: f.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

export async function exportJson() {
  const tables = await fetchAll();
  const body = JSON.stringify({ format: 'gym-app-export', version: 1, app: APP_VERSION, exported_at: new Date().toISOString(), tables }, null, 1);
  await deliver([new File([body], `gym-export-${stamp()}.json`, { type: 'application/json' })]);
}

export async function exportCsv() {
  const tables = await fetchAll();
  const files = Object.entries(tables)
    .filter(([, rows]) => rows.length)
    .map(([t, rows]) => new File([toCsv(rows)], `gym-${t}-${stamp()}.csv`, { type: 'text/csv' }));
  if (!files.length) throw new Error('Nothing to export yet.');
  await deliver(files);
}
