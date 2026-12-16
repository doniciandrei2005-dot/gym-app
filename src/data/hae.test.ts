import { describe, it, expect } from 'vitest';
import { haeSetupLink } from './body';

describe('Health Auto Export setup link', () => {
  it('fills the REST automation with both headers, unsummarized JSON, every 15 min', () => {
    const link = haeSetupLink('https://x.supabase.co/rest/v1/rpc/health_ingest_hae', 'sb_publishable_abc', 'f00d');
    expect(link.startsWith('com.HealthExport://automation?')).toBe(true);
    const q = new URLSearchParams(link.split('?')[1]);
    expect(q.get('url')).toBe('https://x.supabase.co/rest/v1/rpc/health_ingest_hae');
    expect(q.get('headers')).toBe('apikey,sb_publishable_abc,x-health-token,f00d');
    expect(q.get('name')).toBe('Gym app');
    expect(link).not.toContain('+');
    expect(q.get('aggregatedata')).toBe('false');
    expect(q.get('format')).toBe('json');
    expect(q.get('syncquantity')).toBe('15');
    expect(q.get('enabled')).toBe('true');
  });
});
