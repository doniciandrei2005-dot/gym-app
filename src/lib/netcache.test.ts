import { beforeEach, describe, expect, it, vi } from 'vitest';

// The speed-ups are off in the app for now (guard.ts); the code is still tested with them on.
vi.mock('./guard', () => ({ fast: () => true }));
import { dropAnswers, keepingFetch, KEEP_MS, refreshAnswers } from './netcache';

const U = 'https://x.supabase.co/rest/v1/';
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
beforeEach(() => { dropAnswers(); vi.useRealTimers(); });

describe('keepingFetch', () => {
  it('asks once for the same rows, also when asked at the same time', async () => {
    const real = vi.fn(async () => json([1]));
    const f = keepingFetch(real as unknown as typeof fetch);
    const [a, b] = await Promise.all([f(`${U}sets?select=id`), f(`${U}sets?select=id`)]);
    expect([await a.json(), await b.json(), await (await f(`${U}sets?select=id`)).json()]).toEqual([[1], [1], [1]]);
    expect(real).toHaveBeenCalledTimes(1);
    await f(`${U}sets?select=id&offset=1000`);
    expect(real).toHaveBeenCalledTimes(2);
  });
  it('asks again after a change, and never keeps an answer from during it', async () => {
    const real = vi.fn(async () => json([1]));
    const f = keepingFetch(real as unknown as typeof fetch);
    await f(`${U}sets?select=id`);
    let done!: () => void;
    real.mockImplementationOnce(() => new Promise((r) => { done = () => r(json([], 201)); }));
    const write = f(`${U}sets`, { method: 'POST' });
    await f(`${U}sets?select=id`);
    done(); await write;
    await f(`${U}sets?select=id`);
    expect(real).toHaveBeenCalledTimes(4);
  });
  it('drops only what a change touches, joined tables too', async () => {
    const real = vi.fn(async () => json([1]));
    const f = keepingFetch(real as unknown as typeof fetch);
    const sets = `${U}sets?select=id%2Csessions!inner(date)`, foods = `${U}foods?select=id`;
    await f(sets); await f(foods);
    await f(`${U}food_entries`, { method: 'POST' });
    await f(sets); await f(foods);
    expect(real).toHaveBeenCalledTimes(3);
    await f(`${U}sessions?id=eq.1`, { method: 'PATCH' });
    await f(sets); await f(foods);
    expect(real).toHaveBeenCalledTimes(5);
    await f(`${U}rpc/health_ingest`, { method: 'POST' });
    await f(sets); await f(foods);
    expect(real).toHaveBeenCalledTimes(8);
  });
  it('keeps answers when only the settings or the coach copy were saved', async () => {
    const real = vi.fn(async () => json([1]));
    const f = keepingFetch(real as unknown as typeof fetch);
    await f(`${U}sets?select=id`);
    await f(`${U}coach_snapshots?on_conflict=user_id`, { method: 'POST' });
    await f(`${U}sets?select=id`);
    expect(real).toHaveBeenCalledTimes(2);
  });
  it('never keeps settings, errors or failed requests', async () => {
    const real = vi.fn(async () => json([1]));
    const f = keepingFetch(real as unknown as typeof fetch);
    await f(`${U}user_settings?select=settings`); await f(`${U}user_settings?select=settings`);
    expect(real).toHaveBeenCalledTimes(2);
    real.mockResolvedValueOnce(json({ message: 'no' }, 500));
    expect((await f(`${U}foods?select=id`)).status).toBe(500);
    expect((await f(`${U}foods?select=id`)).status).toBe(200);
    real.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(f(`${U}steps?select=id`)).rejects.toThrow('Failed to fetch');
    expect((await f(`${U}steps?select=id`)).status).toBe(200);
  });
  it('asks again after a few minutes and after a refresh', async () => {
    vi.useFakeTimers({ now: 1e12 });
    const real = vi.fn(async () => json([1]));
    const f = keepingFetch(real as unknown as typeof fetch);
    await f(`${U}sets?select=id`);
    vi.setSystemTime(1e12 + KEEP_MS + 1);
    await f(`${U}sets?select=id`);
    expect(real).toHaveBeenCalledTimes(2);
    refreshAnswers(); await f(`${U}sets?select=id`);
    refreshAnswers(); await f(`${U}sets?select=id`); // the same moment: shared
    expect(real).toHaveBeenCalledTimes(3);
  });
});
