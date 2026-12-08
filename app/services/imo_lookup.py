from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
import html
import re
import urllib.request
from typing import Dict, Iterable, Optional, Tuple

from app.db import store


def normalize_imo(raw_imo: object) -> str:
    if raw_imo is None:
        return ""
    s = str(raw_imo).strip()
    if s.endswith(".0"):
        s = s[:-2]
    digits = re.sub(r"\D", "", s)
    return digits


def _fetch_vesselfinder_imo(imo: str, timeout: float = 6.0) -> Optional[Tuple[str, str]]:
    """
    Looks up a 7-digit IMO number on VesselFinder and extracts (vessel_name, vessel_type).
    Example title:
      'ROSA DINI, Chemical/Oil Products Tanker - Details and current position - IMO 9240718 - VesselFinder'
    """
    if not imo or len(imo) < 6:
        return None
    url = f"https://www.vesselfinder.com/vessels/details/{imo}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read(200_000).decode("utf-8", errors="ignore")
    except Exception:
        return None

    m = re.search(r"<title>(.*?)</title>", body, re.I | re.S)
    if not m:
        return None
    title = html.unescape(re.sub(r"\s+", " ", m.group(1)).strip())
    if "not found" in title.lower() or "404" in title.lower():
        return None

    # Pattern: "<NAME>, <TYPE> - Details ..."
    m2 = re.match(r"^([^,-]+?),\s*([^-|]+?)\s*-\s*(?:Details|Current|IMO)", title, re.I)
    if m2:
        name = m2.group(1).strip().title()
        vtype = m2.group(2).strip()
        if name:
            return name, vtype or "Vessel"

    # Alternate pattern: "<NAME> (IMO 1234567) - <TYPE>"
    m3 = re.match(r"^([^(|-]+?)\s*\(IMO\s*\d+\)\s*-\s*([^-|]+)", title, re.I)
    if m3:
        name = m3.group(1).strip().title()
        vtype = m3.group(2).strip()
        if name:
            return name, vtype or "Vessel"

    return None


def resolve_vessel_imo(
    client_id: str,
    raw_imo: object,
    company_imos: Optional[Dict[str, Tuple[str, str]]] = None,
    allow_live_web: bool = True,
) -> Tuple[str, str, str, str]:
    """
    Resolves an IMO number according to Rule 1:
      1. If IMO is in the client's Company Vessel IMO master -> ('Company', vessel_name, vessel_type, 'company_master')
      2. Otherwise, it is an External vessel:
         a. Check persistent external_imo_cache -> ('External', vessel_name, vessel_type, 'external_cache')
         b. Search public maritime registry live, cache it -> ('External', vessel_name, vessel_type, 'live_web_lookup')
         c. Fallback if unreachable/unknown -> ('External', f'IMO {imo}', 'Tanker', 'fallback')
    """
    imo = normalize_imo(raw_imo)
    if not imo:
        return ("External", "", "", "empty")

    comp_map = company_imos if company_imos is not None else store.get_client_vessel_imos(client_id)
    if imo in comp_map:
        v_name, v_type = comp_map[imo]
        return ("Company", v_name, v_type or "Chemical Tanker", "company_master")

    cached = store.get_external_imo(imo)
    if cached:
        v_name, v_type, _src = cached
        return ("External", v_name, v_type or "Vessel", "external_cache")

    if allow_live_web:
        found = _fetch_vesselfinder_imo(imo)
        if found:
            v_name, v_type = found
            store.upsert_external_imo(imo, v_name, v_type, source="vesselfinder")
            return ("External", v_name, v_type, "live_web_lookup")

    return ("External", f"IMO {imo}", "Tanker", "fallback")


def resolve_many_imos(
    client_id: str,
    raw_imos: Iterable[object],
    company_imos: Optional[Dict[str, Tuple[str, str]]] = None,
    allow_live_web: bool = True,
    max_workers: int = 6,
) -> Dict[str, Tuple[str, str, str, str]]:
    """
    Deduplicates all IMOs in a batch, resolves Company & cached External IMOs immediately,
    and fetches only unseen External IMOs in parallel (max 6 workers), caching every result in SQLite.
    """
    comp_map = company_imos if company_imos is not None else store.get_client_vessel_imos(client_id)
    unique_imos = sorted({normalize_imo(x) for x in raw_imos if normalize_imo(x)})
    resolved: Dict[str, Tuple[str, str, str, str]] = {}
    to_fetch: list[str] = []

    for imo in unique_imos:
        if imo in comp_map:
            v_name, v_type = comp_map[imo]
            resolved[imo] = ("Company", v_name, v_type or "Chemical Tanker", "company_master")
        else:
            cached = store.get_external_imo(imo)
            if cached:
                v_name, v_type, _src = cached
                resolved[imo] = ("External", v_name, v_type or "Vessel", "external_cache")
            elif allow_live_web:
                to_fetch.append(imo)
            else:
                resolved[imo] = ("External", f"IMO {imo}", "Tanker", "fallback")

    if to_fetch:
        with ThreadPoolExecutor(max_workers=min(max_workers, len(to_fetch))) as pool:
            futs = {pool.submit(_fetch_vesselfinder_imo, imo): imo for imo in to_fetch}
            for fut in as_completed(futs):
                imo = futs[fut]
                found = None
                try:
                    found = fut.result()
                except Exception:
                    found = None
                if found:
                    v_name, v_type = found
                    store.upsert_external_imo(imo, v_name, v_type, source="vesselfinder")
                    resolved[imo] = ("External", v_name, v_type, "live_web_lookup")
                else:
                    resolved[imo] = ("External", f"IMO {imo}", "Tanker", "fallback")

    return resolved
