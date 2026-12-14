"""
Unit tests for PalanTelex FastAPI Endpoints and Document History System.
Tests:
- Uploading operational documents (Kuwait Airways, AirAsia, Flynas)
- SQLite history persistence and retrieval
- Document preview raw_text extraction
- Re-parsing from history without file re-upload
- Deletion from history
"""

import io
import os
import unittest
import asyncio
from starlette.datastructures import UploadFile
from app import (
    api_upload_documents, api_get_uploaded_files, api_get_uploaded_file,
    api_delete_uploaded_file, api_clear_uploaded_files, api_reparse_file, api_load_sample
)

SAMPLE_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "sample_data")

class TestApiEndpoints(unittest.TestCase):

    def test_load_sample_kuwait_airways(self):
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        res = loop.run_until_complete(api_load_sample("kuwait_airways_ku158"))
        loop.close()

        self.assertTrue(res.success)
        flt = res.suggested_flight
        self.assertEqual(flt.flight_number, "KU158")
        self.assertEqual(flt.dep_airport_iata, "SAW")
        self.assertEqual(flt.arr_airport_iata, "KWI")
        self.assertEqual(flt.aircraft_reg, "9K-APN")
        self.assertEqual(flt.total_pax, 236)
        self.assertEqual(flt.business_pax, 32)
        self.assertEqual(flt.economy_pax, 204)
        self.assertEqual(flt.total_compartment_load, 8846)
        self.assertEqual(flt.compartments.cp3, 3671)
        self.assertEqual(flt.compartments.cp4, 4221)
        self.assertEqual(flt.compartments.cp5, 954)

    def test_upload_documents_and_history_crud(self):
        pdf_path = os.path.join(SAMPLE_DIR, "kuwait_airways_ku158.pdf")
        with open(pdf_path, "rb") as f:
            pdf_bytes = f.read()

        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)

        # Clear history first
        loop.run_until_complete(api_clear_uploaded_files())

        # Upload file
        upload_file = UploadFile(filename="kuwait_airways_ku158.pdf", file=io.BytesIO(pdf_bytes))
        merge_res = loop.run_until_complete(api_upload_documents([upload_file]))

        self.assertTrue(merge_res.success)
        flt = merge_res.merged_flight
        self.assertEqual(flt.flight_number, "KU158")
        self.assertEqual(flt.dep_airport_iata, "SAW")
        self.assertEqual(flt.arr_airport_iata, "KWI")

        # Verify history record was created
        files_list = loop.run_until_complete(api_get_uploaded_files())
        self.assertGreaterEqual(len(files_list), 1)
        found = [f for f in files_list if f["filename"] == "kuwait_airways_ku158.pdf"]
        self.assertEqual(len(found), 1)
        doc = found[0]
        self.assertEqual(doc["flight_number"], "KU158")
        self.assertEqual(doc["doc_type"], "LOADSHEET")

        # Verify get single file details
        doc_id = doc["id"]
        detail = loop.run_until_complete(api_get_uploaded_file(doc_id))
        self.assertEqual(detail["filename"], "kuwait_airways_ku158.pdf")
        self.assertIn("SAW KWI", detail["raw_text"])

        # Test re-parse
        rep_res = loop.run_until_complete(api_reparse_file(doc_id))
        self.assertTrue(rep_res.success)
        self.assertEqual(rep_res.merged_flight.flight_number, "KU158")

        # Test delete
        del_res = loop.run_until_complete(api_delete_uploaded_file(doc_id))
        self.assertTrue(del_res["success"])

        # Verify deleted
        updated_list = loop.run_until_complete(api_get_uploaded_files())
        self.assertFalse(any(f["id"] == doc_id for f in updated_list))

        loop.close()

if __name__ == '__main__':
    unittest.main()
