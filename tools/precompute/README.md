# Precompute: gallery mutant structures and morph trajectories

Builds the morph assets for every entry in `ENTRIES` in `place.py`: the HBB
sickle-cell Story (issue #5) and the Morph entries (KRAS G12V first, issue #22).
A glycine wild type has no CB, so one is built at ideal geometry first.

```bash
python3 place.py            # writes into app/public/structures
python3 -m unittest test_place   # 34 geometry/trajectory/entry tests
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

## Adding an entry

1. Download the AlphaFold wild type into `app/public/structures/AF-<UniProt>-F1-wt.pdb`
   (`curl -A Mozilla/5.0 https://alphafold.ebi.ac.uk/files/AF-<UniProt>-F1-model_v6.pdb`; the
   server returns 403 to curl's default user agent).
2. Add it to `ENTRIES` (UniProt numbering for `resseq`) and run `place.py`.
3. Point the entry's `structures` in `app/src/gallery.ts` at the outputs.

The target residue must be in `IDEAL`; today that is Val only.

## Outputs

| File | What |
|---|---|
| `AF-P68871-F1-wt.pdb` | AlphaFold wild type, model **v6** (not v4 -- v4 is 404) |
| `AF-P68871-F1-E6V.pdb` | Mutant: backbone and CB untouched, Val CG1/CG2 built |
| `AF-P68871-F1-E6V-morph.pdb` | 9-model trajectory for the Mol* scrubber (issue #6) |
| `AF-P01116-F1-wt.pdb` | KRAS AlphaFold wild type, model v6 |
| `AF-P01116-F1-G12V.pdb` | Mutant: backbone untouched, CB + Val CG1/CG2 built |
| `AF-P01116-F1-G12V-morph.pdb` | 9-model trajectory, side chain grows out of CA |

Residue **7** in UniProt numbering is the sickle site, displayed to users as the
historical **Glu6Val** (issue #4).
