-- 0006: weekly backup from an iPhone Shortcut to iCloud Drive.
-- A separate "backup" key (same table as the Health keys, scope column) lets a Shortcut download
-- everything as one JSON file in the app's export format, re-importable in Settings > Import.
-- Adds a column with a default and a function; no row is changed or deleted.

alter table public.health_tokens add column if not exists scope text not null default 'health';
do $$ begin
  alter table public.health_tokens add constraint health_tokens_scope_check check (scope in ('health', 'backup'));
exception when duplicate_object then null; end $$;

create or replace function public.backup_export(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid; tok uuid; t text; rows jsonb; out jsonb := '{}';
begin
  select id, user_id into tok, uid from health_tokens
   where token_hash = health_token_hash(coalesce(p_token, ''))
     and scope = 'backup' and revoked_at is null and deleted_at is null;
  if uid is null then
    raise exception 'Unknown or revoked backup key' using errcode = '28000';
  end if;
  update health_tokens set last_used_at = now() where id = tok;
  -- Same tables and order as src/lib/tables.ts (USER_TABLES); soft-deleted rows included, like the app's export.
  foreach t in array array['user_settings','exercises','exercise_aliases','program_versions','template_slots',
      'sessions','sets','e1rm_points','weigh_ins','recovery_days','steps','trips','party_days',
      'health_samples','health_tokens','edit_history'] loop
    if t = 'edit_history' then
      -- Key hashes also sit in the edit history of health_tokens: leave them out there too.
      select coalesce(jsonb_agg(jsonb_set(jsonb_set(to_jsonb(x), '{old_row}', x.old_row - 'token_hash'), '{new_row}', x.new_row - 'token_hash') order by x.id), '[]')
        into rows from edit_history x where x.user_id = uid;
    else
      execute format('select coalesce(jsonb_agg(to_jsonb(x) - ''token_hash'' order by x.id), ''[]'') from %I x where x.user_id = $1', t)
        into rows using uid;
    end if;
    out := out || jsonb_build_object(t, rows);
  end loop;
  return jsonb_build_object('format', 'gym-app-export', 'version', 1, 'app', 'backup-shortcut',
    'exported_at', now(), 'tables', out);
end $$;

revoke all on function public.backup_export(text) from public;
grant execute on function public.backup_export(text) to anon, authenticated;
