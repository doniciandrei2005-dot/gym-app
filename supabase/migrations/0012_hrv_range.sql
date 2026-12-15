-- 0012: HRV readings outside 5-250 ms are ignored (15 Dec). Another app writes one HRV reading per night in a
-- different unit (5,000-32,000), which was averaged in with the Watch's readings and pushed "normal" to ~3,900 ms.
-- Run after 0011. No rows are deleted: the readings stay in health_samples; each morning's HRV is worked out again.

create or replace function public.health_rollup(p_user uuid, d date) returns void
language plpgsql security definer set search_path = public as $$
declare
  src text;
  s_start timestamptz; s_end timestamptz; s_h numeric;
  h_ms numeric; h_n int; r numeric; r_sleep numeric;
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
       and value between 5 and 250   -- 0012: other apps write HRV in other units (thousands); ignore those
       and start_at >= s_start and start_at <= s_end;
    -- Resting HR (0011): mean of the 5 lowest heart-rate readings while asleep, like sleep-based apps.
    select avg(value) into r_sleep from (
      select value from health_samples
       where user_id = p_user and kind = 'shr' and deleted_at is null
         and start_at >= s_start and start_at <= s_end
       order by value limit 5) x
    having count(*) >= 5;
  end if;

  select value into r from health_samples
   where user_id = p_user and kind = 'rhr' and deleted_at is null and local_start::date = d
   order by start_at desc limit 1;
  -- Sleeping resting HR first; the Watch's own Resting Heart Rate only when there is none.
  r := coalesce(round(r_sleep, 1), r);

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

-- Recalculate every morning that has sleep or HRV readings. A morning whose HRV came only from bad readings is
-- cleared first (the rollup never clears a value on its own).
update public.recovery_days set hrv_ms = null, hrv_samples = null
 where deleted_at is null and hrv_ms > 250;
do $$
declare x record;
begin
  for x in select distinct user_id, case when local_end::time > time '18:00' then local_end::date + 1 else local_end::date end d
             from public.health_samples where deleted_at is null and kind = 'sleep' and local_end is not null loop
    perform public.health_rollup(x.user_id, x.d);
  end loop;
end $$;

select date, round(hrv_ms) hrv, hrv_samples n, resting_hr rhr from public.recovery_days
 where deleted_at is null order by date desc limit 10;
