"""Red-first tests for the pure-Python side-chain placer and morph builder.

Geometry targets are ideal values from standard amino-acid parameters
(Engh & Huber-style): they are asserted directly, since no PyMOL oracle is
available locally (see issue #5).
"""

import math
import unittest

import numpy as np

from place import (
    IDEAL,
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
            self.assertAlmostEqual(d, IDEAL["VAL"]["bond"], places=3)

    def test_val_gammas_sit_at_ideal_angle(self):
        r = self.res(self.mut)
        for g in ("CG1", "CG2"):
            self.assertAlmostEqual(
                angle(r["CA"]["xyz"], r["CB"]["xyz"], r[g]["xyz"]),
                IDEAL["VAL"]["angle"],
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


if __name__ == "__main__":
    unittest.main(verbosity=2)
