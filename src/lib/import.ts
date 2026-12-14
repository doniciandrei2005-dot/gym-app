import { supabase } from './supabase';
import { USER_TABLES } from './tables';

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
