# ADR 0002: Fact-grounded, labelled AI narration

Date: 2026-12-09
Status: Accepted (supersedes decision 4 of CONTEXT.md)

## Context
Decision 4 originally banned AI-generated text in v1: hand-written stories for the gallery, data-filled templates for free search. The project's goal has since sharpened to a portfolio showcase whose bar is "makes people say wow" (decision 7), and the landscape survey found that an auto-written, plain-language variant narrative is the single highest-wow, highest-feasibility gap no existing tool fills (ProtVar's AI is semantic *search*, not *explanation*; the rest are tables and pre-rendered images). The planned hosting (decision 8: Cloudflare Workers) ships an inference runtime (Workers AI), so a server-side narration step now has a natural home.

The risk the original ban guarded against is real: an LLM inventing biology ("this variant causes X disease") that the fetched data never claimed. That risk is about *grounding and labelling*, not about AI as such.

## Decision
Allow AI narration under three hard constraints:

1. **Fact-grounded**: the model is given only the already-fetched structured facts (residue character, containing region, nearby functional sites, AlphaMissense class and score, ClinVar verdict, pLDDT confidence) and is instructed to reword *those facts only*. It may not introduce any biological claim not present in the input.
2. **Shown beside the raw facts**: the narration never replaces the structured fact list; it sits next to it so a reader can check it.
3. **Clearly labelled**: the narration carries a visible "AI-worded" tag so no reader mistakes it for a sourced clinical statement.

Narration runs server-side (Cloudflare Worker), which keeps any API key off the client and lets us cache generated text per variant.

## Consequences
- Unlocks the highest-impact differentiator the research surfaced, with the medical-safety guardrail preserved by construction (the model can only see curated facts).
- Adds a dependency on an inference runtime and a prompt that must be tested against hallucination (a failing-test-first discipline applies: feed known facts, assert the output introduces no new claim).
- Requires a caching story (per-variant narration in Supabase) so we don't pay for or wait on inference on every view.
- Reversible in principle (we can fall back to the decision-4 templates), but the trust and architecture implications of shipping AI prose to the public make it costly to flip-flop, which is why it is recorded here.
