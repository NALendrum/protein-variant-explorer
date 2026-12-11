# Workers AI for fact-grounded narration

Research note, 2026-12-11, for issue #26 (NALendrum/protein-variant-explorer). Every Cloudflare fact below is from developers.cloudflare.com, fetched 2026-12-11, with its URL. Repo facts cite file and line. Anything marked **unverified** or **assessment** is judgement, not documentation. The pricing page was re-fetched by the orchestrating session to spot-check the free allowance and the Workers Free behaviour.

Context: ADR 0002 constrains narration to rewording a fixed fact list (`docs/adr/0002-ai-narration-fact-grounded.md`, Decision 1-3). The ADR 0003 amendment puts the per-variant cache in Workers KV, gallery variants only (`docs/adr/0003-three-tier-runtime.md`, "Amendment (2026-12-11)"). The Worker already origin-locks `/api/*` because it "will eventually spend a Workers AI quota" (`app/worker/index.ts` lines 8-10, 31-38).

## 1. Models

Text-generation models currently in the catalogue (https://developers.cloudflare.com/workers-ai/models/) include Meta Llama (`llama-3.1-8b-instruct-fp8`, `llama-3.2-1b/3b-instruct`, `llama-3.3-70b-instruct-fp8-fast`, `llama-4-scout-17b-16e-instruct`), Mistral (`mistral-small-3.1-24b-instruct`), Google (`gemma-4-26b-a4b-it`), and others (`granite-4.0-h-micro`, `gpt-oss-20b/120b`, `qwen3-30b-a3b-fp8`, `qwq-32b`, `deepseek-r1-distill-qwen-32b`, ...). Some are paid-only (Kimi, GLM 5.x, DeepSeek v4, inkling): https://developers.cloudflare.com/workers-ai/platform/pricing/

- `llama-3.1-8b-instruct-fp8` is **deprecated** (11/20/2026) on its model page, though the catalogue does not show it: https://developers.cloudflare.com/workers-ai/models/llama-3.1-8b-instruct-fp8/
- Calling a deprecated model returns error 5028 / HTTP 410: https://developers.cloudflare.com/workers-ai/platform/errors/

Shortlist for short, faithful rewording (the choice is an **assessment**; no doc benchmarks faithfulness):

| Model | Context | Output | Notes |
|---|---|---|---|
| `@cf/mistralai/mistral-small-3.1-24b-instruct` | 128,000 | no ceiling published; `max_tokens` default 256 | default temperature 0.15; `guided_json` (https://developers.cloudflare.com/workers-ai/models/mistral-small-3.1-24b-instruct/) |
| `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | 24,000 | as above | default temperature 0.6; on the JSON Mode list; `{ response, usage }` (https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/) |
| `@cf/google/gemma-4-26b-a4b-it` | 256,000 | `max_completion_tokens` | tagged Reasoning; OpenAI-style `choices[]` shape (https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) |

Budget fallback: `@cf/ibm-granite/granite-4.0-h-micro` (131,000 context; https://developers.cloudflare.com/workers-ai/models/granite-4.0-h-micro/); faithfulness **unverified**.

## 2. Pricing and the free allowance

From https://developers.cloudflare.com/workers-ai/platform/pricing/ (re-verified):

- $0.011 per 1,000 neurons; a free allocation of **10,000 neurons per day** on Free and Paid; limits reset at 00:00 UTC.
- On Workers Free, use above 10,000 is "N/A - Upgrade to Workers Paid"; "further operations will fail with an error".
- That error is 3036 / HTTP 429 (https://developers.cloudflare.com/workers-ai/platform/errors/). Text generation is rate-limited at 300 requests per minute (https://developers.cloudflare.com/workers-ai/platform/limits/).

Per-model neuron rates (pricing page), and the cost per call assuming about 400 input and 200 output tokens (**assumed** token counts, arithmetic mine):

| Model | Neurons / 1M in | Neurons / 1M out | ~Neurons per call | ~Calls in 10k/day |
|---|---|---|---|---|
| llama-3.3-70b-instruct-fp8-fast | 26,668 | 204,805 | ~52 | ~190 |
| mistral-small-3.1-24b-instruct | 31,876 | 50,488 | ~23 | ~435 |
| gemma-4-26b-a4b-it | 9,091 | 27,273 | ~9 (excl. reasoning tokens, unverified) | ~1,100 |
| granite-4.0-h-micro | 1,542 | 10,158 | ~3 | ~3,700 |

Gallery-only narration behind a KV cache fits easily inside the free allowance (**assessment**).

## 3. Binding and calling

- `wrangler.jsonc`: `"ai": { "binding": "AI", "remote": true }` (https://developers.cloudflare.com/workers-ai/configuration/bindings/). The installed wrangler 4.172.1 schema accepts `binding`, `staging`, `remote` (`app/node_modules/wrangler/config-schema.json` lines 1106-1128); it is not inherited by named environments.
- Call with `await env.AI.run(model, input)`; scoped `messages` with system/user roles are recommended (https://developers.cloudflare.com/workers-ai/features/prompting/).
- Llama/Mistral/Granite parameters: `max_tokens` (default 256), `temperature`, `top_p`, `top_k`, `seed`, repetition/frequency/presence penalties, `stream`; `response_format` on Llama and Granite, `guided_json` on Mistral (model pages above). Gemma takes OpenAI-style `max_completion_tokens`, `seed`, `response_format`.
- JSON Mode (https://developers.cloudflare.com/workers-ai/features/json-mode/): `response_format: { type: "json_object" | "json_schema", json_schema }`; no streaming; failure gives "JSON Mode couldn't be met". Its supported-models list is stale (`llama-3.1-8b-instruct` returns 404).

## 4. Local development and testing

- No local simulation: inference in `wrangler dev` runs on Cloudflare and is charged and counted against limits (https://developers.cloudflare.com/workers-ai/configuration/bindings/, https://developers.cloudflare.com/workers-ai/platform/limits/).
- Workers AI bindings are remote by default; `wrangler dev --local` turns remote bindings off (https://developers.cloudflare.com/workers/local-development/).
- Cloudflare's test route is `@cloudflare/vitest-plugin` with `remoteBindings: false` and `vi.spyOn(env.AI, "run")` (https://developers.cloudflare.com/workers/testing/vitest-integration/). The repo has plain vitest ^5.1.2 and no plugin (`app/package.json` lines 13-20); plugin compatibility with vitest 5 is **unverified**.
- **Assessment:** keep narration in a pure module taking a `{ run }` port and a `{ get, put }` cache port; fake both in the existing plain-vitest style (`app/worker/cors.test.ts`).

## 5. Workers KV narration cache

- Binding: `"kv_namespaces": [{ "binding": "NARRATION", "id": "<id>" }]` (https://developers.cloudflare.com/kv/concepts/kv-bindings/); `wrangler dev` uses local KV by default.
- Limits (https://developers.cloudflare.com/kv/platform/limits/): value 25 MiB, key 512 bytes, 1 write per second to the same key; free daily 100,000 reads, 1,000 writes, 1 GB stored; exceeding fails with an error (https://developers.cloudflare.com/kv/platform/pricing/; misses count as reads).
- `expirationTtl` minimum 60 seconds; same-key write rate gives 429 (https://developers.cloudflare.com/kv/api/write-key-value-pairs/).
- Eventually consistent: changes may take 60 seconds or more to reach other locations; negative lookups are cached; last write wins; no atomic operations (https://developers.cloudflare.com/kv/concepts/how-kv-works/).

## 6. Grounding guidance

Cloudflare's docs give no hallucination or grounding guidance for Workers AI text generation beyond message roles (https://developers.cloudflare.com/workers-ai/features/prompting/; a site search for "hallucination" found nothing relevant). The documented levers are low temperature, `seed`, `max_tokens` and JSON mode / `guided_json`. ADR 0002's post-check stays the real guardrail.

## Recommendation for this project

1. Start with `@cf/mistralai/mistral-small-3.1-24b-instruct`; keep `@cf/meta/llama-3.3-70b-instruct-fp8-fast` as the comparison. Choose by running the no-new-claim guardrail against both (**assessment**). Avoid the deprecated `llama-3.1-8b-instruct-fp8`.
2. Scoped `messages`, temperature at most 0.2, a fixed `seed`, `max_tokens` about 300, no streaming.
3. Treat 3036/429 (allowance spent) and 3040/429 (capacity) as "fall back to the template explanation" (ADR 0003).
4. KV binding `NARRATION`, key `v1:<model>:<variant>`, value JSON `{ text, model, generatedAt }`; bump the version to invalidate.
5. Add `"ai": { "binding": "AI", "remote": true }`; unit-test with injected fakes; run real-model faithfulness checks deliberately, not in CI.

## Uncertainties

- No model page publishes a maximum output-token ceiling.
- Gemma's reasoning tokens: emitted and billed by default? Unverified.
- Per-call token counts are assumed; measure `usage` from one real call.
- JSON Mode support list is stale; `response_format` on Gemma/Granite and Mistral's `guided_json` are not on it.
- `@cloudflare/vitest-plugin` with vitest 5.x: unverified.
- No Cloudflare source ranks models on faithfulness.
