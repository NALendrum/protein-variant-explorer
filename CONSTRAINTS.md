# Constraints

The quality bar for this project. Each constraint names how it is checked; a
constraint nobody checks is a wish. Weakening any of these (skipping a test,
lowering a threshold, removing a label) is a decision for Nick, not a thing a
change does quietly. See CONTEXT.md decisions 18, 19, 23.

## 1. Always demoable

`main` deploys green and the sickle-cell hero (`?v=HBB E7V`) works end to end:
search, explanation, morph, fibre, cell.

**Checked by:** deploys are **manual**: after a change lands on `main`, run
`npm run deploy` in `app/` (it builds, then `wrangler deploy`s). Workers
Builds is **not** connected: no commit on GitHub carries a Cloudflare check,
and `wrangler deployments list` shows only CLI deploys (checked 2026-12-11,
issue #21). After a change to the viewer or data path, load the hero on the
deployed URL (or the local build in headless Chrome) before calling the work
done. If Workers Builds is connected later, this section changes with it.

## 2. Red before green

A failing test precedes the code that makes it pass. A failing check is fixed
in the code, never by editing the assertion to match broken behaviour. No test
is skipped or deleted without a written reason in the commit that does it.

**Checked by:** `npm test` (vitest, `app/`) and
`python3 -m unittest test_place` (`tools/precompute/`) run green before every
commit; review of any diff that touches a test file asks "did the test change
to describe better behaviour, or to excuse worse?"

## 3. Accessibility: WCAG 2.2 AA

The tool serves real learners (CONTEXT decision 19d), including school
hardware, keyboards and screen readers. Keyboard path through search, gallery
and scrubber; visible focus; status changes announced; labels on all controls;
AA contrast; `prefers-reduced-motion` respected.

**Checked by:** axe-core (or equivalent) run against the built page in
headless Chrome on a11y-relevant changes; findings recorded on the ticket that
fixed them. Keyboard walk-through by hand after UI restructuring.

## 4. Honesty about evidence

Every claim on screen carries its standing:

- Predictions are labelled as predictions (AlphaFold shape, AlphaMissense
  score).
- Measurements are labelled as measurements (2HBS crystal packing).
- Schematic or generated visuals say so (the parametric cell; a future
  schematic side-chain swap says "shows the swap at the site, not a
  re-predicted fold").
- AI-generated prose, when it arrives, is fact-grounded, shown beside the raw
  facts, and visibly tagged "AI-worded" (ADR 0002).
- Nothing reads as medical advice; the learner disclaimer stays.

**Checked by:** the per-stage `source` lines in `zoom.ts` are unit-tested and
rendered; the ADR 0002 no-new-claim guardrail (`app/src/guardrail.ts`,
`guardrail.test.ts`) gates the narration feature; review of any new screen asks "what does the user think this image
is, and is that true?"

## 5. The quota stays ours

`/api/*` on the Worker is origin-locked: exact-match allowlist, origin echoed
back (never `*`), `Vary: Origin`, checked server-side as well as by CORS.

**Checked by:** `app/worker/cors.test.ts`, which includes look-alike-domain
and subdomain bypass cases. New endpoints go behind the same guard.

## 6. No silent degradation

Optional layers fail soft and say so: a failed 2HBS fetch skips the fibre
stage with a visible note, not a blank stage; a missing AlphaMissense score
says "no score"; an API outage produces a readable error, not a spinner
forever.

**Checked by:** the error path of each fetch has a user-visible outcome;
verified when touching `api.ts`, `viewer.ts` or the Worker.
