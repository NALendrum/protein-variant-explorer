// How AI narration appears beside the facts (ADR 0002, issue #29): tagged
// "AI-worded", never replacing the fact list, and never silent when absent.

export type NarrationView =
  | { status: 'ok'; narration: string; model: string; cached: boolean }
  | { status: 'unavailable'; reason: 'quota' | 'guardrail' | 'model-error' | 'facts-error' | 'network' };

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const WHY: Record<Extract<NarrationView, { status: 'unavailable' }>['reason'], string> = {
  quota: 'today\u2019s free allowance for the AI model is used up',
  guardrail: 'the AI\u2019s wording added something the facts don\u2019t say, so it was not shown',
  'model-error': 'the AI model didn\u2019t answer',
  'facts-error': 'the facts it rewords couldn\u2019t be fetched',
  network: 'the summary service couldn\u2019t be reached',
};

/** `idSuffix` keeps ids unique when a page shows two narrations (the comparison, #34). */
export function narrationHtml(v: NarrationView, idSuffix = ''): string {
  if (v.status === 'ok') {
    return `<section class="narration" aria-labelledby="narration-h${idSuffix}">
        <h3 id="narration-h${idSuffix}">In plain words <span class="ai-tag">AI-worded</span></h3>
        <p>${escapeHtml(v.narration)}</p>
        <p class="narration-note">Reworded by an AI model from the facts on this page, and checked to add nothing new. The facts are the source.</p>
      </section>`;
  }
  return `<p class="note narration-missing">No AI-worded summary for this one: ${WHY[v.reason]}. The explanation above is complete without it.</p>`;
}

const REASONS = new Set(['quota', 'guardrail', 'model-error', 'facts-error']);
const NETWORK: NarrationView = { status: 'unavailable', reason: 'network' };

/**
 * Asks the Worker for a gallery entry's narration. Anything other than a
 * well-formed answer (no Worker under `vite dev`, an outage, a 404) becomes a
 * stated fallback, never an exception or a spinner.
 */
export async function fetchNarration(
  id: string, pageUrl: string, f: typeof fetch = fetch,
): Promise<NarrationView> {
  try {
    const res = await f(new URL(`../api/narration?v=${encodeURIComponent(id)}`, pageUrl), { method: 'POST' });
    if (!res.ok) return NETWORK;
    const body = await res.json();
    if (body?.status === 'ok' && typeof body.narration === 'string') return body as NarrationView;
    if (body?.status === 'unavailable' && REASONS.has(body.reason)) return { status: 'unavailable', reason: body.reason };
    return NETWORK;
  } catch {
    return NETWORK;
  }
}
