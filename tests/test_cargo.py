"""
Unit and Integration Tests for Cargo Aircraft (Freighter) Architecture and FedEx Parsing.
Tests:
1. FedEx Weight and Balance Verification Manifest parsing (W&B)
2. FedEx Export Manifest parsing and destination resolution (CDG vs MEM)
3. Multi-document fusion and cross-check verification (CROSS_CHECK_VERIFIED)
4. Cargo CPM generation with Main Deck (.A/...) and Lower Deck (.F3/..., -F1/N)
5. Cargo UCM generation with line-by-line ULD listing and SI ALL CARGO ULDS SECURED
"""

import os
import unittest
from models import FlightMaster, UldItem
from parsers.cargo_parser import (
    is_cargo_document,
    parse_fedex_wb_manifest,
    parse_fedex_export_manifest,
    cross_check_and_fuse_cargo_ulds
)
from parsers.file_extractor import extract_text_from_file
from parsers.multi_doc_merger import process_and_merge_documents
from generators.cpm_generator import generate_cpm
from generators.ucm_generator import generate_ucm

SAMPLE_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "sample_data")

class TestCargoFreighter(unittest.TestCase):

    def setUp(self):
        wb_path = os.path.join(SAMPLE_DIR, "fedex_weight_and_balance_4774.pdf")
        exp_path = os.path.join(SAMPLE_DIR, "fedex_export_manifest_4774.pdf")
        with open(wb_path, "rb") as f:
            self.wb_bytes = f.read()
        with open(exp_path, "rb") as f:
            self.exp_bytes = f.read()

        self.text_wb, _, _ = extract_text_from_file(self.wb_bytes, "fedex_weight_and_balance_4774.pdf")
        self.text_exp, _, _ = extract_text_from_file(self.exp_bytes, "fedex_export_manifest_4774.pdf")

    def test_01_cargo_document_detection(self):
        is_wb, wb_type = is_cargo_document(self.text_wb, "fedex_weight_and_balance_4774.pdf")
        self.assertTrue(is_wb)
        self.assertEqual(wb_type, "FEDEX_WB")

        is_exp, exp_type = is_cargo_document(self.text_exp, "fedex_export_manifest_4774.pdf")
        self.assertTrue(is_exp)
        self.assertEqual(exp_type, "FEDEX_EXPORT")

    def test_02_fedex_wb_manifest_extraction(self):
        fields, ulds, flt, stats = parse_fedex_wb_manifest(self.text_wb, "wb.pdf")

        # Header fields
        self.assertEqual(flt.flight_number, "4774-09")
        self.assertEqual(flt.day_month_formatted, "09OCT")
        self.assertEqual(flt.flight_date, "09OCT26")
        self.assertEqual(flt.aircraft_reg, "OE-IXK")
        self.assertEqual(flt.aircraft_type, "B737-800")
        self.assertEqual(flt.dep_airport_iata, "SAW")
        self.assertEqual(flt.arr_airport_iata, "CDG")
        self.assertEqual(flt.cargo_weight, 21977)
        self.assertEqual(flt.total_pax, 0)
        self.assertTrue(flt.is_freighter)

        # Void positions
        self.assertEqual(flt.void_positions, ["F1", "F2", "A2", "A3"])

        # Main deck ULDs (12 positions A to M)
        pos_map = {u.position: u for u in ulds}
        self.assertEqual(pos_map["A"].uld_number, "28781FX")
        self.assertEqual(pos_map["A"].weight, 1690)
        self.assertEqual(pos_map["B"].uld_number, "32054FX")
        self.assertEqual(pos_map["B"].weight, 1350)
        self.assertEqual(pos_map["G"].uld_number, "36778FX")
        self.assertEqual(pos_map["G"].weight, 2880)
        self.assertEqual(pos_map["M"].uld_number, "62957FX")
        self.assertEqual(pos_map["M"].weight, 580)

        # Lower deck bulk
        self.assertEqual(pos_map["F3"].weight, 750)
        self.assertEqual(pos_map["A1"].weight, 844)
        self.assertTrue(pos_map["F1"].is_nil)
        self.assertTrue(pos_map["A2"].is_nil)

    def test_03_fedex_export_manifest_extraction(self):
        fields, ulds, flt, stats = parse_fedex_export_manifest(self.text_exp, "exp.pdf")

        self.assertEqual(flt.flight_number, "4774-09")
        self.assertEqual(flt.aircraft_reg, "OE-IXK")
        self.assertEqual(flt.dep_airport_iata, "SAW")
        self.assertEqual(flt.arr_airport_iata, "CDG")

        pos_map = {u.position: u for u in ulds}
        # Destinations check
        self.assertEqual(pos_map["A"].destination, "CDG")
        self.assertEqual(pos_map["B"].destination, "CDG")
        self.assertEqual(pos_map["C"].destination, "CDG")
        self.assertEqual(pos_map["D"].destination, "CDG")
        self.assertEqual(pos_map["E"].destination, "MEM")
        self.assertEqual(pos_map["F"].destination, "CDG")
        self.assertEqual(pos_map["G"].destination, "CDG")
        self.assertEqual(pos_map["H"].destination, "MEM")
        self.assertEqual(pos_map["J"].destination, "MEM")
        self.assertEqual(pos_map["K"].destination, "CDG")
        self.assertEqual(pos_map["L"].destination, "CDG")
        self.assertEqual(pos_map["M"].destination, "MEM")

        # Bulk items
        self.assertIn("F3", stats["bulk_items"])
        self.assertEqual(len(stats["bulk_items"]["F3"]), 4)
        self.assertIn("A1", stats["bulk_items"])
        self.assertEqual(len(stats["bulk_items"]["A1"]), 3)

    def test_04_cross_check_and_fusion(self):
        _, wb_u, _, _ = parse_fedex_wb_manifest(self.text_wb, "wb.pdf")
        _, exp_u, _, _ = parse_fedex_export_manifest(self.text_exp, "exp.pdf")

        fused, report, is_verified = cross_check_and_fuse_cargo_ulds(wb_u, exp_u, default_dest="CDG")
        self.assertTrue(is_verified)
        self.assertEqual(len(fused), 18)

        # Pos E destination is MEM, weight from W&B is 1925
        pos_e = next(u for u in fused if u.position == "E")
        self.assertEqual(pos_e.uld_type, "SAA")
        self.assertEqual(pos_e.uld_number, "36206FX")
        self.assertEqual(pos_e.destination, "MEM")
        self.assertEqual(pos_e.weight, 1925)

        # Pos M destination is MEM, weight from W&B is 580
        pos_m = next(u for u in fused if u.position == "M")
        self.assertEqual(pos_m.uld_type, "AKE")
        self.assertEqual(pos_m.uld_number, "62957FX")
        self.assertEqual(pos_m.destination, "MEM")
        self.assertEqual(pos_m.weight, 580)

    def test_05_multi_doc_merger_and_messages(self):
        res = process_and_merge_documents([
            (self.wb_bytes, "fedex_weight_and_balance_4774.pdf"),
            (self.exp_bytes, "fedex_export_manifest_4774.pdf")
        ])
        self.assertTrue(res.success)
        flt = res.merged_flight

        self.assertEqual(flt.flight_number, "4774-09")
        self.assertEqual(flt.day_month_formatted, "09OCT")
        self.assertEqual(flt.aircraft_reg, "OE-IXK")
        self.assertEqual(flt.cargo_weight, 21977)
        self.assertTrue(flt.is_freighter)
        self.assertEqual(flt.total_pax, 0)

        # Cross checks
        cross_m = [c for c in res.cross_check_items if c.category == "CARGO_MANIFEST"]
        self.assertEqual(len(cross_m), 1)
        self.assertEqual(cross_m[0].status, "MATCH")
        self.assertIn("CROSS_CHECK_VERIFIED", cross_m[0].message)

        # CPM output verification
        cpm = res.messages["cpm"]
        self.assertIn("4774/09OCT.OE-IXK.SAW", cpm)
        self.assertIn(".A/PAG28781FX/CDG/1690/C", cpm)
        self.assertIn(".B/SAA32054FX/CDG/1350/C", cpm)
        self.assertIn(".C/SAA34396FX/CDG/835/C", cpm)
        self.assertIn(".D/AAA10582FX/CDG/1980/C", cpm)
        self.assertIn(".E/SAA36206FX/MEM/1925/C", cpm)
        self.assertIn(".F/SAA30207FX/CDG/1825/C", cpm)
        self.assertIn(".G/SAA36778FX/CDG/2880/C", cpm)
        self.assertIn(".H/SAA32363FX/MEM/1810/C", cpm)
        self.assertIn(".J/AAA10618FX/MEM/2220/C", cpm)
        self.assertIn(".K/SAA33243FX/CDG/1745/C", cpm)
        self.assertIn(".L/PAG27306FX/CDG/1540/C", cpm)
        self.assertIn(".M/AKE62957FX/MEM/580/C", cpm)
        self.assertIn("-F1/N", cpm)
        self.assertIn("-F2/N", cpm)
        self.assertIn(".F3/NIL/CDG/750/C", cpm)
        self.assertIn(".A1/NIL/CDG/844/C", cpm)
        self.assertIn("-A2/N", cpm)
        self.assertIn("-A3/N", cpm)

        # UCM output verification
        ucm = res.messages["ucm"]
        expected_ucm = (
            "UCM\n"
            "4774/09OCT.OEIXK.SAW\n"
            "IN\n"
            "NIL\n"
            "OUT\n"
            ".PAG28781FX.CDG\n"
            ".SAA32054FX.CDG\n"
            ".SAA34396FX.CDG\n"
            ".AAA10582FX.CDG\n"
            ".SAA36206FX.MEM\n"
            ".SAA30207FX.CDG\n"
            ".SAA36778FX.CDG\n"
            ".SAA32363FX.MEM\n"
            ".AAA10618FX.MEM\n"
            ".SAA33243FX.CDG\n"
            ".PAG27306FX.CDG\n"
            ".AKE62957FX.MEM\n"
            "SI ALL CARGO ULDS SECURED"
        )
        self.assertEqual(ucm.strip(), expected_ucm.strip())

if __name__ == '__main__':
    unittest.main()
