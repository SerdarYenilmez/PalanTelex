"""
Automated unit tests for Loadsheet parser.
Tests parsing real loadsheets (AirAsia X and Flynas) provided by the user.
"""

import os
import unittest
from parsers.file_extractor import extract_text_from_file
from parsers.loadsheet_parser import parse_loadsheet_text

SAMPLE_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "sample_data")

class TestLoadsheetParsers(unittest.TestCase):
    def test_parse_airasia_x(self):
        pdf_path = os.path.join(SAMPLE_DIR, "airasia_x_d7605.pdf")
        self.assertTrue(os.path.exists(pdf_path), "AirAsia X sample PDF must exist")

        with open(pdf_path, "rb") as f:
            content = f.read()

        text, method, err = extract_text_from_file(content, "airasia_x_d7605.pdf")
        self.assertIsNone(err)
        self.assertIn("AIRASIA X LOADSHEET", text)

        parsed = parse_loadsheet_text(text, filename="airasia_x_d7605.pdf")
        self.assertTrue(parsed.success)
        flt = parsed.suggested_flight

        # Verify key extracted fields
        self.assertEqual(flt.flight_number, "D7605")
        self.assertEqual(flt.aircraft_reg, "9M-XXK")
        self.assertEqual(flt.aircraft_type, "A330-343")
        self.assertEqual(flt.dep_airport_icao, "LTFJ")
        self.assertEqual(flt.dep_airport_iata, "SAW")
        self.assertEqual(flt.arr_airport_icao, "WMKK")
        self.assertEqual(flt.arr_airport_iata, "KUL")
        self.assertEqual(flt.crew_cockpit, 3)
        self.assertEqual(flt.crew_cabin, 8)

        # Passenger counts
        self.assertEqual(flt.adult_pax, 307)
        self.assertEqual(flt.child_pax, 8)
        self.assertEqual(flt.infant_pax, 1)

        # Compartments
        self.assertEqual(flt.compartments.cp1, 480)
        self.assertEqual(flt.compartments.cp3, 3300)
        self.assertEqual(flt.compartments.cp5, 6)
        self.assertEqual(flt.total_compartment_load, 3786)

    def test_parse_flynas(self):
        pdf_path = os.path.join(SAMPLE_DIR, "flynas_556.pdf")
        self.assertTrue(os.path.exists(pdf_path), "Flynas sample PDF must exist")

        with open(pdf_path, "rb") as f:
            content = f.read()

        text, method, err = extract_text_from_file(content, "flynas_556.pdf")
        self.assertIsNone(err)

        parsed = parse_loadsheet_text(text, filename="flynas_556.pdf")
        self.assertTrue(parsed.success)
        flt = parsed.suggested_flight

        self.assertEqual(flt.flight_number, "556")
        self.assertEqual(flt.aircraft_reg, "HZ-NS39")
        self.assertEqual(flt.dep_airport_icao, "LTFJ")
        self.assertEqual(flt.arr_airport_icao, "OEJN")
        self.assertEqual(flt.arr_airport_iata, "JED")
        self.assertEqual(flt.crew_cockpit, 2)
        self.assertEqual(flt.crew_cabin, 4)

        # Pax
        self.assertEqual(flt.adult_pax, 164)
        self.assertEqual(flt.child_pax, 10)
        self.assertEqual(flt.infant_pax, 3)

        # Compartments
        self.assertEqual(flt.compartments.cp1, 1700)
        self.assertEqual(flt.compartments.cp3, 1000)
        self.assertEqual(flt.compartments.cp4, 550)
        self.assertEqual(flt.compartments.cp5, 455)
        self.assertEqual(flt.total_compartment_load, 3705)

    def test_parse_kuwait_airways_ku158(self):
        pdf_path = os.path.join(SAMPLE_DIR, "kuwait_airways_ku158.pdf")
        self.assertTrue(os.path.exists(pdf_path), "Kuwait Airways sample PDF must exist")

        with open(pdf_path, "rb") as f:
            content = f.read()

        text, method, err = extract_text_from_file(content, "kuwait_airways_ku158.pdf")
        self.assertIsNone(err)

        parsed = parse_loadsheet_text(text, filename="kuwait_airways_ku158.pdf")
        self.assertTrue(parsed.success)
        flt = parsed.suggested_flight

        # 1. Routing: Must be SAW -> KWI, NEVER ZERO -> FUEL
        self.assertNotEqual(flt.dep_airport_iata, "ZERO")
        self.assertNotEqual(flt.arr_airport_iata, "FUEL")
        self.assertEqual(flt.dep_airport_iata, "SAW")
        self.assertEqual(flt.dep_airport_icao, "LTFJ")
        self.assertEqual(flt.arr_airport_iata, "KWI")
        self.assertEqual(flt.arr_airport_icao, "OKBK")

        # 2. Header data: Flight number, reg, version, crew, date
        self.assertEqual(flt.flight_number, "KU158")
        self.assertEqual(flt.aircraft_reg, "9K-APN")
        self.assertEqual(flt.cabin_version, "32J246Y")
        self.assertEqual(flt.crew_cockpit, 2)
        self.assertEqual(flt.crew_cabin, 8)
        self.assertIn("10OCT", flt.flight_date)

        # 3. Passenger breakdown and cabin classes (PAX 32/204)
        self.assertEqual(flt.adult_pax, 231)
        self.assertEqual(flt.child_pax, 5)
        self.assertEqual(flt.infant_pax, 1)
        self.assertEqual(flt.total_pax, 236)
        self.assertEqual(flt.business_pax, 32)
        self.assertEqual(flt.economy_pax, 204)

        # 4. Compartments and Total payload
        self.assertEqual(flt.compartments.cp1, 0)
        self.assertEqual(flt.compartments.cp2, 0)
        self.assertEqual(flt.compartments.cp3, 3671)
        self.assertEqual(flt.compartments.cp4, 4221)
        self.assertEqual(flt.compartments.cp5, 954)
        self.assertEqual(flt.total_compartment_load, 8846)

        # 5. Aircraft weights
        self.assertEqual(flt.zero_fuel_weight_actual, 160676)
        self.assertEqual(flt.take_off_weight_actual, 195976)
        self.assertEqual(flt.trip_fuel, 15800)

        # 6. Airline profile
        self.assertEqual(flt.airline_profile, "KUWAIT")

    def test_eic_and_payload_components_parsing(self):
        sample_loadsheet_eic = """
        LOADSHEET
        FROM/TO   FLIGHT    A/C REG   VERSION   CREW   DATE     TIME
        SAW KUL   D7605/11  9M-XXU    C12Y365   2/8    11OCT26  1200
        WMKK .307/8/1 .T3786. CP1/480 CP2/0 CP3/3300 CP4/0 CP5/6
        TRANSIT/0 .CARGO/0 .BAGGAGE/2706 .EIC/1080
        ZERO FUEL WEIGHT ACTUAL 170000
        """
        resp = parse_loadsheet_text(sample_loadsheet_eic, filename="airasia_eic_sample.txt")
        self.assertTrue(resp.success)
        flt = resp.suggested_flight

        self.assertEqual(flt.flight_number, "D7605")
        self.assertEqual(flt.eic_weight, 1080)
        self.assertEqual(flt.baggage_weight, 2706)
        self.assertEqual(flt.cargo_weight, 0)
        self.assertEqual(flt.compartments.cp1, 480)
        self.assertEqual(flt.compartments.cp3, 3300)
        self.assertEqual(flt.compartments.cp5, 6)
        self.assertEqual(flt.total_compartment_load, 3786)

        # Validation check: Baggage (2706) + EIC (1080) = 3786 kg matches compartment total 3786 kg
        from parsers.validator import validate_flight
        val = validate_flight(flt)
        rule_ids = [item.rule_id for item in val.items]
        self.assertNotIn("PAYLOAD_COMPONENTS_MISMATCH", rule_ids)
        self.assertIn("PAYLOAD_COMPONENTS_BALANCED", rule_ids)

    def test_handwritten_breakup_form_parsing(self):
        from parsers.trip_info_parser import parse_trip_info_text
        img_path = os.path.join(SAMPLE_DIR, "airasia_breakup_form_d7605.jpg")
        if os.path.exists(img_path):
            with open(img_path, "rb") as f:
                content = f.read()
            text, _, _ = extract_text_from_file(content, "airasia_breakup_form_d7605.jpg")
            res = parse_trip_info_text(text, "airasia_breakup_form_d7605.jpg")
            self.assertTrue(res.success)
            flt = res.suggested_flight

            self.assertEqual(flt.flight_number, "D7605")
            self.assertEqual(flt.dep_airport_iata, "SAW")
            self.assertEqual(flt.arr_airport_iata, "KUL")
            self.assertEqual(flt.day_month_formatted, "11OCT")
            self.assertEqual(flt.total_pax, 338)
            self.assertEqual(flt.infant_pax, 1)
            self.assertEqual(flt.adult_pax, 336)
            self.assertEqual(flt.child_pax, 2)
            self.assertEqual(flt.business_pax, 11)
            self.assertEqual(flt.economy_pax, 327)
            self.assertEqual(flt.baggage_pieces, 201)
            self.assertEqual(flt.baggage_weight, 3355)
            self.assertEqual(flt.crew_baggage_pieces, 9)
            self.assertEqual(flt.crew_baggage_weight, 131)

    def test_handwritten_lir_parsing(self):
        from parsers.lir_parser import parse_lir_document
        pdf_path = os.path.join(SAMPLE_DIR, "airasia_lir_filled_d7605.pdf")
        if os.path.exists(pdf_path):
            with open(pdf_path, "rb") as f:
                content = f.read()
            text, _, _ = extract_text_from_file(content, "airasia_lir_filled_d7605.pdf")
            fields, ulds, flt, stats = parse_lir_document(text, "airasia_lir_filled_d7605.pdf", avg_bag_weight=3355/201, tare_weight=65)

            self.assertFalse(stats["is_blank_template"])
            self.assertEqual(stats["total_distributed_pieces"], 195)
            self.assertEqual(flt.flight_number, "D7605")

            ulds_dict = {u.position: u for u in ulds}
            # Pos 11R: AKE79208R7 (R7 suffix strictly preserved, no fabricated B/C)
            self.assertIn("11R", ulds_dict)
            self.assertEqual(ulds_dict["11R"].uld_number, "79208R7")
            self.assertEqual(ulds_dict["11R"].content_code, "")
            self.assertNotIn("D7", ulds_dict["11R"].uld_number)

            # Pos 31L: AKE69916D7 (Content code C explicitly written on document)
            self.assertIn("31L", ulds_dict)
            self.assertEqual(ulds_dict["31L"].uld_number, "69916D7")
            self.assertEqual(ulds_dict["31L"].content_code, "C")

            # Pos 31R: AKE68874D7 (No content code written -> left empty)
            self.assertIn("31R", ulds_dict)
            self.assertEqual(ulds_dict["31R"].uld_number, "68874D7")
            self.assertEqual(ulds_dict["31R"].content_code, "")

            # Pos 34L: 38 pcs, gross weight 699 kg (38 * 16.6915 + 65), code empty
            self.assertIn("34L", ulds_dict)
            self.assertEqual(ulds_dict["34L"].baggage_pieces, 38)
            self.assertEqual(ulds_dict["34L"].weight, 699)
            self.assertEqual(ulds_dict["34L"].content_code, "")

            # Pos 34R: 34 pcs, gross weight 633 kg (34 * 16.6915 + 65)
            self.assertIn("34R", ulds_dict)
            self.assertEqual(ulds_dict["34R"].baggage_pieces, 34)
            self.assertEqual(ulds_dict["34R"].weight, 633)

            # Pos 33L: 40 pcs, gross weight 733 kg (40 * 16.6915 + 65)
            self.assertIn("33L", ulds_dict)
            self.assertEqual(ulds_dict["33L"].baggage_pieces, 40)
            self.assertEqual(ulds_dict["33L"].weight, 733)

            # Pos 33R: 26 pcs, gross weight 499 kg (26 * 16.6915 + 65)
            self.assertIn("33R", ulds_dict)
            self.assertEqual(ulds_dict["33R"].baggage_pieces, 26)
            self.assertEqual(ulds_dict["33R"].weight, 499)

            # Pos 32L: 19 pcs, gross weight 382 kg (19 * 16.6915 + 65)
            self.assertIn("32L", ulds_dict)
            self.assertEqual(ulds_dict["32L"].baggage_pieces, 19)
            self.assertEqual(ulds_dict["32L"].weight, 382)

            # Pos 32R: 31 pcs, gross weight 582 kg (31 * 16.6915 + 65)
            self.assertIn("32R", ulds_dict)
            self.assertEqual(ulds_dict["32R"].baggage_pieces, 31)
            self.assertEqual(ulds_dict["32R"].weight, 582)

            # Pos 24P: PMC13366D7 without fabricated content code (left empty)
            self.assertIn("24P", ulds_dict)
            self.assertIn("13366", ulds_dict["24P"].uld_number)
            self.assertEqual(ulds_dict["24P"].content_code, "")

            # Pos 52: Bulk Loose Bag - 7 pcs, gross weight directly from Loadsheet Compartment 5 (6 kg), content code BY
            self.assertIn("52", ulds_dict)
            self.assertEqual(ulds_dict["52"].baggage_pieces, 7)
            self.assertEqual(ulds_dict["52"].weight, 6)
            self.assertEqual(ulds_dict["52"].content_code, "BY")

            # Dual-Block verification report
            self.assertIn("dual_block_verification", stats)
            self.assertEqual(len(stats["dual_block_verification"]), 11)
            p11r = next(p for p in stats["dual_block_verification"] if p["position"] == "11R")
            self.assertEqual(p11r["status"], "CONFIRMED")
            self.assertEqual(p11r["resolved_uld"], "AKE79208R7")

    def test_lir_suffix_hierarchy(self):
        """Tests Priority 1 (Preserve as written), Priority 2 (AirAsia fallback), Priority 3 (General)."""
        from parsers.lir_parser import resolve_uld_id

        # Priority 1: Explicit suffix written on doc (e.g. R7 in 11R)
        utype, unum, full_id = resolve_uld_id("AKE", "79208", explicit_suffix="R7", is_airasia=True)
        self.assertEqual(unum, "79208R7")
        self.assertEqual(full_id, "AKE79208R7")
        self.assertNotIn("D7", unum)

        # Priority 2: AirAsia fallback (no suffix on doc -> append D7)
        utype, unum, full_id = resolve_uld_id("AKE", "69916", explicit_suffix=None, is_airasia=True)
        self.assertEqual(unum, "69916D7")
        self.assertEqual(full_id, "AKE69916D7")

        utype, unum, full_id = resolve_uld_id("AKE", "68874", explicit_suffix=None, is_airasia=True)
        self.assertEqual(unum, "68874D7")
        self.assertEqual(full_id, "AKE68874D7")

        # Priority 3: Non-AirAsia doc (e.g. Kuwait or Flynas) -> suffix left empty
        utype, unum, full_id = resolve_uld_id("AKE", "69916", explicit_suffix=None, is_airasia=False)
        self.assertEqual(unum, "69916")
        self.assertEqual(full_id, "AKE69916")

    def test_lir_dual_block_cross_verification(self):
        """Tests dual-block cross-verification: Report is Ground Truth and overrides Instruction when conflicting."""
        from parsers.lir_parser import cross_verify_dual_blocks

        # Case 1: Loading Report overrides planned Loading Instructions
        instructions = {
            "42L": {"utype": "AKE", "num": "11111", "suffix": None, "pcs": 30, "code": ""},
            "42R": {"utype": "AKE", "num": "33333", "suffix": None, "pcs": 20, "code": ""}
        }
        report = {
            "42L": {"utype": "AKE", "num": "22222", "suffix": None, "pcs": 35, "code": ""}, # Discrepancy on ramp
            "42R": {"utype": "AKE", "num": "33333", "suffix": None, "pcs": 20, "code": ""}  # Matches
        }

        ulds, verifs, tot_pcs, tot_wt = cross_verify_dual_blocks(instructions, report, is_airasia=True)
        v_dict = {v["position"]: v for v in verifs}

        # 42L: Report is authoritative master
        self.assertEqual(v_dict["42L"]["status"], "REPORT_AUTHORITATIVE")
        self.assertEqual(v_dict["42L"]["resolved_uld"], "AKE22222D7")
        self.assertIn("overrides", v_dict["42L"]["explanation"])

        # 42R: Confirmed
        self.assertEqual(v_dict["42R"]["status"], "CONFIRMED")
        self.assertEqual(v_dict["42R"]["resolved_uld"], "AKE33333D7")

        # Case 2: Report missing/illegible -> fallback to instruction
        instructions_fallback = {
            "31L": {"utype": "AKE", "num": "69916", "suffix": None, "pcs": None, "code": "C"}
        }
        report_empty = {}
        ulds_fb, verifs_fb, _, _ = cross_verify_dual_blocks(instructions_fallback, report_empty, is_airasia=True)
        self.assertEqual(verifs_fb[0]["status"], "INSTRUCTION_FALLBACK")
        self.assertEqual(verifs_fb[0]["resolved_uld"], "AKE69916D7")

    def test_blank_lir_detection(self):
        from parsers.lir_parser import is_blank_lir_template, parse_lir_document
        blank_text = "LOADING INSTRUCTION REPORT - A330 COMPARTMENT No.4 BULK COMPARTMENT No.5"
        self.assertTrue(is_blank_lir_template(blank_text, "lir_blank.pdf"))
        fields, ulds, flt, stats = parse_lir_document(blank_text, "lir_blank.pdf")
        self.assertTrue(stats["is_blank_template"])
        self.assertEqual(len(ulds), 0)

if __name__ == '__main__':
    unittest.main()
