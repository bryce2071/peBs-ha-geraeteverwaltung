"""Ablauf in Home Assistant: Speicher, Quellen lesen, auswerten, Dienste."""

from __future__ import annotations

import copy
import logging
import time
from collections.abc import Callable
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import erkannt, logik, quellen
from .const import (
    BELEG_URL,
    DOK_ARTEN,
    GARANTIE_ARTEN,
    KARTE_TYP,
    NAME,
    PARAM,
    SIGNAL_NEU,
    SPEICHER_SCHLUESSEL,
    SPEICHER_VERSION,
    START_VERZOEGERUNG_S,
    TITEL_FELDER,
    TITEL_STANDARD,
    VERSION,
    ZUSTAENDE,
)
from .nach_start import async_call_later

_LOGGER = logging.getLogger(__name__)
ORTE_S = 10 * 60


def _karten(knoten: Any, tiefe: int = 0) -> Any:
    """Alle Karten unter einer Ansicht (auch in Abschnitten, Stapeln und bedingten Karten)."""
    if tiefe > 10:
        return
    if isinstance(knoten, list):
        for x in knoten:
            yield from _karten(x, tiefe + 1)
    elif isinstance(knoten, dict):
        if tiefe and isinstance(knoten.get("type"), str):
            yield knoten
        for wert in knoten.values():
            if isinstance(wert, (dict, list)):
                yield from _karten(wert, tiefe + 1)


class Kern:
    """Hält Speicher, gelesene Quellen und das Ergebnis."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self.store: Store = Store(hass, SPEICHER_VERSION, SPEICHER_SCHLUESSEL)
        self.sp: dict[str, Any] = logik.speicher_sauber({})
        self.erg: dict[str, Any] = {}
        self.paperless = quellen.Paperless(hass)
        self.ha: list[dict[str, Any]] = []
        self.netz: dict[str, dict[str, Any]] = {}
        self.stand: dict[str, Any] = {"zeit": None, "laeuft": False, "fehler": []}
        self._abmelden: list[Callable[[], None]] = []
        self._orte: dict[str, Any] = {}
        self._orte_zeit = 0.0

    # ------------------------------------------------------------ Start und Speicher

    async def async_laden(self) -> None:
        self.sp = logik.speicher_sauber(await self.store.async_load())
        self._rechnen()

    async def async_start(self) -> None:
        self._abmelden.append(async_call_later(self.hass, START_VERZOEGERUNG_S, self._nach_start))

    @callback
    def async_stop(self) -> None:
        for weg in self._abmelden:
            weg()
        self._abmelden.clear()

    def _speichern(self) -> None:
        self.store.async_delay_save(lambda: self.sp, 2)

    async def _nach_start(self, *_: Any) -> None:
        await self.aktualisieren()

    # ------------------------------------------------------------ Lesen und Rechnen

    def _lesen(self) -> None:
        """Geräteverzeichnis von Home Assistant und die Geräteliste, die FRITZ!Box Tools schon hat – beides liegt im
        Speicher, es geht keine Abfrage ins Netz. Kein Takt: nur nach dem Start und wenn die Karte geöffnet wird."""
        fehler: list[str] = []
        try:
            self.ha = quellen.ha_geraete(self.hass)
            self.netz = quellen.netzwerk(self.hass)
            if logik.import_nachtragen(self.sp, self.ha):  # einmalig nach dem Update auf 2.19.0
                self._speichern()
        except Exception as err:  # noqa: BLE001 – andere Fassung von Home Assistant: Liste bleibt benutzbar
            _LOGGER.warning("%s: Geräte aus Home Assistant nicht lesbar", NAME, exc_info=True)
            fehler.append(f"Geräte aus Home Assistant nicht lesbar: {err}")
        self.stand.update(zeit=dt_util.now().isoformat(timespec="seconds"), fehler=fehler)
        self._rechnen()

    async def aktualisieren(self) -> dict[str, Any]:
        vorher = self.erg
        self._lesen()
        if vorher != self.erg:
            async_dispatcher_send(self.hass, SIGNAL_NEU)
        return {"ok": not self.stand["fehler"], "fehler": "; ".join(self.stand["fehler"]), **self.zaehler()}

    def _rechnen(self) -> None:
        self.erg = logik.auswerten(copy.deepcopy(self.sp), self.ha, self.netz, dt_util.now().date())

    def _nach_aenderung(self) -> None:
        self._speichern()
        self._rechnen()
        async_dispatcher_send(self.hass, SIGNAL_NEU)

    # ------------------------------------------------------------ Ausgaben

    def zaehler(self) -> dict[str, Any]:
        return dict(self.erg.get("zaehler") or {})

    async def daten(self, admin: bool = True) -> dict[str, Any]:
        """Alles für die Karte. Vorschläge und die Adressen aus der FRITZ!Box nur für Administratoren."""
        self._lesen()
        e = self.erg
        return {
            "version": VERSION, "heute": dt_util.now().date().isoformat(), "stand": self.stand, "admin": admin,
            "einstellungen": self.sp["einstellungen"], "geraete": e.get("geraete") or [],
            "vorschlaege": (e.get("vorschlaege") or []) if admin else [], "zaehler": e.get("zaehler") or {},
            "gruppen": e.get("gruppen") or [], "gruppen_vorschlaege": e.get("gruppen_vorschlaege") or [],
            "bereiche": e.get("bereiche") or [], "kategorien": e.get("kategorien") or [],
            "zwecke": e.get("zwecke") or [], "titel_felder": TITEL_FELDER, "titel_standard": TITEL_STANDARD,
            "standorte": e.get("standorte") or [], "zustaende": ZUSTAENDE,
            "dok_arten": DOK_ARTEN, "personen": quellen.personen(self.hass), "verworfen": len(self.sp["verworfen"]),
            "paperless": self.paperless.zugang() is not None, "beleg_url": BELEG_URL,
            "garantie_arten": GARANTIE_ARTEN, "garantieliste": self.sp["garantie_uebernommen"],
            "netz": sorted(({"ip": n["ip"], "name": n["name"]} for n in self.netz.values() if n["ip"]),
                           key=lambda n: n["name"].casefold()) if admin else [],
            "quellen": {"ha": len(self.ha), "fritz": len(self.netz)}}

    def beleg_erlaubt(self, pid: int, admin: bool) -> bool:
        if admin:
            return True
        return not self.sp["einstellungen"]["nur_admins"] and any(
            d["paperless_id"] == pid for e in self.sp["geraete"].values() for d in e["dokumente"])

    # ------------------------------------------------------------ Dienste

    async def async_dienst(self, name: str, d: dict[str, Any], admin: bool = True) -> dict[str, Any]:
        zeit = dt_util.now().isoformat(timespec="seconds")
        if name == "daten":
            return await self.daten(admin)
        if name == "aktualisieren":
            return await self.aktualisieren()
        if name == "verbund_suchen":
            return {"ok": True, "name": NAME, "karte": KARTE_TYP,
                    "treffer": logik.verbund_suchen(self.erg.get("geraete") or [], d.get("bezuege"), KARTE_TYP)}
        if name == "assistent_offen":  # ab 2.10.0: Geräte aus Dokumenten, bei denen etwas zu klären ist
            self._lesen()  # ab 2.22.0: dazu die Gruppen-Vorschläge („als Gruppe zeigen?“)
            return {"ok": True, "name": NAME,
                    "gruppen": [*erkannt.offen(self.sp), logik.gruppen_entscheidungen(self.erg)] if admin else []}
        if name == "diagnose":
            return {**logik.diagnose(self.sp, self.erg), "version": VERSION, "stand": self.stand["zeit"],
                    "fehler": self.stand["fehler"], "ha": len(self.ha), "fritz": len(self.netz),
                    "paperless": self.paperless.zugang() is not None}
        if not admin and name in ("dokument", "dokumente_suchen", "vorschlag", "aus_dokument", "einstellungen",
                                  "garantie_speichern", "geraete_erkannt", "assistent_entscheiden", "verbund_korrektur"):
            return {"ok": False, "fehler": "Das dürfen nur Administratoren."}
        if name == "garantie_daten":  # für peBs Garantieablaufliste
            return {"ok": True, "uebernommen": self.sp["garantie_uebernommen"],
                    "eintraege": copy.deepcopy(logik.garantie_daten(self.sp))}
        if name == "dokumente_suchen":
            return await self._dokumente_suchen(d)
        if name == "geraet":
            aktion = logik.txt(d.get("aktion"), 20) or "speichern"
            erg = (logik.geraet_setzen(self.sp, d, zeit) if aktion == "speichern"
                   else logik.geraet_aktion(self.sp, logik.txt(d.get("id"), 20), aktion, zeit))
            if erg.get("ok") and aktion == "speichern":
                self._ip_ergaenzen(erg["id"])
        elif name == "mehrere":
            erg = logik.mehrere_setzen(self.sp, d, zeit)
        elif name == "gruppe":
            erg = logik.gruppe_dienst(self.sp, d, zeit)
        elif name == "garantie_speichern":
            erg = logik.garantie_speichern(self.sp, d, zeit)
        elif name == "dokument":
            if (logik.txt(d.get("aktion"), 20) or "dazu") == "dazu" and not logik.txt(d.get("titel")):
                pid = logik.ganz_sauber(d.get("paperless_id"), 1, 10**12)
                if pid:
                    try:
                        d = {**await self.paperless.angaben(pid), **{k: v for k, v in d.items() if v}}
                    except quellen.QuellenFehler as err:
                        return {"ok": False, "fehler": str(err)}
            erg = logik.dokument_setzen(self.sp, d, zeit)
        elif name == "vorschlag":
            erg = logik.vorschlag_entscheiden(self.sp, self.erg.get("vorschlaege") or [], d, zeit)
        elif name == "aus_dokument":
            erg = logik.dokument_uebernehmen(self.sp, d, zeit)
            if erg.get("ok"):
                erkannt.von_hand_uebernommen(self.sp, d)
                erg.update(pfad=((await self.ort()).get("eigen") or {}).get("pfad") or "", parameter=PARAM)
        elif name == "geraete_erkannt":  # der peBs Assistent meldet die Geräte eines ausgewerteten Dokuments
            erg = erkannt.verarbeiten(self.sp, d, zeit)
        elif name == "assistent_entscheiden":
            if logik.txt(d.get("gruppe"), 40) == logik.GRUPPE_GRUPPEN:  # ab 2.22.0
                self._lesen()
                erg = logik.gruppen_entscheiden(self.sp, self.erg, d, zeit)
            else:
                erg = erkannt.entscheiden(self.sp, d, zeit)
        elif name == "verbund_korrektur":
            erg, geaendert = erkannt.korrektur(self.sp, d, zeit)
            if not geaendert:
                return erg
        elif name == "einstellungen":
            erg = logik.einstellungen_setzen(self.sp, d)
        else:
            return {"ok": False, "fehler": f"Unbekannter Dienst {name}."}
        if erg.get("ok"):
            self._nach_aenderung()
        return erg

    def _ip_ergaenzen(self, gid: str) -> None:
        """Beim Speichern: fehlt die IP-Adresse und kennt die FRITZ!Box die MAC-Adresse, wird sie einmal eingetragen.
        Eingetragenes ändert sich nie von selbst."""
        e = self.sp["geraete"][gid]
        if not e["ip"] and (mac := logik.mac_sauber(e["mac"])):
            e["ip"] = (quellen.netzwerk(self.hass).get(mac) or {}).get("ip", "")

    async def _dokumente_suchen(self, d: dict[str, Any]) -> dict[str, Any]:
        """Dokumente in Paperless: mit Suchtext, sonst über Seriennummer, Modell und Namen des Geräts. Nur lesen."""
        if self.paperless.zugang() is None:
            return {"ok": False, "fehler": "Paperless-ngx ist in Home Assistant nicht eingerichtet."}
        e = self.sp["geraete"].get(logik.txt(d.get("id"), 20)) or {}
        text = logik.txt(d.get("text"), 100)
        gesucht = [({"title_content": text}, text)] if text else []
        if not text:
            if len(logik.nummer(e.get("seriennummer"))) >= 5:
                gesucht.append(({"content__icontains": e["seriennummer"]}, e["seriennummer"]))
            for wort in dict.fromkeys((e.get("modell") or "", e.get("name") or "")):
                if len(wort) >= 3:
                    gesucht.append(({"title_content": wort}, wort))
        gefunden: dict[int, dict[str, Any]] = {}
        try:
            for params, was in gesucht:
                for x in await self.paperless.suchen(params, was):
                    gefunden.setdefault(x["paperless_id"], {**x, "art": logik.dok_art(f"{x['typ']} {x['titel']}")})
        except quellen.QuellenFehler as err:
            if not gefunden:
                return {"ok": False, "fehler": str(err)}
        return {"ok": True, "treffer": list(gefunden.values())[:40], "gesucht": [w for _, w in gesucht]}

    # ------------------------------------------------------------ Wo steht die Karte?

    async def ort(self) -> dict[str, Any]:
        """Wo steht die Karte (für Sprünge aus anderen peBs-Karten)? 10 Minuten gemerkt."""
        if self._orte and time.monotonic() - self._orte_zeit < ORTE_S:
            return self._orte
        gefunden: dict[str, Any] = {}
        try:
            lovelace = self.hass.data.get("lovelace")
            dashboards = getattr(lovelace, "dashboards", None)
            if dashboards is None and isinstance(lovelace, dict):
                dashboards = lovelace.get("dashboards")
            panels = self.hass.data.get("frontend_panels") or {}
            for url_path, dash in list((dashboards or {}).items()):
                try:
                    cfg = await dash.async_load(False)
                except Exception:  # noqa: BLE001 – leeres oder fehlerhaftes Dashboard
                    continue
                if not isinstance(cfg, dict):
                    continue
                basis = url_path or "lovelace"
                panel = panels.get(basis) if isinstance(panels, dict) else None
                dash_titel = str(getattr(panel, "sidebar_title", None) or "").strip() or (
                    "Übersicht" if basis == "lovelace" else basis)
                for nr, ansicht in enumerate(cfg.get("views") or []):
                    if not isinstance(ansicht, dict):
                        continue
                    if any(k["type"] == KARTE_TYP for k in _karten(ansicht)) and "eigen" not in gefunden:
                        name = str(ansicht.get("title") or "").strip()
                        gefunden["eigen"] = {"titel": " › ".join(x for x in (dash_titel, name) if x),
                                             "pfad": f"/{basis}/{ansicht.get('path') or nr}"}
        except Exception:  # noqa: BLE001 – ohne Fundstelle bleibt der Sprung aus
            _LOGGER.debug("%s: Karte in den Dashboards nicht gefunden", NAME, exc_info=True)
        self._orte = gefunden
        self._orte_zeit = time.monotonic()
        return gefunden
