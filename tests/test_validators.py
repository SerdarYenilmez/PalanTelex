"""
Automated unit tests for validation engine.
Tests flight data consistency, passenger checks, and compartment weight verifications.
"""

import unittest
from models import FlightMaster, CompartmentDistribution
from parsers.validator import validate_flight

class TestValidators(unittest.TestCase):
    def test_valid_flight(self):
        flight = FlightMaster(
            flight_number="D7605",
            aircraft_reg="9M-XXU",
            dep_airport_iata="SAW",
            arr_airport_iata="KUL",
            total_pax=328,
            adult_pax=311,
            child_pax=17,
            total_compartment_load=3183,
            compartments=CompartmentDistribution(cp1=480, cp2=0, cp3=0, cp4=2677, cp5=26),
            baggage_pieces=143,
            baggage_weight=2271
        )
        val = validate_flight(flight)
        self.assertTrue(val.is_valid)
        self.assertEqual(val.error_count, 0)

    def test_missing_flight_number(self):
        flight = FlightMaster(
            flight_number="",
            aircraft_reg="9M-XXU",
            dep_airport_iata="SAW",
            arr_airport_iata="KUL"
        )
        val = validate_flight(flight)
        self.assertFalse(val.is_valid)
        self.assertGreaterEqual(val.error_count, 1)
        rules = [it.rule_id for it in val.items]
        self.assertIn("FLT_NUM_REQUIRED", rules)

    def test_compartment_sum_mismatch(self):
        # Compartment sum is 480 + 2677 = 3157, but total entered is 3183 -> ERROR
        flight = FlightMaster(
            flight_number="D7605",
            aircraft_reg="9M-XXU",
            dep_airport_iata="SAW",
            arr_airport_iata="KUL",
            total_compartment_load=3183,
            compartments=CompartmentDistribution(cp1=480, cp2=0, cp3=0, cp4=2677, cp5=0) # 3157 != 3183
        )
        val = validate_flight(flight)
        self.assertFalse(val.is_valid)
        rules = [it.rule_id for it in val.items]
        self.assertIn("COMP_TOTAL_MISMATCH", rules)

    def test_pax_sum_warning(self):
        # Adult (300) + Child (17) = 317 != 328
        flight = FlightMaster(
            flight_number="D7605",
            aircraft_reg="9M-XXU",
            dep_airport_iata="SAW",
            arr_airport_iata="KUL",
            total_pax=328,
            adult_pax=300,
            child_pax=17
        )
        val = validate_flight(flight)
        rules = [it.rule_id for it in val.items]
        self.assertIn("PAX_SUM_MISMATCH", rules)

    def test_eic_payload_components_sum_and_mismatch(self):
        # Case 1: EIC is missing (0 kg) -> Misbalance of 1080 kg triggers warning
        flight_missing_eic = FlightMaster(
            flight_number="D7605",
            aircraft_reg="9M-XXU",
            dep_airport_iata="SAW",
            arr_airport_iata="KUL",
            total_compartment_load=3786,
            compartments=CompartmentDistribution(cp1=480, cp2=0, cp3=3300, cp4=0, cp5=6),
            baggage_weight=2706,
            eic_weight=0
        )
        val1 = validate_flight(flight_missing_eic)
        rules1 = [it.rule_id for it in val1.items]
        self.assertIn("PAYLOAD_COMPONENTS_MISMATCH", rules1)

        # Case 2: EIC is parsed as 1080 kg -> 2706 + 1080 = 3786 kg -> Warning eliminated
        flight_with_eic = FlightMaster(
            flight_number="D7605",
            aircraft_reg="9M-XXU",
            dep_airport_iata="SAW",
            arr_airport_iata="KUL",
            total_compartment_load=3786,
            compartments=CompartmentDistribution(cp1=480, cp2=0, cp3=3300, cp4=0, cp5=6),
            baggage_weight=2706,
            eic_weight=1080
        )
        val2 = validate_flight(flight_with_eic)
        rules2 = [it.rule_id for it in val2.items]
        self.assertNotIn("PAYLOAD_COMPONENTS_MISMATCH", rules2)
        self.assertIn("PAYLOAD_COMPONENTS_BALANCED", rules2)

    def test_cross_check_pax_and_class_mismatch(self):
        from parsers.validator import cross_check_documents
        from models import FlightMaster

        ls_flt = FlightMaster(
            flight_number="D7605",
            total_pax=315,
            business_pax=0,
            economy_pax=315
        )
        ti_flt = FlightMaster(
            flight_number="D7605",
            total_pax=338,
            infant_pax=1,
            adult_pax=336,
            child_pax=2,
            business_pax=11,
            economy_pax=327
        )

        doc_map = {
            "loadsheet.pdf": {"doc_type": "LOADSHEET", "flt": ls_flt},
            "trip_info.jpg": {"doc_type": "TRIP_INFO", "flt": ti_flt}
        }

        cross_items, val_items = cross_check_documents(doc_map, ls_flt)
        rule_ids = [v.rule_id for v in val_items]

        # 1. Large Pax mismatch (315 vs 338) triggers warning
        self.assertIn("PAX_CROSS_CHECK_MISMATCH", rule_ids)
        pax_cc = next(c for c in cross_items if c.category == "PAX")
        self.assertEqual(pax_cc.status, "MISMATCH")
        self.assertIn("23 Pax", pax_cc.difference)

        # 2. Cabin class is governed by Loadsheet authority (Verified)
        class_cc = next(c for c in cross_items if c.category == "CABIN_CLASS")
        self.assertEqual(class_cc.status, "MATCH")
        self.assertIn("Loadsheet Config Applied", class_cc.message)

    def test_cross_check_baggage_and_lir_pieces_mismatch(self):
        from parsers.validator import cross_check_documents
        from models import FlightMaster, UldItem

        # Loadsheet has 2706 kg (does not match composite tare formula)
        ls_flt = FlightMaster(flight_number="D7605", baggage_weight=2706)
        # Trip info has 201 pcs / 3355 kg
        ti_flt = FlightMaster(flight_number="D7605", baggage_pieces=201, baggage_weight=3355)
        # LIR has 195 pcs distributed (e.g. 38+40+34+26+31+19+7)
        lir_flt = FlightMaster(flight_number="D7605", ulds=[
            UldItem(position="42L", baggage_pieces=38),
            UldItem(position="42R", baggage_pieces=40),
            UldItem(position="41L", baggage_pieces=34),
            UldItem(position="41R", baggage_pieces=26),
            UldItem(position="43L", baggage_pieces=31),
            UldItem(position="43R", baggage_pieces=19),
            UldItem(position="52",  baggage_pieces=7)
        ])

        doc_map = {
            "loadsheet.pdf": {"doc_type": "LOADSHEET", "flt": ls_flt},
            "trip_info.jpg": {"doc_type": "TRIP_INFO", "flt": ti_flt},
            "lir.pdf": {"doc_type": "LOADING_PLAN", "flt": lir_flt}
        }

        cross_items, val_items = cross_check_documents(doc_map, ls_flt)
        rule_ids = [v.rule_id for v in val_items]

        # Baggage weight mismatch: 3355 vs 2706 -> diff 649 kg
        self.assertIn("BAGGAGE_CROSS_CHECK_MISMATCH", rule_ids)
        b_cc = next(c for c in cross_items if c.category == "BAGGAGE")
        self.assertEqual(b_cc.status, "MISMATCH")
        self.assertEqual(b_cc.difference, "649 kg")

        # LIR pieces aligned with Trip Info authority (Verified within hold distribution)
        lir_cc = next(c for c in cross_items if c.category == "LIR_PIECES")
        self.assertEqual(lir_cc.status, "MATCH")
        self.assertIn("Trip Info Authoritative", lir_cc.message)

    def test_operational_flight_d7605_all_verified(self):
        """Tests the authentic operational D7605 flight figures where all 4 cross-checks reconcile."""
        from parsers.validator import cross_check_documents
        from models import FlightMaster, UldItem

        ls_flt = FlightMaster(
            flight_number="D7605",
            total_pax=339,
            business_pax=0,
            economy_pax=339,
            baggage_weight=3941,
            crew_cockpit=2,
            crew_cabin=8
        )
        ti_flt = FlightMaster(
            flight_number="D7605",
            total_pax=338,
            adult_pax=336,
            child_pax=2,
            infant_pax=1,
            business_pax=11,
            economy_pax=327,
            baggage_pieces=201,
            baggage_weight=3355,
            crew_baggage_pieces=9,
            crew_baggage_weight=131
        )
        lir_flt = FlightMaster(
            flight_number="D7605",
            ulds=[
                UldItem(position="11R", uld_number="79208R7", uld_type="AKE", content_code=""),
                UldItem(position="24P", uld_number="13366D7", uld_type="PMC", content_code="C"),
                UldItem(position="31L", uld_number="69916D7", uld_type="AKE", content_code="C"),
                UldItem(position="31R", uld_number="68874D7", uld_type="AKE", content_code=""),
                UldItem(position="32L", uld_number="69728D7", uld_type="AKE", baggage_pieces=19),
                UldItem(position="32R", uld_number="66710D7", uld_type="AKE", baggage_pieces=31),
                UldItem(position="33L", uld_number="83424D7", uld_type="AKE", baggage_pieces=40),
                UldItem(position="33R", uld_number="37123D7", uld_type="AKE", baggage_pieces=26),
                UldItem(position="34L", uld_number="37735D7", uld_type="AKE", baggage_pieces=38),
                UldItem(position="34R", uld_number="34848D7", uld_type="AKE", baggage_pieces=34),
                UldItem(position="52", uld_type="BULK", baggage_pieces=7)
            ]
        )

        doc_map = {
            "loadsheet.pdf": {"doc_type": "LOADSHEET", "flt": ls_flt},
            "trip_info.jpg": {"doc_type": "TRIP_INFO", "flt": ti_flt},
            "lir.pdf": {"doc_type": "LOADING_PLAN", "flt": lir_flt}
        }

        cross_items, val_items = cross_check_documents(doc_map, ls_flt)
        # All 4 operational checks must be verified with zero warnings
        self.assertEqual(len(val_items), 0)
        self.assertEqual(len(cross_items), 4)
        self.assertTrue(all(ci.status == "MATCH" for ci in cross_items))

        # Check specific messages
        pax_cc = next(c for c in cross_items if c.category == "PAX")
        self.assertIn("Engineer Included", pax_cc.message)

        class_cc = next(c for c in cross_items if c.category == "CABIN_CLASS")
        self.assertIn("Loadsheet Config Applied", class_cc.message)

        bag_cc = next(c for c in cross_items if c.category == "BAGGAGE")
        self.assertIn("455 kg (7x AKE Tare) = 3941 kg", bag_cc.message)

        lir_cc = next(c for c in cross_items if c.category == "LIR_PIECES")
        self.assertIn("Trip Info Authoritative", lir_cc.message)

    def test_cross_check_all_matching(self):
        from parsers.validator import cross_check_documents
        from models import FlightMaster, UldItem

        ls_flt = FlightMaster(
            flight_number="D7605",
            total_pax=338,
            business_pax=11,
            economy_pax=327,
            baggage_weight=3355
        )
        ti_flt = FlightMaster(
            flight_number="D7605",
            total_pax=338,
            business_pax=11,
            economy_pax=327,
            baggage_pieces=201,
            baggage_weight=3355
        )
        lir_flt = FlightMaster(flight_number="D7605", ulds=[
            UldItem(position="32L", baggage_pieces=100),
            UldItem(position="32R", baggage_pieces=101)
        ])

        doc_map = {
            "loadsheet.pdf": {"doc_type": "LOADSHEET", "flt": ls_flt},
            "trip_info.jpg": {"doc_type": "TRIP_INFO", "flt": ti_flt},
            "lir.pdf": {"doc_type": "LOADING_PLAN", "flt": lir_flt}
        }

        cross_items, val_items = cross_check_documents(doc_map, ls_flt)
        self.assertEqual(len(val_items), 0)
        self.assertTrue(all(ci.status == "MATCH" for ci in cross_items))

    def test_586kg_composite_baggage_reconciliation(self):
        """Specifically verifies the 586 kg difference equation (3941 - 3355 = 131 + 7*65)."""
        from parsers.validator import cross_check_documents
        from models import FlightMaster, UldItem

        ls_flt = FlightMaster(flight_number="D7605", baggage_weight=3941)
        ti_flt = FlightMaster(flight_number="D7605", baggage_pieces=201, baggage_weight=3355, crew_baggage_weight=131)
        lir_flt = FlightMaster(
            flight_number="D7605",
            ulds=[
                UldItem(position="11R", uld_number="79208R7", uld_type="AKE", content_code=""),
                UldItem(position="24P", uld_number="13366D7", uld_type="PMC", content_code="C"),
                UldItem(position="31L", uld_number="69916D7", uld_type="AKE", content_code="C"),
                UldItem(position="31R", uld_number="68874D7", uld_type="AKE", content_code=""),
                UldItem(position="32L", uld_number="69728D7", uld_type="AKE", baggage_pieces=19),
                UldItem(position="32R", uld_number="66710D7", uld_type="AKE", baggage_pieces=31),
                UldItem(position="33L", uld_number="83424D7", uld_type="AKE", baggage_pieces=40),
                UldItem(position="33R", uld_number="37123D7", uld_type="AKE", baggage_pieces=26),
                UldItem(position="34L", uld_number="37735D7", uld_type="AKE", baggage_pieces=38),
                UldItem(position="34R", uld_number="34848D7", uld_type="AKE", baggage_pieces=34),
                UldItem(position="52", uld_type="BULK", baggage_pieces=7)
            ]
        )

        doc_map = {
            "loadsheet.pdf": {"doc_type": "LOADSHEET", "flt": ls_flt},
            "trip_info.jpg": {"doc_type": "TRIP_INFO", "flt": ti_flt},
            "lir.pdf": {"doc_type": "LOADING_PLAN", "flt": lir_flt}
        }

        cross_items, val_items = cross_check_documents(doc_map, ls_flt)
        # Must produce MATCH and zero validation warnings for baggage
        bag_items = [ci for ci in cross_items if ci.category == "BAGGAGE"]
        self.assertEqual(len(bag_items), 1)
        self.assertEqual(bag_items[0].status, "MATCH")
        self.assertEqual(bag_items[0].message, "Matched: 3355 kg (Pax) + 131 kg (Crew) + 455 kg (7x AKE Tare) = 3941 kg")
        self.assertNotIn("BAGGAGE_CROSS_CHECK_MISMATCH", [vi.rule_id for vi in val_items])

if __name__ == '__main__':
    unittest.main()
