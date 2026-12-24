import { describe, expect, it } from 'vitest';
import { nextUp, type Todo, type TodoKey } from './nextup';

const t = (key: TodoKey, state: Todo['state'] = 'todo'): Todo => ({ key, label: key, state });
const at = (hour: number, ask = false, running = false) => ({ hour, ask, running });

describe('next up', () => {
  it('goes through the day in order and drops what does not apply', () => {
    const r = nextUp([t('creatine'), t('ride'), null, t('session'), false, t('weigh')], at(8));
    expect(r.first?.key).toBe('weigh');
    expect(r.then.map((x) => x.key)).toEqual(['session', 'ride', 'creatine']);
  });
  it('puts a running session first, and the check-in first when the numbers look off', () => {
    expect(nextUp([t('weigh'), t('session')], at(8, false, true)).first?.key).toBe('session');
    expect(nextUp([t('weigh'), t('checkin')], at(8, true)).first?.key).toBe('checkin');
  });
  it('moves an unanswered check-in to the end in the afternoon', () => {
    expect(nextUp([t('checkin'), t('session'), t('creatine')], at(16)).then.map((x) => x.key)).toEqual(['creatine', 'checkin']);
  });
  it('never pushes a session on a rest day, and collects what is done', () => {
    const r = nextUp([t('session', 'soft'), t('weigh', 'done'), t('creatine', 'done')], at(12));
    expect(r.first).toBeNull();
    expect(r.then.map((x) => x.key)).toEqual(['session']);
    expect(r.done.map((x) => x.key)).toEqual(['weigh', 'creatine']);
  });
});
