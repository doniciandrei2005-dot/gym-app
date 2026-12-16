-- 0027: one reading, one row, whichever app sent it (16 Dec).
-- The Shortcut writes the device as "Andrei's Apple Watch" with a normal space, Health Auto Export with a
-- non-breaking space, and the Shortcut sends sleep with no source at all. The unique index includes the source,
-- so the same reading was stored twice (sleeping HR, resting HR, sleep stages).
-- Changes:
--  - New rows: odd spaces in the source become normal spaces before saving, so repeats are skipped as before.
--  - Existing copies are hidden (deleted_at set, nothing removed): a reading whose source differs only by its
--    spaces, or has no source while the same reading with a source exists, keeps one row.
--  - Every morning with sleep readings is worked out again.
-- Safe to run again.

create or replace function public.health_clean_source(s text) returns text
language sql immutable parallel safe as $$
  select nullif(btrim(regexp_replace(translate(s, chr(160) || chr(8239) || chr(8201) || chr(8199), '    '), '\s+', ' ', 'g')), '')
$$;

create or replace function public.health_samples_clean_source() returns trigger
language plpgsql as $$
begin
  new.source := health_clean_source(new.source);
  return new;
end $$;

-- Insert only: an update (such as hiding a copy) must not rename the row onto its twin.
drop trigger if exists health_samples_clean_source on public.health_samples;
create trigger health_samples_clean_source before insert on public.health_samples
  for each row execute function public.health_samples_clean_source();

-- 1. Copies whose source differs only by spaces: hide the odd-spaced one when the clean twin is shown.
update public.health_samples h set deleted_at = now()
 where h.deleted_at is null and h.source is distinct from health_clean_source(h.source)
   and exists (select 1 from public.health_samples t
                where t.user_id = h.user_id and t.kind = h.kind and t.start_at = h.start_at
                  and coalesce(t.end_at, t.start_at) = coalesce(h.end_at, h.start_at)
                  and coalesce(t.category, '') = coalesce(h.category, '') and coalesce(t.value, -1) = coalesce(h.value, -1)
                  and t.source = health_clean_source(h.source) and t.deleted_at is null);

-- 2. The rest: clean the source in place when no row (shown or hidden) already has the clean name.
update public.health_samples h set source = health_clean_source(h.source)
 where h.deleted_at is null and h.source is distinct from health_clean_source(h.source)
   and not exists (select 1 from public.health_samples t
                where t.user_id = h.user_id and t.kind = h.kind and t.start_at = h.start_at
                  and coalesce(t.end_at, t.start_at) = coalesce(h.end_at, h.start_at)
                  and coalesce(t.category, '') = coalesce(h.category, '') and coalesce(t.value, -1) = coalesce(h.value, -1)
                  and coalesce(t.source, '') = coalesce(health_clean_source(h.source), ''));

-- 3. Readings with no source when the same reading with a source is shown: hide the one without.
update public.health_samples h set deleted_at = now()
 where h.deleted_at is null and coalesce(h.source, '') = ''
   and exists (select 1 from public.health_samples t
                where t.user_id = h.user_id and t.kind = h.kind and t.start_at = h.start_at
                  and coalesce(t.end_at, t.start_at) = coalesce(h.end_at, h.start_at)
                  and coalesce(t.category, '') = coalesce(h.category, '') and coalesce(t.value, -1) = coalesce(h.value, -1)
                  and coalesce(t.source, '') <> '' and t.deleted_at is null);

-- Recalculate every morning that has sleep readings.
do $$
declare x record;
begin
  for x in select distinct user_id, case when local_end::time > time '18:00' then local_end::date + 1 else local_end::date end d
             from public.health_samples where deleted_at is null and kind = 'sleep' and local_end is not null loop
    perform public.health_rollup(x.user_id, x.d);
  end loop;
end $$;

select date, sleep_h, round(hrv_ms) hrv, resting_hr rhr from public.recovery_days
 where deleted_at is null order by date desc limit 5;
