"""
Comprehensive Unit Tests for PalanTelex Multi-Document Ingestion & Fusion Engine.
Tests all 15 operational scenarios required by aviation dispatch standards:
1. PDF loadsheet flight info extraction
2. Excel/CSV tabular reading
3. Scanned PDF processing (Fly Baghdad)
4. Loading plan image/text ULD and position extraction
5. Handwritten & OCR ambiguity detection
6. Trip Info baggage pieces, weight, crew baggage extraction
7. Anti-mislabelling: 'WEIGHT' never assigned as flight number
8. Multi-document fusion (Loadsheet + Loading Plan + Trip Info)
9. Cross-flight mismatch detection
10. Conflict detection across documents (e.g. Baggage weight discrepancy)
11. Flagging missing mandatory fields without hallucination
12. Automatic generation of MVT, LDM, CPM, UCM upon document fusion
13. Preservation of manual operator edits
14. Duplicate file upload protection (idempotency)
15. Backward compatibility and exact message output verification
"""

import os
import io
import unittest
from models import FlightMaster, UldItem
from parsers.file_extractor import extract_text_from_file, extract_text_from_excel
from parsers.semantic_parser import is_valid_flight_number, check_ocr_ambiguity
from parsers.multi_doc_merger import process_and_merge_documents, resolve_field_conflict

SAMPLE_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "sample_data")

class TestMultiDocFusion(unittest.TestCase):

    # Scenario 1: PDF loadsheet flight number and info extraction
    def test_01_pdf_loadsheet_extraction(self):
        pdf_path = os.path.join(SAMPLE_DIR, "airasia_x_d7605.pdf")
        with open(pdf_path, "rb") as f:
            content = f.read()

        res = process_and_merge_documents([(content, "airasia_x_d7605.pdf")])
        self.assertTrue(res.success)
        flt = res.merged_flight
        self.assertEqual(flt.flight_number, "D7605")
        self.assertEqual(flt.aircraft_reg, "9M-XXK")
        self.assertEqual(flt.dep_airport_iata, "SAW")
        self.assertEqual(flt.arr_airport_iata, "KUL")
        self.assertEqual(flt.total_compartment_load, 3786)
        self.assertEqual(flt.adult_pax, 307)

    # Scenario 2: Excel / CSV tabular reading
    def test_02_excel_csv_reading(self):
        csv_bytes = b"POS,ULD_NO,DEST,WEIGHT,CODE\n11L,AKE79208R7,KUL,480,E\n41L,AKE39016R7,KUL,721,BY"
        text, method, err = extract_text_from_file(csv_bytes, "plan.csv")
        self.assertIsNone(err)
        self.assertIn("11L", text)
        self.assertIn("AKE79208R7", text)
        self.assertIn("480", text)

    # Scenario 3: Scanned PDF processing (Fly Baghdad)
    def test_03_scanned_pdf_processing(self):
        pdf_path = os.path.join(SAMPLE_DIR, "fly_baghdad_fyc486.pdf")
        if not os.path.exists(pdf_path):
            self.skipTest("fly_baghdad_fyc486.pdf not found in sample_data")

        with open(pdf_path, "rb") as f:
            content = f.read()

        text, method, err = extract_text_from_file(content, "fly_baghdad_fyc486.pdf")
        self.assertIsNone(err)
        self.assertEqual(method, "pdf_ocr")
        self.assertIn("FYC486", text)
        self.assertIn("LTFJ", text)

    # Scenario 4: Loading plan ULD and position extraction
    def test_04_loading_plan_uld_extraction(self):
        lp_content = b"""
LOADING PLAN - LOWER DECK
POS | ULD TYPE & NO | DEST | WEIGHT (KG) | CODE | REMARKS
11L | AKE79208R7    | KUL  | 480         | E    | FAK
11R | NIL           |      |             | N    |
41L | AKE39016R7    | KUL  | 721         | BY   |
42L | AKE79946R7    | KUL  | 721         | BY   |
42R | AKE75875R7    | KUL  | 417         | BY   |
52  | BULK          | SAW  | 26          | B    |
"""
        res = process_and_merge_documents([(lp_content, "loading_plan.txt")])
        self.assertTrue(res.success)
        flt = res.merged_flight
        pos_map = {u.position: u for u in flt.ulds}
        self.assertIn("11L", pos_map)
        self.assertEqual(pos_map["11L"].uld_number, "79208R7")
        self.assertEqual(pos_map["11L"].weight, 480)
        self.assertEqual(pos_map["11L"].content_code, "E")
        self.assertTrue(pos_map["11R"].is_nil)

    # Scenario 5: Handwritten & OCR ambiguity detection
    def test_05_ambiguity_detection(self):
        # 07805 has '0' where 'D' is expected, and '8' where '6' is common
        is_amb, alts = check_ocr_ambiguity("07805")
        self.assertTrue(is_amb)
        self.assertIn("D7805", alts)
        self.assertIn("D7605", alts)

    # Scenario 6: Trip Info baggage pieces, weight, crew baggage
    def test_06_trip_info_extraction(self):
        ti_content = b"""
TRIP INFORMATION
FLIGHT: D7605
BAGGAGE: 143 PCS / 2271 KGS
CREW BAGGAGE: 07 PCS / 107 KGS
OFF-BLOCK: 1436
AIRBORNE: 1458
EA: 0100
DL 93/81/0010/0006
"""
        res = process_and_merge_documents([(ti_content, "trip_info.txt")])
        flt = res.merged_flight
        self.assertEqual(flt.baggage_pieces, 143)
        self.assertEqual(flt.baggage_weight, 2271)
        self.assertEqual(flt.crew_baggage_pieces, 7)
        self.assertEqual(flt.crew_baggage_weight, 107)
        self.assertEqual(flt.off_block_time, "1436")
        self.assertEqual(flt.airborne_time, "1458")
        self.assertEqual(flt.est_arrival_time, "0100")
        self.assertEqual(flt.delay_code_1, "93")

    # Scenario 7: Anti-mislabelling: 'WEIGHT' never assigned as flight number
    def test_07_anti_mislabelling_rule(self):
        self.assertFalse(is_valid_flight_number("WEIGHT"))
        self.assertFalse(is_valid_flight_number("TOTAL"))
        self.assertFalse(is_valid_flight_number("LOAD"))
        self.assertFalse(is_valid_flight_number("BAGGAGE"))
        self.assertFalse(is_valid_flight_number("DATE"))
        self.assertTrue(is_valid_flight_number("D7605"))
        self.assertTrue(is_valid_flight_number("XY556"))
        self.assertTrue(is_valid_flight_number("FYC486"))

    # Scenario 8: Multi-document fusion (Loadsheet + Loading Plan + Trip Info)
    def test_08_multi_doc_fusion(self):
        pdf_path = os.path.join(SAMPLE_DIR, "airasia_x_d7605.pdf")
        with open(pdf_path, "rb") as f:
            pdf_bytes = f.read()

        lp_bytes = b"LOADING PLAN\n11L | AKE79208R7 | KUL | 480 | E | FAK\n41L | AKE39016R7 | KUL | 721 | BY\n"
        ti_bytes = b"TRIP INFO\nBAGGAGE: 143 PCS / 2271 KGS\nCREW BAGGAGE: 7 PCS / 107 KGS\nAD 1436 1458 EA 0100\n"

        res = process_and_merge_documents([
            (pdf_bytes, "airasia_x_d7605.pdf"),
            (lp_bytes, "plan.txt"),
            (ti_bytes, "trip.txt")
        ])
        self.assertTrue(res.success)
        self.assertEqual(len(res.documents), 3)
        flt = res.merged_flight
        # Verified fused fields
        self.assertEqual(flt.flight_number, "D7605")
        self.assertEqual(flt.adult_pax, 307)
        self.assertEqual(flt.baggage_pieces, 143)
        self.assertEqual(flt.baggage_weight, 2271)
        self.assertGreaterEqual(len(flt.ulds), 2)

    # Scenario 9: Cross-flight mismatch detection
    def test_09_cross_flight_mismatch(self):
        doc1 = b"LOADSHEET\nFLIGHT D7605\nFROM/TO LTFJ/WMKK"
        doc2 = b"TRIP INFO\nFLIGHT XY556\nBAGGAGE 100 PCS"
        res = process_and_merge_documents([(doc1, "doc1.txt"), (doc2, "doc2.txt")])
        self.assertTrue(res.cross_flight_mismatch)
        self.assertIn("different flight numbers", res.mismatch_details)

    # Scenario 10: Conflict detection across documents (e.g. Baggage weight discrepancy)
    def test_10_conflict_detection(self):
        doc1 = b"LOADSHEET\nFLIGHT D7605\nBAGGAGE 2250"
        doc2 = b"TRIP INFO\nFLIGHT D7605\nBAGGAGE WT: 2271"
        res = process_and_merge_documents([(doc1, "doc1.txt"), (doc2, "doc2.txt")])
        conflict_fields = [c.field_name for c in res.conflicts]
        self.assertIn("baggage_weight", conflict_fields)

        # Test resolution
        resolved_flight = resolve_field_conflict(res.merged_flight, "baggage_weight", 2271)
        self.assertEqual(resolved_flight.baggage_weight, 2271)
        self.assertNotIn("baggage_weight", [c.field_name for c in resolved_flight.conflicts])

    # Scenario 11: Flagging missing mandatory fields without hallucination
    def test_11_flag_missing_mandatory(self):
        incomplete_doc = b"OPERATIONS SHEET\nDATE 15DEC\nTOTAL PAX 120"
        res = process_and_merge_documents([(incomplete_doc, "inc.txt")])
        missing_reasons = [it.reason for it in res.verification_checklist]
        self.assertIn("MISSING_MANDATORY", missing_reasons)

    # Scenario 12: Automatic generation of MVT, LDM, CPM, UCM upon document fusion
    def test_12_automatic_message_generation_on_fusion(self):
        pdf_path = os.path.join(SAMPLE_DIR, "airasia_x_d7605.pdf")
        with open(pdf_path, "rb") as f:
            pdf_bytes = f.read()

        ti_bytes = b"TRIP INFO\nBAGGAGE: 143 PCS / 2271 KGS\nCREW BAGGAGE: 7 PCS / 107 KGS\nAD 1436 1458 EA 0100\nDL 93/81/0010/0006\n"
        res = process_and_merge_documents([(pdf_bytes, "airasia.pdf"), (ti_bytes, "trip.txt")])
        
        self.assertIn("MVT", res.messages["mvt"])
        self.assertIn("LDM", res.messages["ldm"])
        self.assertIn("CPM", res.messages["cpm"])
        self.assertIn("UCM", res.messages["ucm"])
        self.assertIn("PX315+1", res.messages["mvt"])
        self.assertIn("143PCS / 2271KGS", res.messages["ldm"])

    # Scenario 13: Preservation of manual operator edits
    def test_13_preservation_of_manual_edits(self):
        manual_flt = FlightMaster(
            flight_number="D7605",
            adult_pax=320, # Manually changed by user
            manually_edited_fields=["adult_pax"]
        )
        new_doc = b"LOADSHEET\nFLIGHT D7605\n307/8/1 TTL 316"
        res = process_and_merge_documents([(new_doc, "new.txt")], existing_flight=manual_flt)
        # Verify manual edit was preserved
        self.assertEqual(res.merged_flight.adult_pax, 320)

    # Scenario 14: Duplicate file upload protection (idempotency)
    def test_14_duplicate_file_idempotency(self):
        doc = b"LOADING PLAN\n11L | AKE79208R7 | KUL | 480 | E\n"
        res1 = process_and_merge_documents([(doc, "plan.txt")])
        self.assertEqual(len(res1.merged_flight.ulds), 1)

        # Upload same file name again
        res2 = process_and_merge_documents([(doc, "plan.txt")], existing_flight=res1.merged_flight)
        # Should not duplicate ULDs
        self.assertEqual(len(res2.merged_flight.ulds), 1)
        self.assertTrue(any("already merged" in n for n in res2.notices))

    # Scenario 15: Backward compatibility & message formatting integrity
    def test_15_message_formatting_integrity(self):
        flt = FlightMaster(
            flight_number="D7605",
            flight_date="15DEC",
            day_month_formatted="15",
            aircraft_reg="9M-XXU",
            aircraft_type="A330-343",
            dep_airport_iata="SAW",
            arr_airport_iata="KUL",
            total_pax=328,
            adult_pax=311,
            child_pax=17,
            infant_pax=1,
            baggage_pieces=143,
            baggage_weight=2271,
            total_compartment_load=3183,
            ulds=[
                UldItem(position="11L", uld_type="AKE", uld_number="79208R7", destination="KUL", weight=480, content_code="E")
            ]
        )
        res = process_and_merge_documents([], existing_flight=flt)
        self.assertIn("D7605/15.9MXXU.SAW", res.messages["mvt"])
        self.assertIn("D7605/15.9M-XXU", res.messages["ldm"])
        self.assertIn("11L/AKE79208R7/KUL/480/E", res.messages["cpm"])

    # Scenario 16: Kuwait Airways KU158 full fusion, messages & history
    def test_16_kuwait_airways_fusion_and_history(self):
        import database
        pdf_path = os.path.join(SAMPLE_DIR, "kuwait_airways_ku158.pdf")
        with open(pdf_path, "rb") as f:
            pdf_bytes = f.read()

        res = process_and_merge_documents([(pdf_bytes, "kuwait_airways_ku158.pdf")])
        self.assertTrue(res.success)
        flt = res.merged_flight

        # Ensure correct airport codes and routing
        self.assertEqual(flt.dep_airport_iata, "SAW")
        self.assertEqual(flt.arr_airport_iata, "KWI")
        self.assertEqual(flt.flight_number, "KU158")
        self.assertEqual(flt.aircraft_reg, "9K-APN")
        self.assertEqual(flt.cabin_version, "32J246Y")

        # Passengers
        self.assertEqual(flt.total_pax, 236)
        self.assertEqual(flt.business_pax, 32)
        self.assertEqual(flt.economy_pax, 204)

        # Compartments
        self.assertEqual(flt.total_compartment_load, 8846)
        self.assertEqual(flt.compartments.cp3, 3671)
        self.assertEqual(flt.compartments.cp4, 4221)
        self.assertEqual(flt.compartments.cp5, 954)

        # Operational Messages
        self.assertIn("KU158", res.messages["mvt"])
        self.assertIn("9KAPN", res.messages["mvt"])
        self.assertIn("SAW", res.messages["mvt"])
        self.assertIn("KWI", res.messages["mvt"])
        self.assertIn("PX236+1", res.messages["mvt"])

        self.assertIn("KU158/10OCT.9K-APN.32J246Y.2/8", res.messages["ldm"])
        self.assertIn("-KWI.231/5/01.T8846.1/0.2/0.3/3671.4/4221.5/954", res.messages["ldm"])
        self.assertIn(".PAX/32/204", res.messages["ldm"])

        # Test SQLite history saving and retrieval
        file_id = database.save_uploaded_file({
            "filename": "kuwait_airways_ku158.pdf",
            "doc_type": "LOADSHEET",
            "flight_number": flt.flight_number,
            "flight_date": flt.day_month_formatted,
            "status": "MERGED",
            "file_size": len(pdf_bytes),
            "raw_text": res.documents[0].raw_text,
            "extracted_count": len(res.documents[0].fields)
        })
        self.assertIsNotNone(file_id)

        history = database.list_uploaded_files()
        self.assertTrue(any(h["id"] == file_id for h in history))

        rec = database.get_uploaded_file(file_id)
        self.assertEqual(rec["filename"], "kuwait_airways_ku158.pdf")
        self.assertEqual(rec["flight_number"], "KU158")
        self.assertIn("SAW KWI", rec["raw_text"])

        # Delete
        database.delete_uploaded_file(file_id)
        self.assertIsNone(database.get_uploaded_file(file_id))

    # Scenario 17: Full AirAsia triple-doc fusion (Loadsheet + Trip Info + LIR)
    def test_17_airasia_triple_doc_full_fusion(self):
        docs = []
        for fname in ["airasia_x_d7605.pdf", "airasia_breakup_form_d7605.jpg", "airasia_lir_filled_d7605.pdf"]:
            path = os.path.join(SAMPLE_DIR, fname)
            with open(path, "rb") as f:
                docs.append((f.read(), fname))

        res = process_and_merge_documents(docs)
        self.assertTrue(res.success)
        flt = res.merged_flight

        # 1. Routing & Identifiers
        self.assertEqual(flt.flight_number, "D7605")
        self.assertEqual(flt.dep_airport_iata, "SAW")
        self.assertEqual(flt.arr_airport_iata, "KUL")
        self.assertEqual(flt.aircraft_reg, "9M-XXK")

        # 2. Business & Economy pax distribution (Zone A = Business)
        self.assertEqual(flt.business_pax, 11)
        self.assertEqual(flt.economy_pax, 304) # 315 - 11 = 304
        self.assertIn(".PAX/11/304", res.messages["ldm"])

        # 3. CPM verification: 11R suffix R7, 24P without /C, 31P omitted, 52 has BY and weight 6
        cpm = res.messages["cpm"]
        self.assertIn("-11R/AKE79208R7/KUL/196", cpm)
        self.assertIn("-24P/PMC13366D7/KUL/0", cpm)
        self.assertNotIn("-24P/PMC13366D7/KUL/0/C", cpm)
        self.assertIn("-31L/AKE69916D7/KUL/0/C-31R/AKE68874D7/KUL/0", cpm)
        self.assertNotIn("-31P/N", cpm)
        self.assertIn("-52/KUL/6/BY", cpm)

        # 4. UCM simplification: ONLY ULD ID and Destination, NO /B, /C, /BY
        ucm = res.messages["ucm"]
        self.assertIn(".AKE79208R7.KUL", ucm)
        self.assertIn(".PMC13366D7.KUL", ucm)
        self.assertIn(".AKE69916D7.KUL", ucm)
        self.assertNotIn(".AKE79208D7", ucm)
        self.assertNotIn("/B", ucm)
        self.assertNotIn("/C", ucm)
        self.assertNotIn("/BY", ucm)

    # Scenario 18: Full AirAsia 12OCT Flight Fusion & Exact Operational Messages (Loadsheet + Break-up + LIR)
    def test_18_airasia_12oct_triple_doc_full_fusion(self):
        docs = []
        for fname in ["airasia_loadsheet_d7605_12oct.jpg", "airasia_breakup_form_d7605_12oct.jpg", "airasia_lir_d7605_12oct.jpg"]:
            path = os.path.join(SAMPLE_DIR, fname)
            with open(path, "rb") as f:
                docs.append((f.read(), fname))

        res = process_and_merge_documents(docs)
        self.assertTrue(res.success)
        flt = res.merged_flight

        # 1. Routing & Identifiers
        self.assertEqual(flt.flight_number, "D7605")
        self.assertEqual(flt.dep_airport_iata, "SAW")
        self.assertEqual(flt.arr_airport_iata, "KUL")
        self.assertEqual(flt.aircraft_reg, "9M-XXJ")
        self.assertEqual(flt.day_month_formatted, "12OCT")

        # 2. Passengers & Compartments
        self.assertEqual(flt.total_pax, 319)
        self.assertEqual(flt.adult_pax, 307)
        self.assertEqual(flt.child_pax, 9)
        self.assertEqual(flt.infant_pax, 3)
        self.assertEqual(flt.business_pax, 3)
        self.assertEqual(flt.economy_pax, 316)
        self.assertEqual(flt.compartments.cp1, 480)
        self.assertEqual(flt.compartments.cp3, 2701)
        self.assertEqual(flt.compartments.cp5, 15)

        # 3. Baggage & Reconciliation (0 conflicts & 0 warnings)
        self.assertEqual(flt.baggage_pieces, 143)
        self.assertEqual(flt.baggage_weight, 2254)
        self.assertEqual(flt.crew_baggage_pieces, 5)
        self.assertEqual(flt.crew_baggage_weight, 72)
        self.assertEqual(len(res.conflicts), 0)
        self.assertEqual(len(res.warnings), 0)

        # 4. LDM message check
        ldm = res.messages["ldm"]
        self.assertIn("D7605/12OCT.9M-XXJ.C3Y316.3/8", ldm)
        self.assertIn("-KUL.307/9/03.T3196.1/480.2/0.3/2701.4/0.5/15", ldm)
        self.assertIn(".PAX/3/316.PAD/0", ldm)
        self.assertIn("SI       .B/2254   .C/0   .M/0   .E/480   .DAA/0", ldm)
        self.assertIn("-BGE      :   143PCS / 2254KGS", ldm)
        self.assertIn("-CREW BGE :  05PCS / 72KGS", ldm)

        # 5. CPM message check (Line-by-line operational format)
        cpm = res.messages["cpm"]
        self.assertIn("D7605/12OCT.9MXXJ.SAW", cpm)
        self.assertIn("-11R/AKE69527R7/KUL/480/E", cpm)
        self.assertIn("-31L/AKE71579D7/KUL/396/B", cpm)
        self.assertIn("-31R/AKE21547D7/KUL/632/B", cpm)
        self.assertIn("-32L/AKE83166D7/KUL/412/B", cpm)
        self.assertIn("-32R/AKE35069R7/KUL/459/B", cpm)
        self.assertIn("-33L/AKE63853D7/KUL/412/B", cpm)
        self.assertIn("-33R/AKE37764D7/KUL/175/B", cpm)
        self.assertIn("-52/NIL/KUL/15/BY", cpm)

        # 6. UCM message check
        ucm = res.messages["ucm"]
        self.assertIn("D7605/12OCT.9MXXJ.SAW", ucm)
        self.assertIn("IN\nNIL\nOUT", ucm)
        self.assertIn(".AKE69527R7.KUL", ucm)
        self.assertIn(".AKE71579D7.KUL", ucm)
        self.assertIn(".AKE21547D7.KUL", ucm)
        self.assertIn(".AKE83166D7.KUL", ucm)
        self.assertIn(".AKE35069R7.KUL", ucm)
        self.assertIn(".AKE63853D7.KUL", ucm)
        self.assertIn(".AKE37764D7.KUL", ucm)
        self.assertIn("SI ALL ULDS INSPECTED AND SERVICEABLE", ucm)

if __name__ == '__main__':
    unittest.main()

