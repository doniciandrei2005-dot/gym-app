-- 0030: the same reading sent twice with different last digits (16 Dec).
-- The Shortcut and Health Auto Export write the same Apple Watch reading with different rounding
-- (100.6140458798563 vs 100.61404587985632), so the unique index saw two readings and some nights
-- averaged a reading twice (HRV off by up to 11 ms).
-- Changes:
--  - New rows: a reading whose time, source and stage match a shown row and whose value differs by less
--    than 0.001 is skipped.
--  - Existing copies are hidden (deleted_at set, nothing removed); the oldest row of each group stays.
--  - Every morning with sleep readings is worked out again.
-- Safe to run again.

create or replace function public.health_samples_skip_twin() returns trigger
language plpgsql as $$
begin
  if new.value is not null and exists (
       select 1 from public.health_samples t
        where t.user_id = new.user_id and t.kind = new.kind and t.start_at = new.start_at
          and coalesce(t.end_at, t.start_at) = coalesce(new.end_at, new.start_at)
          and coalesce(t.source, '') = coalesce(new.source, '') and coalesce(t.category, '') = coalesce(new.category, '')
          and t.deleted_at is null and t.value is not null and abs(t.value - new.value) < 0.001) then
    return null;
  end if;
  return new;
end $$;

-- Runs after health_samples_clean_source (triggers fire in name order), so the source is already clean.
drop trigger if exists health_samples_skip_twin on public.health_samples;
create trigger health_samples_skip_twin before insert on public.health_samples
  for each row execute function public.health_samples_skip_twin();

-- Hide every shown row that has an older shown twin.
update public.health_samples h set deleted_at = now()
 where h.deleted_at is null and h.value is not null
   and exists (select 1 from public.health_samples t
                where t.user_id = h.user_id and t.kind = h.kind and t.start_at = h.start_at
                  and coalesce(t.end_at, t.start_at) = coalesce(h.end_at, h.start_at)
                  and coalesce(t.source, '') = coalesce(h.source, '') and coalesce(t.category, '') = coalesce(h.category, '')
                  and t.deleted_at is null and t.value is not null and abs(t.value - h.value) < 0.001
                  and (t.created_at, t.id) < (h.created_at, h.id));

-- Recalculate every morning that has sleep readings.
do $$
declare x record;
begin
  for x in select distinct user_id, case when local_end::time > time '18:00' then local_end::date + 1 else local_end::date end d
             from public.health_samples where deleted_at is null and kind = 'sleep' and local_end is not null loop
    perform public.health_rollup(x.user_id, x.d);
  end loop;
end $$;

select date, round(hrv_ms) hrv, hrv_samples, resting_hr rhr, rhr_samples from public.recovery_days
 where deleted_at is null and date >= date '2026-12-02' order by date;
