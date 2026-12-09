# ADR 0001: Browser-only architecture for v1

Date: 2026-12-09
Status: Accepted

## Context
The app combines public data (Ensembl VEP, UniProt, AlphaFold DB structures and AlphaMissense scores) and renders 3D structures with Mol*, which is a browser library. The audience is the public, and the goal is a shareable link with minimal running cost.

## Decision
Build v1 as a static TypeScript + Vite site that calls the public APIs directly from the browser. Host it on a free static host (GitHub Pages or Netlify). Use Python only for an offline script that pre-builds gallery data.

## Consequences
- No server to pay for or maintain, and the app can be shared with a link.
- We depend on the public APIs' uptime, rate limits and CORS support. The pre-built gallery data softens this for the most-visited pages.
- If we hit rate limits, need caching, or want heavier analysis, we add a small backend (likely Python FastAPI) later. Nothing in this decision blocks that.
