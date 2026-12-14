"""
Automated unit tests for MVT, LDM, CPM, and UCM generators.
Verifies message generation against authentic operational examples provided by the user.
"""

import unittest
from models import FlightMaster, CompartmentDistribution, UldItem
from generators.mvt_generator import generate_mvt
from generators.ldm_generator import generate_ldm
from generators.cpm_generator import generate_cpm, compute_ake_weight
from generators.ucm_generator import generate_ucm

class TestMessageGenerators(unittest.TestCase):
    def setUp(self):
        # Setup sample matching user's real flight D7605
        self.flight = FlightMaster(
            flight_number="D7605",
            flight_date="15DEC",
            day_month_formatted="15",
            aircraft_reg="9M-XXU",
            aircraft_type="A330-343",
            dep_airport_icao="LTFJ",
            dep_airport_iata="SAW",
            arr_airport_icao="WMKK",
            arr_airport_iata="KUL",
            cabin_version="C12Y365",
            crew_cockpit=3,
            crew_cabin=8,
            off_block_time="1436",
            airborne_time="1458",
            est_arrival_time="0100",
            has_delay=True,
            delay_code_1="93",
            delay_code_2="81",
            delay_time_1="0010",
            delay_time_2="0006",
            total_pax=328,
            adult_pax=311,
            child_pax=17,
            infant_pax=1,
            business_pax=3,
            economy_pax=325,
            pad_pax=0,
            eob_value="0",
            baggage_pieces=143,
            baggage_weight=2271,
            crew_baggage_pieces=7,
            crew_baggage_weight=107,
            cargo_weight=0,
            mail_weight=0,
            eic_weight=805,
            daa_weight=0,
            total_compartment_load=3183,
            compartments=CompartmentDistribution(cp1=480, cp2=0, cp3=0, cp4=2677, cp5=26),
            ake_tare_weight=65,
            ulds=[
                UldItem(position="11L", uld_type="AKE", uld_number="79208R7", destination="KUL", weight=480, content_code="E", remarks="FAK"),
                UldItem(position="11R", is_nil=True),
                UldItem(position="41L", uld_type="AKE", uld_number="39016R7", destination="KUL", weight=721, content_code="BY"),
                UldItem(position="41R", is_nil=True),
                UldItem(position="42L", uld_type="AKE", uld_number="79946R7", destination="KUL", weight=721, content_code="BY"),
                UldItem(position="42R", uld_type="AKE", uld_number="75875R7", destination="KUL", weight=417, content_code="BY"),
                UldItem(position="43L", uld_type="AKE", uld_number="66723R7", destination="KUL", weight=225, content_code="BS"),
                UldItem(position="43R", uld_type="AKE", uld_number="79636R7", destination="KUL", weight=593, content_code="BT"),
                UldItem(position="51", is_blocked=True),
                UldItem(position="52", destination="SAW", weight=26, content_code="B"),
                UldItem(position="53", is_blocked=True)
            ],
            cpm_special_instructions="-02PCS BGE LDD IN H52",
            ucm_special_instructions="SAW-KUL"
        )

    def test_mvt_generation(self):
        mvt = generate_mvt(self.flight)
        expected_lines = [
            "MVT",
            "D7605/15.9MXXU.SAW",
            "AD 1436/1458 EA  0100KUL",
            "DL93/81/0010/0006",
            "PX328+1"
        ]
        expected_output = "\n".join(expected_lines)
        self.assertEqual(mvt.strip(), expected_output.strip())

    def test_ldm_generation(self):
        ldm = generate_ldm(self.flight)
        # Expected lines matching the user's authentic LDM sample
        self.assertIn("LDM", ldm)
        self.assertIn("D7605/15.9M-XXU.C12Y365.3/8", ldm)
        self.assertIn("-KUL.311/17/01.T3183.1/480.2/0.3/0.4/2677.5/26", ldm)
        self.assertIn(".PAX/3/325.PAD/0", ldm)
        self.assertIn("SI       .B/2271   .C/0   .M/0   .E/805   .DAA/0", ldm)
        self.assertIn("-BGE      :   143PCS / 2271KGS", ldm)
        self.assertIn("-CREW BGE :  07PCS / 107KGS", ldm)
        self.assertIn("-0 EOB 0B", ldm)
        self.assertIn("END", ldm)

    def test_cpm_generation(self):
        # Test AKE calculation formula
        # avg = 2271 / 143 = 15.881 kg/pc
        # for 42 pcs: 15.881 * 42 + 65 = 667 + 65 = 732 (approx 721 depending on airline tare)
        wt, detail = compute_ake_weight(42, 2271, 143, tare_weight=65)
        self.assertTrue(detail["calculated"])
        self.assertGreater(wt, 700)

        cpm = generate_cpm(self.flight)
        self.assertIn("CPM", cpm)
        self.assertIn("D7605/15.9M-XXU.SAW", cpm)
        self.assertIn("-11L/AKE79208R7/KUL/480/E.FAK-11R/N", cpm)
        self.assertIn("-41L/AKE39016R7/KUL/721/BY-41R/N", cpm)
        self.assertIn("-42L/AKE79946R7/KUL/721/BY-42R/AKE75875R7/KUL/417/BY", cpm)
        self.assertIn("-43L/AKE66723R7/KUL/225/BS-43R/AKE79636R7/KUL/593/BT", cpm)
        self.assertIn("-52/SAW/26/B", cpm)
        self.assertIn("SI", cpm)
        self.assertIn("-02PCS BGE LDD IN H52", cpm)

    def test_ucm_generation(self):
        ucm = generate_ucm(self.flight)
        self.assertIn("UCM", ucm)
        self.assertIn("D7605/15.9MXXU.SAW", ucm)
        self.assertIn("IN\nNIL", ucm)
        self.assertIn("OUT", ucm)
        self.assertIn(".AKE39016R7.KUL", ucm)
        self.assertIn(".AKE79946R7.KUL", ucm)
        self.assertIn("SI SAW-KUL", ucm)

    def test_ucm_user_specification_format(self):
        """Tests exact user specification for UCM format."""
        flt = FlightMaster(
            flight_number="D7605",
            day_month_formatted="11OCT",
            aircraft_reg="9M-XXU",
            dep_airport_iata="SAW",
            arr_airport_iata="KUL",
            ulds=[
                UldItem(position="11R", uld_type="AKE", uld_number="79208R7", destination="KUL"),
                UldItem(position="24P", uld_type="PMC", uld_number="13366D7", destination="KUL"),
                UldItem(position="31L", uld_type="AKE", uld_number="69916D7", destination="KUL"),
                UldItem(position="31R", uld_type="AKE", uld_number="68874D7", destination="KUL"),
                UldItem(position="32L", uld_type="AKE", uld_number="69728D7", destination="KUL"),
                UldItem(position="32R", uld_type="AKE", uld_number="66710D7", destination="KUL"),
                UldItem(position="33L", uld_type="AKE", uld_number="83424D7", destination="KUL"),
                UldItem(position="33R", uld_type="AKE", uld_number="37123D7", destination="KUL"),
                UldItem(position="34L", uld_type="AKE", uld_number="37735D7", destination="KUL"),
                UldItem(position="34R", uld_type="AKE", uld_number="34848D7", destination="KUL"),
                UldItem(position="52",  uld_type="BULK", uld_number="", destination="KUL")
            ]
        )
        ucm = generate_ucm(flt)
        expected = (
            "UCM\n"
            "D7605/11OCT.9MXXU.SAW\n"
            "IN\n"
            "NIL\n"
            "OUT\n"
            ".AKE79208R7.KUL\n"
            ".AKE69916D7.KUL\n"
            ".AKE68874D7.KUL\n"
            ".AKE69728D7.KUL\n"
            ".AKE66710D7.KUL\n"
            ".AKE83424D7.KUL\n"
            ".AKE37123D7.KUL\n"
            ".AKE37735D7.KUL\n"
            ".AKE34848D7.KUL\n"
            ".PMC13366D7.KUL\n"
            "SI ALL ULDS INSPECTED AND SERVICEABLE"
        )
        self.assertEqual(ucm.strip(), expected.strip())


    def test_cpm_configurable_tare_weight(self):
        # 100 pcs, 2000 kg -> 20.0 kg/pc average
        # 20 pcs with tare 65 kg -> 20 * 20 + 65 = 465 kg
        wt_65, d65 = compute_ake_weight(20, 2000, 100, tare_weight=65)
        self.assertEqual(wt_65, 465)
        self.assertEqual(d65["tare"], 65)

        # 20 pcs with tare 80 kg -> 20 * 20 + 80 = 480 kg
        wt_80, d80 = compute_ake_weight(20, 2000, 100, tare_weight=80)
        self.assertEqual(wt_80, 480)
        self.assertEqual(d80["tare"], 80)
        self.assertEqual(wt_80 - wt_65, 15)

    def test_dynamic_breakup_lir_cpm_and_ucm(self):
        # Operational test case matching User Specification:
        # Trip info: 201 pcs, 3355 kg -> 16.6915 kg/pc
        # LIR Authentic Positions:
        # 11R: AKE79208R7 (R7 suffix preserved, code empty) -> 196 kg
        # 24P: PMC13366D7 (Pallet without fabricated 'C', code empty)
        # 31L: AKE69916D7 (Code 'C' written on doc)
        # 31R: AKE68874D7 (Code empty)
        # 32L: AKE69728D7 (19 pcs, code empty) -> 382 kg
        # 32R: AKE66710D7 (31 pcs, code empty) -> 582 kg
        # 33L: AKE83424D7 (40 pcs, code empty) -> 733 kg
        # 33R: AKE37123D7 (26 pcs, code empty) -> 499 kg
        # 34L: AKE37735D7 (38 pcs, code empty) -> 699 kg
        # 34R: AKE34848D7 (34 pcs, code empty) -> 633 kg
        # 52: Bulk (7 pcs, code 'BY') -> from loadsheet CP5 (6 kg, no AKE weight!)

        flt = FlightMaster(
            flight_number="D7605",
            day_month_formatted="11OCT",
            aircraft_reg="9M-XXK",
            dep_airport_iata="SAW",
            arr_airport_iata="KUL",
            baggage_pieces=201,
            baggage_weight=3355,
            compartments=CompartmentDistribution(cp1=480, cp2=0, cp3=3300, cp4=0, cp5=6),
            ake_tare_weight=65,
            ulds=[
                UldItem(position="11R", uld_type="AKE", uld_number="79208R7", destination="KUL", weight=196, content_code=""),
                UldItem(position="24P", uld_type="PMC", uld_number="13366D7", destination="KUL", content_code=""),
                UldItem(position="31L", uld_type="AKE", uld_number="69916D7", destination="KUL", content_code="C"),
                UldItem(position="31R", uld_type="AKE", uld_number="68874D7", destination="KUL", content_code=""),
                UldItem(position="32L", uld_type="AKE", uld_number="69728D7", destination="KUL", baggage_pieces=19, content_code=""),
                UldItem(position="32R", uld_type="AKE", uld_number="66710D7", destination="KUL", baggage_pieces=31, content_code=""),
                UldItem(position="33L", uld_type="AKE", uld_number="83424D7", destination="KUL", baggage_pieces=40, content_code=""),
                UldItem(position="33R", uld_type="AKE", uld_number="37123D7", destination="KUL", baggage_pieces=26, content_code=""),
                UldItem(position="34L", uld_type="AKE", uld_number="37735D7", destination="KUL", baggage_pieces=38, content_code=""),
                UldItem(position="34R", uld_type="AKE", uld_number="34848D7", destination="KUL", baggage_pieces=34, content_code=""),
                UldItem(position="52",  uld_type="BULK", uld_number="", destination="KUL", baggage_pieces=7, content_code="BY")
            ]
        )

        cpm = generate_cpm(flt)
        # 11R: R7 suffix preserved, no fabricated B/C
        self.assertIn("11R/AKE79208R7/KUL/196", cpm)
        self.assertNotIn("11R/AKE79208D7", cpm)

        # 24P: PMC Pallet without fabricated 'C'
        self.assertIn("24P/PMC13366D7/KUL/0", cpm)
        self.assertNotIn("24P/PMC13366D7/KUL/0/C", cpm)

        # 31 bay: 31L & 31R are occupied -> Redundant -31P/N MUST NOT be emitted
        self.assertIn("-31L/AKE69916D7/KUL/0/C-31R/AKE68874D7/KUL/0", cpm)
        self.assertNotIn("-31P/N", cpm)

        # 32, 33, 34: no fabricated B/C
        self.assertIn("-32L/AKE69728D7/KUL/382-32R/AKE66710D7/KUL/582", cpm)
        self.assertIn("-33L/AKE83424D7/KUL/733-33R/AKE37123D7/KUL/499", cpm)
        self.assertIn("-34L/AKE37735D7/KUL/699-34R/AKE34848D7/KUL/633", cpm)
        # 52: Bulk baggage code is 'BY'
        self.assertIn("-52/KUL/6/BY", cpm)

        ucm = generate_ucm(flt)
        # UCM simplification: ONLY ULD ID and Destination, NO type codes
        self.assertIn(".AKE79208R7.KUL", ucm)
        self.assertIn(".PMC13366D7.KUL", ucm)
        self.assertIn(".AKE69916D7.KUL", ucm)
        self.assertIn(".AKE68874D7.KUL", ucm)
        self.assertIn(".AKE37735D7.KUL", ucm)
        self.assertNotIn(".AKE79208D7", ucm)
        self.assertNotIn("AKEAKE", ucm)
        self.assertNotIn("/C", ucm)
        self.assertNotIn("/B", ucm)

    def test_bulk_compartment5_direct_loadsheet_rule(self):
        """
        Tests user rule:
        Bulk ULD (cpt 5 / pos 52) must take Loadsheet CP5 weight and 'BY' content code.
        """
        flt = FlightMaster(
            flight_number="D7605",
            day_month_formatted="11OCT",
            aircraft_reg="9M-XXK",
            dep_airport_iata="SAW",
            arr_airport_iata="KUL",
            baggage_pieces=201,
            baggage_weight=3355,
            compartments=CompartmentDistribution(cp1=480, cp2=0, cp3=3300, cp4=0, cp5=6),
            ulds=[
                UldItem(position="52", uld_type="BULK", uld_number="", destination="KUL", baggage_pieces=7, weight=0, remarks="LOOSE")
            ]
        )
        cpm = generate_cpm(flt)
        # Weight must be 6 (from cp5), NOT 117 (from 7 * avg piece weight), code 'BY'
        self.assertIn("-52/KUL/6/BY", cpm)
        self.assertNotIn("-52/KUL/117", cpm)
        self.assertNotIn(".LOOSE", cpm)

    def test_ldm_zone_a_business_and_economy_rule(self):
        """
        Tests user rule:
        Loadsheet Zone A = Business Class.
        Section A has 11 -> Business (C) = 11, Economy (Y) = 339 - 11 = 328.
        LDM passenger class line: .PAX/11/328
        """
        flt = FlightMaster(
            flight_number="D7605",
            day_month_formatted="11OCT",
            aircraft_reg="9M-XXK",
            aircraft_type="A330-343",
            cabin_version="C12Y365",
            crew_cockpit=3,
            crew_cabin=8,
            dep_airport_iata="SAW",
            arr_airport_iata="KUL",
            adult_pax=331,
            child_pax=8,
            infant_pax=1,
            total_pax=339,
            business_pax=11,
            economy_pax=328,
            baggage_pieces=201,
            baggage_weight=3355,
            crew_baggage_pieces=9,
            crew_baggage_weight=131,
            total_compartment_load=3786,
            compartments=CompartmentDistribution(cp1=480, cp2=0, cp3=3300, cp4=0, cp5=6)
        )
        ldm = generate_ldm(flt)
        self.assertIn(".PAX/11/328", ldm)
        self.assertNotIn(".PAX/0/339", ldm)

if __name__ == '__main__':
    unittest.main()
