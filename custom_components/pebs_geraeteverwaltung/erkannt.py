"""Geräte aus Dokumenten von selbst übernehmen (ab 2.10.0) – ohne Home Assistant.

Der peBs Assistent meldet nach der Auswertung, welche Geräte ein Dokument nennt (Dienst ``geraete_erkannt``). Je Gerät
wird zuerst geprüft, ob es schon in der Liste steht:

- sicher dasselbe (Seriennummer, oder das Dokument hängt schon daran): Dokument anhängen, nur leere Felder ergänzen
- vielleicht dasselbe (gleiches Modell, ähnlicher Name) oder Claude ist nicht sicher: fragen („Zu entscheiden“)
- sicher neu: anlegen

Alles steht in ``sp["erkannt"]`` und lässt sich zurücknehmen; ein „war kein Gerät“ gilt auch nach dem neuen Auswerten.
"""

from __future__ import annotations

import copy
import hashlib
import re
from typing import Any

from . import logik as L
from .const import KARTE_TYP, MAX_DOKUMENTE, NAME, PARAM

GRUPPE = "erkannt"
STATUS = ("angelegt", "verknuepft", "frage", "nein")
MAX_ERKANNT = 2000
MAX_JE_DOKUMENT = 20
MAX_WAHL = 400
AEHNLICH_AB = 0.5
_FELDER = ("name", "hersteller", "modell", "artikelnummer", "seriennummer", "menge", "kaufpreis", "garantie_monate",
           "garantie_bis", "mac", "standort")
_VOM_DOKUMENT = ("haendler", "kaufdatum", "bestellnummer")


def sauber(roh: Any) -> dict[str, dict[str, Any]]:
    aus = {}
    for k, r in roh.items() if isinstance(roh, dict) else []:
        if isinstance(r, dict) and r.get("status") in STATUS and isinstance(r.get("werte"), dict) and r["werte"].get("name"):
            aus[L.txt(k, 60)] = r
    if len(aus) > MAX_ERKANNT:
        aus = dict(sorted(aus.items(), key=lambda kv: str(kv[1].get("zeit") or ""))[-MAX_ERKANNT:])
    return aus


def _dok(d: dict[str, Any]) -> tuple[str, int | None]:
    dok = L.txt(d.get("dokument"), 40)
    return (dok if re.fullmatch(r"d[0-9a-z]{2,39}", dok) else ""), L.ganz_sauber(d.get("paperless_id"), 1, 10**12)


def _gehoert(r: dict[str, Any], dok: str, pid: int | None) -> bool:
    return bool((dok and r.get("dok") == dok) or (pid and r.get("pid") == pid))


def _haengt(e: dict[str, Any], dok: str, pid: int | None) -> bool:
    return bool((dok and dok in e["doks"]) or (pid and any(x["paperless_id"] == pid for x in e["dokumente"])))


def _name_woerter(w: dict[str, Any]) -> set[str]:
    return L.woerter(w.get("name"), w.get("hersteller"), w.get("modell"))


def werte(g: dict[str, Any], d: dict[str, Any], allein: bool) -> dict[str, Any]:
    """Felder eines Geräts: was Claude je Gerät nennt, dazu Händler, Kaufdatum und Bestellnummer aus den Eckdaten. Nur
    wenn das Dokument von einem einzigen Gerät handelt, auch dessen übrige Eckdaten (ohne „weitere Angaben“)."""
    vom_dok = L.aus_dokument(d)
    aus = {k: v for k, v in vom_dok.items() if k in _VOM_DOKUMENT or (allein and k in (*_FELDER, "ip", "firmware"))}
    if L.dok_art(f"{L.txt(d.get('art'), 80)} {L.txt(d.get('titel'), 200)}") == "rechnung":
        aus.pop("hersteller", None)  # sonst stünde der Händler als Hersteller da
    for k in _FELDER:
        if not L.leer(g.get(k)):
            aus[k] = g[k]
    aus["name"] = L.txt(g.get("name")) or L.txt(aus.get("modell"))
    aus["bereich"] = L.bereich_raten(aus["name"], aus.get("hersteller"), aus.get("modell"))
    aus["kategorie"] = L.kategorie_raten(aus["name"], aus.get("modell"))
    probe = L.leeres_geraet()
    gut = {}
    for k, v in aus.items():  # einzelne unlesbare Angaben fallen weg, das Gerät bleibt
        if not L.leer(v) and not L._uebernehmen({**probe, "name": "x"}, {k: v}):
            gut[k] = v
    return gut


def kandidaten(sp: dict[str, Any], w: dict[str, Any], ohne: set[str] | None = None) -> list[tuple[float, str]]:
    """Geräte der Liste, die dasselbe sein könnten – das ähnlichste zuerst. Verschiedene Seriennummern = verschiedene."""
    eigene, sn = _name_woerter(w), L.nummer(w.get("seriennummer"))
    modell, artikel = L.nummer(w.get("modell")), L.nummer(w.get("artikelnummer"))
    aus = []
    for e in sp["geraete"].values():
        if e["id"] in (ohne or ()):
            continue
        esn = L.nummer(e["seriennummer"])
        if len(sn) >= 5 and len(esn) >= 5 and sn != esn:
            continue
        wert = L._aehnlich(eigene, _name_woerter(e))
        if (len(modell) >= 3 and modell == L.nummer(e["modell"])) or \
                (len(artikel) >= 4 and artikel == L.nummer(e["artikelnummer"])):
            wert = max(wert, 0.95)
        if wert >= AEHNLICH_AB:
            aus.append((wert, e["id"]))
    return sorted(aus, key=lambda x: (-x[0], sp["geraete"][x[1]]["name"].casefold()))[:8]


def _einordnen(sp: dict[str, Any], w: dict[str, Any], sicher: bool, dok: str, pid: int | None, allein: bool,
               ohne: set[str]) -> tuple[str, str, str]:
    """(gleich | neu | frage, Gerät, Grund)."""
    sn = L.nummer(w.get("seriennummer"))
    if len(sn) >= 5:
        for e in sp["geraete"].values():
            if L.nummer(e["seriennummer"]) == sn:
                return "gleich", e["id"], "gleiche Seriennummer"
    am_dok = [e for e in sp["geraete"].values() if e["id"] not in ohne and _haengt(e, dok, pid)]
    if allein and len(am_dok) == 1:
        return "gleich", am_dok[0]["id"], "das Dokument hing schon an diesem Gerät"
    for e in am_dok:
        if L._aehnlich(_name_woerter(w), _name_woerter(e)) >= AEHNLICH_AB:
            return "gleich", e["id"], "das Dokument hing schon an diesem Gerät"
    k = kandidaten(sp, w, ohne)
    if k:
        return "frage", k[0][1], "gibt es eventuell schon"
    return ("neu", "", "") if sicher else ("frage", "", "nicht sicher, ob es ein eigenes Gerät ist")


def _anhaengen(e: dict[str, Any], r: dict[str, Any]) -> list[str]:
    """Dokument an das Gerät hängen. Antwort: was dazukam (für das Zurücknehmen)."""
    neu = []
    if r["dok"] and r["dok"] not in e["doks"]:
        e["doks"] = [*e["doks"], r["dok"]][-20:]
        neu.append("dok")
    if r["pid"] and all(x["paperless_id"] != r["pid"] for x in e["dokumente"]) and len(e["dokumente"]) < MAX_DOKUMENTE:
        e["dokumente"] = [*e["dokumente"], L.dokument_sauber({
            "paperless_id": r["pid"], "titel": r["titel"], "datum": r["datum"], "typ": r["typ"],
            "korrespondent": r["absender"]})]
        neu.append("pid")
    return neu


def _anlegen(sp: dict[str, Any], r: dict[str, Any], zeit: str) -> str:
    """Antwort: Fehlertext oder leer."""
    erg = L.geraet_setzen(sp, r["werte"], zeit, "dokument")
    if not erg["ok"]:
        return erg["fehler"]
    _anhaengen(sp["geraete"][erg["id"]], r)
    r.update(status="angelegt", gid=erg["id"], zeit=zeit)
    for k in ("kopie", "felder", "dazu", "war"):
        r.pop(k, None)
    return ""


def _verknuepfen(sp: dict[str, Any], r: dict[str, Any], gid: str, zeit: str) -> None:
    e = sp["geraete"][gid]
    vorher = copy.deepcopy(e)
    gefuellt = L.ergaenzen(e, r["werte"])
    dazu = _anhaengen(e, r)
    if gefuellt or dazu:
        e["geaendert"] = zeit
    r.update(status="verknuepft", gid=gid, zeit=zeit, dazu=dazu,
             felder={k: {"vorher": vorher[k], "nachher": copy.deepcopy(e[k])} for k in gefuellt})
    for k in ("kopie", "war"):
        r.pop(k, None)


def _loesen(sp: dict[str, Any], r: dict[str, Any], key: str, zeit: str) -> str:
    """Zurücknehmen, was dieses Dokument bewirkt hat → Status „nein“. Antwort: Text."""
    e, war = sp["geraete"].get(r.get("gid") or ""), r["status"]
    r.update(status="nein", zeit=zeit, war=war)
    if war == "frage":
        return f"Gemerkt: „{r['werte']['name']}“ wird nicht als Gerät angelegt."
    if e is None:
        return "Das Gerät stand nicht mehr in der Liste."
    name = e["name"]
    weitere = [x for k, x in sp["erkannt"].items() if k != key and x.get("gid") == e["id"] and x["status"] == "verknuepft"]
    andere_doks = [x for x in e["dokumente"] if x["paperless_id"] != r["pid"]]
    if war == "angelegt" and not weitere and not andere_doks and not e["ha_id"]:
        r["kopie"] = copy.deepcopy(e)
        del sp["geraete"][e["id"]]
        L._gruppen_pruefen(sp, {e["gruppe"]})
        return f"„{name}“ ist wieder aus der Geräteliste entfernt."
    e["doks"] = [x for x in e["doks"] if x != r["dok"] or not r["dok"]]
    e["dokumente"] = andere_doks
    for k, f in (r.get("felder") or {}).items():
        if e.get(k) == f["nachher"]:  # inzwischen von Hand Geändertes bleibt
            e[k] = f["vorher"]
    e["geaendert"] = zeit
    if war == "angelegt":
        return f"Das Dokument hängt nicht mehr an „{name}“. Das Gerät bleibt – es hat noch andere Angaben oder Dokumente."
    return f"Das Dokument hängt nicht mehr an „{name}“, daraus ergänzte Angaben sind wieder leer."


def verarbeiten(sp: dict[str, Any], d: dict[str, Any], zeit: str) -> dict[str, Any]:
    """Dienst ``geraete_erkannt``: geraete [{name, hersteller, modell, seriennummer, …, sicherheit}] eines Dokuments."""
    dok, pid = _dok(d)
    if not dok and not pid:
        return {"ok": False, "fehler": "Welches Dokument? (dokument oder paperless_id fehlt)"}
    liste = [g for g in (d.get("geraete") if isinstance(d.get("geraete"), list) else [])
             if isinstance(g, dict) and L.txt(g.get("name") or g.get("modell"))][:MAX_JE_DOKUMENT]
    allein = len(liste) == 1
    kopf = {"dok": dok, "pid": pid, "titel": L.txt(d.get("titel"), 200), "typ": L.txt(d.get("art"), 80),
            "absender": L.txt(d.get("absender"), 100), "datum": L.datum_sauber(d.get("datum"))}
    frueher = {k: r for k, r in sp["erkannt"].items() if _gehoert(r, dok, pid)}
    benutzt: set[str] = set()
    eigene: set[str] = set()  # gerade aus diesem Dokument angelegt – kein „gibt es eventuell schon“
    texte = []
    for nr, g in enumerate(liste):
        w = werte(g, d, allein)
        if not w.get("name"):
            continue
        sicher = L.txt(g.get("sicherheit"), 10).lower() == "hoch"
        alt = _frueher(frueher, benutzt, w, allein)
        if alt:
            benutzt.add(alt)
            r = frueher[alt]
            if r["status"] == "frage":
                r.update(kopf, werte=w)
            elif r["status"] != "nein" and r.get("gid") not in sp["geraete"]:
                r.update(status="nein", war="frage", zeit=zeit)  # vom Nutzer gelöscht: nicht wieder anlegen
            texte.append(_text(sp, r))
            continue
        key = "e" + hashlib.sha256(f"{dok}|{pid}|{nr}|{w['name']}|{zeit}".encode()).hexdigest()[:14]
        r = {**kopf, "werte": w, "status": "frage", "gid": "", "grund": "", "zeit": zeit}
        art, gid, grund = _einordnen(sp, w, sicher, dok, pid, allein, eigene)
        r["grund"] = grund
        sp["erkannt"][key] = r
        benutzt.add(key)
        if art == "gleich":
            _verknuepfen(sp, r, gid, zeit)
        elif art == "neu":
            if fehler := _anlegen(sp, r, zeit):
                r["grund"] = fehler
            else:
                eigene.add(r["gid"])
        texte.append(_text(sp, r))
    for k, r in frueher.items():  # neu ausgewertet, jetzt kein Gerät mehr: offene Frage fällt weg
        if k not in benutzt and r["status"] == "frage":
            sp["erkannt"].pop(k, None)
    return {"ok": True, "anzahl": len(texte), "text": " ".join(texte)[:400]}


def _frueher(frueher: dict[str, dict[str, Any]], benutzt: set[str], w: dict[str, Any], allein: bool) -> str:
    frei = {k: r for k, r in frueher.items() if k not in benutzt}
    sn = L.nummer(w.get("seriennummer"))
    for k, r in frei.items():
        if len(sn) >= 5 and L.nummer(r["werte"].get("seriennummer")) == sn:
            return k
    name = L.txt(w["name"]).casefold()
    for k, r in frei.items():
        if L.txt(r["werte"]["name"]).casefold() == name:
            return k
    beste = max(((L._aehnlich(_name_woerter(w), _name_woerter(r["werte"])), k) for k, r in frei.items()), default=(0.0, ""))
    if beste[0] >= AEHNLICH_AB:
        return beste[1]
    return next(iter(frei)) if allein and len(frueher) == 1 and frei else ""


def _text(sp: dict[str, Any], r: dict[str, Any]) -> str:
    name = r["werte"]["name"]
    if r["status"] == "angelegt":
        return f"Gerät „{name}“ erkannt – stand noch nicht in der Geräteliste, deshalb automatisch angelegt."
    if r["status"] == "verknuepft":
        e = sp["geraete"].get(r["gid"])
        return f"Gerät „{e['name'] if e else name}“ gab es schon – Dokument angehängt."
    if r["status"] == "nein":
        return f"„{name}“: nicht als Gerät übernommen."
    return f"Gerät „{name}“ erkannt – wartet auf deine Antwort."


def von_hand_uebernommen(sp: dict[str, Any], d: dict[str, Any]) -> None:
    """Knopf „Als Gerät übernehmen“: offene Fragen und ein früheres „war kein Gerät“ zu diesem Dokument sind überholt."""
    dok, pid = _dok(d)
    for k in [k for k, r in sp["erkannt"].items() if _gehoert(r, dok, pid) and r["status"] in ("frage", "nein")]:
        sp["erkannt"].pop(k)


# ---------------------------------------------------------------- Zu entscheiden (Karte des peBs Assistenten)

def _paar(r: dict[str, Any], e: dict[str, Any]) -> list[dict[str, Any]]:
    """Ab 2.11.0: das neue und das vorhandene Gerät direkt unter der Frage (Feld paar, peBs Assistent ab 1.91.0) –
    abweichende Angaben hervorgehoben. Vom vorhandenen das erste Dokument, das nicht das neue ist."""
    w = r["werte"]

    def angaben(x: dict[str, Any], y: dict[str, Any]) -> list[list[Any]]:
        aus = []
        for f, n in (("hersteller", "Hersteller"), ("modell", "Modell"), ("seriennummer", "Seriennummer"),
                     ("kaufdatum", "Kaufdatum"), ("haendler", "Händler"), ("standort", "Standort")):
            if x.get(f):
                wert = L.de_datum(x[f]) if f == "kaufdatum" else str(x[f])
                aus.append([n, wert, bool(y.get(f)) and L.txt(x[f]).casefold() != L.txt(y[f]).casefold()])
        return aus

    alt: dict[str, Any] = {"titel": "Schon in der Geräteliste", "text": e["name"], "angaben": angaben(e, w)}
    if dok := next((x for x in e["dokumente"] if x["paperless_id"] != r.get("pid")), None):
        alt["paperless_id"] = dok["paperless_id"]
    elif anderes := next((x for x in e["doks"] if x != r.get("dok")), None):
        alt["dokument"] = anderes
    return [{"titel": "Aus dem neuen Dokument", "text": w["name"], "angaben": angaben(w, e),
             "paperless_id": r.get("pid"), "dokument": r.get("dok") or None}, alt]


def offen(sp: dict[str, Any]) -> list[dict[str, Any]]:
    eintraege = []
    for key, r in sorted(sp["erkannt"].items(), key=lambda kv: str(kv[1].get("zeit") or ""), reverse=True):
        if r["status"] != "frage":
            continue
        w = r["werte"]
        k = kandidaten(sp, w)
        aktionen = []
        if k:
            e = sp["geraete"][k[0][1]]
            teile = [e["hersteller"], e["modell"], f"SN {e['seriennummer']}" if e["seriennummer"] else "",
                     f"gekauft {L.de_datum(e['kaufdatum'])}" if e["kaufdatum"] else ""]
            hinweis = (f"Das gibt es eventuell schon: „{e['name']}“"
                       f"{' (' + ', '.join(t for t in teile if t) + ')' if any(teile) else ''}. Ja hängt das Dokument an dieses Gerät.")
            aktionen.append({"key": "gleich", "name": "Ja, dasselbe", "icon": "mdi:link-variant", "haupt": True})
        else:
            hinweis = f"In der Geräteliste steht nichts Ähnliches. {r.get('grund') or ''}".strip()
        aktionen.append({"key": "neu", "name": "Nein, neues Gerät anlegen" if k else "Neues Gerät anlegen",
                         "icon": "mdi:plus", "haupt": not k})
        aktionen.append({"key": "anderes", "name": "Ist ein anderes Gerät", "icon": "mdi:format-list-bulleted",
                         "formular": True})
        aktionen.append({"key": "kein", "name": "War kein Gerät", "icon": "mdi:close"})
        eintraege.append({
            "id": key, "titel": f"Ist das doppelt? {w['name']}" if k else w["name"],
            **({"paar": _paar(r, sp["geraete"][k[0][1]])} if k else {}), "datum": r.get("datum"), "unter": r.get("titel") or "", "hinweis": hinweis,
            "betrag": w.get("kaufpreis") if isinstance(w.get("kaufpreis"), (int, float)) else None,
            "paperless_id": r.get("pid"), "dokument": r.get("dok") or None, "aktionen": aktionen,
            "felder": [{"key": "geraet", "name": "Gerät", "typ": "auswahl", "pflicht": True,
                        "wert": k[0][1] if k else "", "optionen": wahl(sp, w)}],
            "tabelle_titel": "Aus dem Dokument gelesen",
            "tabelle": [] if k else [{"name": n, "wert": str(w[f])} for f, n in (
                ("hersteller", "Hersteller"), ("modell", "Modell"), ("seriennummer", "Seriennummer"),
                ("kaufdatum", "Kaufdatum"), ("haendler", "Händler")) if w.get(f)]})
    return [{"key": GRUPPE, "titel": "Geräte aus Dokumenten", "icon": "mdi:devices", "leer": "Keine offenen Geräte.",
             "text": "Geräte, die ein Dokument nennt und die es eventuell schon gibt oder bei denen Claude nicht sicher "
                     "ist. Eindeutig neue legt die Geräteverwaltung selbst an, eindeutig vorhandene bekommen das "
                     "Dokument angehängt – beides lässt sich im Dokument zurücknehmen.",
             "eintraege": eintraege, "verworfen": []}]


def wahl(sp: dict[str, Any], w: dict[str, Any]) -> list[dict[str, str]]:
    """Geräte zur Auswahl: ähnliche zuerst, dann alphabetisch."""
    vorne = [gid for _x, gid in kandidaten(sp, w)]
    rest = sorted((e for e in sp["geraete"].values() if e["id"] not in vorne and not e["archiviert"]),
                  key=lambda e: e["name"].casefold())
    alle = [*(sp["geraete"][g] for g in vorne), *rest][:MAX_WAHL]
    return [{"wert": e["id"], "name": " · ".join(x for x in (e["name"], e["standort"], e["seriennummer"]) if x)[:120]}
            for e in alle]


def entscheiden(sp: dict[str, Any], d: dict[str, Any], zeit: str) -> dict[str, Any]:
    r = sp["erkannt"].get(L.txt(d.get("id"), 60))
    if r is None or r["status"] != "frage":
        return {"ok": False, "fehler": "Das ist schon entschieden."}
    aktion = L.txt(d.get("aktion"), 20)
    if aktion == "kein":
        return {"ok": True, "text": _loesen(sp, r, "", zeit)}
    if aktion == "gleich":
        k = kandidaten(sp, r["werte"])
        return _setzen(sp, r, k[0][1] if k else "", zeit)
    if aktion == "anderes":
        return _setzen(sp, r, L.txt((d.get("werte") or {}).get("geraet"), 20), zeit)
    if aktion == "neu":
        return _setzen(sp, r, "neu", zeit)
    return {"ok": False, "fehler": f"Unbekannte Aktion „{aktion}“."}


def _setzen(sp: dict[str, Any], r: dict[str, Any], ziel: str, zeit: str) -> dict[str, Any]:
    if ziel == "neu":
        fehler = _anlegen(sp, r, zeit)
        return {"ok": False, "fehler": fehler} if fehler else {"ok": True, "text": f"„{r['werte']['name']}“ angelegt."}
    if ziel not in sp["geraete"]:
        return {"ok": False, "fehler": "Das Gerät gibt es nicht mehr."}
    _verknuepfen(sp, r, ziel, zeit)
    return {"ok": True, "text": f"Dokument an „{sp['geraete'][ziel]['name']}“ gehängt."}


# ---------------------------------------------------------------- Korrigieren aus dem peBs Assistenten

def korrektur(sp: dict[str, Any], d: dict[str, Any], zeit: str) -> tuple[dict[str, Any], bool]:
    """Dienst ``verbund_korrektur`` (docs/verbund.md im Repo des Assistenten) → (Antwort, geändert)."""
    dok, pid = _dok(d)
    aktion = L.txt(d.get("aktion"), 20) or "stand"
    recs = {k: r for k, r in sp["erkannt"].items() if _gehoert(r, dok, pid)}
    bekannt = {r.get("gid") for r in recs.values() if r["status"] in ("angelegt", "verknuepft")}
    hand = {f"g:{e['id']}": e for e in sp["geraete"].values() if e["id"] not in bekannt and _haengt(e, dok, pid)}
    if aktion == "stand":
        return {"ok": True, "name": NAME, "karte": KARTE_TYP, "parameter": PARAM, "annehmen": "direkt",
                "annehmen_text": "Als Gerät anlegen", "posten": [
                    *(_posten(sp, k, r) for k, r in recs.items()),
                    *({"id": k, "treffer": e["id"], "titel": e["name"], "text": "", "weg": False,
                       "weg_text": "Gehört nicht dazu", "wahl_titel": "Anderes Gerät", "wahl": wahl(sp, e),
                       "aktuell": e["id"]} for k, e in hand.items())]}, False
    if aktion == "annehmen":
        for r in recs.values():
            if r["status"] == "nein":  # von Hand doch gewollt: das frühere „war kein Gerät“ zurücknehmen
                return _zurueck(sp, r, zeit), True
        g = L.aus_dokument(d.get("angaben") if isinstance(d.get("angaben"), dict) else {})
        if not g.get("name"):
            return {"ok": False, "fehler": "In dem Dokument steht kein Gerät."}, False
        erg = verarbeiten(sp, {**(d.get("angaben") or {}), "dokument": dok, "paperless_id": pid,
                               "geraete": [{**{k: v for k, v in g.items() if k in _FELDER}, "sicherheit": "hoch"}]}, zeit)
        return erg, bool(erg.get("ok"))
    key = L.txt(d.get("id"), 60)
    if key in hand:
        e = hand[key]
        r = {"dok": dok, "pid": pid, "titel": "", "typ": "", "absender": "", "datum": None, "status": "verknuepft",
             "gid": e["id"], "grund": "", "zeit": zeit, "felder": {}, "werte": {"name": e["name"]}}
        if alt := next((x for x in e["dokumente"] if x["paperless_id"] == pid), None):
            r.update(titel=alt["titel"], typ=alt.get("typ") or "", absender=alt.get("korrespondent") or "",
                     datum=alt.get("datum"))
        key = "e" + hashlib.sha256(f"{dok}|{pid}|{key}|{zeit}".encode()).hexdigest()[:14]
        sp["erkannt"][key] = r
    r = sp["erkannt"].get(key)
    if r is None or not _gehoert(r, dok, pid):
        return {"ok": False, "fehler": "Diesen Eintrag gibt es nicht mehr."}, False
    if aktion == "weg":
        return ({"ok": True, "text": _loesen(sp, r, key, zeit)}, True) if r["status"] != "nein" else \
            ({"ok": True, "text": "War schon entfernt."}, False)
    if aktion == "zurueck":
        return _zurueck(sp, r, zeit), True
    if aktion == "aendern":
        ziel = L.txt(d.get("wert"), 20)
        if ziel != "neu" and ziel not in sp["geraete"]:
            return {"ok": False, "fehler": "Das Gerät gibt es nicht mehr."}, False
        if ziel == r.get("gid") and r["status"] in ("angelegt", "verknuepft"):
            return {"ok": True, "text": "Ist schon dieses Gerät."}, False
        if r["status"] in ("angelegt", "verknuepft"):
            _loesen(sp, r, key, zeit)
        return _setzen(sp, r, ziel, zeit), True
    return {"ok": False, "fehler": f"Unbekannte Aktion „{aktion}“."}, False


def _posten(sp: dict[str, Any], key: str, r: dict[str, Any]) -> dict[str, Any]:
    st, name = r["status"], r["werte"]["name"]
    e = sp["geraete"].get(r.get("gid") or "")
    if st in ("angelegt", "verknuepft") and e is None:
        return {"id": key, "titel": name, "text": "in der Geräteliste gelöscht", "weg": True}
    if st == "nein":
        return {"id": key, "titel": name, "text": "nicht als Gerät übernommen", "weg": True}
    if st == "frage":
        return {"id": key, "titel": name, "text": "Gerät erkannt – wartet auf deine Antwort", "offen": True, "weg": False,
                "weg_text": "War kein Gerät", "wahl_titel": "Ist dieses Gerät",
                "wahl": [{"wert": "neu", "name": "Neues Gerät anlegen"}, *wahl(sp, r["werte"])], "aktuell": ""}
    text = ("Gerät erkannt – stand noch nicht in der Geräteliste, deshalb automatisch angelegt" if st == "angelegt" else
            "gab es schon – Dokument angehängt" + (f" ({r['grund']})" if r.get("grund") else ""))
    liste = wahl(sp, r["werte"])
    if st == "verknuepft":
        liste.insert(0, {"wert": "neu", "name": "Neues Gerät anlegen"})
    return {"id": key, "treffer": e["id"], "titel": e["name"], "text": text, "weg": False, "weg_text": "War kein Gerät",
            "wahl_titel": "Ist ein anderes Gerät", "wahl": liste, "aktuell": e["id"]}


def _zurueck(sp: dict[str, Any], r: dict[str, Any], zeit: str) -> dict[str, Any]:
    """„Rückgängig“ nach „war kein Gerät“."""
    if r["status"] != "nein":
        return {"ok": True, "text": "Ist schon übernommen."}
    kopie = L.geraet_sauber(r.get("kopie"))
    if kopie and kopie["id"] not in sp["geraete"]:
        if kopie["gruppe"] not in sp["gruppen"]:
            kopie["gruppe"] = ""
        sp["geraete"][kopie["id"]] = kopie
        r.update(status="angelegt", gid=kopie["id"], zeit=zeit)
        r.pop("kopie", None)
        return {"ok": True, "text": f"„{kopie['name']}“ steht wieder in der Geräteliste."}
    if r.get("war") in ("verknuepft", "angelegt") and r.get("gid") in sp["geraete"]:
        _verknuepfen(sp, r, r["gid"], zeit)
        return {"ok": True, "text": f"Das Dokument hängt wieder an „{sp['geraete'][r['gid']]['name']}“."}
    r.update(status="frage", gid="", zeit=zeit)
    return {"ok": True, "text": "Die Frage dazu steht wieder unter „Zu entscheiden“."}
