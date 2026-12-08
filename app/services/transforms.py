from __future__ import annotations

from datetime import date, datetime
from typing import Any, List, Optional, Tuple
from dateutil import parser as date_parser


def clean_str(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def parse_date_dd_mmm_yyyy(value: Any) -> Tuple[str, Optional[str]]:
    """
    Normalizes dates (datetime, date, ISO, MM/DD/YYYY, DD-MMM-YYYY, etc.)
    into SAIL's standard DD-MMM-YYYY format (e.g. 01-Mar-2026).
    Returns (formatted_date, error_message).
    """
    if value is None:
        return "", None
    if isinstance(value, datetime):
        return value.strftime("%d-%b-%Y"), None
    if isinstance(value, date):
        return value.strftime("%d-%b-%Y"), None

    raw = clean_str(value)
    if not raw or raw in {"-", "N/A", "n/a", "NA", "None", "null"}:
        return "", None

    for fmt in (
        "%d-%b-%Y",
        "%d-%B-%Y",
        "%Y-%m-%d",
        "%Y/%m/%d",
        "%m/%d/%Y",
        "%d/%m/%Y",
        "%d.%m.%Y",
        "%m-%d-%Y",
    ):
        try:
            dt = datetime.strptime(raw, fmt)
            return dt.strftime("%d-%b-%Y"), None
        except ValueError:
            continue

    try:
        dt = date_parser.parse(raw, dayfirst=False)
        return dt.strftime("%d-%b-%Y"), None
    except Exception:
        return raw, f"Invalid date format: '{raw}'"


def split_surname(value: Any) -> str:
    raw = clean_str(value)
    if not raw:
        return ""
    if "," in raw:
        return raw.split(",", 1)[0].strip()
    parts = raw.split()
    return parts[-1] if len(parts) > 1 else raw


def split_given_name(value: Any) -> str:
    raw = clean_str(value)
    if not raw:
        return ""
    if "," in raw:
        return raw.split(",", 1)[1].strip()
    parts = raw.split()
    return " ".join(parts[:-1]) if len(parts) > 1 else ""


def apply_transform(transform: str, values: List[Any]) -> Tuple[str, Optional[str]]:
    first = values[0] if values else ""
    if transform == "direct_copy":
        return clean_str(first), None
    if transform == "uppercase_trim":
        return clean_str(first).upper(), None
    if transform == "split_surname":
        return split_surname(first), None
    if transform == "split_given_name":
        return split_given_name(first), None
    if transform == "combine_space":
        joined = " ".join(clean_str(v) for v in values if clean_str(v))
        return joined, None
    if transform == "parse_date_dd_mmm_yyyy":
        return parse_date_dd_mmm_yyyy(first)
    return clean_str(first), None
