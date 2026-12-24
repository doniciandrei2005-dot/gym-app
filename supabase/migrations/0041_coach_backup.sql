-- 0041: the weekly backup also keeps what the coach and you agreed on: injuries, dated goals, coach messages
-- (notes on Today, session debriefs) and the coach's notes. Same as 0040's backup_export plus those 4 tables.
-- Tables that don't exist yet are skipped, so this runs fine before or after 0039 and 0040.
-- Coach snapshots, suggestions, temporary plans, the coach log and coach addresses stay out: the app rebuilds
-- the snapshot, and the others are short-lived or hold key hashes.
-- Safe to run again. Deletes no rows.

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
      'foods','recipe_items','recipe_batches','food_entries','nutrition_days','nutrition_targets','intake_logs','week_plans',
      'checkins','measurements','photos','cardio_sessions','vo2max','week_actions','experiments',
      'injuries','coach_goals','coach_messages','coach_notes',
      'health_samples','health_tokens','edit_history'] loop
    if to_regclass('public.' || t) is null then continue; end if;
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

-- Check: the backup lists the new tables.
select position('coach_goals' in pg_get_functiondef('public.backup_export(text)'::regprocedure)) > 0 as "backup has coach tables";
