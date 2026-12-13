# Precompute: gallery mutant structures and morph trajectories

Builds the morph assets for every entry in `ENTRIES` in `place.py`: the HBB
sickle-cell Story (issue #5) and the Morph entries: KRAS G12V (#22), HBB E6K
(#23), TP53 R175H (#24), BRAF V600E (#25).
A glycine wild type has no CB, so one is built at ideal geometry first.

```bash
python3 place.py            # writes into app/public/structures
python3 -m unittest test_place   # 66 geometry/trajectory/entry tests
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

The target residue must be in `IDEAL`: Val, Lys, Glu, His today. Each lists a
few common rotamers; the placer keeps the one with the most room (a tiny
rotamer library, not a full one). `place.py` prints each site's pLDDT: record it
as `sitePlddt` on the gallery entry, which says a value under 70 on screen.

## Morph frames

Every frame carries both side chains (#35): atoms in both move, mutant-only
atoms grow out of the wild type's CB (or CA for glycine), and wild-type-only
atoms shrink onto the mutant's CB. So frame 0 *is* the wild type and the last
frame *is* the mutant, and two morphs at one position start identical. The
residue takes the wild type's name for the first half of the frames and the
mutant's for the second. The viewers set Mol*'s `dynamicBonds`, so bonds are
recomputed per frame rather than kept from frame 0.

## Outputs

| File | What |
|---|---|
| `AF-P68871-F1-wt.pdb` | AlphaFold wild type, model **v6** (not v4 -- v4 is 404) |
| `AF-P68871-F1-E6V.pdb` | Mutant: backbone and CB untouched, Val CG1/CG2 built |
| `AF-P68871-F1-E6V-morph.pdb` | 9-model trajectory for the Mol* scrubber (issue #6) |
| `AF-P01116-F1-wt.pdb` | KRAS AlphaFold wild type, model v6 |
| `AF-P01116-F1-G12V.pdb` | Mutant: backbone untouched, CB + Val CG1/CG2 built |
| `AF-P01116-F1-G12V-morph.pdb` | 9-model trajectory, side chain grows out of CA |
| `AF-P68871-F1-E6K*.pdb` | HbC: Lys at the sickle site |
| `AF-P04637-F1-{wt,R175H}*.pdb` | TP53, His ring at 175 (site pLDDT 96.6) |
| `AF-P15056-F1-{wt,V600E}*.pdb` | BRAF, Glu at 600 (site pLDDT 49.1, said on screen); morph 4.0 MiB raw, ~0.95 MB gzipped |

Residue **7** in UniProt numbering is the sickle site, displayed to users as the
historical **Glu6Val** (issue #4).
