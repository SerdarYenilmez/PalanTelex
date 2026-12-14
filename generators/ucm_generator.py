"""
UCM (Unit Load Device Control Message) Generator.
Produces standard UCM messages for inbound and outbound ULD tracking.
"""

from models import FlightMaster

def generate_ucm(flight: FlightMaster, template_config: dict = None) -> str:
    """
    Generates standard UCM message.
    Example:
    UCM
    D7605/11OCT.9MXXU.SAW
    IN
    NIL
    OUT
    .AKE79208R7.KUL
    .AKE69916D7.KUL
    .AKE68874D7.KUL
    .AKE69728D7.KUL
    .AKE66710D7.KUL
    .AKE83424D7.KUL
    .AKE37123D7.KUL
    .AKE37735D7.KUL
    .AKE34848D7.KUL
    .PMC13366D7.KUL
    SI ALL ULDS INSPECTED AND SERVICEABLE
    """
    import re
    lines = ["UCM"]

    # Header: D7605/11OCT.9MXXU.SAW or 4774/09OCT.OEIXK.SAW
    flt_no = flight.flight_number.strip().upper() if flight.flight_number else "FLT000"
    if "-" in flt_no:
        flt_no = flt_no.split("-")[0]

    day_str = flight.day_month_formatted or flight.flight_date or "11OCT"
    if "-" in str(day_str) and len(str(day_str)) == 10:
        try:
            from datetime import datetime
            dt = datetime.strptime(str(day_str), "%Y-%m-%d")
            day_str = dt.strftime("%d%b").upper()
        except Exception:
            pass

    reg = flight.aircraft_reg.replace("-", "").strip().upper() if flight.aircraft_reg else "AIRCRAFT"
    dep = flight.dep_airport_iata or flight.dep_airport_icao or "SAW"
    dest = flight.arr_airport_iata or flight.arr_airport_icao or "DEST"

    header_line = f"{flt_no}/{day_str}.{reg}.{dep}"
    lines.append(header_line)

    # IN Section
    lines.append("IN")
    if flight.inbound_ulds:
        for in_u in flight.inbound_ulds:
            in_token = in_u.strip().upper()
            if not in_token.startswith("."):
                in_token = f".{in_token}"
            lines.append(in_token)
    else:
        lines.append("NIL")

    # OUT Section
    lines.append("OUT")
    # Collect and sort outbound ULDs:
    # 1. Main Deck freighter positions (A to M in alphabetical order)
    # 2. Lower Deck / passenger containers (AKE, etc.) first, followed by Pallets (PMC, etc.)
    valid_ulds = []
    for u in flight.ulds:
        # Ignore empty/blocked or bulk positions (like cpt 5 bulk or lower deck bulk)
        if u.is_nil or u.is_blocked or u.content_code in ["N", "X"]:
            continue
        if u.position.startswith("5") and not u.uld_number:
            continue
        if u.uld_type == "BULK":
            continue
        if not u.uld_number:
            continue
        valid_ulds.append(u)

    def uld_sort_key(u):
        pos = u.position.upper().strip()
        # Main deck cargo freighter positions: A, B, C, ... M
        if len(pos) == 1 and pos.isalpha():
            return (0, ord(pos), "")
        if re.match(r'^[FA]\d$', pos):
            deck_order = 1 if pos.startswith('F') else 2
            return (1, deck_order, pos)
        is_pallet = 1 if (u.uld_type and u.uld_type.upper().startswith("P")) else 0
        m = re.match(r"^(\d+)([A-Z]*)", pos)
        if m:
            bay_num = int(m.group(1))
            side = m.group(2)
            pos_key = (bay_num, side)
        else:
            pos_key = (999, pos)
        return (2, is_pallet, pos_key)

    valid_ulds.sort(key=uld_sort_key)

    if not valid_ulds:
        lines.append("NIL")
    else:
        for u in valid_ulds:
            uld_num = u.uld_number.strip().upper()
            uld_type = (u.uld_type or "").strip().upper()
            if uld_type and uld_num.startswith(uld_type):
                uld_id = uld_num
            else:
                uld_id = f"{uld_type}{uld_num}"
            u_dest = u.destination or dest
            # Each ULD on its own line: .[ULD_ID].[DEST]
            lines.append(f".{uld_id}.{u_dest}")

    # SI Section
    if flight.ucm_special_instructions and flight.ucm_special_instructions.strip():
        lines.append(f"SI {flight.ucm_special_instructions.strip()}")
    elif getattr(flight, "is_freighter", False) or flight.airline_profile == "FEDEX":
        lines.append("SI ALL CARGO ULDS SECURED")
    else:
        lines.append("SI ALL ULDS INSPECTED AND SERVICEABLE")

    return "\n".join(lines)


