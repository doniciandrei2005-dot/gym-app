-- The morning verdict on the server (used by the morning notification and the Shortcut) gets the app's rule from
-- 0.70.1: a morning with only a daytime resting heart rate has no score and no "Rest today" from it.
-- Same function as in 0010 apart from that one block. Changes no rows. Safe to run again. Needs 0028 and 0033 (columns).
create or replace function public.health_verdict(u uuid, d date) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  s jsonb := coalesce((select settings -> 'recovery' from user_settings where user_id = u and deleted_at is null limit 1), '{}');
  n_days int := rv_num(s, 'baselineDays', 30);
  w_h float8 := coalesce((s #>> '{weights,hrv}')::float8, 0.55);
  w_r float8 := coalesce((s #>> '{weights,restingHr}')::float8, 0.45);
  w_s float8 := coalesce((s #>> '{weights,sleep}')::float8, 0);
  target float8 := rv_num(s, 'sleepTargetH', 8);
  centre float8 := rv_num(s, 'scoreCentre', 58);
  scale float8 := rv_num(s, 'scoreScale', 29);
  short_h float8 := rv_num(s, 'shortSleepH', 7);
  rest_score float8 := rv_num(s, 'restScoreBelow', 40);
  rest_rhr float8 := rv_num(s, 'restRestingHrAbove', null);
  t_hrv float8 := rv_num(s, 'reduceHrvBelow', null);
  above float8 := rv_num(s, 'reduceRestingHrAboveMean', 3);
  within float8 := rv_num(s, 'reduceClearRestingHrWithin', 2);
  rest_after int := rv_num(s, 'restAfterReduceMornings', 3);
  rest_sleep float8 := rv_num(s, 'restSleepBelowH', 5);
  r recovery_days; p recovery_days; b record; bi record;
  el boolean; ign boolean; sc int; num float8 := 0; den float8 := 0; part float8;
  flag_on boolean := false; run int := 0; m float8; di date; verdict text := 'train'; reason text;
begin
  select * into r from recovery_days where user_id = u and date = d and deleted_at is null limit 1;
  if r.id is null or (coalesce(r.hrv_ms, 0) = 0 and coalesce(r.resting_hr, 0) = 0 and coalesce(r.sleep_h, 0) = 0 and r.illness is null) then
    return jsonb_build_object('verdict', 'unknown', 'label', 'No data yet', 'score', null);
  end if;
  -- No sleep, HRV or sleeping heart rate (Watch off or not synced): the daytime resting HR can't be scored (0042).
  if coalesce(r.sleep_h, 0) = 0 and coalesce(r.hrv_ms, 0) = 0 and coalesce(r.resting_hr, 0) > 0 and coalesce(r.rhr_samples, 0) < 40
     and coalesce(r.illness, 'none') = 'none' then
    return jsonb_build_object('verdict', case when r.feel <= 2 then 'reduce' else 'train' end, 'score', null,
      'reason', 'No sleep or HRV from last night', 'eligible', rv_eligible(u, d), 'hrv_ignored', false,
      'label', case when r.feel <= 2 then 'Go lighter today' else 'Go by how you feel' end);
  end if;
  select * into b from rv_base(u, d, n_days);
  el := rv_eligible(u, d);
  ign := rv_artifact(r.hrv_ms, r.resting_hr, b.lm, b.ls, b.rm);

  -- Score: centre + scale x weighted z, clamped; needs HRV or resting HR.
  if r.hrv_ms > 0 and b.lm is not null and not ign then
    part := greatest(-3, least(3, (ln(r.hrv_ms) - b.lm) / b.ls)); num := num + w_h * part; den := den + w_h; end if;
  if r.resting_hr > 0 and b.rm is not null then
    part := greatest(-3, least(3, -(r.resting_hr - b.rm) / b.rs)); num := num + w_r * part; den := den + w_r; end if;
  if den > 0 then
    if r.sleep_h > 0 and w_s > 0 then
      part := greatest(-3, least(3, (r.sleep_h - target) / b.ssd)); num := num + w_s * part; den := den + w_s; end if;
    sc := round(greatest(0, least(100, centre + scale * num / den))::numeric);
  end if;

  -- Reduce flag over the last 30 days.
  if t_hrv is not null then
    for i in reverse 30..0 loop
      di := d - i;
      select * into p from recovery_days where user_id = u and date = di and deleted_at is null limit 1;
      if p.hrv_ms > 0 and p.resting_hr > 0 and rv_eligible(u, di) then
        select * into bi from rv_base(u, di, n_days);
        m := rv_prev_rhr(u, di);
        if not rv_artifact(p.hrv_ms, p.resting_hr, bi.lm, bi.ls, bi.rm) and m is not null then
          if not flag_on then
            if p.hrv_ms < t_hrv and p.resting_hr > m + above and exists (
                select 1 from recovery_days q where q.user_id = u and q.date = di - 1 and q.deleted_at is null
                   and q.hrv_ms > 0 and q.hrv_ms < t_hrv and rv_eligible(u, di - 1)) then flag_on := true; end if;
          elsif p.hrv_ms >= t_hrv and abs(p.resting_hr - m) <= within then
            flag_on := false;
          end if;
        end if;
      end if;
      run := case when flag_on then run + 1 else 0 end;
    end loop;
  end if;

  if r.illness = 'fever_aches_chest' then verdict := 'rest'; reason := 'Fever, aches or chest symptoms';
  elsif rest_sleep is not null and r.sleep_h is not null and r.sleep_h < rest_sleep then verdict := 'rest'; reason := format('Slept under %s h', rest_sleep);
  elsif el and rest_rhr is not null and r.resting_hr > rest_rhr and sc is not null and sc < rest_score then verdict := 'rest'; reason := 'Resting HR high and score low';
  elsif flag_on and run >= rest_after then verdict := 'rest'; reason := format('Reduce flag on %s mornings in a row', run);
  elsif flag_on then verdict := 'reduce'; reason := 'HRV low two mornings with resting HR up';
  elsif (r.sleep_h is not null and r.sleep_h < short_h) or r.illness = 'cold_above_neck' then verdict := 'train_excluded';
    reason := case when r.illness = 'cold_above_neck' then 'Cold above the neck' else format('Slept under %s h', short_h) end;
  end if;
  return jsonb_build_object('verdict', verdict, 'score', sc, 'reason', reason, 'eligible', el, 'hrv_ignored', ign,
    'label', case verdict when 'train' then 'Good to train' when 'train_excluded' then 'Train, but it won''t count'
      when 'reduce' then 'Go lighter today' when 'rest' then 'Rest today' end);
end $$;
revoke all on function public.health_verdict(uuid, date) from public;
