"""
LDM (Load Distribution Message) Generator.
Produces standard LDM messages from FlightMaster data.
"""

from models import FlightMaster

def generate_ldm(flight: FlightMaster, template_config: dict = None) -> str:
    """
    Generates standard LDM message.
    Example:
    LDM
    D7605/15.9M-XXU.C12Y365.3/8
    -KUL.311/17/01.T3183.1/480.2/0.3/0.4/2677.5/26
    .PAX/3/325.PAD/0
    SI       .B/2271   .C/0   .M/0   .E/805   .DAA/0
    -BGE      :   143PCS / 2271KGS
    -CREW BGE :  07PCS / 107KGS
    -0 EOB 0B
    END
    """
    lines = ["LDM"]

    # Date formatted: day or day/month
    day_str = flight.day_month_formatted or flight.flight_date or "15"
    if "-" in day_str and len(day_str) == 10:
        try:
            from datetime import datetime
            dt = datetime.strptime(day_str, "%Y-%m-%d")
            day_str = f"{dt.day:02d}"
        except Exception:
            pass

    # Header line: FLT/DAY.REG.VERSION.CREW
    reg = flight.aircraft_reg.strip().upper() if flight.aircraft_reg else "AIRCRAFT"
    version = flight.cabin_version.strip().upper() if flight.cabin_version else "Y"
    # Ensure version format like C12Y365 if given as F/12C/365Y
    if "/" in version and ("C" in version or "Y" in version):
        import re
        c_match = re.search(r'(\d+)C', version)
        y_match = re.search(r'(\d+)Y', version)
        if c_match or y_match:
            c_val = f"C{c_match.group(1)}" if c_match else ""
            y_val = f"Y{y_match.group(1)}" if y_match else ""
            version = f"{c_val}{y_val}"

    crew_str = f"{flight.crew_cockpit}/{flight.crew_cabin}"
    flt_no = flight.flight_number.strip().upper() if flight.flight_number else "FLT000"

    header_line = f"{flt_no}/{day_str}.{reg}.{version}.{crew_str}"
    lines.append(header_line)

    # Destination & Pax / Compartment Load line
    dest = flight.arr_airport_iata or flight.arr_airport_icao or "DEST"
    
    # Adult / Child / Infant breakdown
    adults = flight.adult_pax
    if adults == 0 and (flight.male_pax > 0 or flight.female_pax > 0):
        adults = flight.male_pax + flight.female_pax
    if adults == 0 and flight.total_pax > 0:
        adults = max(0, flight.total_pax - flight.child_pax)

    child = flight.child_pax
    infant = flight.infant_pax

    # Compartments string
    c = flight.compartments
    comp_str = c.to_ldm_string() # T3183.1/480.2/0.3/0.4/2677.5/26

    load_line = f"-{dest}.{adults}/{child}/{infant:02d}.{comp_str}"
    lines.append(load_line)

    # PAX breakdown by class & PAD line
    bus = flight.business_pax
    econ = flight.economy_pax
    total_non_infant = adults + child if (adults + child > 0) else flight.total_pax
    if bus > 0 and econ > 0 and (bus + econ in [total_non_infant, flight.total_pax, total_non_infant + infant]):
        pass
    elif bus > 0 and (econ == 0 or econ == flight.total_pax or econ == total_non_infant):
        econ = max(0, total_non_infant - bus)
    elif bus == 0 and econ == 0:
        econ = total_non_infant

    pad = flight.pad_pax
    pax_class_line = f".PAX/{bus}/{econ}.PAD/{pad}"
    lines.append(pax_class_line)

    # SI line with Load breakdown
    # Format: SI       .B/2271   .C/0   .M/0   .E/805   .DAA/0
    b_wt = flight.baggage_weight
    c_wt = flight.cargo_weight
    m_wt = flight.mail_weight
    e_wt = flight.eic_weight
    daa_wt = flight.daa_weight
    si_breakdown = f"SI       .B/{b_wt}   .C/{c_wt}   .M/{m_wt}   .E/{e_wt}   .DAA/{daa_wt}"
    lines.append(si_breakdown)

    # Detailed baggage pieces/weight line
    b_pcs = flight.baggage_pieces
    lines.append(f"-BGE      :   {b_pcs:03d}PCS / {b_wt}KGS")

    # Crew baggage line
    cb_pcs = flight.crew_baggage_pieces
    cb_wt = flight.crew_baggage_weight
    lines.append(f"-CREW BGE :  {cb_pcs:02d}PCS / {cb_wt}KGS")

    # EOB line
    eob = str(flight.eob_value).strip() if flight.eob_value else "0"
    if "EOB" not in eob.upper():
        eob_line = f"-{eob} EOB 0B"
    else:
        eob_line = f"-{eob}"
    lines.append(eob_line)

    # Additional custom SI if provided
    if flight.ldm_special_instructions:
        lines.append(flight.ldm_special_instructions.strip())

    lines.append("END")

    return "\n".join(lines)
