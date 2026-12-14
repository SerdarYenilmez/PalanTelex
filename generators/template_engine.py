"""
Template Engine and unified message generation coordinator.
Manages airline profiles, station configurations, and coordinates MVT, LDM, CPM, UCM generation.
"""

from typing import Dict, Any
from models import FlightMaster
from generators.mvt_generator import generate_mvt
from generators.ldm_generator import generate_ldm
from generators.cpm_generator import generate_cpm
from generators.ucm_generator import generate_ucm

# Default templates and airline profiles
AIRLINE_PROFILES = {
    "DEFAULT": {
        "name": "Standard IATA / Universal Format",
        "ake_tare": 65,
        "mvt_reg_hyphen": False,
        "ldm_reg_hyphen": True,
        "default_dep_iata": "SAW",
        "default_dep_icao": "LTFJ"
    },
    "AIRASIA": {
        "name": "AirAsia X (D7 / XAX)",
        "ake_tare": 65,
        "mvt_reg_hyphen": False,
        "ldm_reg_hyphen": True,
        "default_dep_iata": "SAW",
        "default_dep_icao": "LTFJ",
        "arr_airport_iata": "KUL",
        "arr_airport_icao": "WMKK"
    },
    "FLYNAS": {
        "name": "Flynas (XY / KNE)",
        "ake_tare": 65,
        "mvt_reg_hyphen": False,
        "ldm_reg_hyphen": True,
        "default_dep_iata": "SAW",
        "default_dep_icao": "LTFJ"
    },
    "FLYBAGHDAD": {
        "name": "Fly Baghdad / Cham Wings (FYC / SAW)",
        "ake_tare": 65,
        "mvt_reg_hyphen": False,
        "ldm_reg_hyphen": True,
        "default_dep_iata": "SAW",
        "default_dep_icao": "LTFJ"
    },
    "KUWAIT": {
        "name": "Kuwait Airways (KU / KAC)",
        "ake_tare": 65,
        "mvt_reg_hyphen": False,
        "ldm_reg_hyphen": True,
        "default_dep_iata": "SAW",
        "default_dep_icao": "LTFJ",
        "arr_airport_iata": "KWI",
        "arr_airport_icao": "OKBK"
    }
}

class TemplateEngine:
    def __init__(self, profiles: Dict[str, Any] = None):
        self.profiles = profiles or AIRLINE_PROFILES

    def generate_all_messages(self, flight: FlightMaster) -> Dict[str, str]:
        """Generates all 4 operational messages, respecting manual overrides."""
        profile_key = flight.airline_profile or "DEFAULT"
        profile_cfg = self.profiles.get(profile_key, self.profiles["DEFAULT"])

        mvt = flight.message_mvt if flight.mvt_manual_override and flight.message_mvt else generate_mvt(flight, profile_cfg)
        ldm = flight.message_ldm if flight.ldm_manual_override and flight.message_ldm else generate_ldm(flight, profile_cfg)
        cpm = flight.message_cpm if flight.cpm_manual_override and flight.message_cpm else generate_cpm(flight, profile_cfg)
        ucm = flight.message_ucm if flight.ucm_manual_override and flight.message_ucm else generate_ucm(flight, profile_cfg)

        return {
            "mvt": mvt,
            "ldm": ldm,
            "cpm": cpm,
            "ucm": ucm
        }
