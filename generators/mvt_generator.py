"""
MVT (Movement Message) Generator.
Produces standard aviation movement messages from the single source of truth FlightMaster data.
"""

from models import FlightMaster

def generate_mvt(flight: FlightMaster, template_config: dict = None) -> str:
    """
    Generates MVT message matching standard IATA and airline format.
    Example:
    MVT
    D7605/15.9MXXU.SAW
    AD 1436/1458 EA  0100KUL
    DL93/81/0010/0006
    PX328+1
    """
    lines = ["MVT"]

    # Flight header: e.g. D7605/15.9MXXU.SAW
    # Date formatting: day number or DDMMM
    day_str = flight.day_month_formatted or flight.flight_date or "15"
    if "-" in day_str and len(day_str) == 10: # YYYY-MM-DD
        try:
            from datetime import datetime
            dt = datetime.strptime(day_str, "%Y-%m-%d")
            day_str = f"{dt.day:02d}"
        except Exception:
            pass

    # Registration format: standard MVT usually removes hyphens (9M-XXU -> 9MXXU)
    reg = flight.aircraft_reg.replace("-", "").strip() if flight.aircraft_reg else "AIRCRAFT"
    dep = flight.dep_airport_iata or flight.dep_airport_icao or "DEP"
    flt_no = flight.flight_number.strip().upper() if flight.flight_number else "FLT000"

    header_line = f"{flt_no}/{day_str}.{reg}.{dep}"
    lines.append(header_line)

    # Movement Line: AD <off_block>/<airborne> EA  <est_arrival><arr_airport>
    off_block = flight.off_block_time.strip() if flight.off_block_time else "0000"
    airborne = flight.airborne_time.strip() if flight.airborne_time else "0000"
    arr = flight.arr_airport_iata or flight.arr_airport_icao or "ARR"
    ea = flight.est_arrival_time.strip() if flight.est_arrival_time else "0000"

    movement_line = f"AD {off_block}/{airborne} EA  {ea}{arr}"
    lines.append(movement_line)

    # Delay line (DL): only if delay exists
    if flight.has_delay or (flight.delay_code_1 and flight.delay_time_1):
        dl_parts = []
        c1 = flight.delay_code_1.strip()
        c2 = flight.delay_code_2.strip()
        t1 = flight.delay_time_1.strip()
        t2 = flight.delay_time_2.strip()

        if c1 and c2 and t1 and t2:
            dl_line = f"DL{c1}/{c2}/{t1}/{t2}"
        elif c1 and t1:
            dl_line = f"DL{c1}/{t1}"
        elif c1:
            dl_line = f"DL{c1}"
        else:
            dl_line = None

        if dl_line:
            lines.append(dl_line)

    # Passenger line: PX<total_pax>+<infants>
    total_pax = flight.total_pax
    inf = flight.infant_pax
    if inf > 0:
        pax_line = f"PX{total_pax}+{inf}"
    else:
        pax_line = f"PX{total_pax}+0"
    lines.append(pax_line)

    return "\n".join(lines)
