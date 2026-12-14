"""
Builds src/data/airports.json (IATA -> ICAO) from OurAirports airports.csv.

Source : https://davidmegginson.github.io/ourairports-data/airports.csv (public domain)
Usage  : py scripts/build_airports.py [path/to/airports.csv]

Only airports that have BOTH a 3-letter IATA and a 4-letter ICAO code are kept;
closed airports and heliports are dropped. When several records share one IATA
code, the record with scheduled service / larger type wins.
"""
import csv
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "airports.csv"
OUT = HERE.parent / "src" / "data" / "airports.json"

TYPE_RANK = {"large_airport": 4, "medium_airport": 3, "small_airport": 2}


def rank(row):
    return (
        1 if row.get("scheduled_service") == "yes" else 0,
        TYPE_RANK.get(row.get("type", ""), 0),
    )


best = {}
with open(SRC, encoding="utf-8", newline="") as fh:
    for row in csv.DictReader(fh):
        if row.get("type") in ("closed", "heliport"):
            continue
        iata = (row.get("iata_code") or "").strip().upper()
        icao = (row.get("icao_code") or row.get("gps_code") or row.get("ident") or "").strip().upper()
        if len(iata) != 3 or not iata.isalpha() or len(icao) != 4 or not icao.isalnum():
            continue
        if iata not in best or rank(row) > rank(best[iata][1]):
            best[iata] = (icao, row)

data = {iata: v[0] for iata, v in sorted(best.items())}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
print(f"{len(data)} airports -> {OUT}")
for probe in ("SAW", "IST", "KUL", "CDG", "KWI", "GYD", "MEM", "LTFJ"):
    print(probe, data.get(probe))
