import { describe, expect, it, vi } from 'vitest';
import { MODEL_ID, REFUSAL_TTL_S, buildMessages, cacheKey, narrate, type KvStore, type TextModel } from './narration';

const FACTS = {
  variant: 'HBB p.Glu6Val', gene: 'HBB', position: 6,
  from: { residue: 'glutamate', character: 'negatively charged' },
  to: { residue: 'valine', character: 'oily' },
  alphaMissense: { score: 0.223, class: 'likely benign', standing: 'prediction' },
  clinvar: ['pathogenic', 'protective'], structure: 'AlphaFold prediction',
};
const GOOD = 'In HBB, building block 6 changes from glutamate to valine. AlphaMissense predicts 0.22, likely benign.';
const BAD = 'This change causes malaria resistance, measured at 0.9.';

function fakeKv(seed: Record<string, string> = {}) {
  const store = new Map(Object.entries(seed));
  const puts: Array<{ key: string; value: string; ttl?: number }> = [];
  const kv: KvStore = {
    get: async k => store.get(k) ?? null,
    put: async (k, v, o) => { store.set(k, v); puts.push({ key: k, value: v, ttl: o?.expirationTtl }); },
  };
  return { kv, store, puts };
}
const fakeModel = (out: string | Error) => {
  const generate = vi.fn(async () => { if (out instanceof Error) throw out; return out; });
  return { model: { id: MODEL_ID, generate } satisfies TextModel, generate };
};
const loadFacts = async () => FACTS;

describe('narrate', () => {
  it('serves only gallery variants', async () => {
    const { model, generate } = fakeModel(GOOD);
    expect(await narrate('brca1-c61g', { model, kv: fakeKv().kv, loadFacts })).toEqual({ status: 'unknown-variant' });
    expect(generate).not.toHaveBeenCalled();
  });

  it('returns a cached narration without calling the model', async () => {
    const { model, generate } = fakeModel(GOOD);
    const { kv } = fakeKv({ [cacheKey(MODEL_ID, 'hbb-sickle')]: GOOD });
    expect(await narrate('hbb-sickle', { model, kv, loadFacts })).toEqual({
      status: 'ok', narration: GOOD, model: MODEL_ID, cached: true,
    });
    expect(generate).not.toHaveBeenCalled();
  });

  it('generates, checks, caches and returns a faithful narration', async () => {
    const { model } = fakeModel(`  ${GOOD}\n`);
    const { kv, store } = fakeKv();
    expect(await narrate('hbb-sickle', { model, kv, loadFacts })).toEqual({
      status: 'ok', narration: GOOD, model: MODEL_ID, cached: false,
    });
    expect(store.get(cacheKey(MODEL_ID, 'hbb-sickle'))).toBe(GOOD);
  });

  it('refuses a narration the guardrail flags, and never caches or returns its text', async () => {
    const { model } = fakeModel(BAD);
    const { kv, puts } = fakeKv();
    const out = await narrate('hbb-sickle', { model, kv, loadFacts });
    expect(out).toMatchObject({ status: 'unavailable', reason: 'guardrail' });
    expect(JSON.stringify(out)).not.toContain('malaria resistance');
    expect((out as { claims: string[] }).claims).toEqual(expect.arrayContaining(['measured', '0.9']));
    expect(puts.some(p => p.value.includes('malaria'))).toBe(false);
  });

  it('remembers a refusal for a while, so a flagged variant cannot spend the quota on every request', async () => {
    const { model, generate } = fakeModel(BAD);
    const { kv, puts } = fakeKv();
    await narrate('hbb-sickle', { model, kv, loadFacts });
    expect(puts.find(p => p.ttl)?.ttl).toBe(REFUSAL_TTL_S);
    const again = await narrate('hbb-sickle', { model, kv, loadFacts });
    expect(again).toMatchObject({ status: 'unavailable', reason: 'guardrail' });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('falls back on a spent daily allowance (Workers AI 3036)', async () => {
    const { model } = fakeModel(new Error('3036: You have used up your daily free allocation of 10,000 neurons'));
    const { kv, puts } = fakeKv();
    expect(await narrate('hbb-sickle', { model, kv, loadFacts })).toEqual({ status: 'unavailable', reason: 'quota' });
    expect(puts).toEqual([]);
  });

  it('falls back on any other model failure', async () => {
    const { model } = fakeModel(new Error('boom'));
    expect(await narrate('hbb-sickle', { model, kv: fakeKv().kv, loadFacts })).toEqual({ status: 'unavailable', reason: 'model-error' });
  });

  it('falls back when the facts cannot be fetched, without calling the model', async () => {
    const { model, generate } = fakeModel(GOOD);
    const out = await narrate('hbb-sickle', { model, kv: fakeKv().kv, loadFacts: async () => { throw new Error('Ensembl down'); } });
    expect(out).toEqual({ status: 'unavailable', reason: 'facts-error' });
    expect(generate).not.toHaveBeenCalled();
  });
});

describe('buildMessages', () => {
  const [system, user] = buildMessages(FACTS);

  it('gives the model the facts and nothing else to work from', () => {
    expect(user.role).toBe('user');
    expect(user.content).toContain(JSON.stringify(FACTS, null, 2));
  });

  it('tells it to reword only, for a learner, with no medical advice', () => {
    expect(system.role).toBe('system');
    expect(system.content).toMatch(/only/i);
    expect(system.content).toMatch(/learner|student/i);
    expect(system.content).toMatch(/medical advice/i);
    expect(system.content).toMatch(/prediction/i);
  });
});

describe('cacheKey', () => {
  it('follows the v1:<model>:<variant> scheme from research #26', () => {
    expect(cacheKey('@cf/x/y', 'hbb-sickle')).toBe('v1:@cf/x/y:hbb-sickle');
  });
});
