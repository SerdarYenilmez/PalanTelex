# PalanTelex

PalanTelex is a local web application and parsing engine for airport flight operations. It reads flight operational documents (loadsheets, loading plans / LIRs, trip info forms, and cargo manifests), merges fields across sources, runs cross-document checks, and generates standard IATA telex messages (`MVT`, `LDM`, `CPM`, `UCM`).

## Problem It Solves

Flight dispatch and ramp teams receive flight figures across separate documents in different formats (PDFs, photos, spreadsheets, text logs). Manually copying passenger counts, compartment weights, baggage figures, and ULD container positions into telex messages takes time and can introduce transcription errors or unnoticed discrepancies between documents. PalanTelex centralizes extraction, cross-checks the numbers, and formats the telex outputs in one place.

## Features

- **Multi-format document extraction:** Supports digital and scanned PDFs, images (`JPG`, `JPEG`, `PNG`, `TIFF`, `WEBP`, `BMP`) with auto-orientation and contrast preprocessing, spreadsheets (`XLSX`, `XLS`, `CSV`), Word documents (`DOCX`), and plain text files (`.txt`, `.acars`, `.ldm`, `.cpm`, `.mvt`).
- **Automatic classification:** Classifies uploaded files as `LOADSHEET`, `LOADING_PLAN`, `TRIP_INFO`, or `GENERAL_OPS`.
- **Multi-document fusion and conflict tracking:** Combines data from multiple files using role-based source priority, flags conflicting values across documents, and preserves manual operator edits.
- **Operational validation and cross-checks:**
  - Verifies compartment weight sums (`CP1`–`CP5`) against total compartment load.
  - Checks baggage weight differences between Loadsheet and Trip Info using crew baggage and configurable AKE tare weight (`default: 65 kg`).
  - Supports passenger flights and cargo freighter layouts (`A`–`M` main deck positions, `F1`–`F3` / `A1`–`A3` lower deck, `VOID` positions).
- **Telex generation and export:** Generates `MVT`, `LDM`, `CPM`, and `UCM` messages and exports them as a single `.txt` file.
- **Local persistence:** Saves flight records and uploaded document history in a local SQLite database (`data/flights.db`), with search, soft delete, and restore.
- **Additional repository modules:**
  - `palantelex-core/`: Standalone TypeScript parsing, guard, and message generation library tested with Vitest.
  - `the_eye_of_flight_ops/`: Optional FastAPI service that sends document images to Anthropic or Google Gemini vision models using API keys configured via `.env`.

## Technologies Used

- **Backend:** Python 3.10+, FastAPI, Uvicorn, Pydantic, SQLite
- **Document & Image Processing:** `pdfplumber`, `pypdf`, `openpyxl`, `Pillow`, optional `pypdfium2` + `winocr` (Windows Media OCR for scanned PDFs/images)
- **Frontend:** HTML, CSS, JavaScript, Tailwind CSS (CDN), Font Awesome (CDN)
- **Optional TypeScript Core (`palantelex-core/`):** TypeScript, Vitest
- **Optional Vision Service (`the_eye_of_flight_ops/`):** `pydantic-settings`, `anthropic`, `google-genai`, `httpx`

## Installation & Running

### 1. Configure Environment Variables

Copy `.env.example` to `.env` in the project root and fill in any settings you need (optional AI vision keys are only required if using `the_eye_of_flight_ops` or external vision features):

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

### 2. Install Python Dependencies

```bash
pip install -r requirements.txt
```

If you need local OCR for scanned PDFs or images on Windows, also install:

```bash
pip install pypdfium2 winocr
```

### 3. Start the Application

```bash
python run.py
```

On Windows, you can also run `baslat.bat` or `baslat.ps1`. By default, the server starts at `http://127.0.0.1:8000` (configurable via `HOST` and `PORT` in `.env`).

### 4. Run Tests

Python test suite:

```bash
python -m unittest discover tests
```

Optional TypeScript core tests (`palantelex-core/`):

```bash
cd palantelex-core
npm install
npm test
```

## Example Input and Output (`ornekler/`)

The [`ornekler/`](ornekler/) directory contains synthetic demo files for a fictional flight (`HV901`, `15NOV2026`, `ZZ-TST`, `IST -> FRA`).

### Example Input

- [`ornekler/loadsheet_hv901.txt`](ornekler/loadsheet_hv901.txt):

```text
HORIZON VIRTUAL AIR LOADSHEET      CHECKED          APPROVED      EDNO
ALL WEIGHTS IN KILOGRAMS           SYSTEM DEMO                     01
FROM/TO    FLIGHT/DATE      VERSION     A/C REG  A/C TYPE   CREW  TIME
LTFM EDDF  HV901/15NOV2026  F/12C/280Y  ZZ-TST   A330-300   2/6   0955

LOAD IN COMPARTMENTS   2520     CP1/400   CP2/0   CP3/2120   CP4/0   CP5/0

PASSENGER/CABIN BAG    15960    180/10/2 TTL 192
PAX 12/178
PAD 0

SI .BAGGAGE/2120 .CARGO/0 .MAIL/0 .EIC/400
```

- [`ornekler/loading_plan_hv901.txt`](ornekler/loading_plan_hv901.txt):

```text
LOADING PLAN - HORIZON VIRTUAL AIR
FLT: HV901
REG: ZZ-TST
ROUTE: IST FRA

11L  AKE00001ZZ  FRA  400  E  FAK
11R  NIL
31L  AKE00002ZZ  FRA  515  B
31R  AKE00003ZZ  FRA  515  B
32L  AKE00004ZZ  FRA  515  B
32R  AKE00005ZZ  FRA  515  B
51   BLOCKED
52   NIL
53   BLOCKED
```

- [`ornekler/trip_info_hv901.txt`](ornekler/trip_info_hv901.txt):

```text
TRIP INFO / FLIGHT TRIP LOG
AIRLINE: HORIZON VIRTUAL AIR (DEMO)
FLIGHT: HV901
DATE: 15NOV2026
SECTOR: IST-FRA
A/C REG: ZZ-TST

TOTAL CHECKED BAGGAGE: 120 PCS / 1800 KG
CREW BAGGAGE: 4 PCS / 60 KG

OFF BLOCK: 1015
AIRBORNE: 1030
EST ARRIVAL: 1345
```

### Example Output

Uploading these three files together produces:

- **Cross-Check:** `Matched: 1800 kg (Pax) + 60 kg (Crew) + 260 kg (4x AKE Tare) = 2120 kg` (`0` conflicts, `0` warnings)

```text
MVT
HV901/15NOV.ZZTST.IST
AD 1015/1030 EA  1345FRA
PX190+2
```

```text
LDM
HV901/15NOV.ZZ-TST.C12Y280.2/6
-FRA.180/10/02.T2520.1/400.2/0.3/2120.4/0.5/0
.PAX/12/178.PAD/0
SI       .B/1800   .C/0   .M/0   .E/400   .DAA/0
-BGE      :   120PCS / 1800KGS
-CREW BGE :  04PCS / 60KGS
-0 EOB 0B
END
```

```text
CPM
HV901/15NOV.ZZ-TST.IST
-11L/AKE00001ZZ/FRA/400/E.FAK-11R/N
-12P/N
-13P/N
-21P/N
-22P/N
-23P/N
-24P/N
-31L/AKE00002ZZ/FRA/515/B-31R/AKE00003ZZ/FRA/515/B
-32L/AKE00004ZZ/FRA/515/B-32R/AKE00005ZZ/FRA/515/B
-51/X
-52/N
-53/X
```

```text
UCM
HV901/15NOV.ZZTST.IST
IN
NIL
OUT
.AKE00001ZZ.FRA
.AKE00002ZZ.FRA
.AKE00003ZZ.FRA
.AKE00004ZZ.FRA
.AKE00005ZZ.FRA
SI ALL ULDS INSPECTED AND SERVICEABLE
```

*(Note: `ornekler/loading_plan_hv901.csv` is also provided as a CSV alternative to `loading_plan_hv901.txt`.)*

## Screenshot

<!-- Placeholder: replace with a real screenshot once captured, e.g. docs/screenshot.png -->
![PalanTelex Web Interface Placeholder](docs/screenshot-placeholder.png)
