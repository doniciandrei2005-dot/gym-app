import { describe, it, expect } from 'vitest';
import { haeSetupLink } from './body';

describe('Health Auto Export setup link', () => {
  it('fills the REST automation with both headers, JSON, every 15 min', () => {
    const link = haeSetupLink('https://x.supabase.co/rest/v1/rpc/health_ingest_hae', 'sb_publishable_abc', 'f00d', 'sleep');
    expect(link.startsWith('com.HealthExport://automation?')).toBe(true);
    const q = new URLSearchParams(link.split('?')[1]);
    expect(q.get('url')).toBe('https://x.supabase.co/rest/v1/rpc/health_ingest_hae');
    expect(q.get('headers')).toBe('apikey,sb_publishable_abc,x-health-token,f00d');
    expect(q.get('name')).toBe('Gym sleep');
    expect(link).not.toContain('+');
    expect(q.get('aggregatedata')).toBe('false');
    expect(q.get('format')).toBe('json');
    expect(q.get('syncquantity')).toBe('15');
    expect(q.get('enabled')).toBe('true');
  });
  it('summary automation is minute summaries, sleep automation is raw', () => {
    const a = new URLSearchParams(haeSetupLink('u', 'k', 't', 'summary').split('?')[1]);
    expect([a.get('aggregatedata'), a.get('interval'), a.get('name')]).toEqual(['true', 'minutes', 'Gym app']);
    const b = new URLSearchParams(haeSetupLink('u', 'k', 't', 'sleep').split('?')[1]);
    expect([b.get('aggregatedata'), b.get('interval'), b.get('name')]).toEqual(['false', null, 'Gym sleep']);
  });
  it('extras automation is daily summaries synced hourly', () => {
    const c = new URLSearchParams(haeSetupLink('u', 'k', 't', 'extras').split('?')[1]);
    expect([c.get('aggregatedata'), c.get('interval'), c.get('name'), c.get('syncinterval'), c.get('syncquantity')])
      .toEqual(['true', 'days', 'Gym extras', 'hours', '1']);
  });
  it('workouts automation sends Watch workouts', () => {
    const w = new URLSearchParams(haeSetupLink('u', 'k', 't', 'workouts').split('?')[1]);
    expect([w.get('datatype'), w.get('name'), w.get('headers')]).toEqual(['workouts', 'Gym workouts', 'apikey,k,x-health-token,t']);
  });
});
