"""Red-first tests for the pure-Python side-chain placer and morph builder.

Geometry targets are ideal values from standard amino-acid parameters
(Engh & Huber-style): they are asserted directly, since no PyMOL oracle is
available locally (see issue #5).
"""

import math
import os
import unittest

import numpy as np

from place import (
    ENTRIES,
    IDEAL,
    entry_paths,
    site_plddt,
    build_morph_frames,
    dihedral,
    angle,
    mutate_residue,
    parse_pdb,
    place_atom,
    write_multimodel_pdb,
)

WT_PDB = "../../app/public/structures/AF-P68871-F1-wt.pdb"
HERO_RESSEQ = 7  # UniProt numbering: Glu7 == historical Glu6 (sickle cell)


class TestNeRF(unittest.TestCase):
    """place_atom must honour the bond length, angle and dihedral it is given."""

    def setUp(self):
        self.a = np.array([0.0, 0.0, 0.0])
        self.b = np.array([1.5, 0.0, 0.0])
        self.c = np.array([2.0, 1.4, 0.0])

    def test_places_at_requested_bond_length(self):
        d = place_atom(self.a, self.b, self.c, 1.521, 110.5, 175.0)
        self.assertAlmostEqual(float(np.linalg.norm(d - self.c)), 1.521, places=4)

    def test_places_at_requested_angle(self):
        d = place_atom(self.a, self.b, self.c, 1.521, 110.5, 175.0)
        self.assertAlmostEqual(angle(self.b, self.c, d), 110.5, places=3)

    def test_places_at_requested_dihedral(self):
        d = place_atom(self.a, self.b, self.c, 1.521, 110.5, 175.0)
        self.assertAlmostEqual(dihedral(self.a, self.b, self.c, d), 175.0, places=3)

    def test_negative_dihedral_round_trips(self):
        d = place_atom(self.a, self.b, self.c, 1.5, 109.5, -60.0)
        self.assertAlmostEqual(dihedral(self.a, self.b, self.c, d), -60.0, places=3)


class TestMutateResidue(unittest.TestCase):
    """Glu7 -> Val must keep the backbone and emit a valid Val side chain."""

    @classmethod
    def setUpClass(cls):
        cls.wt = parse_pdb(WT_PDB)
        cls.mut = mutate_residue(cls.wt, HERO_RESSEQ, "VAL")

    def res(self, struct):
        return {a["name"]: a for a in struct if a["resseq"] == HERO_RESSEQ}

    def test_wt_residue_is_glutamate(self):
        names = self.res(self.wt)
        self.assertTrue(all(a["resname"] == "GLU" for a in names.values()))

    def test_backbone_and_cb_coordinates_are_unchanged(self):
        wt, mut = self.res(self.wt), self.res(self.mut)
        for name in ("N", "CA", "C", "O", "CB"):
            np.testing.assert_allclose(mut[name]["xyz"], wt[name]["xyz"], atol=1e-9)

    def test_residue_is_renamed_to_val(self):
        self.assertTrue(all(a["resname"] == "VAL" for a in self.res(self.mut).values()))

    def test_glu_only_side_chain_atoms_are_gone(self):
        names = set(self.res(self.mut))
        self.assertEqual(names & {"CG", "CD", "OE1", "OE2"}, set())

    def test_val_side_chain_atoms_are_present(self):
        self.assertEqual(set(self.res(self.mut)), {"N", "CA", "C", "O", "CB", "CG1", "CG2"})

    def test_val_gammas_sit_at_ideal_bond_length(self):
        r = self.res(self.mut)
        for g in ("CG1", "CG2"):
            d = float(np.linalg.norm(r[g]["xyz"] - r["CB"]["xyz"]))
            self.assertAlmostEqual(d, 1.521, places=3)

    def test_val_gammas_sit_at_ideal_angle(self):
        r = self.res(self.mut)
        for g in ("CG1", "CG2"):
            self.assertAlmostEqual(
                angle(r["CA"]["xyz"], r["CB"]["xyz"], r[g]["xyz"]),
                110.5,
                places=2,
            )

    def test_gammas_are_separated_by_a_tetrahedral_angle(self):
        r = self.res(self.mut)
        a = angle(r["CG1"]["xyz"], r["CB"]["xyz"], r["CG2"]["xyz"])
        self.assertTrue(100.0 < a < 120.0, f"CG1-CB-CG2 angle {a:.1f} is not tetrahedral")

    def test_no_other_atom_count_changed(self):
        others_wt = [a for a in self.wt if a["resseq"] != HERO_RESSEQ]
        others_mut = [a for a in self.mut if a["resseq"] != HERO_RESSEQ]
        self.assertEqual(len(others_wt), len(others_mut))

    def test_new_atoms_do_not_clash_with_the_rest_of_the_protein(self):
        r = self.res(self.mut)
        others = np.array(
            [a["xyz"] for a in self.mut if a["resseq"] not in (HERO_RESSEQ - 1, HERO_RESSEQ, HERO_RESSEQ + 1)]
        )
        for g in ("CG1", "CG2"):
            dmin = float(np.min(np.linalg.norm(others - r[g]["xyz"], axis=1)))
            self.assertGreater(dmin, 2.2, f"{g} clashes at {dmin:.2f} A")


class TestMorphFrames(unittest.TestCase):
    """The trajectory must start at the wild type and end at the mutant."""

    @classmethod
    def setUpClass(cls):
        cls.wt = parse_pdb(WT_PDB)
        cls.mut = mutate_residue(cls.wt, HERO_RESSEQ, "VAL")
        cls.frames = build_morph_frames(cls.wt, cls.mut, HERO_RESSEQ, n=9)

    def test_frame_count_matches_request(self):
        self.assertEqual(len(self.frames), 9)

    def test_every_frame_has_identical_atom_count_and_order(self):
        names = [(a["resseq"], a["name"]) for a in self.frames[0]]
        for f in self.frames[1:]:
            self.assertEqual([(a["resseq"], a["name"]) for a in f], names)

    def test_first_frame_matches_wild_type_at_the_site(self):
        f, wt = self.frames[0], {a["name"]: a for a in self.wt if a["resseq"] == HERO_RESSEQ}
        for a in f:
            if a["resseq"] == HERO_RESSEQ and a["name"] in wt:
                np.testing.assert_allclose(a["xyz"], wt[a["name"]]["xyz"], atol=1e-6)

    def test_last_frame_matches_mutant_at_the_site(self):
        f = self.frames[-1]
        mut = {a["name"]: a for a in self.mut if a["resseq"] == HERO_RESSEQ}
        for a in f:
            if a["resseq"] == HERO_RESSEQ and a["name"] in mut:
                np.testing.assert_allclose(a["xyz"], mut[a["name"]]["xyz"], atol=1e-6)

    def test_intermediate_frames_move_monotonically(self):
        """CG1 should travel steadily from its start to its end position."""
        track = []
        for f in self.frames:
            for a in f:
                if a["resseq"] == HERO_RESSEQ and a["name"] == "CG1":
                    track.append(a["xyz"])
        end = track[-1]
        dists = [float(np.linalg.norm(p - end)) for p in track]
        for earlier, later in zip(dists, dists[1:]):
            self.assertGreaterEqual(earlier + 1e-9, later)

    def test_backbone_never_moves_across_the_trajectory(self):
        first = {(a["resseq"], a["name"]): a["xyz"] for a in self.frames[0] if a["name"] in ("N", "CA", "C", "O")}
        for f in self.frames[1:]:
            for a in f:
                if a["name"] in ("N", "CA", "C", "O"):
                    np.testing.assert_allclose(a["xyz"], first[(a["resseq"], a["name"])], atol=1e-9)

    def test_writes_a_multimodel_pdb_that_round_trips(self):
        import tempfile, os

        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "morph.pdb")
            write_multimodel_pdb(self.frames, p)
            with open(p) as fh:
                text = fh.read()
            self.assertEqual(text.count("MODEL "), 9)
            self.assertEqual(text.count("ENDMDL"), 9)
            self.assertIn("VAL", text)


KRAS_WT_PDB = "../../app/public/structures/AF-P01116-F1-wt.pdb"
KRAS_RESSEQ = 12  # KRAS G12V: Gly12, same numbering in UniProt and the literature


def _sites(struct):
    by: dict[int, dict] = {}
    for a in struct:
        by.setdefault(a["resseq"], {})[a["name"]] = a["xyz"]
    return by


class TestGlycineGainsABetaCarbon(unittest.TestCase):
    """Gly has no CB, so G12V must build one before it can build Val's gammas (#22)."""

    @classmethod
    def setUpClass(cls):
        cls.wt = parse_pdb(KRAS_WT_PDB)
        cls.mut = mutate_residue(cls.wt, KRAS_RESSEQ, "VAL")
        cls.site = {a["name"]: a for a in cls.mut if a["resseq"] == KRAS_RESSEQ}

    def test_wt_residue_is_glycine_without_cb(self):
        wt = {a["name"]: a for a in self.wt if a["resseq"] == KRAS_RESSEQ}
        self.assertTrue(all(a["resname"] == "GLY" for a in wt.values()))
        self.assertNotIn("CB", wt)

    def test_mutant_has_a_full_valine(self):
        self.assertEqual(set(self.site), {"N", "CA", "C", "O", "CB", "CG1", "CG2"})
        self.assertTrue(all(a["resname"] == "VAL" for a in self.site.values()))

    def test_backbone_is_unchanged(self):
        wt = {a["name"]: a for a in self.wt if a["resseq"] == KRAS_RESSEQ}
        for name in ("N", "CA", "C", "O"):
            np.testing.assert_allclose(self.site[name]["xyz"], wt[name]["xyz"], atol=1e-9)

    def test_new_cb_matches_the_chirality_of_the_proteins_own_residues(self):
        """An L-amino acid's CB sits on one side only; the protein's own CBs are the reference."""
        real = [
            dihedral(r["C"], r["N"], r["CA"], r["CB"]) for r in _sites(self.wt).values() if "CB" in r
        ]
        s = {k: v["xyz"] for k, v in self.site.items()}
        built = dihedral(s["C"], s["N"], s["CA"], s["CB"])
        self.assertAlmostEqual(built, float(np.median(real)), delta=3.0)

    def test_new_cb_sits_at_a_real_bond_length(self):
        d = float(np.linalg.norm(self.site["CB"]["xyz"] - self.site["CA"]["xyz"]))
        self.assertAlmostEqual(d, 1.53, delta=0.01)

    def test_atoms_follow_pdb_order_within_the_residue(self):
        names = [a["name"] for a in self.mut if a["resseq"] == KRAS_RESSEQ]
        self.assertEqual(names, ["N", "CA", "C", "O", "CB", "CG1", "CG2"])

    def test_new_atoms_carry_element_and_do_not_clash(self):
        others = np.array(
            [a["xyz"] for a in self.mut if abs(a["resseq"] - KRAS_RESSEQ) > 1]
        )
        for g in ("CB", "CG1", "CG2"):
            self.assertEqual(self.site[g]["element"], "C")
            dmin = float(np.min(np.linalg.norm(others - self.site[g]["xyz"], axis=1)))
            self.assertGreater(dmin, 2.2, f"{g} clashes at {dmin:.2f} A")

    def test_morph_grows_the_whole_side_chain_out_of_ca(self):
        frames = build_morph_frames(self.wt, self.mut, KRAS_RESSEQ, n=9)
        ca = {a["name"]: a for a in self.wt if a["resseq"] == KRAS_RESSEQ}["CA"]["xyz"]
        first = {a["name"]: a["xyz"] for a in frames[0] if a["resseq"] == KRAS_RESSEQ}
        last = {a["name"]: a["xyz"] for a in frames[-1] if a["resseq"] == KRAS_RESSEQ}
        for g in ("CB", "CG1", "CG2"):
            np.testing.assert_allclose(first[g], ca, atol=1e-9)
            np.testing.assert_allclose(last[g], self.site[g]["xyz"], atol=1e-9)


class TestEntries(unittest.TestCase):
    """place.py builds a list of gallery entries, not one hard-coded hero (#22)."""

    def test_lists_the_hero_and_kras(self):
        ids = [e["id"] for e in ENTRIES]
        self.assertIn("hbb-sickle", ids)
        self.assertIn("kras-g12v", ids)

    def test_every_entry_targets_a_residue_the_placer_can_build(self):
        for e in ENTRIES:
            self.assertIn(e["target"], IDEAL, e["id"])

    def test_hero_keeps_its_published_file_names(self):
        hero = next(e for e in ENTRIES if e["id"] == "hbb-sickle")
        p = entry_paths(hero)
        self.assertEqual(os.path.basename(p["wt"]), "AF-P68871-F1-wt.pdb")
        self.assertEqual(os.path.basename(p["mutant"]), "AF-P68871-F1-E6V.pdb")
        self.assertEqual(os.path.basename(p["morph"]), "AF-P68871-F1-E6V-morph.pdb")

    def test_kras_file_names(self):
        kras = next(e for e in ENTRIES if e["id"] == "kras-g12v")
        p = entry_paths(kras)
        self.assertEqual(os.path.basename(p["mutant"]), "AF-P01116-F1-G12V.pdb")
        self.assertEqual(os.path.basename(p["morph"]), "AF-P01116-F1-G12V-morph.pdb")

    def test_each_entry_site_holds_the_residue_it_claims(self):
        for e in ENTRIES:
            wt = parse_pdb(entry_paths(e)["wt"])
            names = {a["resname"] for a in wt if a["resseq"] == e["resseq"]}
            self.assertEqual(names, {e["wt_res"]}, e["id"])


def _plane_rms(points):
    """Largest distance of any point from the best-fit plane through them."""
    p = np.array(points)
    c = p - p.mean(axis=0)
    normal = np.linalg.svd(c)[2][-1]
    return float(np.max(np.abs(c @ normal)))


class _SideChainCase:
    """Shared checks for one built side chain; subclasses set the site."""

    PDB = ""
    RESSEQ = 0
    TARGET = ""
    EXPECT = ()

    @classmethod
    def setUpClass(cls):
        cls.wt = parse_pdb(cls.PDB)
        cls.mut = mutate_residue(cls.wt, cls.RESSEQ, cls.TARGET)
        cls.site = {a["name"]: a for a in cls.mut if a["resseq"] == cls.RESSEQ}
        cls.xyz = {k: v["xyz"] for k, v in cls.site.items()}

    def dist(self, a, b):
        return float(np.linalg.norm(self.xyz[a] - self.xyz[b]))

    def test_new_atoms_follow_cb_in_the_models_own_order(self):
        """AlphaFold writes N, CA, C, CB, O; the kept atoms keep that order and the new side chain follows CB."""
        kept = [a["name"] for a in self.wt if a["resseq"] == self.RESSEQ and a["name"] in ("N", "CA", "C", "O", "CB")]
        i = kept.index("CB") + 1
        names = [a["name"] for a in self.mut if a["resseq"] == self.RESSEQ]
        self.assertEqual(names, kept[:i] + list(self.EXPECT) + kept[i:])

    def test_renamed(self):
        self.assertTrue(all(a["resname"] == self.TARGET for a in self.site.values()))

    def test_backbone_and_cb_unchanged(self):
        wt = {a["name"]: a for a in self.wt if a["resseq"] == self.RESSEQ}
        for name in ("N", "CA", "C", "O", "CB"):
            np.testing.assert_allclose(self.xyz[name], wt[name]["xyz"], atol=1e-9)

    def test_elements_follow_names(self):
        for name in self.EXPECT:
            self.assertEqual(self.site[name]["element"], name[0], name)

    def test_no_clash_with_the_rest_of_the_protein(self):
        others = np.array([a["xyz"] for a in self.mut if abs(a["resseq"] - self.RESSEQ) > 1])
        for name in self.EXPECT:
            dmin = float(np.min(np.linalg.norm(others - self.xyz[name], axis=1)))
            self.assertGreater(dmin, 2.2, f"{name} clashes at {dmin:.2f} A")


class TestLysine(_SideChainCase, unittest.TestCase):
    """HBB E6K (HbC): Glu7 -> Lys, the same site as sickle cell (#23)."""

    PDB, RESSEQ, TARGET = WT_PDB, HERO_RESSEQ, "LYS"
    EXPECT = ("CG", "CD", "CE", "NZ")

    def test_chain_bond_lengths(self):
        for a, b, d in (("CB", "CG", 1.52), ("CG", "CD", 1.52), ("CD", "CE", 1.52), ("CE", "NZ", 1.489)):
            self.assertAlmostEqual(self.dist(a, b), d, delta=0.01, msg=f"{a}-{b}")

    def test_chain_bond_angles_are_tetrahedral(self):
        for a, b, c in (("CA", "CB", "CG"), ("CB", "CG", "CD"), ("CG", "CD", "CE"), ("CD", "CE", "NZ")):
            ang = angle(self.xyz[a], self.xyz[b], self.xyz[c])
            self.assertTrue(108.0 < ang < 116.0, f"{a}-{b}-{c} {ang:.1f}")


TP53_WT_PDB = "../../app/public/structures/AF-P04637-F1-wt.pdb"
BRAF_WT_PDB = "../../app/public/structures/AF-P15056-F1-wt.pdb"


class TestHistidine(_SideChainCase, unittest.TestCase):
    """TP53 R175H: Arg175 -> His, a planar five-membered ring (#24)."""

    PDB, RESSEQ, TARGET = TP53_WT_PDB, 175, "HIS"
    EXPECT = ("CG", "ND1", "CD2", "CE1", "NE2")

    def test_ring_and_cb_are_planar(self):
        self.assertLess(_plane_rms([self.xyz[n] for n in ("CB", *self.EXPECT)]), 0.05)

    def test_ring_bond_lengths(self):
        for a, b, d in (("CB", "CG", 1.497), ("CG", "ND1", 1.378), ("CG", "CD2", 1.354),
                        ("ND1", "CE1", 1.321), ("CD2", "NE2", 1.374)):
            self.assertAlmostEqual(self.dist(a, b), d, delta=0.01, msg=f"{a}-{b}")

    def test_ring_closes(self):
        """CE1-NE2 is never placed directly; it closes only if the geometry is right."""
        self.assertAlmostEqual(self.dist("CE1", "NE2"), 1.32, delta=0.05)


class TestGlutamate(_SideChainCase, unittest.TestCase):
    """BRAF V600E: Val600 -> Glu, a planar carboxylate (#25)."""

    PDB, RESSEQ, TARGET = BRAF_WT_PDB, 600, "GLU"
    EXPECT = ("CG", "CD", "OE1", "OE2")

    def test_bond_lengths(self):
        for a, b, d in (("CB", "CG", 1.52), ("CG", "CD", 1.516), ("CD", "OE1", 1.249), ("CD", "OE2", 1.249)):
            self.assertAlmostEqual(self.dist(a, b), d, delta=0.01, msg=f"{a}-{b}")

    def test_carboxylate_is_planar(self):
        self.assertLess(_plane_rms([self.xyz[n] for n in ("CG", "CD", "OE1", "OE2")]), 0.02)

    def test_carboxylate_angle(self):
        self.assertAlmostEqual(angle(self.xyz["OE1"], self.xyz["CD"], self.xyz["OE2"]), 123.0, delta=3.0)


class TestMoreEntries(unittest.TestCase):
    """The Morph entries of decision 27 (#23-#25)."""

    def entry(self, id_):
        return next(e for e in ENTRIES if e["id"] == id_)

    def test_lists_every_morph_entry(self):
        ids = {e["id"] for e in ENTRIES}
        self.assertTrue({"hbb-sickle", "kras-g12v", "hbb-hbc", "tp53-r175h", "braf-v600e"} <= ids)

    def test_file_names(self):
        for id_, stem in (("hbb-hbc", "AF-P68871-F1-E6K"), ("tp53-r175h", "AF-P04637-F1-R175H"),
                          ("braf-v600e", "AF-P15056-F1-V600E")):
            self.assertEqual(os.path.basename(entry_paths(self.entry(id_))["morph"]), f"{stem}-morph.pdb")

    def test_site_plddt_is_read_from_the_model(self):
        self.assertAlmostEqual(site_plddt(self.entry("tp53-r175h")), 96.62, places=2)
        self.assertAlmostEqual(site_plddt(self.entry("braf-v600e")), 49.06, places=2)

    def test_built_morphs_stay_small_enough_to_serve(self):
        """Cloudflare's static-asset cap is 25 MiB a file; stay well under it."""
        for e in ENTRIES:
            p = entry_paths(e)["morph"]
            if os.path.exists(p):
                self.assertLess(os.path.getsize(p), 8 * 1024 * 1024, e["id"])


class TestMorphStartsOnTheRealWildType(unittest.TestCase):
    """#35: frame 0 is the wild type and the last frame the mutant, atom for atom.

    Every frame carries the union of both side chains (a constant atom count,
    which Mol* needs). Atoms a frame does not have yet, or no longer has, sit
    collapsed on the residue's root (CB, or CA for a glycine) where they are
    hidden inside that atom's own ball.
    """

    CASES = (
        ("E6V", WT_PDB, HERO_RESSEQ, "VAL"),
        ("E6K", WT_PDB, HERO_RESSEQ, "LYS"),
        ("G12V", KRAS_WT_PDB, KRAS_RESSEQ, "VAL"),
        ("R175H", TP53_WT_PDB, 175, "HIS"),
    )

    @classmethod
    def setUpClass(cls):
        cls.built = {}
        for label, pdb, resseq, target in cls.CASES:
            wt = parse_pdb(pdb)
            mut = mutate_residue(wt, resseq, target)
            cls.built[label] = (wt, mut, resseq, build_morph_frames(wt, mut, resseq, n=9))

    @staticmethod
    def site(struct, resseq):
        return {a["name"]: a for a in struct if a["resseq"] == resseq}

    @staticmethod
    def root(site):
        return site["CB"]["xyz"] if "CB" in site else site["CA"]["xyz"]

    def test_first_frame_is_the_wild_type(self):
        for label, (wt, _mut, resseq, frames) in self.built.items():
            w, f0 = self.site(wt, resseq), self.site(frames[0], resseq)
            with self.subTest(label):
                self.assertTrue(set(w) <= set(f0), f"{label}: wild-type atoms missing from frame 0: {sorted(set(w) - set(f0))}")
                for name, a in w.items():
                    np.testing.assert_allclose(f0[name]["xyz"], a["xyz"], atol=1e-9)
                for name in set(f0) - set(w):
                    np.testing.assert_allclose(f0[name]["xyz"], self.root(w), atol=1e-9, err_msg=f"{label} {name}")
                self.assertEqual({a["resname"] for a in f0.values()}, {next(iter(w.values()))["resname"]})

    def test_last_frame_is_the_mutant(self):
        for label, (_wt, mut, resseq, frames) in self.built.items():
            m, fz = self.site(mut, resseq), self.site(frames[-1], resseq)
            with self.subTest(label):
                self.assertTrue(set(m) <= set(fz))
                for name, a in m.items():
                    np.testing.assert_allclose(fz[name]["xyz"], a["xyz"], atol=1e-9)
                for name in set(fz) - set(m):
                    np.testing.assert_allclose(fz[name]["xyz"], self.root(m), atol=1e-9, err_msg=f"{label} {name}")
                self.assertEqual({a["resname"] for a in fz.values()}, {next(iter(m.values()))["resname"]})

    def test_every_frame_has_the_same_atoms_in_the_same_order(self):
        for label, (*_rest, frames) in self.built.items():
            names = [(a["resseq"], a["name"]) for a in frames[0]]
            with self.subTest(label):
                for f in frames[1:]:
                    self.assertEqual([(a["resseq"], a["name"]) for a in f], names)

    def test_the_residue_is_renamed_once_at_the_midpoint(self):
        for label, (wt, mut, resseq, frames) in self.built.items():
            w = next(a["resname"] for a in wt if a["resseq"] == resseq)
            m = next(a["resname"] for a in mut if a["resseq"] == resseq)
            names = [next(a["resname"] for a in f if a["resseq"] == resseq) for f in frames]
            with self.subTest(label):
                self.assertEqual(names, [w] * 4 + [m] * 5)

    def test_the_rest_of_the_protein_is_untouched(self):
        for label, (_wt, mut, resseq, frames) in self.built.items():
            others = [a for a in mut if a["resseq"] != resseq]
            with self.subTest(label):
                for f in (frames[0], frames[4], frames[-1]):
                    self.assertEqual(len([a for a in f if a["resseq"] != resseq]), len(others))


if __name__ == "__main__":
    unittest.main(verbosity=2)
