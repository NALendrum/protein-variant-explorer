// AI narration for gallery variants (ADR 0002, issue #28): fact in, checked
// words out. Pure apart from its three injected ports (model, cache, facts),
// so every branch is tested with fakes and no inference (research #26).

import { GALLERY, type GalleryEntry } from '../src/gallery';
import { unsupportedClaims } from '../src/guardrail';

/** Research #26: low invention, 128k context, ~23 neurons a call. */
export const MODEL_ID = '@cf/mistralai/mistral-small-3.1-24b-instruct';

/** How long a refused variant waits before the model is asked again. */
export const REFUSAL_TTL_S = 60 * 60;

export interface Message { role: 'system' | 'user'; content: string }

/** A swappable provider (CONTEXT decision 15): Workers AI today. */
export interface TextModel {
  id: string;
  generate(messages: Message[]): Promise<string>;
}

/** The slice of Workers KV this needs. */
export interface KvStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export type UnavailableReason = 'quota' | 'guardrail' | 'model-error' | 'facts-error';

export type NarrationResult =
  | { status: 'ok'; narration: string; model: string; cached: boolean }
  | { status: 'unavailable'; reason: UnavailableReason; claims?: string[] }
  | { status: 'unknown-variant' };

export const cacheKey = (model: string, variant: string) => `v1:${model}:${variant}`;
const refusalKey = (model: string, variant: string) => `${cacheKey(model, variant)}:refused`;

export function buildMessages(facts: unknown): Message[] {
  return [
    {
      role: 'system',
      content:
        'You reword a short list of facts about one protein change for a curious learner (a student, not a patient). ' +
        'Write 3 to 4 plain sentences. Use only the facts given: add no disease, gene, number, database, mechanism or ' +
        'outcome that is not in them, and do not explain why the change matters beyond what they say. ' +
        'Keep every number exactly as given. Call the AlphaMissense score and the AlphaFold shape predictions, never ' +
        'measurements. Give no medical advice. Reply with the sentences only.',
    },
    { role: 'user', content: `Facts:\n${JSON.stringify(facts, null, 2)}` },
  ];
}

const isQuotaError = (e: unknown) => /\b3036\b|\b3040\b|\b429\b|neurons/i.test(String((e as Error)?.message ?? e));

export async function narrate(
  variant: string,
  deps: { model: TextModel; kv: KvStore; loadFacts: (entry: GalleryEntry) => Promise<unknown> },
): Promise<NarrationResult> {
  const entry = GALLERY.find(e => e.id === variant);
  if (!entry) return { status: 'unknown-variant' };
  const { model, kv } = deps;

  const cached = await kv.get(cacheKey(model.id, variant));
  if (cached) return { status: 'ok', narration: cached, model: model.id, cached: true };
  if (await kv.get(refusalKey(model.id, variant))) return { status: 'unavailable', reason: 'guardrail' };

  let facts: unknown;
  try {
    facts = await deps.loadFacts(entry);
  } catch (e) {
    console.error(`narration facts for ${variant}:`, (e as Error)?.message ?? e); // for wrangler tail
    return { status: 'unavailable', reason: 'facts-error' };
  }

  let text: string;
  try {
    text = (await model.generate(buildMessages(facts))).trim();
  } catch (e) {
    return { status: 'unavailable', reason: isQuotaError(e) ? 'quota' : 'model-error' };
  }
  if (!text) return { status: 'unavailable', reason: 'model-error' };

  // The guardrail is the gate: only text that adds nothing is cached or shown.
  const claims = unsupportedClaims(facts, text);
  if (claims.length) {
    // A marker only: no model words are ever stored unless they passed.
    await kv.put(refusalKey(model.id, variant), 'refused', { expirationTtl: REFUSAL_TTL_S });
    return { status: 'unavailable', reason: 'guardrail', claims: claims.map(c => c.token) };
  }
  await kv.put(cacheKey(model.id, variant), text);
  return { status: 'ok', narration: text, model: model.id, cached: false };
}

/** Workers AI behind the TextModel port. Low temperature and a fixed seed, per research #26. */
export function workersAiModel(ai: { run(model: string, input: unknown): Promise<unknown> }, id = MODEL_ID): TextModel {
  return {
    id,
    async generate(messages) {
      const out = await ai.run(id, { messages, max_tokens: 300, temperature: 0.1, seed: 7 }) as { response?: unknown };
      return typeof out?.response === 'string' ? out.response : '';
    },
  };
}
