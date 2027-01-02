"""Reine Logik ohne Home Assistant (testbar mit ``python -m pytest tests``).

Geräte prüfen und speichern, Vorschläge aus Home Assistant und der FRITZ!Box, Angaben eines Dokuments aus dem peBs
Assistenten zuordnen, Kaufdaten aus der peBs Garantieablaufliste dazunehmen.
"""

from __future__ import annotations

import calendar
import copy
import ipaddress
import math
import re
import secrets
from datetime import date, datetime, timedelta
from typing import Any
from urllib.parse import urlsplit

from .const import (
    BALD_TAGE,
    BEREICHE,
    DOK_ARTEN,
    GARANTIE_ARTEN,
    GARANTIE_DOKUMENTE,
    KATEGORIEN,
    MAX_AUFTEILEN,
    MAX_DOKUMENTE,
    MAX_EINTRAEGE,
    MAX_GRUPPEN,
    MAX_MENGE,
    MAX_MONATE,
    MAX_MUSTER,
    MAX_NOTIZ,
    MAX_TEXT,
    MAX_VERWORFEN,
    MAX_WEITERE,
    PARAM,
    QUELLEN,
    SPEICHER_VERSION,
    TITEL_FELDER,
    TITEL_STANDARD,
    ZUSTAENDE,
)

NB = "\u00a0"
_LEER = (None, "")


# ---------------------------------------------------------------- Hilfen

_AZ = str.maketrans({"ä": "a", "ö": "o", "ü": "u"})


def az(wert: Any) -> str:
    """Schlüssel zum Sortieren von A bis Z: Groß/klein egal, Umlaute bei ihrem Grundbuchstaben (Ä bei A, nicht hinter Z)."""
    return str(wert or "").casefold().translate(_AZ)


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


def ip_aus_url(url: Any) -> str:
    """Steht in der Adresse der Bedienoberfläche eine IP-Adresse, ist das die des Geräts."""
    try:
        return str(ipaddress.ip_address(urlsplit(txt(url, 600)).hostname or ""))
    except ValueError:
        return ""


def mac_sauber(wert: Any) -> str:
    """AA:BB:CC:DD:EE:FF – aus jeder üblichen Schreibweise; leer, wenn es keine MAC-Adresse ist."""
    s = re.sub(r"[\s:.\-]", "", txt(wert, 40)).upper()
    if not re.fullmatch(r"[0-9A-F]{12}", s) or s in ("0" * 12, "F" * 12):
        return ""
    return ":".join(s[i:i + 2] for i in range(0, 12, 2))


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


# ---------------------------------------------------------------- Fristen

def monate_plus(tag: date, monate: int) -> date:
    """Tag plus Monate: derselbe Tag im Zielmonat, sonst dessen letzter Tag (31.01. + 1 Monat = 28./29.02.) – so endet
    eine Frist nach Monaten oder Jahren (§ 188 BGB: Kauf am 15.03.2026, zwei Jahre → bis einschließlich 15.03.2028)."""
    m = tag.month - 1 + int(monate)
    j = tag.year + m // 12
    mo = m % 12 + 1
    return date(j, mo, min(tag.day, calendar.monthrange(j, mo)[1]))


def monate_zwischen(a: date, b: date) -> int:
    """Volle Monate von a bis b – ein Tag Spielraum („bis zum Vortag“ zählt als voller Monat)."""
    if b < a:
        return -monate_zwischen(b, a)
    n = (b.year - a.year) * 12 + (b.month - a.month)
    grenze = b + timedelta(days=1)
    while n > 0 and monate_plus(a, n) > grenze:
        n -= 1
    while monate_plus(a, n + 1) <= grenze:
        n += 1
    return n


def dauer_text(monate: int | None) -> str:
    """24 → „2 Jahre“, 30 → „2 Jahre 6 Monate“, 6 → „6 Monate“."""
    if monate is None or monate <= 0:
        return ""
    j, m = divmod(int(monate), 12)
    teile = []
    if j:
        teile.append(f"{j}{NB}Jahr" if j == 1 else f"{j}{NB}Jahre")
    if m:
        teile.append(f"{m}{NB}Monat" if m == 1 else f"{m}{NB}Monate")
    return " ".join(teile)


def _vor(n: int, einheit: str) -> str:
    """Dativ für „vor …“: vor 1 Tag, vor 3 Tagen, vor 2 Monaten, vor 1 Jahr."""
    mehr = {"Tag": "Tagen", "Monat": "Monaten", "Jahr": "Jahren"}[einheit]
    return f"{n}{NB}{einheit if n == 1 else mehr}"


def rest_text(heute: date, ende: date | None) -> str:
    """„noch 1 Jahr 3 Monate“, „noch 12 Tage“, „endet heute“, „vor 3 Monaten abgelaufen“."""
    if ende is None:
        return ""
    tage = (ende - heute).days
    if tage < 0:
        vorbei = -tage
        if vorbei == 1:
            return "gestern abgelaufen"
        if vorbei < 31:
            return f"vor {_vor(vorbei, 'Tag')} abgelaufen"
        mon = monate_zwischen(ende, heute)
        if mon < 12:
            return f"vor {_vor(max(1, mon), 'Monat')} abgelaufen"
        return f"vor {_vor(mon // 12, 'Jahr')} abgelaufen"
    if tage == 0:
        return "endet heute"
    if tage == 1:
        return "endet morgen"
    mon = monate_zwischen(heute, ende)
    if tage < 31 or mon < 1:
        return f"noch {tage}{NB}Tage"
    return f"noch {dauer_text(mon)}"


# ---------------------------------------------------------------- Speicher

# Stück je Packung aus dem Titel. Zahlen in Maßen („180×200“, „2-in-1“, „39-teilig“) zählen nicht.
_VOR = r"(?<![\w.,×/+-])"
_PACKUNG = tuple(re.compile(m, re.IGNORECASE) for m in (
    _VOR + r"(\d{1,3})(?:\s?er|\s?x)?[\s-]?(?:pack(?:ung)?|pck|pk)\b\.?",  # 3er-Pack, 3-Pack, 3 Pack
    _VOR + r"(\d{1,3})(?:\s?er[\s-]?|-)sets?\b",  # 3er Set, 3er-Set
    r"\bpack of (\d{1,3})\b",
    _VOR + r"(\d{1,3})\s?(?:stück|stk|pcs|pieces)\b\.?",  # 3 Stück, 3 pcs
    r"^(\d{1,3})\s?[x×]\s+(?=[^\W\d])",  # „3x Sensor“ – nur ganz vorn …
    _VOR + r"(\d{1,3})\s?[x×](?=\s*(?:\)|$))",  # … oder am Ende bzw. in Klammern
))


def packung_lesen(name: Any) -> int:
    """„Sensor, 3er-Pack“ → 3; ohne Angabe 1."""
    t = txt(name)
    return next((int(m[1]) for muster in _PACKUNG for m in muster.finditer(t) if int(m[1]) > 1), 1)


def ohne_packung(name: str, packung: int) -> str:
    """Name zum Anzeigen ohne die Packungsangabe. Gespeichert bleibt immer der Originaltitel."""
    if packung < 2:
        return name
    t = name
    for muster in _PACKUNG:
        t = muster.sub(lambda m: " " if int(m[1]) == packung else m[0], t)
    if t == name:
        return name
    t = re.sub(r"\(\s*[,;]?\s*\)|\[\s*\]", " ", t)
    t = re.sub(r"\s+([,;)])", r"\1", re.sub(r"\s+", " ", t))
    t = re.sub(r"([,;])(?:\s*[,;])+", r"\1", t)
    return t.strip(" ,;-–—|·/") or name


# Aufbau der Überschrift (ab 2.19.0): freier Text mit Variablen wie „{Gerätekategorie}“ – dieselbe Regel steht in der
# Karte (``pebsTitel``), beide müssen gleich bleiben.
_TITEL_VAR = re.compile(r"\{([^{}]*)\}")
_TITEL_KEY = {**{n.casefold(): k for k, n in TITEL_FELDER.items()}, **{k: k for k in TITEL_FELDER}}
_TRENNER = frozenset("-–—|·/,;:+&")


def _titel_key(name: str) -> str | None:
    return _TITEL_KEY.get(" ".join(name.split()).casefold())


def _nur_trenner(wort: str) -> bool:
    return all(c in _TRENNER for c in wort)


def titel_aufraeumen(text: str) -> str:
    """Leere Variablen hinterlassen nichts: keine doppelten Leerzeichen, leeren Klammern oder verwaisten Trennzeichen."""
    aus: list[str] = []
    for wort in re.sub(r"\(\s*\)|\[\s*\]", " ", text).split():
        if _nur_trenner(wort):
            if not aus or _nur_trenner(aus[-1]):
                continue
            aus[-1] = aus[-1].rstrip(",;") or aus[-1]  # „Flur, - S3“ → „Flur - S3“
        aus.append(wort)
    while aus and _nur_trenner(aus[-1]):
        aus.pop()
    return txt(" ".join(aus).strip(" ,;:"))


def titel_muster_pruefen(wert: Any) -> tuple[str, str]:
    """Aufbau prüfen. Antwort: (Aufbau, Fehlertext). Leer heißt Standard."""
    muster = txt(wert, MAX_MUSTER)
    if not muster:
        return TITEL_STANDARD, ""
    namen = _TITEL_VAR.findall(muster)
    fremd = [n for n in namen if _titel_key(n) is None]
    if fremd:
        return "", f"Aufbau der Überschrift: „{{{fremd[0]}}}“ gibt es nicht. Möglich: {', '.join(TITEL_FELDER.values())}."
    if re.search(r"[{}]", _TITEL_VAR.sub("", muster)):
        return "", "Aufbau der Überschrift: eine geschweifte Klammer ist nicht geschlossen."
    if not namen:
        return "", "Aufbau der Überschrift: bitte mindestens eine Variable einsetzen, sonst hießen alle Geräte gleich."
    return muster, ""


def titel_auto(e: dict[str, Any], muster: str = TITEL_STANDARD) -> str:
    """Überschrift nach dem Aufbau des Nutzers (die Karte setzt die Anzahl davor). Beginnt das Modell schon mit dem
    Hersteller und stehen beide im Aufbau, steht der Hersteller nicht doppelt."""
    h, m = e["hersteller"], e["modell"]
    doppelt = bool(h) and m.casefold().startswith(h.casefold()) and any(
        _titel_key(n) == "modell" for n in _TITEL_VAR.findall(muster))

    def wert(treffer: re.Match[str]) -> str:
        k = _titel_key(treffer[1])
        return "" if k is None or (k == "hersteller" and doppelt) else str(e.get(k) or "")

    return titel_aufraeumen(_TITEL_VAR.sub(wert, muster))


def muster_von(sp: dict[str, Any]) -> str:
    return sp["einstellungen"]["titel_muster"]


def _name_nachziehen(e: dict[str, Any], vorher: str, muster: str = TITEL_STANDARD) -> None:
    """Besteht der gespeicherte Name selbst nur aus der Vorgabe, geht er mit. Ein eigener Name oder Originaltitel bleibt."""
    if e["titel_auto"] and vorher and e["name"] == vorher:
        e["name"] = titel_auto(e, muster) or e["name"]


_TEXTE = {"name": MAX_TEXT, "hersteller": 80, "modell": 120, "artikelnummer": 80, "seriennummer": 80, "bereich": 60, "kategorie": 60,
          "standort": 80, "haendler": 100, "bestellnummer": 80, "netzname": 80, "firmware": 60, "person": 60,
          "eigene_nr": 30, "zweck": 80,  # ab 2.19.0: eigene Nummerierung (z. B. „S12“, steht mit Edding auf dem Gerät) und Einsatzzweck
          "name_import": MAX_TEXT,  # ab 2.19.0: Name, mit dem das Gerät hereinkam – ändert sich danach nicht mehr von selbst
          "ip": 80, "mac": 40}  # IP- und MAC-Adresse sind freie Felder: keine Prüfung, keine Abfragen (Wunsch des Nutzers)
_DATEN = {"kaufdatum": "Kaufdatum", "inbetrieb": "In Betrieb seit", "garantie_start": "Garantiestart",
          "garantie_bis": "Garantie bis"}
_URLS = {"handbuch_url": "Link zum Handbuch", "web_url": "Bedienoberfläche"}


def einstellungen_sauber(roh: Any) -> dict[str, Any]:
    r = roh if isinstance(roh, dict) else {}
    muster, fehler = titel_muster_pruefen(r.get("titel_muster"))
    return {"nur_admins": bool(r.get("nur_admins", False)), "aus_ha": bool(r.get("aus_ha", True)),
            "titel_muster": TITEL_STANDARD if fehler else muster}


def einstellungen_setzen(sp: dict[str, Any], d: dict[str, Any]) -> dict[str, Any]:
    """Einstellungen speichern. Ein neuer Aufbau der Überschrift gilt sofort für alle Geräte mit „Überschrift automatisch“;
    war ihr gespeicherter Name nur die alte Vorgabe, geht er mit."""
    alt = muster_von(sp)
    neu = {**sp["einstellungen"], **{k: d[k] for k in ("nur_admins", "aus_ha") if k in d}}
    if "titel_muster" in d:
        muster, fehler = titel_muster_pruefen(d["titel_muster"])
        if fehler:
            return {"ok": False, "fehler": fehler}
        neu["titel_muster"] = muster
    sp["einstellungen"] = einstellungen_sauber(neu)
    if muster_von(sp) == alt:
        return {"ok": True, "text": "Gespeichert."}
    auto = [e for e in sp["geraete"].values() if e["titel_auto"]]
    for e in auto:
        _name_nachziehen(e, titel_auto(e, alt), muster_von(sp))
    n = len(auto)
    return {"ok": True, "anzahl": n, "text": "Aufbau gespeichert. " + (
        "Noch hat kein Gerät den Haken „Überschrift automatisch aktualisieren“." if not n else
        f"{n} {'Gerät heißt' if n == 1 else 'Geräte heißen'} jetzt danach.")}


def import_nachtragen(sp: dict[str, Any], ha: list[dict[str, Any]]) -> bool:
    """Einmalig nach dem Update auf 2.19.0: „Name beim Import“ für die vorhandenen Geräte. Bei Geräten aus Home Assistant
    der Name von dort, sonst der gespeicherte Name (der Originaltitel, wenn er nicht von Hand geändert wurde).
    Von Hand angelegte Geräte haben keinen."""
    if sp["import_nachgetragen"]:
        return False
    nach_ha = {g["ha_id"]: g.get("name") or "" for g in ha}
    for e in sp["geraete"].values():
        if not e["name_import"] and e["quelle"] != "hand":
            e["name_import"] = txt((e["quelle"] == "ha" and nach_ha.get(e["ha_id"])) or e["name"])
    sp["import_nachgetragen"] = True
    return True


def dokument_sauber(roh: Any) -> dict[str, Any] | None:
    if not isinstance(roh, dict):
        return None
    pid = ganz_sauber(roh.get("paperless_id"), 1, 10**12)
    if pid is None:
        return None
    von = txt(roh.get("von"), 20)
    titel, typ, art = txt(roh.get("titel"), 200), txt(roh.get("typ"), 80), txt(roh.get("art"), 20)
    return {"paperless_id": pid, "titel": titel, "datum": datum_sauber(roh.get("datum")) or "", "typ": typ,
            "korrespondent": txt(roh.get("korrespondent"), 100),
            "art": art if art in DOK_ARTEN else dok_art(f"{typ} {titel}"), "von": von, "zeit": txt(roh.get("zeit"), 40)}


def dok_art(text: str) -> str:
    t = text.lower()
    if re.search(r"handbuch|anleitung|manual|datenblatt", t):
        return "handbuch"
    if re.search(r"rechnung|invoice|kassen|quittung|kaufbeleg", t):
        return "rechnung"
    if "garantie" in t:
        return "garantie"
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


def fall_sauber(roh: Any) -> dict[str, str] | None:
    """Garantiefall: was wann gemeldet wurde."""
    r = roh if isinstance(roh, dict) else {}
    notiz, tag = mehrzeilig(r.get("notiz"), 600), datum_sauber(r.get("datum")) or ""
    return {"datum": tag, "notiz": notiz} if notiz or tag else None


def _kauf_quelle(roh: Any) -> dict[str, str]:
    r = roh if isinstance(roh, dict) else {}
    return {"art": txt(r.get("art"), 20) or "hand", "key": txt(r.get("key"), 100), "gruppe": txt(r.get("gruppe"), 80),
            "dok": txt(r.get("dok"), 40)}


def leeres_geraet(zeit: str = "") -> dict[str, Any]:
    return {"id": "", **dict.fromkeys(_TEXTE, ""), **dict.fromkeys(_DATEN), **dict.fromkeys(_URLS, ""),
            "kaufpreis": None, "menge": 1, "packung": 1, "titel_auto": False, "garantie_monate": None, "garantie_art": "garantie", "fall": None,
            "kauf_quelle": _kauf_quelle(None), "beleg_nicht": [], "beleg_gesucht": None, "zustand": "betrieb", "notiz": "", "weitere": [], "dokumente": [],
            "ha_id": "", "garantie_id": "", "gruppe": "", "doks": [],
            "teil": 0, "teil_von": 0, "teil_packung": 0, "teil_aus": "", "quelle": "hand", "archiviert": None, "angelegt": zeit,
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
    g_art = txt(roh.get("garantie_art"), 20)
    t_aus = txt(roh.get("teil_aus"), 20)
    e.update(
        id=gid, menge=ganz_sauber(roh.get("menge"), 1, MAX_MENGE) or 1,
        packung=ganz_sauber(roh.get("packung"), 1, MAX_MENGE) or 1, titel_auto=roh.get("titel_auto") is True,
        garantie_monate=ganz_sauber(roh.get("garantie_monate"), 1, MAX_MONATE),
        garantie_art=g_art if g_art in GARANTIE_ARTEN else "garantie", fall=fall_sauber(roh.get("fall")),
        kauf_quelle=_kauf_quelle(roh.get("kauf_quelle")), beleg_gesucht=txt(roh.get("beleg_gesucht"), 40) or None,
        beleg_nicht=[n for n in (ganz_sauber(x, 1, 10**12) for x in roh.get("beleg_nicht") or []) if n][:50],
        kaufpreis=round(preis, 2) if preis is not None and preis >= 0 else None,
        zustand=zustand if zustand in ZUSTAENDE else "betrieb", notiz=mehrzeilig(roh.get("notiz"), MAX_NOTIZ),
        weitere=weitere_sauber(roh.get("weitere")), dokumente=doks[:MAX_DOKUMENTE], ha_id=txt(roh.get("ha_id"), 64),
        garantie_id=txt(roh.get("garantie_id"), 20), gruppe=txt(roh.get("gruppe"), 20),
        teil=ganz_sauber(roh.get("teil"), 1, MAX_MENGE * MAX_MENGE) or 0,
        teil_von=ganz_sauber(roh.get("teil_von"), 2, MAX_MENGE * MAX_MENGE) or 0,
        teil_packung=ganz_sauber(roh.get("teil_packung"), 1, MAX_MENGE) or 0,
        teil_aus=t_aus if re.fullmatch(r"v[0-9a-z]{2,19}", t_aus) else "",
        doks=[d for d in (txt(x, 40) for x in roh.get("doks") or []) if re.fullmatch(r"d[0-9a-z]{2,39}", d)][:20],
        quelle=quelle if quelle in QUELLEN else "hand", archiviert=txt(roh.get("archiviert"), 40) or None,
        angelegt=txt(roh.get("angelegt"), 40), geaendert=txt(roh.get("geaendert"), 40))
    if not (e["teil"] and e["teil_von"] and e["teil_aus"]):
        e.update(teil=0, teil_von=0, teil_packung=0, teil_aus="")
    return e


def _erkannt_sauber(roh: Any) -> dict[str, Any]:
    from .erkannt import sauber  # noqa: PLC0415 – erkannt.py baut auf dieser Datei auf

    return sauber(roh)


def speicher_sauber(roh: Any) -> dict[str, Any]:
    r = roh if isinstance(roh, dict) else {}
    geraete: dict[str, dict[str, Any]] = {}
    for wert in (r.get("geraete") or {}).values() if isinstance(r.get("geraete"), dict) else []:
        e = geraet_sauber(wert)
        if e and len(geraete) < MAX_EINTRAEGE:
            geraete[e["id"]] = e
            if not r.get("packung_erkannt"):  # einmalig nach dem Update auf 2.6.0
                e["packung"] = packung_lesen(e["name"])
    verworfen = {}
    for k, v in (r.get("verworfen") or {}).items() if isinstance(r.get("verworfen"), dict) else []:
        if txt(k, 100) and isinstance(v, dict):
            verworfen[txt(k, 100)] = {"zeit": txt(v.get("zeit"), 40), "name": txt(v.get("name"))}
    if len(verworfen) > MAX_VERWORFEN:
        verworfen = dict(sorted(verworfen.items(), key=lambda kv: kv[1]["zeit"])[-MAX_VERWORFEN:])
    gruppen = {}
    for g in (r.get("gruppen") or {}).values() if isinstance(r.get("gruppen"), dict) else []:
        gid, name = (txt(g.get("id"), 20), txt(g.get("name"))) if isinstance(g, dict) else ("", "")
        if re.fullmatch(r"u[0-9a-z]{2,19}", gid) and name and any(e["gruppe"] == gid for e in geraete.values()):
            gruppen[gid] = {"id": gid, "name": name, "angelegt": txt(g.get("angelegt"), 40),
                            "geaendert": txt(g.get("geaendert"), 40)}
    for e in geraete.values():
        if e["gruppe"] not in gruppen:
            e["gruppe"] = ""
    nicht = [k for k in (nummer(x) for x in r.get("gruppen_nicht") or []) if k]
    return {"version": SPEICHER_VERSION, "geraete": geraete, "verworfen": verworfen, "gruppen": gruppen,
            "gruppen_nicht": list(dict.fromkeys(nicht))[-MAX_EINTRAEGE:],
            "garantie_uebernommen": txt(r.get("garantie_uebernommen"), 40), "packung_erkannt": True,
            "import_nachgetragen": r.get("import_nachgetragen") is True,
            "erkannt": _erkannt_sauber(r.get("erkannt")),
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
    if "titel_auto" in d:
        e["titel_auto"] = d["titel_auto"] is True or txt(d["titel_auto"], 10).lower() in ("true", "ja", "on", "1")
    if "menge" in d:
        m = 1 if leer(d["menge"]) else ganz_sauber(d["menge"], 1, MAX_MENGE)
        if m is None:
            return f"Menge: bitte eine ganze Zahl von 1 bis {MAX_MENGE}."
        e["menge"] = m
    if "packung" in d:
        m = 1 if leer(d["packung"]) else ganz_sauber(d["packung"], 1, MAX_MENGE)
        if m is None:
            return f"Stück je Packung: bitte eine ganze Zahl von 1 bis {MAX_MENGE}."
        e["packung"] = m
    if "garantie_monate" in d:
        m = None if leer(d["garantie_monate"]) else ganz_sauber(d["garantie_monate"], 1, MAX_MONATE)
        if m is None and not leer(d["garantie_monate"]):
            return f"Garantiedauer: bitte ganze Monate (1 bis {MAX_MONATE})."
        e["garantie_monate"] = m
    if "garantie_art" in d and not leer(d["garantie_art"]):
        if txt(d["garantie_art"], 20) not in GARANTIE_ARTEN:
            return "Unbekannte Art der Garantie."
        e["garantie_art"] = txt(d["garantie_art"], 20)
    if "fall_datum" in d or "fall_notiz" in d:
        if not leer(d.get("fall_datum")) and datum_sauber(d["fall_datum"]) is None:
            return "Garantiefall: bitte ein Datum eintragen."
        alt = e.get("fall") or {}
        e["fall"] = fall_sauber({"datum": d.get("fall_datum", alt.get("datum")),
                                 "notiz": d.get("fall_notiz", alt.get("notiz"))})
    if "kaufpreis" in d:
        p = zahl_sauber(d["kaufpreis"])
        if (p is None and not leer(d["kaufpreis"])) or (p is not None and p < 0):
            return "Kaufpreis: bitte einen Betrag eintragen (z. B. 129,99)."
        e["kaufpreis"] = round(p, 2) if p is not None else None
    elif not leer(d.get("einzelpreis")):  # gespeichert wird immer der Gesamtpreis
        p = zahl_sauber(d["einzelpreis"])
        if p is None or p < 0:
            return "Einzelpreis: bitte einen Betrag eintragen (z. B. 129,99)."
        e["kaufpreis"] = round(p * e["menge"], 2)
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
    if not e["name"]:
        return "Bitte den Namen des Geräts eintragen."
    if e["garantie_start"] and e["kaufdatum"] and e["garantie_start"] < e["kaufdatum"]:
        return "Der Garantiestart liegt vor dem Kaufdatum."
    beginn = e["garantie_start"] or e["kaufdatum"]
    if e["garantie_bis"] and beginn and e["garantie_bis"] < beginn:
        return "Das Garantieende liegt vor dem Beginn der Garantie."
    return ""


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
    if alt:
        _name_nachziehen(e, titel_auto(alt, muster_von(sp)), muster_von(sp))
    elif quelle != "hand" and not e["name_import"]:  # Vorschlag, Dokument: so hieß es beim Hereinkommen
        e["name_import"] = e["name"]
    if alt is None and leer(d.get("packung")):  # von Hand Eingetragenes geht vor
        e["packung"] = packung_lesen(e["name"])
    if alt is None:
        e["id"], e["quelle"] = neue_id(sp["geraete"]), quelle
    e["geaendert"] = zeit
    sp["geraete"][e["id"]] = e
    if "gruppe" in d:
        _in_gruppe(sp, e, txt(d["gruppe"]), zeit)
    elif alt is None:
        _gleiche_bestellung(sp, e)
    return {"ok": True, "id": e["id"], "neu": alt is None, "text": "Gespeichert."}


# Felder, die sich für mehrere Geräte auf einmal setzen lassen (ab 2.18.0 fast alle des Formulars). Nicht dabei, weil
# sie zu einem einzelnen Stück gehören: Name, Seriennummer, Preis, Anzahl, IP- und MAC-Adresse, Garantiefall, Notiz.
MEHRERE_FELDER = ("bereich", "kategorie", "standort", "person", "hersteller", "modell", "artikelnummer", "inbetrieb",
                  "haendler", "bestellnummer", "kaufdatum", "garantie_monate", "garantie_art", "garantie_start",
                  "handbuch_url", "firmware", "zweck", "titel_auto")


def mehrere_setzen(sp: dict[str, Any], d: dict[str, Any], zeit: str) -> dict[str, Any]:
    """Bereich, Gerätekategorie, Standort, Person und Zustand für mehrere Geräte auf einmal. Nur übergebene Felder ändern
    sich; Zustand „ausgemustert“ nimmt die Geräte aus der Liste, jeder andere holt sie zurück. ``gruppe`` (Kennung oder
    Name) nimmt alle in diese Gruppe – ein neuer Name legt sie an. ``aktion``: ``heraus`` nimmt sie aus ihren Gruppen,
    ``loeschen`` löscht sie. Bei einem Fehler ändert sich nichts."""
    ids = list(dict.fromkeys(txt(i, 20) for i in d["ids"])) if isinstance(d.get("ids"), list) else []
    if not ids:
        return {"ok": False, "fehler": "Kein Gerät ausgewählt."}
    if any(i not in sp["geraete"] for i in ids):
        return {"ok": False, "fehler": "Ein ausgewähltes Gerät gibt es nicht mehr – nichts geändert."}
    geraete = "Gerät" if len(ids) == 1 else "Geräte"
    aktion = txt(d.get("aktion"), 20)
    if aktion == "loeschen":
        for i in ids:
            geraet_aktion(sp, i, "loeschen", zeit)
        return {"ok": True, "anzahl": len(ids), "text": f"{len(ids)} {geraete} gelöscht."}
    if aktion == "heraus":
        drin = [i for i in ids if sp["geraete"][i]["gruppe"]]
        if not drin:
            return {"ok": False, "fehler": "Keins der ausgewählten Geräte steht in einer Gruppe."}
        r = gruppe_dienst(sp, {"aktion": "heraus", "ids": drin}, zeit)
        return {"ok": True, "anzahl": len(drin), "text": f"{len(drin)} aus der Gruppe genommen."
                + r["text"].removeprefix("Herausgenommen.")}
    if aktion:
        return {"ok": False, "fehler": f"Unbekannte Aktion „{aktion}“."}
    werte = {k: d[k] for k in MEHRERE_FELDER if k in d}
    zustand, gruppe = txt(d.get("zustand"), 20), txt(d.get("gruppe"))
    if not werte and not zustand and not gruppe:
        return {"ok": False, "fehler": "Bitte mindestens ein Feld ausfüllen oder eine Gruppe wählen."}
    if zustand and zustand != "ausgemustert" and zustand not in ZUSTAENDE:
        return {"ok": False, "fehler": f"Unbekannter Zustand „{zustand}“."}
    gid = gruppe if gruppe in sp["gruppen"] else next(
        (g["id"] for g in sp["gruppen"].values() if g["name"].casefold() == gruppe.casefold()), "")
    if gruppe and not gid and len(ids) < 2:
        return {"ok": False, "fehler": "Eine neue Gruppe braucht mindestens zwei Geräte – nichts geändert."}
    if gruppe and not gid and len(sp["gruppen"]) >= MAX_GRUPPEN:
        return {"ok": False, "fehler": "Zu viele Gruppen."}
    n = 0
    vorher = {i: sp["geraete"][i]["gruppe"] for i in ids}
    neu: dict[str, dict[str, Any]] = {}
    for i in ids:  # erst alles prüfen, dann eintragen
        alt = sp["geraete"][i]
        e = dict(alt)
        if fehler := _uebernehmen(e, werte):
            return {"ok": False, "fehler": f"„{alt['name']}“: {fehler} Nichts geändert."}
        _name_nachziehen(e, titel_auto(alt, muster_von(sp)), muster_von(sp))
        if zustand == "ausgemustert":
            e["archiviert"] = e["archiviert"] or zeit
        elif zustand:
            e["zustand"], e["archiviert"] = zustand, None
        if e != alt:
            neu[i] = {**e, "geaendert": zeit}
            n += 1
    sp["geraete"].update(neu)
    text = f"{n} {'Gerät' if n == 1 else 'Geräte'} geändert."
    if gruppe:
        r = gruppe_dienst(sp, {"aktion": "dazu", "id": gid, "ids": ids} if gid else {"name": gruppe, "ids": ids}, zeit)
        gid = r.get("id") or gid
        neu = sum(1 for i in ids if vorher[i] != sp["geraete"][i]["gruppe"])
        text += f" {neu} {'ist' if neu == 1 else 'sind'} jetzt in der Gruppe „{sp['gruppen'][gid]['name']}“."
    return {"ok": True, "anzahl": n, "text": text, **({"gruppe": gid} if gruppe else {})}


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
        if e["ha_id"]:
            sp["verworfen"][f"ha:{e['ha_id']}"] = {"zeit": zeit, "name": e["name"]}
        del sp["geraete"][gid]
        _gruppen_pruefen(sp, {e["gruppe"]})
        return {"ok": True, "id": gid, "text": f"„{e['name']}“ gelöscht."}
    if aktion == "aufteilen":
        return aufteilen(sp, gid, zeit)
    if aktion == "zusammenfassen":
        return zusammenfassen(sp, gid, zeit)
    return {"ok": False, "fehler": f"Unbekannte Aktion „{aktion}“."}


# ---------------------------------------------------------------- Gruppen: mehrere Geräte, die als ein Teil gelten

def _teile(sp: dict[str, Any], gid: str) -> list[dict[str, Any]]:
    return [e for e in sp["geraete"].values() if gid and e["gruppe"] == gid]


def _bestellung(e: dict[str, Any]) -> str:
    k = nummer(e["bestellnummer"])
    return k if len(k) >= 4 else ""


def _gruppen_pruefen(sp: dict[str, Any], gids: set[str]) -> list[str]:
    """Nach dem Herausnehmen: Aus einem einzelnen Teil wird wieder ein normales Gerät. Antwort: aufgelöste Gruppen."""
    weg = []
    for gid in gids & set(sp["gruppen"]):
        teile = _teile(sp, gid)
        if len(teile) < 2:
            for e in teile:
                e["gruppe"] = ""
            weg.append(sp["gruppen"].pop(gid)["name"])
    return weg


def _neue_gruppe(sp: dict[str, Any], name: str, zeit: str) -> str:
    gid = f"u{secrets.token_hex(4)}"
    sp["gruppen"][gid] = {"id": gid, "name": name, "angelegt": zeit, "geaendert": zeit}
    return gid


def _in_gruppe(sp: dict[str, Any], e: dict[str, Any], wunsch: str, zeit: str) -> None:
    """Feld ``gruppe`` beim Anlegen oder Ändern: Kennung oder Name – ein neuer Name legt die Gruppe an."""
    vorher = e["gruppe"]
    gid = wunsch if wunsch in sp["gruppen"] else next(
        (g["id"] for g in sp["gruppen"].values() if g["name"].casefold() == wunsch.casefold()), "")
    if wunsch and not gid and len(sp["gruppen"]) < MAX_GRUPPEN:
        gid = _neue_gruppe(sp, wunsch, zeit)
    e["gruppe"] = gid
    if vorher != gid:
        _gruppen_pruefen(sp, {vorher})


def _gleiche_bestellung(sp: dict[str, Any], e: dict[str, Any]) -> None:
    """Neues Gerät aus einer Bestellung, die schon eine Gruppe ist, kommt von selbst dazu."""
    k = _bestellung(e)
    if not k or k in sp["gruppen_nicht"] or e["gruppe"]:
        return
    gids = {x["gruppe"] for x in sp["geraete"].values() if x["gruppe"] and _bestellung(x) == k}
    if len(gids) == 1:
        e["gruppe"] = gids.pop()


def _merken(sp: dict[str, Any], keys: set[str]) -> None:
    """Diese Bestellungen nicht mehr als Gruppe vorschlagen."""
    sp["gruppen_nicht"] = [*(k for k in sp["gruppen_nicht"] if k not in keys), *sorted(k for k in keys if k)]


def gruppe_dienst(sp: dict[str, Any], d: dict[str, Any], zeit: str) -> dict[str, Any]:
    """Gruppe anlegen oder ändern (``speichern``: Name und alle Teile), Teile dazunehmen oder herausnehmen, auflösen.
    Die Geräte selbst ändern sich dabei nie."""
    aktion = txt(d.get("aktion"), 20) or "speichern"
    if aktion == "nicht":
        if not (k := nummer(d.get("key"))):
            return {"ok": False, "fehler": "Der Vorschlag fehlt."}
        _merken(sp, {k})
        return {"ok": True, "text": "Bleibt einzeln."}
    gid, name = txt(d.get("id"), 20), txt(d.get("name"))
    if gid and gid not in sp["gruppen"]:
        return {"ok": False, "fehler": "Die Gruppe gibt es nicht mehr."}
    roh = d.get("ids") if isinstance(d.get("ids"), list) else [d["ids"]] if not leer(d.get("ids")) else []
    ids = list(dict.fromkeys(txt(x, 20) for x in roh))
    if any(i not in sp["geraete"] for i in ids):
        return {"ok": False, "fehler": "Eines der Geräte gibt es nicht mehr."}
    teile = [sp["geraete"][i] for i in ids]
    if aktion == "aufloesen":
        if not gid:
            return {"ok": False, "fehler": "Die Kennung der Gruppe fehlt."}
        teile = _teile(sp, gid)
        for e in teile:
            e["gruppe"] = ""
        _merken(sp, {_bestellung(e) for e in teile})
        return {"ok": True, "text": f"Gruppe „{sp['gruppen'].pop(gid)['name']}“ aufgelöst – {len(teile)} Teile sind wieder einzeln."}
    if aktion == "heraus":
        if not teile:
            return {"ok": False, "fehler": "Bitte ein Gerät auswählen."}
        vorher = {e["gruppe"] for e in teile}
        _merken(sp, {_bestellung(e) for e in teile if e["gruppe"]})
        for e in teile:
            e["gruppe"] = ""
        weg = _gruppen_pruefen(sp, vorher)
        return {"ok": True, "text": "Herausgenommen." + (f" Gruppe „{weg[0]}“ aufgelöst (nur noch ein Teil)." if weg else "")}
    if aktion == "dazu":
        if not gid or not teile:
            return {"ok": False, "fehler": "Bitte Gruppe und Gerät auswählen."}
        teile = [*_teile(sp, gid), *(e for e in teile if e["gruppe"] != gid)]
    elif aktion != "speichern":
        return {"ok": False, "fehler": f"Unbekannte Aktion „{aktion}“."}
    elif gid and "ids" not in d:  # nur umbenennen
        teile = _teile(sp, gid)
    name = name or (sp["gruppen"][gid]["name"] if gid and "name" not in d else "")
    if not name:
        return {"ok": False, "fehler": "Bitte einen Namen für die Gruppe eintragen."}
    if len(teile) < 2:
        return {"ok": False, "fehler": "Eine Gruppe braucht mindestens zwei Teile. Zum Trennen gibt es „Auflösen“."}
    if not gid:
        if len(sp["gruppen"]) >= MAX_GRUPPEN:
            return {"ok": False, "fehler": "Zu viele Gruppen."}
        gid = _neue_gruppe(sp, name, zeit)
    sp["gruppen"][gid].update(name=name, geaendert=zeit)
    drin = {e["id"] for e in teile}
    raus = [e for e in _teile(sp, gid) if e["id"] not in drin]
    vorher = {e["gruppe"] for e in teile} - {gid}
    for e in raus:
        e["gruppe"] = ""
    for e in teile:
        e["gruppe"] = gid
    _gruppen_pruefen(sp, vorher)
    keys = {_bestellung(e) for e in teile}
    sp["gruppen_nicht"] = [k for k in sp["gruppen_nicht"] if k not in keys]
    _merken(sp, {_bestellung(e) for e in raus})
    return {"ok": True, "id": gid, "text": "Gespeichert."}


# ---------------------------------------------------------------- Aufteilen: aus einer Packung werden einzelne Geräte

def _anzeige(e: dict[str, Any], muster: str = TITEL_STANDARD) -> str:
    """Überschrift ohne Anzahl. Bei einem Teil aus einer aufgeteilten Packung zählt deren Packungsangabe."""
    return (e["titel_auto"] and titel_auto(e, muster)) or ohne_packung(e["name"], e["teil_packung"] if e["teil_von"] else e["packung"])


def aufteilen(sp: dict[str, Any], gid: str, zeit: str) -> dict[str, Any]:
    """Ein Eintrag mit mehreren Stück (Anzahl × Stück je Packung) wird zu so vielen einzelnen Geräten in einer Gruppe.
    Der Eintrag selbst bleibt als Teil 1 (Kennung, Links und Garantieliste bleiben gültig), die anderen sind Kopien ohne
    Seriennummer, Netzwerkdaten und Garantiefall. Der Preis wird auf den Cent genau verteilt."""
    alt = sp["geraete"].get(gid)
    if alt is None:
        return {"ok": False, "fehler": "Das Gerät gibt es nicht mehr."}
    n = alt["menge"] * alt["packung"]
    if alt["archiviert"]:
        return {"ok": False, "fehler": "Ausgemusterte Geräte bitte erst zurückholen."}
    if n < 2:
        return {"ok": False, "fehler": "Das ist nur ein Stück – es gibt nichts aufzuteilen."}
    if n > MAX_AUFTEILEN:
        return {"ok": False, "fehler": f"Mehr als {MAX_AUFTEILEN} Stück lassen sich nicht aufteilen."}
    if len(sp["geraete"]) + n - 1 > MAX_EINTRAEGE:
        return {"ok": False, "fehler": "Zu viele Geräte."}
    gruppe = alt["gruppe"] if alt["gruppe"] in sp["gruppen"] else ""
    if not gruppe and len(sp["gruppen"]) >= MAX_GRUPPEN:
        return {"ok": False, "fehler": "Zu viele Gruppen."}
    if not gruppe:
        gruppe = _neue_gruppe(sp, _anzeige(alt, muster_von(sp)) or alt["name"], zeit)
    cent = None if alt["kaufpreis"] is None else round(alt["kaufpreis"] * 100)
    ids = []
    for nr in range(1, n + 1):
        e = copy.deepcopy(alt)
        e.update(menge=1, packung=1, teil=nr, teil_von=n, teil_packung=alt["packung"], teil_aus=gid, gruppe=gruppe,
                 geaendert=zeit, kaufpreis=None if cent is None else (cent // n + (1 if nr <= cent % n else 0)) / 100)
        if nr > 1:  # was nur zu einem einzelnen Stück gehört, bleibt bei Teil 1
            e.update(id=neue_id(sp["geraete"]), seriennummer="", eigene_nr="", ip="", mac="", netzname="", ha_id="", garantie_id="",
                     fall=None, angelegt=zeit)
        sp["geraete"][e["id"]] = e
        ids.append(e["id"])
    return {"ok": True, "id": gid, "ids": ids, "gruppe": gruppe,
            "text": f"In {n} einzelne Geräte aufgeteilt – sie stehen zusammen in der Gruppe „{sp['gruppen'][gruppe]['name']}“."}


def zusammenfassen(sp: dict[str, Any], gid: str, zeit: str) -> dict[str, Any]:
    """Macht das Aufteilen rückgängig: Alle noch vorhandenen Teile werden wieder ein Eintrag. Teil 1 bleibt mit seinen
    Angaben, die Preise werden addiert, Dokumente der anderen Teile kommen dazu, ihre Seriennummern in die Notiz."""
    e = sp["geraete"].get(gid)
    if e is None:
        return {"ok": False, "fehler": "Das Gerät gibt es nicht mehr."}
    if not e["teil_aus"]:
        return {"ok": False, "fehler": "Das Gerät stammt nicht aus einer aufgeteilten Packung."}
    teile = sorted((x for x in sp["geraete"].values() if x["teil_aus"] == e["teil_aus"]), key=lambda x: x["teil"])
    erst = sp["geraete"].get(e["teil_aus"])
    if erst is None or erst["teil_aus"] != e["teil_aus"]:
        erst = teile[0]
    rest = [x for x in teile if x["id"] != erst["id"]]
    n, packung = len(teile), erst["teil_packung"] or 1
    komplett = n == erst["teil_von"] and n % packung == 0
    preise = [x["kaufpreis"] for x in teile if x["kaufpreis"] is not None]
    for x in rest:
        for d in x["dokumente"]:
            if all(y["paperless_id"] != d["paperless_id"] for y in erst["dokumente"]) and len(erst["dokumente"]) < MAX_DOKUMENTE:
                erst["dokumente"].append(d)
        erst["doks"] = list(dict.fromkeys([*erst["doks"], *x["doks"]]))[:20]
    nummern = [x["seriennummer"] for x in rest if x["seriennummer"]]
    if nummern:
        erst["notiz"] = mehrzeilig("\n".join(t for t in (erst["notiz"], "Weitere Seriennummern: " + ", ".join(nummern)) if t))
    erst.update(menge=n // packung if komplett else n, packung=packung if komplett else 1, teil=0, teil_von=0,
                teil_packung=0, teil_aus="", kaufpreis=round(sum(preise), 2) if preise else None, geaendert=zeit)
    gruppen = {x["gruppe"] for x in teile}
    for x in rest:
        del sp["geraete"][x["id"]]
    _gruppen_pruefen(sp, gruppen)
    return {"ok": True, "id": erst["id"], "text": f"{n} Teile sind wieder ein Eintrag."}


def gruppen_auswerten(sp: dict[str, Any], liste: list[dict[str, Any]]) -> list[dict[str, Any]]:
    aus = []
    for g in sp["gruppen"].values():
        alle = [x for x in liste if x["gruppe"] == g["id"]]
        teile = [x for x in alle if not x["archiviert"]] or alle
        bereiche = [x["bereich"] for x in teile if x["bereich"]]
        aus.append({"id": g["id"], "name": g["name"], "ids": [x["id"] for x in alle],
                    "bereich": max(bereiche, key=bereiche.count) if bereiche else ""})
    return sorted(aus, key=lambda g: az(g["name"]))


def gruppen_vorschlagen(sp: dict[str, Any], liste: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Mehrere Artikel mit derselben Bestellnummer, die noch nicht alle in einer Gruppe sind."""
    je: dict[str, list[dict[str, Any]]] = {}
    for x in liste:
        if (k := _bestellung(x)) and not x["archiviert"] and k not in sp["gruppen_nicht"]:
            je.setdefault(k, []).append(x)
    aus = []
    for k, teile in je.items():
        gids = {x["gruppe"] for x in teile if x["gruppe"]}
        if len(teile) < 2 or len(gids) > 1 or all(x["gruppe"] for x in teile):
            continue
        aus.append({"key": k, "bestellnummer": teile[0]["bestellnummer"], "haendler": teile[0]["haendler"],
                    "kaufdatum": teile[0]["kaufdatum"], "gruppe": next(iter(gids), ""), "ids": [x["id"] for x in teile]})
    return sorted(aus, key=lambda v: v["kaufdatum"] or "", reverse=True)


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
        if k in e and k not in ("id", "name", "name_import", "eigene_nr", "weitere", "dokumente", "doks", "quelle", "fall", "kauf_quelle", "gruppe") and leer(e[k]) and not leer(w):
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
    ("Smart Home", r"smart energy|smart thermo|comet dect|fritz!?dect"),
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


# ---------------------------------------------------------------- Gerätekategorie erraten (nur bei neuen Geräten)

_KATEGORIE = (
    ("Heizkörperthermostat", r"heizkörper(thermostat|ventil|regler)|smart thermo|comet dect"),
    ("Kontaktsensor", r"kontaktsensor|(tür|fenster)\S*sensor|(tür|fenster)kontakt|sensor_magnet|door.?sensor|contact sensor"),
    ("Bewegungsmelder", r"bewegungsmelder|bewegungssensor|präsenz|presence|sensor_motion|\bmotion\b"),
    ("Temperatur-/Luftfeuchtigkeitssensor", r"luftfeucht|hygrometer|thermometer|lumi\.weather|temperatur\S*sensor|\brh3052\b"),
    ("Stromzähler", r"stromzähler|stromsensor|smart ?meter|smart energy 250|\b3em\b"),
    ("Steckdose", r"steckdose|smart plug|smart energy 2[01]0|\bmss\d{3}"),
    ("Wechselrichter", r"wechselrichter|\bgen24\b"),
    ("Batteriespeicher", r"battery-box|batteriespeicher|stromspeicher|batterie pv"),
    ("Wallbox & Ladekabel", r"wallbox|wattpilot|ladestation|typ-?\s?2"),
    ("Türklingel & Türschloss", r"klingel|doorbell|smart ?lock|türschloss|\bchime\b"),
    ("Aquarientechnik", r"aquari|\bco2\b"),
    ("Poolartikel", r"\bpool|skimmer"),
    ("Smarthome-Zentrale", r"hue bridge|home assistant (yellow|green)|skyconnect"),
    ("Netzwerkgerät", r"repeater|router|fritz!?box|access ?point|diskstation|\bnas\b"),
    ("Drucker", r"drucker|printer"),
    ("Gartengerät", r"rasen|vertikutier|\bgardena\b|mähroboter|heckenschere"),
    ("Werkzeug", r"schrauber|bohrer|bohrhammer|\bsäge|kompressor|kreuzlinienlaser|ortungsgerät|heißluftgebläse"),
    ("Küchengerät", r"kühlschrank|gefrier|backofen|kochfeld|geschirrspül|spülmaschine|mikrowelle|kaffeemaschine|dunstabzug|fritteuse|toaster|wasserkocher"),
    ("Haushaltsgerät", r"waschmaschine|trockner|staubsaug|saugrobot|bügel|ventilator"),
    ("Ladegerät & Netzteil", r"ladegerät|netzteil"),
    ("Beleuchtung", r"\bled\b|led-|lampe|\blamp\b|leuchte|lichtband|lightstrip|glühbirne"),
    ("Lautsprecher & Kopfhörer", r"lautsprecher|sonos|soundbar|soundcore|airpods|kopfhörer"),
    ("Fernseher & Streaming", r"fernseher|chromecast|fire ?tv|apple tv|bravia"),
    ("Heizgerät", r"wärmepumpe|konvektor|heizlüfter|heizstab"),
    ("Computer & Zubehör", r"laptop|notebook|raspberry|\bssd\b|microsd|\bddr\d|keyboard|tastatur|monitor"),
    ("Smartphone, Tablet & Uhr", r"smartphone|iphone|ipad|galaxy|pixel \d"),
    ("Möbel", r"schrank|korpus|einlegeboden|matratze|regal|sofa"),
)


def kategorie_raten(*teile: Any) -> str:
    text = " ".join(txt(t, 300) for t in teile).lower()
    return next((k for k, muster in _KATEGORIE if re.search(muster, text)), "")


# ---------------------------------------------------------------- Angaben eines Dokuments (peBs Assistent)

_FELD = (
    ("seriennummer", r"serien\s*-?\s*(nummer|nr)|serial|\bs/n\b|fabrikationsnummer|\bsn\b"),
    ("artikelnummer", r"artikel\s*-?\s*(nummer|nr)|\bart\.?\s*-?\s*nr|produktnummer|materialnummer|bestellnummer des herstellers"),
    ("mac", r"\bmac\b"),
    ("ip", r"\bip\b|\bip-?adresse"),
    ("firmware", r"software|firmware"),
    ("garantie_bis", r"garantie\s*(bis|ende)|gewährleistung bis"),
    ("garantie_monate", r"garantie(dauer|zeit)?$|gewährleistung(szeit)?$"),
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


def _erste_ip(wert: str) -> str:
    """IP-Adresse aus dem Text eines Dokuments – „automatisch (DHCP)“ ist keine."""
    m = re.search(r"\b\d{1,3}(?:\.\d{1,3}){3}\b", wert)
    return m[0] if m else ""


def monate_lesen(wert: str) -> int | None:
    """„24 Monate“ → 24, „5 Jahre“ → 60."""
    m = re.search(r"(\d+)\s*(jahr|monat)", wert, re.IGNORECASE)
    n = int(m[1]) * (12 if m[2].lower() == "jahr" else 1) if m else 0
    return n if 1 <= n <= MAX_MONATE else None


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
        gueltig = {"mac": mac_sauber, "ip": _erste_ip, "kaufpreis": zahl_sauber, "garantie_monate": monate_lesen}.get(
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
    w["kategorie"] = kategorie_raten(w["name"], w.get("modell"), titel)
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
    """Geräte aus Home Assistant, die noch nicht in der Liste stehen. Die FRITZ!Box (``netz``) liefert nur die
    IP-Adresse dazu – aus ihr allein entsteht kein Gerät."""
    if not sp["einstellungen"]["aus_ha"]:
        return []
    alle = [e for e in sp["geraete"].values()]
    ha_ids = {e["ha_id"] for e in alle if e["ha_id"]}
    nach_sn = {nummer(e["seriennummer"]): e["id"] for e in alle if len(nummer(e["seriennummer"])) >= 5}
    frei = [(woerter(e["name"], e["hersteller"], e["modell"]), e["id"]) for e in alle if not e["ha_id"]]
    aus: list[dict[str, Any]] = []
    for g in ha:
        key = f"ha:{g['ha_id']}"
        if g["ha_id"] in ha_ids or key in sp["verworfen"]:
            continue
        w = {k: g.get(k) or "" for k in ("name", "hersteller", "modell", "artikelnummer", "seriennummer", "standort",
                                         "firmware", "web_url", "ha_id")}
        macs = g.get("macs") or []
        n = next((netz[m] for m in macs if m in netz), {})
        w.update(mac=macs[0] if macs else "", ip=n.get("ip") or ip_aus_url(w["web_url"]), netzname=n.get("name") or "",
                 bereich=bereich_raten(w["name"], w["hersteller"], w["modell"], g.get("integration")),
                 kategorie=kategorie_raten(w["name"], w["modell"]))
        gleich = nach_sn.get(nummer(w["seriennummer"]), "") if w["seriennummer"] else ""
        sicher = bool(gleich)
        if not gleich:  # sonst ähnlicher Name: nur vorauswählen, der Nutzer entscheidet
            eigene = woerter(w["name"], w["hersteller"], w["modell"])
            beste = max(((_aehnlich(eigene, x), i) for x, i in frei), default=(0.0, ""))
            gleich = beste[1] if beste[0] >= 0.5 else ""
        aus.append({"key": key, "quelle": "ha", "integration": g.get("integration") or "", "werte": w,
                    "gleich": gleich, "sicher": sicher})
    aus.sort(key=lambda v: (not v["gleich"], v["werte"]["name"].casefold()))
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
        e["ha_id"] = w.get("ha_id") or e["ha_id"]  # die Verknüpfung gilt immer, sonst käme der Vorschlag wieder
        e["name_import"] = e["name_import"] or txt(w.get("name"))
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


# ---------------------------------------------------------------- Ähnliche Namen

_FUELL = {"und", "mit", "der", "die", "das", "für", "von", "set", "neu", "schwarz", "weiß", "watt", "zoll", "inkl"}


def woerter(*teile: Any) -> set[str]:
    text = " ".join(txt(t, 300) for t in teile).lower()
    return {w for w in re.findall(r"[a-zäöüß0-9]+", text) if (len(w) > 2 or w.isdigit()) and w not in _FUELL}


def _aehnlich(a: set[str], b: set[str]) -> float:
    beide = a & b
    return len(beide) / min(len(a), len(b)) if len(beide) >= 2 else 0.0


# ---------------------------------------------------------------- Garantie (führend hier, die Garantieablaufliste
# entsteht nur daraus)

def garantie(e: dict[str, Any], heute: date) -> dict[str, Any]:
    """Beginn, Ende, Dauer und Stand der Garantie eines Geräts."""
    beginn = zu_datum(e["garantie_start"] or e["kaufdatum"])
    ende = zu_datum(e["garantie_bis"])
    if ende is None and beginn and e["garantie_monate"]:
        ende = monate_plus(beginn, e["garantie_monate"])
    rest = (ende - heute).days if ende else None
    stand = "offen" if rest is None else "abgelaufen" if rest < 0 else "bald" if rest <= BALD_TAGE else "aktiv"
    monate = monate_zwischen(beginn, ende) if beginn and ende else None
    return {"beginn": beginn.isoformat() if beginn else None, "ende": ende.isoformat() if ende else None,
            "stand": stand, "dauer_text": dauer_text(monate), "rest_text": rest_text(heute, ende),
            "art_text": GARANTIE_ARTEN[e["garantie_art"]], "in_liste": in_garantieliste(e)}


def in_garantieliste(e: dict[str, Any]) -> bool:
    """In die Garantieablaufliste kommt jedes Gerät mit Kaufdatum oder Angaben zur Garantie."""
    return bool(e["kaufdatum"] or e["garantie_start"] or e["garantie_bis"] or e["garantie_monate"] or e["fall"]
                or e["garantie_id"])


def garantie_id(e: dict[str, Any]) -> str:
    """Kennung in der Garantieablaufliste: v1234abcd → g1234abcd (Links von früher bleiben so gültig)."""
    return e["garantie_id"] or f"g{e['id'][1:]}"


# Feld dort → Feld hier
_ZU_GERAET = {"artikel": "name", "menge": "menge", "kaufpreis": "kaufpreis", "kaufdatum": "kaufdatum",
              "haendler": "haendler", "start": "garantie_start", "dauer_monate": "garantie_monate",
              "ende_hand": "garantie_bis", "art": "garantie_art", "person": "person", "seriennummer": "seriennummer",
              "bestellnummer": "bestellnummer", "notiz": "notiz", "fall": "fall", "quelle": "kauf_quelle",
              "beleg_nicht": "beleg_nicht", "beleg_gesucht": "beleg_gesucht", "archiviert": "archiviert"}


def garantie_daten(sp: dict[str, Any]) -> list[dict[str, Any]]:
    """Alle Geräte mit Garantie im Aufbau der Garantieablaufliste."""
    return [{"id": garantie_id(e), "geraet": e["id"], **{k: e[v] for k, v in _ZU_GERAET.items()},
             "belege": [{k: d[k] for k in ("paperless_id", "titel", "datum", "typ", "korrespondent", "von", "zeit")}
                        for d in e["dokumente"] if d["art"] in GARANTIE_DOKUMENTE],
             "angelegt": e["angelegt"], "geaendert": e["geaendert"]}
            for e in sp["geraete"].values() if in_garantieliste(e)]


def garantie_speichern(sp: dict[str, Any], d: dict[str, Any], zeit: str) -> dict[str, Any]:
    """Änderungen aus der Garantieablaufliste (übernommener Kauf, gefundener Beleg, Garantiefall …) ans Gerät. Mit
    ``erstmals`` kommen einmalig alle bisherigen Einträge: gleiche Seriennummer oder Verknüpfung ergänzt ein
    vorhandenes Gerät, sonst entsteht eins."""
    erstmals = bool(d.get("erstmals"))
    if erstmals and sp["garantie_uebernommen"]:
        return {"ok": True, "anzahl": 0, "text": "Schon übernommen."}
    if not erstmals and not sp["garantie_uebernommen"]:
        return {"ok": False, "fehler": "Die Garantieliste ist noch nicht übernommen."}
    nach_gid = {garantie_id(e): e for e in sp["geraete"].values()}
    neu: dict[str, dict[str, Any]] = {}
    for x in d.get("eintraege") if isinstance(d.get("eintraege"), list) else []:
        gid = txt(x.get("id"), 20) if isinstance(x, dict) else ""
        if not re.fullmatch(r"g[0-9a-z]{2,19}", gid) or not txt(x.get("artikel")):
            return {"ok": False, "fehler": "Ein Eintrag der Garantieliste ist nicht lesbar – nichts geändert."}
        alt = nach_gid.get(gid)
        sn = nummer(x.get("seriennummer"))
        if alt is None and erstmals and len(sn) >= 5:
            alt = next((e for e in sp["geraete"].values() if nummer(e["seriennummer"]) == sn), None)
        werte = {v: x.get(k) for k, v in _ZU_GERAET.items() if k in x}
        e = dict(alt) if alt else {**leeres_geraet(txt(x.get("angelegt"), 40) or zeit), "id": f"v{gid[1:]}",
                                   "quelle": "garantie"}
        if alt and erstmals:  # was am Gerät schon steht, bleibt
            werte = {k: w for k, w in werte.items() if k != "name" and leer(e.get(k)) or k in (
                "kauf_quelle", "beleg_nicht", "beleg_gesucht", "menge", "garantie_art")}
            e["garantie_id"] = gid
        e.update(werte)
        if not e.get("bereich"):
            e["bereich"] = bereich_raten(e["name"], e["hersteller"], e["modell"])
        if alt is None:
            e["kategorie"] = kategorie_raten(e["name"], e["modell"])
            e["packung"] = packung_lesen(e["name"])
            e["name_import"] = txt(e["name"])
        if "belege" in x:
            belege = [{**b, "art": "rechnung"} for b in x["belege"] or [] if isinstance(b, dict)]
            ids = {b.get("paperless_id") for b in belege}
            arten = {y["paperless_id"]: y["art"] for y in e["dokumente"]}
            belege = [{**b, "art": arten.get(b.get("paperless_id"), "rechnung")} for b in belege]
            rest = [y for y in e["dokumente"] if y["paperless_id"] not in ids
                    and (erstmals or y["art"] not in GARANTIE_DOKUMENTE)]
            e["dokumente"] = [*belege, *rest]
        e["geaendert"] = txt(x.get("geaendert"), 40) or zeit
        sauber = geraet_sauber(e)
        if sauber is None:
            return {"ok": False, "fehler": "Ein Eintrag der Garantieliste ist nicht lesbar – nichts geändert."}
        neu[sauber["id"]] = sauber
    if len({**sp["geraete"], **neu}) > MAX_EINTRAEGE:
        return {"ok": False, "fehler": "Zu viele Geräte."}
    dazu = [e for i, e in neu.items() if i not in sp["geraete"]]
    sp["geraete"].update(neu)
    for e in dazu:
        _gleiche_bestellung(sp, e)
    if erstmals:
        sp["garantie_uebernommen"] = zeit
        if d.get("nur_admins"):
            sp["einstellungen"]["nur_admins"] = True
    return {"ok": True, "anzahl": len(neu), "text": f"{len(neu)} übernommen."}


def auswerten(sp: dict[str, Any], ha: list[dict[str, Any]], netz: dict[str, dict[str, Any]], heute: date
              ) -> dict[str, Any]:
    nach_ha = {g["ha_id"]: g for g in ha}
    liste = []
    for e in sp["geraete"].values():
        x = {**e, "zustand_text": "ausgemustert" if e["archiviert"] else ZUSTAENDE[e["zustand"]],
             "quelle_text": QUELLEN[e["quelle"]], "garantie": garantie(e, heute), "in_ha": e["ha_id"] in nach_ha,
             "gid": garantie_id(e), "stueck": e["menge"] * e["packung"], "anzeige": _anzeige(e, muster_von(sp)),
             "teil_text": f"Teil {e['teil']} von {e['teil_von']}" if e["teil_von"] else ""}
        x["firmware_ha"] = (nach_ha.get(e["ha_id"]) or {}).get("firmware") or ""
        arten = {d["art"] for d in e["dokumente"]}
        x["fehlt"] = [t for t, da in (
            ("Seriennummer", e["seriennummer"]), ("Kaufdatum", e["kaufdatum"]), ("Rechnung", "rechnung" in arten),
            ("Garantie", x["garantie"]["ende"]), ("Handbuch", e["handbuch_url"] or "handbuch" in arten)) if not da]
        liste.append(x)
    liste.sort(key=lambda x: (bool(x["archiviert"]), (x["bereich"] or "zzz").casefold(), x["anzeige"].casefold()))
    aktiv = [x for x in liste if not x["archiviert"]]

    def anzahl(teile: Any) -> int:  # eine Gruppe zählt als ein Gerät
        return len({x["gruppe"] or x["id"] for x in teile})

    benutzt = {x["bereich"] for x in liste if x["bereich"]}
    # eigene Kategorien stehen in der Auswahl, solange ein Gerät sie hat; andere Schreibweise zählt nicht als neu
    kategorien = {k.casefold(): k for k in (*(x["kategorie"] for x in liste if x["kategorie"]), *KATEGORIEN)}
    vorschlaege = vorschlaege_bilden(sp, ha, netz)
    return {
        "geraete": liste, "vorschlaege": vorschlaege, "gruppen": gruppen_auswerten(sp, liste),
        "gruppen_vorschlaege": gruppen_vorschlagen(sp, liste),
        "bereiche": sorted({*BEREICHE, *benutzt}, key=az),  # ab 2.16.0 alle Auswahllisten von A bis Z
        "kategorien": sorted(kategorien.values(), key=az),
        "zwecke": sorted({x["zweck"] for x in liste if x["zweck"]}, key=az),
        "standorte": sorted({x["standort"] for x in liste if x["standort"]} | {g["standort"] for g in ha if g.get(
            "standort")}, key=az),
        "zaehler": {
            "geraete": anzahl(aktiv), "archiv": anzahl(x for x in liste if x["archiviert"]),
            "vorschlaege": len(vorschlaege), "gruppen": len(sp["gruppen"]),
            "garantie": anzahl(x for x in aktiv if x["garantie"]["stand"] in ("aktiv", "bald")),
            "bald": anzahl(x for x in aktiv if x["garantie"]["stand"] == "bald"),
            "unvollstaendig": anzahl(x for x in aktiv if x["fehlt"]),
            "defekt": anzahl(x for x in aktiv if x["zustand"] in ("defekt", "reparatur")),
            "wert": round(sum(x["kaufpreis"] or 0 for x in aktiv), 2)},
    }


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
    return {"zaehler": erg.get("zaehler") or {}, "verworfen": len(sp["verworfen"]), "vorschlaege": len(v),
            "in_garantieliste": sum(1 for e in sp["geraete"].values() if in_garantieliste(e)),
            "garantie_uebernommen": sp["garantie_uebernommen"],
            "titel_muster": muster_von(sp), "titel_auto": sum(1 for e in sp["geraete"].values() if e["titel_auto"]),
            "mit_eigener_nr": sum(1 for e in sp["geraete"].values() if e["eigene_nr"]),
            "mit_zweck": sum(1 for e in sp["geraete"].values() if e["zweck"]),
            "mit_name_import": sum(1 for e in sp["geraete"].values() if e["name_import"]),
            "je_bereich": {b: sum(1 for x in erg.get("geraete") or [] if x["bereich"] == b)
                           for b in sorted({x["bereich"] for x in erg.get("geraete") or []})}}


# ---------------------------------------------------------------- peBs Assistent „Zu entscheiden“: Gruppen (ab 2.22.0)

GRUPPE_GRUPPEN = "gruppen"


def gruppen_entscheidungen(erg: dict[str, Any]) -> dict[str, Any]:
    """Die Vorschläge „Bestellung mit mehreren Artikeln – als Gruppe zeigen?“ als Gruppe für „Zu entscheiden“ im peBs
    Assistenten (Wunsch des Nutzers vom 31.12.2026: Fragen stehen nur noch dort). Kennung = Schlüssel des Vorschlags."""
    je = {x["id"]: x for x in erg.get("geraete") or []}
    namen = {g["id"]: g.get("name") or "" for g in erg.get("gruppen") or []}
    eintraege = []
    for v in erg.get("gruppen_vorschlaege") or []:
        teile = [je[i] for i in v["ids"] if i in je]
        if len(teile) < 2:
            continue
        teuer = max(teile, key=lambda x: x.get("kaufpreis") or 0)
        gname = namen.get(v.get("gruppe") or "", "")
        zeilen = [f"• {x.get('anzeige') or x.get('name') or ''}"
                  + (f" (schon in „{gname}“)" if gname and x.get("gruppe") == v.get("gruppe") else "") for x in teile]
        aktionen = []
        if gname:
            aktionen.append({"key": "dazu", "name": f"Zu „{gname}“ dazu", "icon": "mdi:plus", "haupt": True})
        else:
            aktionen.append({"key": "zusammen", "name": "Zusammenfassen …", "icon": "mdi:package-variant-closed",
                             "haupt": True, "formular": True})
        aktionen.append({"key": "nicht", "name": "Einzeln lassen", "icon": "mdi:close"})
        e: dict[str, Any] = {
            "id": str(v["key"]), "datum": v.get("kaufdatum") or "",
            "titel": f"{len(teile)} Artikel aus einer Bestellung – als Gruppe zeigen?",
            "unter": " · ".join(x for x in (v.get("haendler"), v.get("bestellnummer")) if x),
            "hinweis": "\n".join(zeilen), "aktionen": aktionen,
            # ab 2.24.0: jeder Artikel mit Preis und seinem Beleg zum Öffnen
            "details": [{"id": f"g:{x['id']}", "datum": x.get("kaufdatum") or "", "titel": x.get("anzeige") or x.get("name") or "",
                         "betrag": x.get("kaufpreis"),
                         "angaben": [[n, str(x[f])] for n, f in (("Hersteller", "hersteller"), ("Modell", "modell"),
                                                                ("Standort", "standort"), ("Kategorie", "kategorie"))
                                     if x.get(f)],
                         **({"paperless_id": x["dokumente"][0]["paperless_id"]} if x.get("dokumente") else {})}
                        for x in teile],
            "details_titel": f"{len(teile)} Artikel mit Beleg",
            **({"bezuege": [f"bestellnr:{v['bestellnummer']}"]} if v.get("bestellnummer") else {}),
        }
        if not gname:
            e["felder"] = [{"key": "name", "name": "Name der Gruppe", "typ": "text", "pflicht": True,
                            "wert": str(teuer.get("name") or ""), "hinweis": "z. B. Kleiderschrank"}]
        eintraege.append(e)
    return {"key": GRUPPE_GRUPPEN, "titel": "Geräte: als Gruppe zeigen?", "icon": "mdi:package-variant-closed-plus",
            "text": "Bestellungen mit mehreren Artikeln, die in der Geräteverwaltung noch einzeln stehen.\n"
                    "„Zusammenfassen …“ fragt nach dem Namen und zeigt sie als eine Gruppe; die Geräte selbst ändern "
                    "sich nicht. „Einzeln lassen“ fragt nicht wieder.\n"
                    "Welche Teile zu einer Gruppe gehören, änderst du später in der Karte („Gruppe bearbeiten“).",
            "leer": "Keine offenen Vorschläge.", "eintraege": eintraege, "verworfen": []}


def gruppen_entscheiden(sp: dict[str, Any], erg: dict[str, Any], d: dict[str, Any], zeit: str) -> dict[str, Any]:
    """Antwort aus „Zu entscheiden“ – derselbe Weg wie die Karte (``gruppe_dienst``)."""
    v = next((x for x in erg.get("gruppen_vorschlaege") or [] if str(x["key"]) == txt(d.get("id"), 80)), None)
    if v is None:
        return {"ok": False, "fehler": "Diesen Vorschlag gibt es nicht mehr."}
    aktion = txt(d.get("aktion"), 20)
    if aktion == "nicht":
        return gruppe_dienst(sp, {"aktion": "nicht", "key": v["key"]}, zeit)
    if aktion == "dazu":
        if not v.get("gruppe"):
            return {"ok": False, "fehler": "Zu dieser Bestellung gibt es noch keine Gruppe."}
        ids = [i for i in v["ids"] if (sp["geraete"].get(i) or {}).get("gruppe") != v["gruppe"]]
        return gruppe_dienst(sp, {"aktion": "dazu", "id": v["gruppe"], "ids": ids}, zeit)
    if aktion == "zusammen":
        name = txt((d.get("werte") or {}).get("name"))
        if not name:
            return {"ok": False, "fehler": "Bitte einen Namen für die Gruppe eingeben."}
        return gruppe_dienst(sp, {"aktion": "speichern", "name": name, "ids": list(v["ids"])}, zeit)
    return {"ok": False, "fehler": f"Unbekannte Aktion „{aktion}“."}

