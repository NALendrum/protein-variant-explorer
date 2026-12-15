# AGENTS.md

- Green = `scripts/verify.sh` prints `VERIFY PASSED`. Nothing else counts.
- Workflow skills live in `.agents/skills`: grill → to-spec → to-tickets → implement → review → ship.
- Red first: write the failing test in a new test file, run `scripts/agent-gate.sh red`, then change source.
- Existing tests and gate files (`.agents/`, `scripts/verify.sh`, `scripts/agent-gate.sh`, `.github/workflows/`) belong to the user. Ask; don't edit.
- Specs: `docs/specs/`. Tickets: `docs/tickets/`. Never push or merge; the user does.
- Environment: `cd app && npm ci`. Never install packages ad hoc.
- Never edit `data/raw/`. Never commit files over 5 MB.
