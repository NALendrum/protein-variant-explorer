"""Pure-Python side-chain placer and morph-trajectory builder.

Why this exists instead of PyMOL: no PyMOL build is available for the Python
3.15 toolchain here (issue #5), and the long-term plan (CONTEXT decision 16)
is a from-scratch rotamer placer anyway. This is that placer, in Python, with
ideal internal coordinates rather than a rotamer library.

It keeps the wild-type backbone and CB exactly as AlphaFold predicted them and
only rebuilds the atoms beyond CB, so the mutant superimposes 1:1 on the wild
type and the two can be interpolated atom-for-atom (the morph Mol* cannot
compute for us -- see issue #2).

Usage:
    python3 place.py            # writes every ENTRIES item's assets into app/public/structures
"""

from __future__ import annotations

import os
from typing import Any

import numpy as np

Atom = dict[str, Any]

# Ideal internal coordinates for the side chains we can build, in angstroms and
# degrees (Engh & Huber-style values). Each atom is placed from three atoms
# already known, by bond length, bond angle and dihedral. A dihedral is either
# fixed, or a named chi angle plus an offset, and each residue lists a few
# common rotamers (values for those chi angles). The placer tries each and
# keeps the one furthest from the rest of the protein: a tiny rotamer library,
# not a full one.
#
# Val keeps its single trans rotamer (chi1 ~175), so the sickle-cell hero's
# published files do not change.
Torsion = float | tuple[str, float]
IDEAL: dict[str, dict[str, Any]] = {
    "VAL": {
        "atoms": [
            ("CG1", "C", ("N", "CA", "CB"), 1.521, 110.5, ("chi1", 0.0)),
            # CG2 sits one tetrahedral step round the CB from CG1.
            ("CG2", "C", ("N", "CA", "CB"), 1.521, 110.5, ("chi1", -122.0)),
        ],
        "rotamers": [{"chi1": 175.0}],
    },
    "LYS": {
        "atoms": [
            ("CG", "C", ("N", "CA", "CB"), 1.520, 114.1, ("chi1", 0.0)),
            ("CD", "C", ("CA", "CB", "CG"), 1.520, 111.3, ("chi2", 0.0)),
            ("CE", "C", ("CB", "CG", "CD"), 1.520, 111.3, ("chi3", 0.0)),
            ("NZ", "N", ("CG", "CD", "CE"), 1.489, 111.9, ("chi4", 0.0)),
        ],
        "rotamers": [
            {"chi1": c1, "chi2": c2, "chi3": 180.0, "chi4": 180.0}
            for c1 in (-65.0, 180.0, 62.0) for c2 in (180.0, -65.0, 65.0)
        ],
    },
    "GLU": {
        "atoms": [
            ("CG", "C", ("N", "CA", "CB"), 1.520, 114.1, ("chi1", 0.0)),
            ("CD", "C", ("CA", "CB", "CG"), 1.516, 112.6, ("chi2", 0.0)),
            ("OE1", "O", ("CB", "CG", "CD"), 1.249, 118.4, ("chi3", 0.0)),
            # The carboxylate is planar: OE2 is OE1 turned half a circle.
            ("OE2", "O", ("CB", "CG", "CD"), 1.249, 118.4, ("chi3", 180.0)),
        ],
        "rotamers": [
            {"chi1": c1, "chi2": c2, "chi3": c3}
            for c1 in (-65.0, 180.0, 62.0) for c2 in (180.0, -65.0, 65.0) for c3 in (-10.0, 60.0)
        ],
    },
    "HIS": {
        "atoms": [
            ("CG", "C", ("N", "CA", "CB"), 1.497, 113.8, ("chi1", 0.0)),
            ("ND1", "N", ("CA", "CB", "CG"), 1.378, 122.7, ("chi2", 0.0)),
            ("CD2", "C", ("CA", "CB", "CG"), 1.354, 131.0, ("chi2", 180.0)),
            # The ring is flat, so both far atoms sit trans to CB.
            ("CE1", "C", ("CB", "CG", "ND1"), 1.321, 109.0, 180.0),
            ("NE2", "N", ("CB", "CG", "CD2"), 1.374, 107.0, 180.0),
        ],
        "rotamers": [
            {"chi1": c1, "chi2": c2}
            # The ring is rigid, so chi2 is the only freedom it has: sample it finely.
            for c1 in (-65.0, -50.0, -80.0, 180.0, 62.0) for c2 in (float(x) for x in range(-180, 180, 15))
        ],
    },
}

# Ideal CB for an L-amino acid, placed from the backbone when the wild type is
# glycine and has none. Engh & Huber values; the C-N-CA-CB dihedral fixes the
# hand (the HBB and KRAS AlphaFold models' own CBs sit at a median of ~-124).
CB_IDEAL = {"bond": 1.530, "angle": 110.5, "dihedral": -122.6}

BACKBONE = ("N", "CA", "C", "O")
KEEP = BACKBONE + ("CB",)


# --- geometry ---------------------------------------------------------------


def angle(a: np.ndarray, b: np.ndarray, c: np.ndarray) -> float:
    """Angle a-b-c in degrees."""
    ba, bc = a - b, c - b
    cos = np.dot(ba, bc) / (np.linalg.norm(ba) * np.linalg.norm(bc))
    return float(np.degrees(np.arccos(np.clip(cos, -1.0, 1.0))))


def dihedral(a: np.ndarray, b: np.ndarray, c: np.ndarray, d: np.ndarray) -> float:
    """Signed dihedral a-b-c-d in degrees (IUPAC convention)."""
    b0, b1, b2 = a - b, c - b, d - c
    b1 /= np.linalg.norm(b1)
    v = b0 - np.dot(b0, b1) * b1
    w = b2 - np.dot(b2, b1) * b1
    x = np.dot(v, w)
    y = np.dot(np.cross(b1, v), w)
    return float(np.degrees(np.arctan2(y, x)))


def place_atom(
    a: np.ndarray, b: np.ndarray, c: np.ndarray, bond: float, ang: float, dih: float
) -> np.ndarray:
    """Natural extension reference frame: position D given A-B-C and D's internals.

    Returns the point at `bond` from C, making angle B-C-D of `ang`, and
    dihedral A-B-C-D of `dih`.
    """
    ang_r, dih_r = np.radians(ang), np.radians(dih)
    # D in the local frame built on C.
    d2 = np.array(
        [
            -bond * np.cos(ang_r),
            bond * np.cos(dih_r) * np.sin(ang_r),
            bond * np.sin(dih_r) * np.sin(ang_r),
        ]
    )
    bc = c - b
    bc /= np.linalg.norm(bc)
    n = np.cross(b - a, bc)
    n /= np.linalg.norm(n)
    m = np.array([bc, np.cross(n, bc), n]).T
    return c + m @ d2


# --- PDB I/O ----------------------------------------------------------------


def parse_pdb(path: str) -> list[Atom]:
    """Read ATOM records into a flat list of atoms, preserving file order."""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), path)
    atoms: list[Atom] = []
    with open(path) as fh:
        for line in fh:
            if not line.startswith("ATOM"):
                continue
            atoms.append(
                {
                    "name": line[12:16].strip(),
                    "resname": line[17:20].strip(),
                    "chain": line[21],
                    "resseq": int(line[22:26]),
                    "xyz": np.array([float(line[30:38]), float(line[38:46]), float(line[46:54])]),
                    "occ": float(line[54:60] or 1.0),
                    "bfac": float(line[60:66] or 0.0),
                    "element": line[76:78].strip() or line[12:16].strip()[0],
                }
            )
    return atoms


def _atom_line(serial: int, a: Atom) -> str:
    name = a["name"]
    # PDB column rule: 1-3 char names for C/N/O start in column 14.
    nm = f" {name:<3}" if len(name) < 4 else name
    return (
        f"ATOM  {serial:5d} {nm}{a['resname']:>4} {a['chain']}{a['resseq']:4d}    "
        f"{a['xyz'][0]:8.3f}{a['xyz'][1]:8.3f}{a['xyz'][2]:8.3f}"
        f"{a['occ']:6.2f}{a['bfac']:6.2f}          {a['element']:>2}\n"
    )


def write_pdb(atoms: list[Atom], path: str) -> None:
    with open(path, "w") as fh:
        for i, a in enumerate(atoms, 1):
            fh.write(_atom_line(i, a))
        fh.write("END\n")


def write_multimodel_pdb(frames: list[list[Atom]], path: str) -> None:
    """Write frames as MODEL/ENDMDL records: one trajectory Mol* can scrub."""
    with open(path, "w") as fh:
        for n, frame in enumerate(frames, 1):
            fh.write(f"MODEL     {n:4d}\n")
            for i, a in enumerate(frame, 1):
                fh.write(_atom_line(i, a))
            fh.write("ENDMDL\n")
        fh.write("END\n")


# --- mutation ---------------------------------------------------------------


def _build_side_chain(known: dict[str, np.ndarray], spec: dict[str, Any], rotamer: dict[str, float]) -> dict[str, np.ndarray]:
    xyz = dict(known)
    built: dict[str, np.ndarray] = {}
    for name, _el, (a, b, c), bond, ang, tors in spec["atoms"]:
        dih = tors if isinstance(tors, float) else rotamer[tors[0]] + tors[1]
        built[name] = xyz[name] = place_atom(xyz[a], xyz[b], xyz[c], bond, ang, dih)
    return built


def _clearance(built: dict[str, np.ndarray], others: np.ndarray) -> float:
    """Closest approach of any built atom to the rest of the protein."""
    if not len(others):
        return float("inf")
    return min(float(np.min(np.linalg.norm(others - p, axis=1))) for p in built.values())


def mutate_residue(atoms: list[Atom], resseq: int, target: str) -> list[Atom]:
    """Replace one residue's side chain, keeping backbone (and CB, if any) untouched.

    A glycine has no CB, so one is built from the backbone at ideal geometry
    before the target's own side-chain atoms are hung off it. Of the target's
    listed rotamers, the one with the most room is kept.
    """
    if target not in IDEAL:
        raise ValueError(f"no ideal geometry for {target}")
    spec = IDEAL[target]
    site = {a["name"]: a for a in atoms if a["resseq"] == resseq}
    missing = set(BACKBONE) - set(site)
    if missing:
        raise ValueError(f"residue {resseq} lacks {sorted(missing)}; cannot rebuild")

    known = {k: site[k]["xyz"] for k in ("N", "CA", "C")}
    new: dict[str, np.ndarray] = {}
    if "CB" in site:
        known["CB"] = site["CB"]["xyz"]
    else:
        known["CB"] = new["CB"] = place_atom(
            known["C"], known["N"], known["CA"], CB_IDEAL["bond"], CB_IDEAL["angle"], CB_IDEAL["dihedral"]
        )
    others = np.array([a["xyz"] for a in atoms if abs(a["resseq"] - resseq) > 1])
    candidates = [_build_side_chain(known, spec, r) for r in spec["rotamers"]]
    # max() keeps the first of equals, so a one-rotamer residue is unaffected.
    new.update(max(candidates, key=lambda b: _clearance(b, others)))
    elements = {"CB": "C", **{name: el for name, el, *_ in spec["atoms"]}}

    # The new atoms go straight after the last atom kept from this residue, so
    # the residue reads N, CA, C, O, CB, ... as PDB order expects.
    last_kept = "CB" if "CB" in site else "O"
    out: list[Atom] = []
    for a in atoms:
        if a["resseq"] != resseq:
            out.append(a)
            continue
        if a["name"] not in KEEP:
            continue  # drop the old side chain beyond CB
        out.append({**a, "resname": target, "xyz": a["xyz"].copy()})
        if a["name"] == last_kept:
            for name, xyz in new.items():
                out.append({**a, "name": name, "resname": target, "xyz": xyz, "element": elements[name]})
    return out


# --- morph ------------------------------------------------------------------


def build_morph_frames(wt: list[Atom], mut: list[Atom], resseq: int, n: int = 9) -> list[list[Atom]]:
    """Interpolate wild type -> mutant in `n` frames with identical atom order.

    Every frame carries the union of the two side chains, so the trajectory
    has a constant atom count (which Mol* requires) and its first frame really
    is the wild type and its last really is the mutant (#35):

    - atoms in both move from their wild-type to their mutant position;
    - mutant-only atoms start collapsed on the wild type's root (CB, or CA for
      a glycine) and grow outward;
    - wild-type-only atoms (Glu's OE1/OE2 when it becomes Val) shrink onto the
      mutant's root and end there.

    A collapsed atom sits exactly on the root atom, inside that atom's own
    ball, so it is not seen. The residue takes the wild type's name for the
    first half and the mutant's for the second, so a hover label matches
    what is on screen.
    """
    if n < 2:
        raise ValueError("a morph needs at least 2 frames")
    wt_site = {a["name"]: a for a in wt if a["resseq"] == resseq}
    mut_site = {a["name"]: a for a in mut if a["resseq"] == resseq}
    def root(site: dict[str, Atom]) -> np.ndarray:
        return site["CB"]["xyz"] if "CB" in site else site["CA"]["xyz"]

    wt_root, mut_root = root(wt_site), root(mut_site)
    wt_only = [a for a in wt if a["resseq"] == resseq and a["name"] not in mut_site]
    wt_name = next(iter(wt_site.values()))["resname"]
    mut_name = next(iter(mut_site.values()))["resname"]
    # The wild-type-only atoms follow the residue's last atom, so the residue
    # stays contiguous in the file.
    last_site = max(i for i, a in enumerate(mut) if a["resseq"] == resseq)

    def lerp(a: np.ndarray, b: np.ndarray, t: float) -> np.ndarray:
        return np.asarray((1.0 - t) * a + t * b, dtype=float)

    frames: list[list[Atom]] = []
    for i in range(n):
        t = i / (n - 1)
        resname = wt_name if t < 0.5 else mut_name
        frame: list[Atom] = []
        for k, a in enumerate(mut):
            if a["resseq"] != resseq:
                frame.append({**a, "xyz": np.asarray(a["xyz"], dtype=float)})
                continue
            start = wt_site[a["name"]]["xyz"] if a["name"] in wt_site else wt_root
            frame.append({**a, "resname": resname, "xyz": lerp(start, a["xyz"], t)})
            if k == last_site:
                for w in wt_only:
                    frame.append({**mut_site["CA"], "name": w["name"], "element": w["element"],
                                  "bfac": w["bfac"], "resname": resname, "xyz": lerp(w["xyz"], mut_root, t)})
        frames.append(frame)
    return frames


# --- gallery asset build ----------------------------------------------------

# One entry per gallery Morph entry or Story. `resseq` is UniProt numbering
# (what the AlphaFold model uses); `label` is the change as the literature
# writes it and names the files.
ENTRIES: list[dict[str, Any]] = [
    {
        "id": "hbb-sickle",
        "uniprot": "P68871",
        "resseq": 7,  # displayed as the historical Glu6
        "wt_res": "GLU",
        "target": "VAL",
        "label": "E6V",
        "frames": 9,
    },
    {
        "id": "kras-g12v",
        "uniprot": "P01116",
        "resseq": 12,  # same in UniProt and the literature
        "wt_res": "GLY",
        "target": "VAL",
        "label": "G12V",
        "frames": 9,
    },
    {
        "id": "hbb-hbc",
        "uniprot": "P68871",
        "resseq": 7,  # the sickle cell site; displayed as Glu6
        "wt_res": "GLU",
        "target": "LYS",
        "label": "E6K",
        "frames": 9,
    },
    {
        "id": "tp53-r175h",
        "uniprot": "P04637",
        "resseq": 175,
        "wt_res": "ARG",
        "target": "HIS",
        "label": "R175H",
        "frames": 9,
    },
    {
        "id": "braf-v600e",
        "uniprot": "P15056",
        "resseq": 600,
        "wt_res": "VAL",
        "target": "GLU",
        "label": "V600E",
        "frames": 9,
    },
]

STRUCTURES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "app", "public", "structures")


def entry_paths(entry: dict[str, Any]) -> dict[str, str]:
    """Where an entry's AlphaFold wild type is read from and its outputs go."""
    stem = os.path.join(STRUCTURES, f"AF-{entry['uniprot']}-F1")
    return {
        "wt": f"{stem}-wt.pdb",
        "mutant": f"{stem}-{entry['label']}.pdb",
        "morph": f"{stem}-{entry['label']}-morph.pdb",
    }


def site_plddt(entry: dict[str, Any]) -> float:
    """AlphaFold's confidence (pLDDT, in the B-factor column) at the site's CA."""
    wt = parse_pdb(entry_paths(entry)["wt"])
    return next(a["bfac"] for a in wt if a["resseq"] == entry["resseq"] and a["name"] == "CA")


def build_entry(entry: dict[str, Any]) -> None:
    p = entry_paths(entry)
    wt = parse_pdb(p["wt"])
    mut = mutate_residue(wt, entry["resseq"], entry["target"])
    frames = build_morph_frames(wt, mut, entry["resseq"], n=entry["frames"])
    write_pdb(mut, p["mutant"])
    write_multimodel_pdb(frames, p["morph"])
    kb = os.path.getsize(p["morph"]) // 1024
    print(f"{entry['id']}: mutant ({len(mut)} atoms), {len(frames)}-frame morph ({kb} KiB), site pLDDT {site_plddt(entry):.1f}")


def main() -> None:
    for entry in ENTRIES:
        build_entry(entry)


if __name__ == "__main__":
    main()
