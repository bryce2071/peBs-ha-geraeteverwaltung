"""Quellen: Paperless-ngx (Handbücher, Rechnungen), Geräte in Home Assistant, Netzwerk der FRITZ!Box (Integration
FRITZ!Box Tools) und peBs Garantieablaufliste (Kaufdaten). Überall wird nur gelesen, eigene Zugangsdaten gibt es nicht.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any
from urllib.parse import unquote

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from . import logik
from .const import (
    FRITZ_DOMAIN,
    GARANTIE_DOMAIN,
    HA_OHNE,
    MAX_DATEI,
    NAMEN_S,
    PAPERLESS_DOMAIN,
    SUCHE_MAX,
    ZEITLIMIT_S,
)

_LOGGER = logging.getLogger(__name__)
_FELDER = "id,title,created,created_date,added,correspondent,document_type"


class QuellenFehler(Exception):
    """Eine Quelle ist nicht erreichbar oder liefert Unerwartetes."""


# ---------------------------------------------------------------- Paperless-ngx

def paperless_zugang(hass: HomeAssistant) -> dict[str, Any] | None:
    """Adresse und Token aus der Paperless-ngx-Integration (der geladene Eintrag zuerst)."""
    eintraege = sorted(hass.config_entries.async_entries(PAPERLESS_DOMAIN),
                       key=lambda e: e.state is not ConfigEntryState.LOADED)
    for e in eintraege:
        d = dict(e.data or {})
        url = str(d.get("url") or "").strip().rstrip("/")
        token = str(d.get("api_key") or d.get("token") or "").strip()
        if url and token:
            return {"url": url, "token": token, "ssl": bool(d.get("verify_ssl", True))}
    return None


class Paperless:
    """Lesender Zugriff auf Paperless-ngx: Dokumente suchen, Angaben und Datei eines Dokuments."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._namen: dict[str, dict[int, str]] = {}
        self._namen_zeit = 0.0

    def zugang(self) -> dict[str, Any] | None:
        return paperless_zugang(self.hass)

    def _zugang_pflicht(self) -> dict[str, Any]:
        z = self.zugang()
        if z is None:
            raise QuellenFehler("Paperless-ngx ist in Home Assistant nicht eingerichtet (Einstellungen › Geräte & "
                                "Dienste) – dort liegen die Dokumente.")
        return z

    async def _json(self, pfad: str, params: dict[str, Any] | None = None) -> Any:
        z = self._zugang_pflicht()
        session = async_get_clientsession(self.hass, verify_ssl=z["ssl"])
        url = pfad if pfad.startswith("http") else f"{z['url']}{pfad}"
        try:
            async with asyncio.timeout(ZEITLIMIT_S):
                async with session.get(url, headers={"Authorization": f"Token {z['token']}",
                                                     "Accept": "application/json"}, params=params) as antwort:
                    if antwort.status in (401, 403):
                        raise QuellenFehler(f"Paperless lehnt den Zugang ab ({antwort.status}) – Token in der "
                                            "Paperless-ngx-Integration prüfen.")
                    if antwort.status == 404:
                        raise QuellenFehler("Das Dokument gibt es in Paperless nicht (mehr).")
                    if antwort.status >= 400:
                        raise QuellenFehler(f"Paperless antwortet mit Fehler {antwort.status}.")
                    return await antwort.json(content_type=None)
        except TimeoutError as err:
            raise QuellenFehler("Paperless antwortet nicht.") from err
        except QuellenFehler:
            raise
        except Exception as err:  # noqa: BLE001 – Netzwerkfehler nur melden
            raise QuellenFehler(f"Paperless nicht erreichbar: {err}") from err

    async def namen(self) -> dict[str, dict[int, str]]:
        """Korrespondenten und Dokumenttypen (Kennung → Name), eine Viertelstunde gemerkt."""
        if self._namen and time.monotonic() - self._namen_zeit < NAMEN_S:
            return self._namen
        aus: dict[str, dict[int, str]] = {}
        for art in ("correspondents", "document_types"):
            teil: dict[int, str] = {}
            pfad: str | None = f"/api/{art}/"
            params: dict[str, Any] | None = {"page_size": 1000}
            for _ in range(20):
                if not pfad:
                    break
                daten = await self._json(pfad, params) or {}
                for x in daten.get("results") or []:
                    if x.get("id") is not None:
                        teil[int(x["id"])] = str(x.get("name") or "")
                pfad, params = daten.get("next"), None
            aus[art] = teil
        self._namen, self._namen_zeit = aus, time.monotonic()
        return aus

    def _eintrag(self, x: dict[str, Any], namen: dict[str, dict[int, str]], weg: str = "") -> dict[str, Any]:
        k, t = x.get("correspondent"), x.get("document_type")
        return {
            "paperless_id": int(x["id"]), "titel": str(x.get("title") or "")[:200],
            "datum": str(x.get("created_date") or x.get("created") or "")[:10],
            "hinzugefuegt": str(x.get("added") or ""),
            "korrespondent": namen.get("correspondents", {}).get(int(k), "") if k is not None else "",
            "typ": namen.get("document_types", {}).get(int(t), "") if t is not None else "",
            "gefunden": [weg] if weg else [],
        }

    async def suchen(self, params: dict[str, Any], weg: str = "", anzahl: int = SUCHE_MAX) -> list[dict[str, Any]]:
        """Dokumente zu einem Filter von Paperless (z. B. content__icontains, title_content) – neueste zuerst."""
        namen = await self.namen()
        daten = await self._json("/api/documents/", {"ordering": "-created", **params, "page_size": anzahl,
                                                     "fields": _FELDER}) or {}
        return [self._eintrag(x, namen, weg) for x in daten.get("results") or [] if x.get("id") is not None]

    async def neueste(self, anzahl: int = 25) -> list[dict[str, Any]]:
        """Zuletzt hinzugefügte Dokumente (für „Beleg hochladen“)."""
        return await self.suchen({"ordering": "-added"}, "neu", anzahl)

    async def angaben(self, pid: int) -> dict[str, Any]:
        namen = await self.namen()
        x = await self._json(f"/api/documents/{int(pid)}/", {"fields": _FELDER}) or {}
        if x.get("id") is None:
            raise QuellenFehler("Das Dokument gibt es in Paperless nicht (mehr).")
        return self._eintrag(x, namen)

    async def laden(self, pid: int, art: str = "") -> tuple[bytes, str, str]:
        """Datei: archivierte PDF mit Texterkennung (Standard), Original („original“) oder Vorschaubild („klein“) –
        Inhalt, Typ und Dateiname."""
        z = self._zugang_pflicht()
        session = async_get_clientsession(self.hass, verify_ssl=z["ssl"])
        pfad = f"/api/documents/{int(pid)}/" + ("thumb/" if art == "klein" else "download/")
        params = {"original": "true"} if art == "original" else None
        try:
            async with asyncio.timeout(ZEITLIMIT_S * 2):
                async with session.get(f"{z['url']}{pfad}", params=params,
                                       headers={"Authorization": f"Token {z['token']}"}) as antwort:
                    if antwort.status == 404:
                        raise QuellenFehler("Das Dokument gibt es in Paperless nicht (mehr).")
                    if antwort.status >= 400:
                        raise QuellenFehler(f"Paperless: Datei {pid} nicht abrufbar ({antwort.status}).")
                    inhalt = bytearray()
                    async for stueck in antwort.content.iter_chunked(64 * 1024):
                        inhalt.extend(stueck)
                        if len(inhalt) > MAX_DATEI:
                            raise QuellenFehler("Die Datei ist zu groß für die Ansicht – bitte in Paperless öffnen.")
                    typ = antwort.headers.get("Content-Type", "application/octet-stream")
                    name = ""
                    dispo = antwort.headers.get("Content-Disposition", "")
                    if "filename=" in dispo:
                        name = unquote(dispo.split("filename=")[-1].strip('"; '))
                    return bytes(inhalt), typ, name
        except TimeoutError as err:
            raise QuellenFehler("Paperless antwortet nicht.") from err
        except QuellenFehler:
            raise
        except Exception as err:  # noqa: BLE001
            raise QuellenFehler(f"Paperless nicht erreichbar: {err}") from err


# ---------------------------------------------------------------- peBs Garantieablaufliste

async def garantien(hass: HomeAssistant) -> dict[str, Any]:
    """Einträge der Garantieablaufliste – {da, liste, nur_admins}."""
    if not hass.services.has_service(GARANTIE_DOMAIN, "daten"):
        return {"da": False, "liste": [], "nur_admins": False}
    try:
        async with asyncio.timeout(ZEITLIMIT_S):
            r = await hass.services.async_call(GARANTIE_DOMAIN, "daten", {}, blocking=True, return_response=True)
    except TimeoutError as err:
        raise QuellenFehler("peBs Garantieablaufliste hat nicht rechtzeitig geantwortet.") from err
    except Exception as err:  # noqa: BLE001 – jede Störung der Quelle nur melden
        raise QuellenFehler(f"peBs Garantieablaufliste: {err}") from err
    r = r if isinstance(r, dict) else {}
    felder = ("id", "artikel", "menge", "kaufpreis", "kaufdatum", "haendler", "ende", "seriennummer", "bestellnummer",
              "status")
    liste = [{**{k: x.get(k) for k in felder}, "belege": len(x.get("belege") or [])}
             for x in r.get("eintraege") or [] if isinstance(x, dict) and x.get("id")]
    return {"da": True, "liste": liste, "nur_admins": bool((r.get("einstellungen") or {}).get("nur_admins"))}


# ---------------------------------------------------------------- Geräte in Home Assistant

def ha_geraete(hass: HomeAssistant) -> list[dict[str, Any]]:
    """Geräte zum Anfassen aus dem Geräteverzeichnis: ohne Dienste, abgeschaltete und ohne Hersteller/Modell."""
    bereiche = ar.async_get(hass)
    aus = []
    for g in list(dr.async_get(hass).devices.values()):
        if getattr(g, "disabled_by", None) or getattr(g, "entry_type", None):
            continue
        hersteller, modell = logik.txt(getattr(g, "manufacturer", ""), 80), logik.txt(getattr(g, "model", ""), 120)
        if not (hersteller or modell) or hersteller == "peBs":
            continue
        domains = [e.domain for e in (hass.config_entries.async_get_entry(i) for i in g.config_entries) if e]
        if domains and all(d in HA_OHNE or d.startswith("pebs_") for d in domains):
            continue
        area = bereiche.async_get_area(g.area_id) if getattr(g, "area_id", None) else None
        macs = [m for m in (logik.mac_sauber(c[1]) for c in g.connections if c[0] == "mac") if m]
        aus.append({
            "ha_id": g.id, "name": logik.txt(getattr(g, "name_by_user", None) or g.name or modell),
            "macs": sorted(macs),
            "hersteller": hersteller, "modell": modell, "artikelnummer": logik.txt(getattr(g, "model_id", ""), 80),
            "seriennummer": logik.txt(getattr(g, "serial_number", ""), 80),
            "firmware": logik.txt(getattr(g, "sw_version", ""), 60),
            "web_url": logik.url_sauber(getattr(g, "configuration_url", "")),
            "standort": logik.txt(getattr(area, "name", ""), 80), "integration": domains[0] if domains else ""})
    return aus


# ---------------------------------------------------------------- Netzwerk der FRITZ!Box

def netzwerk(hass: HomeAssistant) -> dict[str, dict[str, Any]]:
    """MAC-Adresse → IP-Adresse, Netzwerkname, verbunden – aus FRITZ!Box Tools (auch Geräte, deren Entität dort
    abgeschaltet ist), sonst aus den Anwesenheits-Entitäten."""
    aus: dict[str, dict[str, Any]] = {}

    def dazu(mac: Any, ip: Any, name: Any, online: Any) -> None:
        m = logik.mac_sauber(mac)
        if not m:
            return
        alt = aus.get(m) or {}
        aus[m] = {"ip": logik.ip_sauber(ip) or alt.get("ip", ""), "name": logik.txt(name, 80) or alt.get("name", ""),
                  "online": bool(online) or bool(alt.get("online"))}

    for e in hass.config_entries.async_entries(FRITZ_DOMAIN):
        if e.state is not ConfigEntryState.LOADED:
            continue
        geraete = getattr(getattr(e, "runtime_data", None), "devices", None)
        for mac, g in list(geraete.items()) if isinstance(geraete, dict) else []:
            dazu(mac, getattr(g, "ip_address", ""), getattr(g, "hostname", ""), getattr(g, "is_connected", False))
    for s in hass.states.async_all("device_tracker"):
        a = s.attributes
        if a.get("source_type") == "router" and a.get("mac"):
            dazu(a["mac"], a.get("ip"), a.get("host_name") or a.get("friendly_name"), s.state == "home")
    return aus


def personen(hass: HomeAssistant) -> list[str]:
    namen = {logik.txt(s.attributes.get("friendly_name") or s.name, 60) for s in hass.states.async_all("person")}
    return sorted((n for n in namen if n), key=str.casefold)
