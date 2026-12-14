-- 0004: one id per user and morning for recovery_days.
-- The app's morning check-in and the Health sync can both create today's row, possibly while the
-- phone is offline. Both now use the same id, derived from the user and the date, so they merge.
-- Safe to run again. Deletes no rows.

-- First 32 hex digits of SHA-256("<user id>:<yyyy-mm-dd>") as a uuid (the app computes the same).
create or replace function public.day_id(u uuid, d date) returns uuid
language sql immutable as $$
  select substr(encode(sha256(convert_to(u::text || ':' || d::text, 'UTF8')), 'hex'), 1, 32)::uuid
$$;
grant execute on function public.day_id(uuid, date) to authenticated;

-- Same as in 0003, but new rows get day_id(user, date).
create or replace function public.health_rollup(p_user uuid, d date) returns void
language plpgsql security definer set search_path = public as $$
declare
  src text;
  s_start timestamptz; s_end timestamptz; s_h numeric;
  h_ms numeric; h_n int; r numeric;
begin
  select coalesce(settings #>> '{health,sleepSourceContains}', 'watch') into src
    from user_settings where user_id = p_user;
  src := coalesce(src, 'watch');

  select min(start_at), max(end_at), sum(extract(epoch from end_at - start_at)) / 3600
    into s_start, s_end, s_h
    from health_samples
   where user_id = p_user and kind = 'sleep' and deleted_at is null
     and health_is_asleep(category)
     -- Shortcuts leaves the source empty for sleep on some phones: then all sleep counts.
     and (src = '' or coalesce(source, '') = '' or source ilike '%' || src || '%')
     and local_end >  (d - 1) + time '18:00'
     and local_end <= d + time '18:00';

  if s_start is not null then
    select avg(value), count(*) into h_ms, h_n
      from health_samples
     where user_id = p_user and kind = 'hrv' and deleted_at is null
       and start_at >= s_start and start_at <= s_end;
  end if;

  select value into r from health_samples
   where user_id = p_user and kind = 'rhr' and deleted_at is null and local_start::date = d
   order by start_at desc limit 1;

  if s_h is null and h_ms is null and r is null then return; end if;

  insert into recovery_days as t (id, user_id, date, sleep_h, sleep_start, sleep_end, hrv_ms, hrv_samples, resting_hr)
  values (public.day_id(p_user, d), p_user, d, round(s_h, 2), s_start, s_end, round(h_ms, 1), nullif(h_n, 0), r)
  on conflict (user_id, date) where deleted_at is null do update set
    sleep_h     = coalesce(excluded.sleep_h, t.sleep_h),
    sleep_start = coalesce(excluded.sleep_start, t.sleep_start),
    sleep_end   = coalesce(excluded.sleep_end, t.sleep_end),
    hrv_ms      = coalesce(excluded.hrv_ms, t.hrv_ms),
    hrv_samples = coalesce(excluded.hrv_samples, t.hrv_samples),
    resting_hr  = coalesce(excluded.resting_hr, t.resting_hr)
  where (t.sleep_h, t.sleep_start, t.sleep_end, t.hrv_ms, t.hrv_samples, t.resting_hr)
        is distinct from
        (coalesce(excluded.sleep_h, t.sleep_h), coalesce(excluded.sleep_start, t.sleep_start),
         coalesce(excluded.sleep_end, t.sleep_end), coalesce(excluded.hrv_ms, t.hrv_ms),
         coalesce(excluded.hrv_samples, t.hrv_samples), coalesce(excluded.resting_hr, t.resting_hr));
end $$;

revoke all on function public.health_rollup(uuid, date) from public;
