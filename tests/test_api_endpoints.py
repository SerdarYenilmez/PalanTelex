"""
Unit tests for PalanTelex FastAPI Endpoints and Document History System.
Tests:
- Uploading operational documents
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
    api_delete_uploaded_file, api_clear_uploaded_files, api_reparse_file
)

DEMO_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "ornekler")

class TestApiEndpoints(unittest.TestCase):

    def test_upload_documents_and_history_crud(self):
        doc_path = os.path.join(DEMO_DIR, "loadsheet_hv901.txt")
        with open(doc_path, "rb") as f:
            doc_bytes = f.read()

        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)

        # Clear history first
        loop.run_until_complete(api_clear_uploaded_files())

        # Upload file
        upload_file = UploadFile(filename="loadsheet_hv901.txt", file=io.BytesIO(doc_bytes))
        merge_res = loop.run_until_complete(api_upload_documents([upload_file]))

        self.assertTrue(merge_res.success)
        flt = merge_res.merged_flight
        self.assertEqual(flt.flight_number, "HV901")
        self.assertEqual(flt.dep_airport_iata, "IST")
        self.assertEqual(flt.arr_airport_iata, "FRA")

        # Verify history record was created
        files_list = loop.run_until_complete(api_get_uploaded_files())
        self.assertGreaterEqual(len(files_list), 1)
        found = [f for f in files_list if f["filename"] == "loadsheet_hv901.txt"]
        self.assertEqual(len(found), 1)
        doc = found[0]
        self.assertEqual(doc["flight_number"], "HV901")
        self.assertEqual(doc["doc_type"], "LOADSHEET")

        # Verify get single file details
        doc_id = doc["id"]
        detail = loop.run_until_complete(api_get_uploaded_file(doc_id))
        self.assertEqual(detail["filename"], "loadsheet_hv901.txt")
        self.assertIn("LTFM EDDF", detail["raw_text"])

        # Test re-parse
        rep_res = loop.run_until_complete(api_reparse_file(doc_id))
        self.assertTrue(rep_res.success)
        self.assertEqual(rep_res.merged_flight.flight_number, "HV901")

        # Test delete
        del_res = loop.run_until_complete(api_delete_uploaded_file(doc_id))
        self.assertTrue(del_res["success"])

        # Verify deleted
        updated_list = loop.run_until_complete(api_get_uploaded_files())
        self.assertFalse(any(f["id"] == doc_id for f in updated_list))

        loop.close()

if __name__ == '__main__':
    unittest.main()
