# Protein Variant Explorer (prototype, slice 1)

Type a gene and a single-letter protein change (e.g. `TP53 R175H`) and see where it lands on the protein's AlphaFold 3D structure, with a plain-language explanation.

Built on: Ensembl VEP (variant effect, AlphaMissense score, ClinVar verdicts), UniProt (known important regions), AlphaFold DB (3D model), Mol* + MolViewSpec (3D viewer). No backend: the browser calls these public services directly.

## Run it
```
npm install
npm run dev        # then open the printed localhost URL
```
Deep link: `http://localhost:5173/?v=TP53%20R175H`

## Code map
- `src/parse.ts`: reads "TP53 R175H" / "TP53 p.Arg175His" into a structured change
- `src/api.ts`: Ensembl VEP, AlphaFold DB, UniProt calls
- `src/explain.ts`: template sentences (no AI-written text, per scope decision 4)
- `src/viewer.ts`: Mol* scene described with MolViewSpec
- `src/main.ts`: wiring and UI
