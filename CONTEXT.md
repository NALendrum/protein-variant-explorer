# Protein Variant Explorer: context and scope

Living document, updated as each scoping question is settled (following Matt Pocock's "grill with docs" approach: one question at a time, a recommended answer for each, decisions captured here, bigger trade-offs recorded as ADRs in `docs/adr/`).

## Elevator pitch (draft)
A public web app: type a gene and a variant, see where the change sits on the protein's 3D shape (AlphaFold DB structure in Mol*), and read a plain-language explanation of whether it likely hits an important spot, built from existing sources (Ensembl VEP, ClinVar, UniProt).

## Glossary
- **Learner**: the primary user. A student or science fan exploring well-known variants to understand why they matter. Not a patient seeking a diagnosis.
- **Report holder**: someone with a personal genetic test result. A future audience, not v1.
- **Missense variant**: one amino acid swapped for another (e.g. HBB p.Glu6Val). Gets a precise 3D highlight.
- **Truncating variant**: nonsense or frameshift; the protein is cut short. Gets an explainer card plus an optional "lost section" 3D view.
- **Lost section view**: the full normal structure with everything after the cut point faded out. Shows what goes missing, not the shape of the shortened protein.
- **Gallery**: a curated set of 10 to 20 famous, well-studied variants (e.g. HBB sickle cell, TP53 R175H) shown alongside a free search box.
- **Morph (wild-type → mutant morph)**: the signature feature. An animated transition in the 3D viewer from the original residue to the changed one, so the learner *sees* the consequence (a clash appearing, a contact breaking) rather than reading about it. The hero wow-moment.
- **Comparison view**: two synced 3D viewers showing two variants (e.g. a benign and a pathogenic change at the same position) with a plain-language verdict on why they differ. Builds on the morph engine.
- **Mutate-and-see**: a learner-facing interaction to change any residue to any amino acid and instantly re-place and re-explain it, using pre-computed scores so it feels instant. Deliberately avoids expert jargon (no raw ΔΔG/Rosetta units).
- **Scrollytelling onboarding**: a scroll-driven walkthrough (sequence → fold → mutated residue → consequence) that teaches a newcomer the story of one variant.
- **AI narration**: a short, plain-language story generated from the already-fetched structured facts. It may only reword those facts, never introduce biology of its own, and is always shown beside the raw facts with a visible "AI-worded" label.
- **Atom-to-cell zoom**: the hero's third beat — a continuous "powers of ten" camera pull-back from the mutated residue → one haemoglobin → a polymerising clump → a whole sickled red blood cell, showing the causal chain from one swapped building block to a deformed cell in one motion.
- **Scrubber**: a slider that lets the learner drag the morph back and forth by hand rather than only playing it — agency over animation.
- **What-if dial**: an at-site control to try other substitutions on the hero residue (e.g. Glu→Asp keeps the charge, no sickling; only Glu→Val breaks it), teaching that the specific chemistry matters. The on-ramp into mutate-and-see.
- **Oracle (test oracle)**: a trusted reference (PyMOL / FoldX output) that a later from-scratch mutant-structure builder is validated against — the builder is "green" when its rotamer matches the reference within tolerance.

## Decisions
1. **Primary user is the learner** (2026-12-09). The design should leave room to serve report holders later, but v1 avoids medical-stakes wording and focuses on famous, well-studied variants via a gallery plus free search.

2. **v1 is built around missense variants, entered in protein notation** (2026-12-09), e.g. `TP53 R175H` or `HBB p.Glu6Val`. AlphaFold DB for shape, UniProt for known important sites, AlphaMissense for a ready-made severity score.
3. **Truncating variants get an explainer card plus an optional lost-section 3D view** (2026-12-09, Nick's idea). The card must say the view shows what is missing, not the new shape, and that often no protein is made at all (nonsense-mediated decay).
4. **Explanations: hand-written stories for gallery variants, data-filled templates for free search** (2026-12-09). No AI-generated text in v1. AI rewording may come later, limited strictly to the fetched facts.
5. **Browser-only static app in TypeScript + Vite, no backend in v1** (2026-12-09). See `docs/adr/0001-browser-only-architecture.md`. Python is used for an offline script that prepares gallery data.
6. **First prototype = thinnest end-to-end slice for TP53 R175H** (2026-12-09): type or click the variant, load the AlphaFold structure in Mol*, highlight the changed residue, shade UniProt important regions, show AlphaMissense score + ClinVar verdict + one template sentence. Out of the first slice: truncating card/lost-section view, full gallery, hand-written stories, styling polish.

7. **Primary goal is a portfolio showcase: an impressive, self-contained demo** (2026-12-09). Real-world public utility is secondary; the bar is "makes people say wow", not "fills a market gap". Novelty and polish win over breadth.

9. **The uniqueness axis is four wow-features built in sequence, not in parallel** (2026-12-09): **(a)** animated wild-type → mutant morph (the hero), then **(b)** synced side-by-side comparison view, then **(c)** learner mutate-and-see, then **(d)** scrollytelling onboarding. Each stage reuses the engine of the one before. The landscape survey found no existing tool does any of these well for learners (see research: ProtVar, VarSite, MutationExplorer, AlphaFold DB, VarSome et al. show one static variant as tables/images).

10. **AI narration is allowed, but strictly fact-grounded and clearly labelled** (2026-12-09). This supersedes decision 4's "no AI-generated text". AI may only reword the facts we already fetched (residue character, region, nearby sites, AlphaMissense class, ClinVar verdict); it may not introduce any biological claim of its own. The raw facts are always shown alongside, and the narration carries a visible "AI-worded" tag. See `docs/adr/0002-ai-narration-fact-grounded.md`.

> Note: decision 4 ("No AI-generated text in v1") is now **superseded by decision 10**.  ADR 0002 records the reversal.

11. **Mutant geometry is two-tier** (2026-12-09): the curated gallery uses **real pre-computed mutant structures** (modelled offline, stored in Supabase) so the hero morphs are accurate and beautiful; free search degrades gracefully to an **in-browser schematic side-chain swap** (stock rotamer + clash halo). Each tier is labelled for what it is — the schematic one says "shows the swap at the site, not a re-predicted fold" — to honour the confidence-honest framing.

12. **Three-tier runtime split** (2026-12-09): **client** (Mol* rendering, morph animation, parsing, UI) → **Cloudflare Worker** (proxy the public APIs to hide keys/handle CORS/rate limits/caching, and run the AI narration call) → **Supabase** (cache of fetched facts and generated narration keyed by variant, storage bucket for pre-computed gallery structures, the curated gallery list). See `docs/adr/0003-three-tier-runtime.md`.

13. **Hero variant is HBB E6V (sickle cell); TP53 R175H stays as the "it works" test case** (2026-12-09). Fame and story quality beat raw visual drama for a portfolio piece: everyone recognises sickle cell, and the surface charge-loss → polymerisation narrative is the best teaching story even if the local morph is subtler than a buried clash.

14. **Morph choreography = three beats, with an atom-to-cell zoom as beat 3 and an interactive scrubber over beats 1–2** (2026-12-09). Beat 1 place, beat 2 morph (with a draggable scrubber), beat 3 the continuous powers-of-ten zoom-out from residue to sickled cell. A "what-if dial" at the hero site is included as the bridge into feature (c). PDB 2HBS (real sickle-fibre contact) is an optional, clearly-labelled stretch within beat 3. This atom-to-cell causal motion is the project's most novel element versus the landscape.

15. **AI narration runs on Cloudflare Workers AI (a Llama-class model), behind a swappable-provider interface** (2026-12-09). A Claude.ai subscription powers claude.ai / Claude Code only and does not grant programmatic API credentials, so it is not a path for the app's server calls; the Anthropic API is a separate pay-as-you-go product and remains a drop-in option later behind the same interface. The red→green hallucination-guardrail test (decision from Q9) runs identically against any provider. [Anthropic subscription-vs-API terms to be confirmed against official docs before relying on them.]

16. **Mutant geometry: PyMOL mutagenesis now; a Rust→WASM rotamer-placer is a scoped later slice** (2026-12-09). PyMOL de-risks the gallery immediately and keeps the wild-type backbone (honest local swap). A from-scratch Rust placer, compiled to WASM, is a deliberate later project that would power the free-search tier client-side and serve as a portfolio systems-flex; it is validated red-before-green against PyMOL/FoldX as the oracle. Not on the critical path for feature (a).


> **Roadmap at a glance:** slice 0 (existing) = static missense explainer for TP53 R175H. Slice (a) = morph. Slice (b) = comparison. Slice (c) = mutate-and-see. Slice (d) = scrollytelling. AI narration is a cross-cutting layer, introduced once a Worker exists.

8. **Future hosting target: Supabase free tier + Cloudflare Workers for the Vite build** (2026-12-09). This introduces a backend/DB/edge layer, which revises the strict browser-only stance of ADR 0001 (see note below). Not yet built; it shapes which "unique" ideas are viable (anything needing precompute, caching, auth, or storage now has a home).

17. **Code lives in a new public GitHub repo `protein-variant-explorer`; hosted on Cloudflare (Pages/Workers) + Supabase free tier** (2026-12-09, Nick's go-ahead given). This local folder is the working tree; first commit = current slice-0 app plus the CONTEXT/ADR docs.

## Open questions
- (none — design tree complete; next step is the slice-(a) morph task breakdown)

## Note: ADR 0001 tension
Decision 8 adds Supabase + Cloudflare Workers, which softens ADR 0001's "no backend in v1". ADR 0001 explicitly left this door open ("If we hit rate limits, need caching, or want heavier analysis, we add a small backend later"). When the uniqueness axis is settled and it needs server-side pieces, update or supersede ADR 0001 rather than letting the docs drift.
