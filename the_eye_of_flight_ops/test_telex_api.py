import asyncio
from unittest.mock import AsyncMock, patch
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')

# Add project root to sys.path
root_dir = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root_dir))

from the_eye_of_flight_ops.models.schemas import TelexGenerationResponse, ValidationSummary
from the_eye_of_flight_ops.services.prompt_loader import PromptLoader
from the_eye_of_flight_ops.routers.telex_router import generate_telex, health_check, get_prompt_info

async def run_tests():
    # 1. Health check
    health = await health_check()
    assert health["status"] == "healthy"
    assert health["prompt_loaded"] is True
    print("✓ Health Check Passed")

    # 2. Prompt Info
    info = await get_prompt_info()
    assert info["prompt_length_chars"] > 1000
    print("✓ Prompt Info Passed (Length:", info["prompt_length_chars"], "chars)")

    # 3. Router generate_telex with mock VisionService
    mock_resp = TelexGenerationResponse(
        success=True,
        flight_summary=ValidationSummary(
            flight_number="D7605",
            date="2026-10-21",
            origin="SAW",
            destination="KUL",
            aircraft_type="A330-343",
            registration="9M-XXK",
            category="PASSENGER",
            crew="3/8",
            total_pax="315/1/3 TTL 319",
            total_payload_kg=12330.0,
            baggage_kg=3519.0,
            baggage_pieces=185,
            per_bag_kg=16.1351,
            engineer_on_board=True,
            pad_count=1,
            baggage_equation_verified=True,
            details=["Bagaj Eşitliği: 3519 - 2985 = 534 kg Doğrulandı"]
        ),
        attention_areas=[],
        messages={
            "LDM": "LDM\nD7605/21.9M-XXK.C12Y365.3/8\n-KUL.315/1/03.T12330.1/480.2/4488.3/3843.4/3419.5/100\n.PAX/6/310.PAD/0/1\nSI .B/3519 .C/8331 .M/0 .E/480 .DAA/0\nBGE : 185 PCS /2985 KGS\nCREW BGE: 09 PCS /144 KGS\nNOTOC : NIL\nEND"
        }
    )

    with patch("the_eye_of_flight_ops.routers.telex_router.vision_service.generate_telex_from_images", new_callable=AsyncMock) as mock_vision:
        mock_vision.return_value = mock_resp

        # Mock UploadFile
        mock_file = AsyncMock()
        mock_file.filename = "loadsheet.jpg"
        mock_file.content_type = "image/jpeg"
        mock_file.read.return_value = b"\xff\xd8\xff\xe0"

        res = await generate_telex(files=[mock_file], provider="anthropic")
        assert res.success is True
        assert res.flight_summary.flight_number == "D7605"
        assert res.flight_summary.pad_count == 1
        assert "PAD/0/1" in res.messages["LDM"]
        print("✓ Telex Generator Endpoint Passed")

if __name__ == "__main__":
    asyncio.run(run_tests())
    print("\nALL BACKEND MODULE TESTS PASSED (100% OK)")

