# Precompute: hero mutant structure and morph trajectory

Builds the gallery assets for the HBB sickle-cell hero (issue #5).

```bash
python3 place.py            # writes into app/public/structures
python3 -m unittest test_place   # 21 geometry/trajectory tests
```

Requires `numpy` only.

## Why not PyMOL

Issue #3 researched PyMOL's headless mutagenesis wizard and it remains the
reference approach, but no PyMOL build exists for the Python 3.15 toolchain
here and there is no conda in this environment. `place.py` is the from-scratch
placer that CONTEXT decision 16 schedules anyway (there as Rust->WASM), written
in Python first. It uses ideal internal coordinates, not a rotamer library.

**Not yet validated against an oracle.** The geometry is asserted directly
(bond 1.521 A, angle 110.5 deg, Val chi1 trans ~175 deg, no clash within 2.2 A).
When PyMOL or FoldX is available, diff its Glu7Val output against
`AF-P68871-F1-E6V.pdb` and record the result on issue #5.

## Outputs

| File | What |
|---|---|
| `AF-P68871-F1-wt.pdb` | AlphaFold wild type, model **v6** (not v4 -- v4 is 404) |
| `AF-P68871-F1-E6V.pdb` | Mutant: backbone and CB untouched, Val CG1/CG2 built |
| `AF-P68871-F1-E6V-morph.pdb` | 9-model trajectory for the Mol* scrubber (issue #6) |

Residue **7** in UniProt numbering is the sickle site, displayed to users as the
historical **Glu6Val** (issue #4).
