"""Reine Logik ohne Home Assistant (testbar mit ``python -m pytest tests``).

Geräte prüfen und speichern, Vorschläge aus Home Assistant und der FRITZ!Box, Angaben eines Dokuments aus dem peBs
Assistenten zuordnen, Kaufdaten aus der peBs Garantieablaufliste dazunehmen.
"""

from __future__ import annotations

import ipaddress
import math
import re
import secrets
from datetime import date, datetime
from typing import Any
from urllib.parse import urlsplit

from .const import (
    BEREICHE,
    DOK_ARTEN,
    MAX_DOKUMENTE,
    MAX_EINTRAEGE,
    MAX_NOTIZ,
    MAX_TEXT,
    MAX_VERWORFEN,
    MAX_WEITERE,
    PARAM,
    QUELLEN,
    SPEICHER_VERSION,
    ZUSTAENDE,
)

NB = "\u00a0"
_LEER = (None, "")


# ---------------------------------------------------------------- Hilfen

def txt(wert: Any, laenge: int = MAX_TEXT) -> str:
    """Einzeiliger Text ohne doppelte Leerzeichen, höchstens ``laenge`` Zeichen."""
    if wert is None or isinstance(wert, (dict, list)):
        return ""
    return re.sub(r"\s+", " ", str(wert)).strip()[:laenge]


def mehrzeilig(wert: Any, laenge: int = MAX_NOTIZ) -> str:
    if wert is None or isinstance(wert, (dict, list)):
        return ""
    zeilen = [re.sub(r"[ \t\r\f\v]+", " ", z).strip() for z in str(wert).split("\n")]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(zeilen)).strip()[:laenge]


def leer(wert: Any) -> bool:
    return wert is None or (isinstance(wert, str) and not wert.strip())


_ISO = re.compile(r"^\s*(\d{4})-(\d{1,2})-(\d{1,2})")
_DE = re.compile(r"^\s*(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\s*$")


def datum_sauber(wert: Any) -> str | None:
    """JJJJ-MM-TT – auch aus „TT.MM.JJJJ“, „TT.MM.JJ“ oder einem Zeitstempel. None, wenn es kein gültiges Datum ist."""
    if isinstance(wert, datetime):
        return wert.date().isoformat()
    if isinstance(wert, date):
        return wert.isoformat()
    if wert is None or isinstance(wert, (bool, int, float, dict, list)):
        return None
    s = str(wert)
    if m := _ISO.match(s):
        j, mo, t = int(m[1]), int(m[2]), int(m[3])
    elif m := _DE.match(s):
        t, mo, j = int(m[1]), int(m[2]), int(m[3])
        if j < 100:
            j += 2000
    else:
        return None
    if not 1970 <= j <= 2200:
        return None
    try:
        return date(j, mo, t).isoformat()
    except ValueError:
        return None


def zu_datum(iso: Any) -> date | None:
    s = datum_sauber(iso)
    return date.fromisoformat(s) if s else None


def de_datum(iso: Any) -> str:
    d = zu_datum(iso)
    return d.strftime("%d.%m.%Y") if d else ""


def zahl_sauber(wert: Any) -> float | None:
    """Zahl aus Karte oder Assistent: 129.99, „129,99 €“, „1.299,00“ – None ohne Zahl."""
    if isinstance(wert, bool) or wert is None:
        return None
    if isinstance(wert, (int, float)):
        return float(wert) if math.isfinite(wert) else None
    s = re.sub(r"[\s\u00a0€]|EUR", "", str(wert), flags=re.IGNORECASE)
    if not s:
        return None
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    elif s.count(".") > 1:
        s = s.replace(".", "")
    try:
        x = float(s)
    except ValueError:
        return None
    return x if math.isfinite(x) else None


def ganz_sauber(wert: Any, mini: int, maxi: int) -> int | None:
    x = zahl_sauber(wert)
    if x is None or abs(x - round(x)) > 1e-6:
        return None
    n = int(round(x))
    return n if mini <= n <= maxi else None


def eur(wert: Any) -> str:
    x = zahl_sauber(wert)
    if x is None:
        return ""
    s = f"{abs(x):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"{'−' if x < 0 else ''}{s}{NB}€"




def neue_id(vorhanden: Any) -> str:
    while True:
        k = f"v{secrets.token_hex(4)}"
        if k not in vorhanden:
            return k


def ip_sauber(wert: Any) -> str:
    """IPv4- oder IPv6-Adresse – leer, wenn es keine ist."""
    try:
        return str(ipaddress.ip_address(txt(wert, 60).split("/")[0].split("%")[0]))
    except ValueError:
        return ""


def mac_sauber(wert: Any) -> str:
    """AA:BB:CC:DD:EE:FF – aus jeder üblichen Schreibweise; leer, wenn es keine MAC-Adresse ist."""
    s = re.sub(r"[\s:.\-]", "", txt(wert, 40)).upper()
    if not re.fullmatch(r"[0-9A-F]{12}", s) or s in ("0" * 12, "F" * 12):
        return ""
    return ":".join(s[i:i + 2] for i in range(0, 12, 2))


def mac_wechselnd(mac: str) -> bool:
    """Zufällige (private) MAC-Adresse, wie Handys sie nutzen – taugt nicht als feste Kennung eines Geräts."""
    return bool(mac) and bool(int(mac[:2], 16) & 2)


def url_sauber(wert: Any) -> str:
    """Nur http(s) und ohne Zugangsdaten in der Adresse."""
    s = txt(wert, 600)
    if s and "://" not in s and re.match(r"^[\w.-]+\.[a-z]{2,}(/|$)", s, re.IGNORECASE):
        s = f"https://{s}"
    try:
        t = urlsplit(s)
        if t.scheme not in ("http", "https") or not t.hostname or t.username or t.password:
            return ""
    except ValueError:
        return ""
    return "" if re.search(r"[\s<>\"'`\\]", s) else s


def nummer(wert: Any) -> str:
    """Serien- oder Artikelnummer zum Vergleichen: nur Buchstaben und Ziffern, groß."""
    return re.sub(r"[^A-Z0-9]", "", txt(wert, 80).upper())


# ---------------------------------------------------------------- Speicher

_TEXTE = {"name": MAX_TEXT, "hersteller": 80, "modell": 120, "artikelnummer": 80, "seriennummer": 80, "bereich": 60,
          "standort": 80, "haendler": 100, "bestellnummer": 80, "netzname": 80, "firmware": 60, "person": 60}
_DATEN = {"kaufdatum": "Kaufdatum", "inbetrieb": "In Betrieb seit", "garantie_bis": "Garantie bis"}
_URLS = {"handbuch_url": "Link zum Handbuch", "web_url": "Bedienoberfläche"}


def einstellungen_sauber(roh: Any) -> dict[str, Any]:
    r = roh if isinstance(roh, dict) else {}
    return {"nur_admins": bool(r.get("nur_admins", False)), "aus_ha": bool(r.get("aus_ha", True)),
            "aus_fritz": bool(r.get("aus_fritz", True))}


def dokument_sauber(roh: Any) -> dict[str, Any] | None:
    if not isinstance(roh, dict):
        return None
    pid = ganz_sauber(roh.get("paperless_id"), 1, 10**12)
    if pid is None:
        return None
    titel, typ, art = txt(roh.get("titel"), 200), txt(roh.get("typ"), 80), txt(roh.get("art"), 20)
    return {"paperless_id": pid, "titel": titel, "datum": datum_sauber(roh.get("datum")) or "", "typ": typ,
            "korrespondent": txt(roh.get("korrespondent"), 100),
            "art": art if art in DOK_ARTEN else dok_art(f"{typ} {titel}")}


def dok_art(text: str) -> str:
    t = text.lower()
    if re.search(r"handbuch|anleitung|manual|datenblatt", t):
        return "handbuch"
    if re.search(r"rechnung|invoice|kassen|quittung|kaufbeleg", t):
        return "rechnung"
    if "typenschild" in t:
        return "typenschild"
    if re.search(r"protokoll|bericht|systeminformation|prüf", t):
        return "protokoll"
    return "sonst"


def weitere_sauber(roh: Any) -> list[dict[str, str]]:
    aus: list[dict[str, str]] = []
    for x in roh if isinstance(roh, list) else []:
        if isinstance(x, dict):
            n, w = txt(x.get("name"), 80), txt(x.get("wert"), 400)
            if n and w and all(y["name"].casefold() != n.casefold() for y in aus):
                aus.append({"name": n, "wert": w})
    return aus[:MAX_WEITERE]


def leeres_geraet(zeit: str = "") -> dict[str, Any]:
    return {"id": "", **dict.fromkeys(_TEXTE, ""), **dict.fromkeys(_DATEN), **dict.fromkeys(_URLS, ""), "ip": "",
            "mac": "", "kaufpreis": None, "zustand": "betrieb", "notiz": "", "weitere": [], "dokumente": [],
            "ha_id": "", "garantie_id": "", "doks": [], "quelle": "hand", "archiviert": None, "angelegt": zeit,
            "geaendert": zeit}


def geraet_sauber(roh: Any) -> dict[str, Any] | None:
    if not isinstance(roh, dict):
        return None
    gid, name = txt(roh.get("id"), 20), txt(roh.get("name"))
    if not re.fullmatch(r"v[0-9a-z]{2,19}", gid) or not name:
        return None
    e = leeres_geraet()
    preis = zahl_sauber(roh.get("kaufpreis"))
    doks: list[dict[str, Any]] = []
    for d in roh.get("dokumente") or []:
        s = dokument_sauber(d)
        if s and all(x["paperless_id"] != s["paperless_id"] for x in doks):
            doks.append(s)
    for k, n in _TEXTE.items():
        e[k] = txt(roh.get(k), n)
    for k in _DATEN:
        e[k] = datum_sauber(roh.get(k))
    for k in _URLS:
        e[k] = url_sauber(roh.get(k))
    zustand, quelle = txt(roh.get("zustand"), 20), txt(roh.get("quelle"), 20)
    e.update(
        id=gid, ip=ip_sauber(roh.get("ip")), mac=mac_sauber(roh.get("mac")),
        kaufpreis=round(preis, 2) if preis is not None and preis >= 0 else None,
        zustand=zustand if zustand in ZUSTAENDE else "betrieb", notiz=mehrzeilig(roh.get("notiz"), MAX_NOTIZ),
        weitere=weitere_sauber(roh.get("weitere")), dokumente=doks[:MAX_DOKUMENTE], ha_id=txt(roh.get("ha_id"), 64),
        garantie_id=txt(roh.get("garantie_id"), 20),
        doks=[d for d in (txt(x, 40) for x in roh.get("doks") or []) if re.fullmatch(r"d[0-9a-z]{2,39}", d)][:20],
        quelle=quelle if quelle in QUELLEN else "hand", archiviert=txt(roh.get("archiviert"), 40) or None,
        angelegt=txt(roh.get("angelegt"), 40), geaendert=txt(roh.get("geaendert"), 40))
    return e


def speicher_sauber(roh: Any) -> dict[str, Any]:
    r = roh if isinstance(roh, dict) else {}
    geraete: dict[str, dict[str, Any]] = {}
    for wert in (r.get("geraete") or {}).values() if isinstance(r.get("geraete"), dict) else []:
        e = geraet_sauber(wert)
        if e and len(geraete) < MAX_EINTRAEGE:
            geraete[e["id"]] = e
    verworfen = {}
    for k, v in (r.get("verworfen") or {}).items() if isinstance(r.get("verworfen"), dict) else []:
        if txt(k, 100) and isinstance(v, dict):
            verworfen[txt(k, 100)] = {"zeit": txt(v.get("zeit"), 40), "name": txt(v.get("name"))}
    if len(verworfen) > MAX_VERWORFEN:
        verworfen = dict(sorted(verworfen.items(), key=lambda kv: kv[1]["zeit"])[-MAX_VERWORFEN:])
    return {"version": SPEICHER_VERSION, "geraete": geraete, "verworfen": verworfen,
            "einstellungen": einstellungen_sauber(r.get("einstellungen"))}


# ---------------------------------------------------------------- Ändern

def _uebernehmen(e: dict[str, Any], d: dict[str, Any]) -> str:
    """Übergebene Felder prüfen und eintragen (leer = leeren). Antwort: Fehlertext oder leer."""
    for k, n in _TEXTE.items():
        if k in d:
            e[k] = txt(d[k], n)
    for k, name in _DATEN.items():
        if k in d:
            e[k] = datum_sauber(d[k])
            if e[k] is None and not leer(d[k]):
                return f"{name}: „{txt(d[k], 40)}“ ist kein Datum."
    for k, name in _URLS.items():
        if k in d:
            e[k] = url_sauber(d[k])
            if not e[k] and not leer(d[k]):
                return f"{name}: bitte eine Adresse mit http:// oder https:// eintragen (ohne Benutzer und Passwort)."
    for k, name, pruefen in (("ip", "IP-Adresse", ip_sauber), ("mac", "MAC-Adresse", mac_sauber)):
        if k in d:
            e[k] = pruefen(d[k])
            if not e[k] and not leer(d[k]):
                return f"{name}: „{txt(d[k], 60)}“ ist keine gültige Adresse."
    if "kaufpreis" in d:
        p = zahl_sauber(d["kaufpreis"])
        if (p is None and not leer(d["kaufpreis"])) or (p is not None and p < 0):
            return "Kaufpreis: bitte einen Betrag eintragen (z. B. 129,99)."
        e["kaufpreis"] = round(p, 2) if p is not None else None
    if "zustand" in d:
        if txt(d["zustand"], 20) not in ZUSTAENDE:
            return "Unbekannter Zustand."
        e["zustand"] = txt(d["zustand"], 20)
    if "notiz" in d:
        e["notiz"] = mehrzeilig(d["notiz"], MAX_NOTIZ)
    if "weitere" in d:
        e["weitere"] = weitere_sauber(d["weitere"])
    if "ha_id" in d:
        e["ha_id"] = txt(d["ha_id"], 64)
    if "garantie_id" in d:
        e["garantie_id"] = txt(d["garantie_id"], 20)
    return "" if e["name"] else "Bitte den Namen des Geräts eintragen."


def geraet_setzen(sp: dict[str, Any], d: dict[str, Any], zeit: str, quelle: str = "hand") -> dict[str, Any]:
    gid = txt(d.get("id"), 20)
    alt = sp["geraete"].get(gid)
    if gid and alt is None:
        return {"ok": False, "fehler": "Das Gerät gibt es nicht mehr."}
    if alt is None and len(sp["geraete"]) >= MAX_EINTRAEGE:
        return {"ok": False, "fehler": "Zu viele Geräte."}
    e = dict(alt) if alt else leeres_geraet(zeit)
    if fehler := _uebernehmen(e, d):
        return {"ok": False, "fehler": fehler}
    if alt is None:
        e["id"], e["quelle"] = neue_id(sp["geraete"]), quelle
    e["geaendert"] = zeit
    sp["geraete"][e["id"]] = e
    return {"ok": True, "id": e["id"], "neu": alt is None, "text": "Gespeichert."}


def geraet_aktion(sp: dict[str, Any], gid: str, aktion: str, zeit: str) -> dict[str, Any]:
    e = sp["geraete"].get(gid)
    if e is None:
        return {"ok": False, "fehler": "Das Gerät gibt es nicht mehr."}
    if aktion == "archivieren":
        e["archiviert"] = zeit
        return {"ok": True, "id": gid, "text": f"„{e['name']}“ ist ausgemustert."}
    if aktion == "zurueckholen":
        e["archiviert"] = None
        return {"ok": True, "id": gid, "text": f"„{e['name']}“ ist wieder in der Liste."}
    if aktion == "loeschen":  # als Vorschlag kommt es nicht von selbst wieder
        for key in (f"ha:{e['ha_id']}" if e["ha_id"] else "", f"mac:{e['mac']}" if e["mac"] else ""):
            if key:
                sp["verworfen"][key] = {"zeit": zeit, "name": e["name"]}
        del sp["geraete"][gid]
        return {"ok": True, "id": gid, "text": f"„{e['name']}“ gelöscht."}
    return {"ok": False, "fehler": f"Unbekannte Aktion „{aktion}“."}


def dokument_setzen(sp: dict[str, Any], d: dict[str, Any], zeit: str) -> dict[str, Any]:
    e = sp["geraete"].get(txt(d.get("id"), 20))
    if e is None:
        return {"ok": False, "fehler": "Das Gerät gibt es nicht mehr."}
    aktion = txt(d.get("aktion"), 20) or "dazu"
    pid = ganz_sauber(d.get("paperless_id"), 1, 10**12)
    if pid is None:
        return {"ok": False, "fehler": "Die Kennung des Dokuments fehlt."}
    if aktion == "weg":
        e["dokumente"] = [x for x in e["dokumente"] if x["paperless_id"] != pid]
    elif aktion == "art":
        art = txt(d.get("art"), 20)
        ziel = next((x for x in e["dokumente"] if x["paperless_id"] == pid), None)
        if ziel is None or art not in DOK_ARTEN:
            return {"ok": False, "fehler": "Das Dokument hängt nicht an diesem Gerät."}
        ziel["art"] = art
    elif aktion == "dazu":
        if any(x["paperless_id"] == pid for x in e["dokumente"]):
            return {"ok": True, "id": e["id"], "text": "Hängt schon an diesem Gerät."}
        if len(e["dokumente"]) >= MAX_DOKUMENTE:
            return {"ok": False, "fehler": f"Höchstens {MAX_DOKUMENTE} Dokumente je Gerät."}
        e["dokumente"].append(dokument_sauber(d))
    else:
        return {"ok": False, "fehler": f"Unbekannte Aktion „{aktion}“."}
    e["geaendert"] = zeit
    return {"ok": True, "id": e["id"], "text": "Gespeichert."}


def ergaenzen(e: dict[str, Any], werte: dict[str, Any]) -> list[str]:
    """Nur leere Felder füllen – was der Nutzer eingetragen hat, bleibt."""
    neu = []
    for k, w in werte.items():
        if k in e and k not in ("id", "name", "weitere", "dokumente", "doks", "quelle") and leer(e[k]) and not leer(w):
            probe = {**e, k: w}
            if not _uebernehmen(probe, {k: w}):
                e[k] = probe[k]
                neu.append(k)
    vorhanden = {x["name"].casefold() for x in e["weitere"]}
    dazu = [x for x in weitere_sauber(werte.get("weitere")) if x["name"].casefold() not in vorhanden]
    if dazu:
        e["weitere"] = weitere_sauber([*e["weitere"], *dazu])
        neu.append("weitere")
    return neu


# ---------------------------------------------------------------- Bereich erraten

_BEREICH = (
    ("E-Auto & Wallbox", r"wallbox|wattpilot|ladestation|elektroauto|\bevse?\b"),
    ("PV-Anlage", r"wechselrichter|photovoltaik|\bpv\b|fronius|\bsymo\b|gen24|solaredge|\bbyd\b|smart ?meter|solarmodul"),
    ("Heizung & Warmwasser", r"wärmepumpe|heizung|stiebel|warmwasser|pufferspeicher|thermostat|heizkörper|wasserfilter"),
    ("Aquarium", r"aquarium|aquarien"),
    ("Pool", r"\bpool"),
    ("Netzwerk & Server", r"fritz|router|repeater|switch\b|access ?point|synology|\bnas\b|diskstation|\bavm\b|ubiquiti|unifi"),
    ("Küche", r"kühlschrank|gefrier|backofen|kochfeld|geschirrspül|spülmaschine|mikrowelle|kaffee|dunstabzug"),
    ("Haushalt", r"waschmaschine|trockner|staubsaug|saugrobot|\broborock\b|bügel"),
    ("Unterhaltung", r"fernseher|\btv\b|sonos|lautsprecher|receiver|soundbar|chromecast|playstation|xbox|bravia"),
    ("Computer & Handy", r"laptop|notebook|\bpc\b|tablet|smartphone|iphone|ipad|galaxy|pixel|drucker|printer|monitor"),
    ("Werkzeug & Garten", r"akkuschrauber|bohr|säge|rasenmäh|mähroboter|gardena|einhell|hochdruck"),
    ("Sicherheit", r"rauchmelder|kamera|camera|alarm|türklingel|doorbell"),
    ("Smart Home", r"sensor|zigbee|aqara|shelly|steckdose|smart plug|meross|\bhue\b|tuya|sonoff|tradfri|home assistant"),
)


def bereich_raten(*teile: Any) -> str:
    text = " ".join(txt(t, 300) for t in teile).lower()
    return next((b for b, muster in _BEREICH if re.search(muster, text)), "")


# ---------------------------------------------------------------- Angaben eines Dokuments (peBs Assistent)

_FELD = (
    ("seriennummer", r"serien\s*-?\s*(nummer|nr)|serial|\bs/n\b|fabrikationsnummer|\bsn\b"),
    ("artikelnummer", r"artikel\s*-?\s*(nummer|nr)|\bart\.?\s*-?\s*nr|produktnummer|materialnummer|bestellnummer des herstellers"),
    ("mac", r"\bmac\b"),
    ("ip", r"\bip\b|\bip-?adresse"),
    ("firmware", r"software|firmware"),
    ("garantie_bis", r"garantie\s*(bis|ende)|gewährleistung bis"),
    ("inbetrieb", r"inbetriebnahme|in betrieb seit|installiert am|installationsdatum"),
    ("kaufdatum", r"kaufdatum|rechnungsdatum|bestelldatum|lieferdatum"),
    ("kaufpreis", r"kaufpreis|gesamtbetrag|rechnungsbetrag|endbetrag|^preis$|^betrag"),
    ("bestellnummer", r"bestell\s*-?\s*(nummer|nr)|auftragsnummer"),
    ("haendler", r"händler|verkäufer|lieferant|gekauft bei"),
    ("hersteller", r"hersteller|marke"),
    ("modell", r"modell|^typ$|gerätetyp|typbezeichnung"),
    ("standort", r"standort|einbauort|aufstellort"),
    ("name", r"^gerät$|^produkt$|^artikel$|bezeichnung|^gegenstand$"),
)


def aus_dokument(d: dict[str, Any]) -> dict[str, Any]:
    """Felder eines Geräts aus den Eckdaten, die Claude im peBs Assistenten gelesen hat. Was in kein Feld passt, wird
    zu einer weiteren Angabe – nichts geht verloren."""
    titel, absender = txt(d.get("titel"), 200), txt(d.get("absender"), 100)
    rechnung = dok_art(f"{txt(d.get('art'), 80)} {titel}") == "rechnung"
    w: dict[str, Any] = {}
    weitere: list[dict[str, str]] = []
    for x in d.get("eckdaten") if isinstance(d.get("eckdaten"), list) else []:
        if not isinstance(x, dict):
            continue
        name, wert = txt(x.get("name"), 80), txt(x.get("wert"), 400)
        if not name or not wert:
            continue
        feld = next((f for f, muster in _FELD if re.search(muster, name, re.IGNORECASE)), "")
        gueltig = {"mac": mac_sauber, "ip": ip_sauber, "kaufpreis": zahl_sauber}.get(
            feld, datum_sauber if feld in _DATEN else txt)
        if feld and feld not in w and gueltig(wert) not in (None, ""):
            w[feld] = gueltig(wert)
        else:
            weitere.append({"name": name, "wert": wert})
    if rechnung:
        w.setdefault("haendler", absender)
        w.setdefault("kaufdatum", datum_sauber(d.get("datum")))
    else:
        w.setdefault("hersteller", absender)
    w["name"] = w.get("name") or w.get("modell") or re.split(r"\s+[–—-]\s+", titel)[0]
    if not w.get("modell") and not rechnung:
        h = w.get("hersteller") or ""
        n = w["name"]
        w["modell"] = n[len(h):].strip() if h and n.lower().startswith(f"{h.lower()} ") else ""
    w["bereich"] = bereich_raten(w["name"], w.get("hersteller"), w.get("modell"), titel, d.get("zusammenfassung"))
    w["weitere"] = weitere
    return {k: v for k, v in w.items() if not leer(v)}


def dokument_uebernehmen(sp: dict[str, Any], d: dict[str, Any], zeit: str) -> dict[str, Any]:
    """Knopf „Als Gerät übernehmen“: neues Gerät – oder, wenn Dokument oder Seriennummer schon zu einem gehören, dieses
    ergänzen (nur leere Felder)."""
    w = aus_dokument(d)
    if not w.get("name"):
        return {"ok": False, "fehler": "In dem Dokument steht kein Gerät."}
    dok = txt(d.get("dokument"), 40)
    pid = ganz_sauber(d.get("paperless_id"), 1, 10**12)
    sn = nummer(w.get("seriennummer"))
    e = next((x for x in sp["geraete"].values() if (dok and dok in x["doks"])
              or (pid and any(y["paperless_id"] == pid for y in x["dokumente"]))
              or (len(sn) >= 5 and nummer(x["seriennummer"]) == sn)), None)
    neu = e is None
    if neu:
        r = geraet_setzen(sp, w, zeit, "dokument")
        if not r["ok"]:
            return r
        e = sp["geraete"][r["id"]]
    else:
        ergaenzen(e, w)
        e["geaendert"] = zeit
    if re.fullmatch(r"d[0-9a-z]{2,39}", dok) and dok not in e["doks"]:
        e["doks"] = [*e["doks"], dok][-20:]
    if pid and all(x["paperless_id"] != pid for x in e["dokumente"]) and len(e["dokumente"]) < MAX_DOKUMENTE:
        e["dokumente"].append(dokument_sauber({"paperless_id": pid, "titel": d.get("titel"), "datum": d.get("datum"),
                                               "typ": d.get("art"), "korrespondent": d.get("absender")}))
    return {"ok": True, "id": e["id"], "neu": neu,
            "text": f"„{e['name']}“ {'angelegt' if neu else 'war schon da – fehlende Angaben ergänzt'}."}


# ---------------------------------------------------------------- Vorschläge

def vorschlaege_bilden(sp: dict[str, Any], ha: list[dict[str, Any]], netz: dict[str, dict[str, Any]]
                       ) -> list[dict[str, Any]]:
    """Geräte aus Home Assistant und der FRITZ!Box, die noch nicht in der Liste stehen. Dasselbe Gerät aus beiden
    Quellen (gleiche MAC-Adresse) gibt einen Vorschlag."""
    alle = list(sp["geraete"].values())
    ha_ids, macs = {e["ha_id"] for e in alle if e["ha_id"]}, {e["mac"] for e in alle if e["mac"]}
    nach_sn = {nummer(e["seriennummer"]): e["id"] for e in alle if len(nummer(e["seriennummer"])) >= 5}
    aus: list[dict[str, Any]] = []
    in_ha: set[str] = set()
    if sp["einstellungen"]["aus_ha"]:
        for g in ha:
            in_ha.update(g.get("macs") or [])
            key = f"ha:{g['ha_id']}"
            mac = next(iter(g.get("macs") or []), "")
            if g["ha_id"] in ha_ids or key in sp["verworfen"] or macs & set(g.get("macs") or []):
                continue
            n = next((netz[m] for m in g.get("macs") or [] if m in netz), {})
            w = {k: g.get(k) or "" for k in ("name", "hersteller", "modell", "artikelnummer", "seriennummer",
                                             "standort", "firmware", "web_url", "ha_id")}
            w.update(mac=mac, ip=n.get("ip") or "", netzname=n.get("name") or "",
                     bereich=bereich_raten(w["name"], w["hersteller"], w["modell"], g.get("integration")))
            aus.append({"key": key, "quelle": "ha", "integration": g.get("integration") or "", "werte": w,
                        "gleich": nach_sn.get(nummer(w["seriennummer"]), "") if w["seriennummer"] else ""})
    if sp["einstellungen"]["aus_fritz"]:
        for mac, n in netz.items():
            key = f"mac:{mac}"
            if mac in macs or mac in in_ha or key in sp["verworfen"]:
                continue
            name = n.get("name") or mac
            aus.append({"key": key, "quelle": "fritz", "integration": "", "wechselnd": mac_wechselnd(mac), "gleich": "",
                        "werte": {"name": name, "mac": mac, "ip": n.get("ip") or "", "netzname": n.get("name") or "",
                                  "bereich": bereich_raten(name)}})
    aus.sort(key=lambda v: (v["quelle"] != "ha", bool(v.get("wechselnd")), v["werte"]["name"].casefold()))
    return aus


def vorschlag_entscheiden(sp: dict[str, Any], vorschlaege: list[dict[str, Any]], d: dict[str, Any], zeit: str
                          ) -> dict[str, Any]:
    aktion = txt(d.get("aktion"), 20)
    keys = d.get("keys") if isinstance(d.get("keys"), list) else [d.get("key")]
    keys = [txt(k, 100) for k in keys if txt(k, 100)]
    if aktion == "wieder":
        n = sum(1 for k in (keys or list(sp["verworfen"])) if sp["verworfen"].pop(k, None) is not None)
        return {"ok": True, "text": f"{n} {'Vorschlag wird' if n == 1 else 'Vorschläge werden'} wieder gezeigt."}
    gefunden = [v for v in vorschlaege if v["key"] in keys]
    if not gefunden:
        return {"ok": False, "fehler": "Den Vorschlag gibt es nicht mehr – vielleicht schon übernommen."}
    if aktion == "verwerfen":
        for v in gefunden:
            sp["verworfen"][v["key"]] = {"zeit": zeit, "name": v["werte"]["name"]}
        return {"ok": True, "text": f"{len(gefunden)} ausgeblendet."}
    if aktion != "uebernehmen":
        return {"ok": False, "fehler": f"Unbekannte Aktion „{aktion}“."}
    zu = txt(d.get("zu"), 20)
    if zu:
        e = sp["geraete"].get(zu)
        if e is None or len(gefunden) != 1:
            return {"ok": False, "fehler": "Das Gerät gibt es nicht mehr."}
        w = gefunden[0]["werte"]
        ergaenzen(e, w)
        for k in ("ha_id", "mac"):  # die Verknüpfung selbst gilt immer, sonst käme der Vorschlag wieder
            if w.get(k):
                e[k] = w[k]
        e["geaendert"] = zeit
        return {"ok": True, "id": zu, "text": f"Mit „{e['name']}“ verknüpft."}
    ids = []
    for v in gefunden:
        r = geraet_setzen(sp, {**v["werte"], "web_url": url_sauber(v["werte"].get("web_url"))}, zeit, v["quelle"])
        if not r["ok"]:
            return r
        ids.append(r["id"])
    return {"ok": True, "id": ids[0], "ids": ids,
            "text": "Übernommen." if len(ids) == 1 else f"{len(ids)} Geräte übernommen."}


# ---------------------------------------------------------------- Kaufdaten aus der Garantieablaufliste

_FUELL = {"und", "mit", "der", "die", "das", "für", "von", "set", "neu", "schwarz", "weiß", "watt", "zoll", "inkl"}


def woerter(*teile: Any) -> set[str]:
    text = " ".join(txt(t, 300) for t in teile).lower()
    return {w for w in re.findall(r"[a-zäöüß0-9]+", text) if (len(w) > 2 or w.isdigit()) and w not in _FUELL}


def garantie_passend(e: dict[str, Any], garantien: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Einträge der Garantieablaufliste, die zu dem Gerät passen könnten – gleiche Seriennummer zuerst (``sicher``),
    sonst mindestens zwei gemeinsame Wörter und davon die Hälfte."""
    sn = nummer(e["seriennummer"])
    eigene = woerter(e["name"], e["hersteller"], e["modell"])
    aus = []
    for g in garantien:
        if len(sn) >= 5 and nummer(g.get("seriennummer")) == sn:
            aus.append((2.0, g, True))
            continue
        gw = woerter(g.get("artikel"))
        beide = eigene & gw
        if len(beide) >= 2 and len(beide) / min(len(eigene), len(gw)) >= 0.5:
            aus.append((len(beide) / min(len(eigene), len(gw)), g, False))
    aus.sort(key=lambda x: -x[0])
    return [{"id": g["id"], "artikel": txt(g.get("artikel")), "kaufdatum": g.get("kaufdatum"),
             "kaufpreis": g.get("kaufpreis"), "haendler": txt(g.get("haendler"), 100), "sicher": s}
            for _, g, s in aus[:4]]


def auswerten(sp: dict[str, Any], ha: list[dict[str, Any]], netz: dict[str, dict[str, Any]],
              garantien: list[dict[str, Any]], heute: date) -> dict[str, Any]:
    nach_ha = {g["ha_id"]: g for g in ha}
    nach_garantie = {g["id"]: g for g in garantien if g.get("id")}
    liste = []
    for e in sp["geraete"].values():
        x = {**e, "zustand_text": "ausgemustert" if e["archiviert"] else ZUSTAENDE[e["zustand"]],
             "quelle_text": QUELLEN[e["quelle"]], "garantie": None, "garantie_moeglich": []}
        g = nach_garantie.get(e["garantie_id"])
        if g is None and garantien:
            moeglich = garantie_passend(e, garantien)
            sicher = [m for m in moeglich if m["sicher"]]
            if len(sicher) == 1:
                g = nach_garantie[sicher[0]["id"]]
            elif not e["archiviert"]:
                x["garantie_moeglich"] = moeglich
        if g:
            x["garantie"] = {"id": g["id"], "artikel": txt(g.get("artikel")), "hand": bool(e["garantie_id"])}
        # Eigene Angaben gehen vor, sonst gilt die Garantieablaufliste
        kauf = {}
        for k, gk in (("kaufpreis", "kaufpreis"), ("kaufdatum", "kaufdatum"), ("haendler", "haendler"),
                      ("garantie_bis", "ende"), ("bestellnummer", "bestellnummer")):
            eigen = e[k]
            kauf[k] = eigen if not leer(eigen) else ((g or {}).get(gk) or None)
            if g and leer(eigen) and kauf[k] is not None:
                kauf.setdefault("von_garantie", []).append(k)
        # Preis je Stück, wenn der Kauf mehrere umfasst
        menge = ganz_sauber((g or {}).get("menge"), 1, 999) or 1
        if menge > 1 and kauf["kaufpreis"] is not None and "kaufpreis" in kauf.get("von_garantie", []):
            kauf["kaufpreis"] = round(float(kauf["kaufpreis"]) / menge, 2)
        kauf["garantie_laeuft"] = bool(kauf["garantie_bis"] and kauf["garantie_bis"] >= heute.isoformat())
        x["kauf"] = kauf
        h = nach_ha.get(e["ha_id"])
        n = netz.get(e["mac"]) or next((netz[m] for m in (h or {}).get("macs") or [] if m in netz), None)
        x["live"] = {"ha": bool(h), "firmware": (h or {}).get("firmware") or "", "ip": (n or {}).get("ip") or "",
                     "netzname": (n or {}).get("name") or "", "online": (n or {}).get("online")}
        rechnung = any(d["art"] == "rechnung" for d in e["dokumente"])
        handbuch = bool(e["handbuch_url"]) or any(d["art"] == "handbuch" for d in e["dokumente"])
        x["fehlt"] = [t for t, da in (("Seriennummer", e["seriennummer"]), ("Kaufdatum", kauf["kaufdatum"]),
                                      ("Rechnung", rechnung or (g or {}).get("belege")), ("Handbuch", handbuch)) if not da]
        liste.append(x)
    liste.sort(key=lambda x: (bool(x["archiviert"]), (x["bereich"] or "zzz").casefold(), x["name"].casefold()))
    aktiv = [x for x in liste if not x["archiviert"]]
    benutzt = {x["bereich"] for x in liste if x["bereich"]}
    vorschlaege = vorschlaege_bilden(sp, ha, netz)
    return {
        "geraete": liste, "vorschlaege": vorschlaege,
        "bereiche": [*BEREICHE, *sorted(benutzt - set(BEREICHE), key=str.casefold)],
        "standorte": sorted({x["standort"] for x in liste if x["standort"]} | {g["standort"] for g in ha if g.get(
            "standort")}, key=str.casefold),
        "zaehler": {
            "geraete": len(aktiv), "archiv": len(liste) - len(aktiv), "vorschlaege": len(vorschlaege),
            "garantie": sum(1 for x in aktiv if x["kauf"]["garantie_laeuft"]),
            "unvollstaendig": sum(1 for x in aktiv if x["fehlt"]),
            "defekt": sum(1 for x in aktiv if x["zustand"] in ("defekt", "reparatur")),
            "wert": round(sum(float(x["kauf"]["kaufpreis"] or 0) for x in aktiv), 2)},
    }


def ohne_garantie(erg: dict[str, Any]) -> dict[str, Any]:
    """Für Benutzer, die die Garantieablaufliste nicht sehen dürfen: ohne alles, was von dort kommt."""
    aus = {**erg, "geraete": [], "zaehler": dict(erg.get("zaehler") or {})}
    for x in erg.get("geraete") or []:
        von = x["kauf"].get("von_garantie") or []
        kauf = {k: (None if k in von else v) for k, v in x["kauf"].items() if k != "von_garantie"}
        if "garantie_bis" in von:
            kauf["garantie_laeuft"] = False
        aus["geraete"].append({**x, "garantie": None, "garantie_moeglich": [], "kauf": kauf})
    aktiv = [x for x in aus["geraete"] if not x["archiviert"]]
    aus["zaehler"]["wert"] = round(sum(float(x["kauf"]["kaufpreis"] or 0) for x in aktiv), 2)
    aus["zaehler"]["garantie"] = sum(1 for x in aktiv if x["kauf"]["garantie_laeuft"])
    return aus


# ---------------------------------------------------------------- peBs-Verbund und Diagnose

def verbund_suchen(liste: list[dict[str, Any]], bezuege: Any, karte: str) -> list[dict[str, Any]]:
    wunsch: dict[str, str] = {}
    for t in bezuege if isinstance(bezuege, list) else []:
        art, _, wert = str(t or "").partition(":")
        art = art.strip().lower()
        k = nummer(wert) if art == "bestellnr" else wert.strip().lower()
        if art in ("paperless", "dokument", "bestellnr") and len(k) >= (5 if art == "bestellnr" else 1):
            wunsch[f"{art}:{k}"] = str(t)
    aus = []
    for x in liste if wunsch else []:
        eigene = [f"paperless:{d['paperless_id']}" for d in x["dokumente"]] + [f"dokument:{d}" for d in x["doks"]]
        if x["bestellnummer"]:
            eigene.append(f"bestellnr:{nummer(x['bestellnummer'])}")
        treffer = next((wunsch[k] for k in eigene if k in wunsch), None)
        if treffer:
            teile = [x["bereich"], x["standort"], f"SN {x['seriennummer']}" if x["seriennummer"] else ""]
            aus.append({"art": "geraet", "id": x["id"], "titel": f"Gerät: {txt(x['name'], 120)}",
                        "text": " · ".join(t for t in teile if t), "datum": x["kaufdatum"], "bezug": treffer,
                        "stark": True, "link": {"karte": karte, "parameter": {PARAM: x["id"]}}})
        if len(aus) >= 25:
            break
    return aus


def diagnose(sp: dict[str, Any], erg: dict[str, Any]) -> dict[str, Any]:
    """Nur Anzahlen."""
    v = erg.get("vorschlaege") or []
    return {"zaehler": erg.get("zaehler") or {}, "verworfen": len(sp["verworfen"]),
            "vorschlaege": {q: sum(1 for x in v if x["quelle"] == q) for q in ("ha", "fritz")},
            "mit_kauf": sum(1 for x in erg.get("geraete") or [] if x["garantie"])}
