-- 0037: a ride the Watch recorded in two parts becomes one entry (found in the 24 Dec bug test).
-- cardio_join (0035) linked one part to the ride you logged and left the other visible as an extra ride, when both
-- parts were uploaded before you logged it. Now the other untouched parts during the ride are hidden too (soft delete,
-- they stay in the database). Only for rides with a start time. Nothing else changes.
-- Before this file: 0035. Safe to run again. Deletes no rows.

create or replace function public.cardio_join(uid uuid) returns int
language plpgsql security definer set search_path = public as $$
declare c record; w record; n int := 0; timed boolean;
begin
  for c in select * from cardio_sessions s
            where s.user_id = uid and s.deleted_at is null and s.source <> 'health' and s.kind not in ('sprint', 'check')
              and (s.health_ref is null or s.health_ref like 'hr:%')
            order by s.date, s.created_at loop
    select hw.* into w from health_workouts hw
     where hw.user_id = uid and hw.deleted_at is null and hw.minutes >= 5
       and hw.name ~* 'cycl|bike|run|row|walk|hik|swim|ellip|stair|hiit|interval|cardio|jump|dance|ski'
       and workout_modality(hw.name) in (c.modality, 'other')
       -- not taken by another entry of yours, or by a Watch copy you have changed
       and not exists (select 1 from cardio_sessions o where o.user_id = uid and o.deleted_at is null and o.id <> c.id
                         and o.health_ref = 'hae:' || hw.ext_id and not (o.source = 'health' and o.kind = 'easy'))
       and case when c.started_at is not null
             then hw.start_at < coalesce(c.ended_at, c.started_at + make_interval(mins => coalesce(c.minutes, 30)::int)) and hw.end_at > c.started_at
             -- without times: same day, and about as long
             else hw.local_date = c.date and (c.minutes is null or abs(hw.minutes - c.minutes) <= 15) end
     order by hw.hr_max desc nulls last, hw.start_at limit 1;
    if not found then continue; end if;
    timed := c.started_at is not null;
    update cardio_sessions set deleted_at = now(), updated_at = now()
     where user_id = uid and deleted_at is null and id <> c.id and health_ref = 'hae:' || w.ext_id and source = 'health' and kind = 'easy';
    update cardio_sessions set
        health_ref = 'hae:' || w.ext_id,
        started_at = coalesce(started_at, w.start_at), ended_at = coalesce(ended_at, w.end_at),
        minutes = coalesce(minutes, w.minutes), hr_avg = coalesce(hr_avg, round(w.hr_avg)::int),
        hr_peak = coalesce(hr_peak, round(w.hr_max)::int), kcal_active = coalesce(kcal_active, round(w.active_kcal)::int),
        updated_at = now()
     where id = c.id returning * into c;
    -- 0037: the Watch stopped and started again during this ride. Its other untouched copies are the same ride.
    update cardio_sessions o set deleted_at = now(), updated_at = now()
     where o.user_id = uid and o.deleted_at is null and o.id <> c.id and o.source = 'health' and o.kind = 'easy'
       and o.modality = c.modality and timed and o.started_at < c.ended_at
       and coalesce(o.ended_at, o.started_at + make_interval(mins => coalesce(o.minutes, 0)::int)) > c.started_at;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.cardio_join(uuid) from public, anon, authenticated;

-- Check: the function has the new part.
select position('0037' in pg_get_functiondef('public.cardio_join(uuid)'::regprocedure)) > 0 as "split rides joined";
