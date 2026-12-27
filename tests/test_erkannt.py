"""Geräte aus Dokumenten: anlegen, wiederfinden, fragen, zurücknehmen (ab 2.10.0). Alles erfunden."""

import asyncio
import copy

from conftest import ZEIT
from test_kern import _dienst, _einrichten

from custom_components.pebs_geraeteverwaltung import erkannt as E
from custom_components.pebs_geraeteverwaltung import logik as L

RECHNUNG = {"dokument": "d1a2b", "paperless_id": 41, "titel": "Rechnung Musterhandel", "art": "Rechnung",
            "absender": "Musterhandel", "datum": "2026-12-01", "eckdaten": [{"name": "Bestellnummer", "wert": "M-1000-22"}]}
SAUGER = {"name": "Staubsauger Mustermarke XS 100", "hersteller": "Mustermarke", "modell": "XS 100",
          "seriennummer": "SN-0001-XY", "kaufpreis": "199,00", "sicherheit": "hoch"}


def _mit(*geraete, **mehr):
    return {**RECHNUNG, **mehr, "geraete": list(geraete)}


def _sp():
    return L.speicher_sauber({})


def _stand(sp, dok=RECHNUNG):
    return E.korrektur(sp, {**dok, "aktion": "stand"}, ZEIT)[0]["posten"]


def test_neu_wird_angelegt_und_zurueckgenommen():
    sp = _sp()
    r = E.verarbeiten(sp, _mit(SAUGER), ZEIT)
    assert r["ok"] and "automatisch angelegt" in r["text"]
    e = next(iter(sp["geraete"].values()))
    assert (e["haendler"], e["kaufdatum"], e["hersteller"], e["kaufpreis"]) == (
        "Musterhandel", "2026-12-01", "Mustermarke", 199.0)
    assert e["dokumente"][0]["paperless_id"] == 41 and e["doks"] == ["d1a2b"] and e["quelle"] == "dokument"
    E.verarbeiten(sp, _mit(SAUGER), ZEIT)  # neu ausgewertet: nicht doppelt
    assert len(sp["geraete"]) == 1
    p = _stand(sp)[0]
    assert p["treffer"] == e["id"] and p["weg_text"] == "War kein Gerät" and "automatisch angelegt" in p["text"]
    vorher = copy.deepcopy(e)
    r, geaendert = E.korrektur(sp, {**RECHNUNG, "aktion": "weg", "id": p["id"]}, ZEIT)
    assert r["ok"] and geaendert and not sp["geraete"] and _stand(sp)[0]["weg"]
    E.verarbeiten(sp, _mit(SAUGER), ZEIT)  # „war kein Gerät“ gilt auch nach dem neuen Auswerten
    assert not sp["geraete"]
    sp = L.speicher_sauber(copy.deepcopy(sp))  # übersteht das Speichern
    r, _g = E.korrektur(sp, {**RECHNUNG, "aktion": "zurueck", "id": p["id"]}, ZEIT)
    assert r["ok"] and sp["geraete"][vorher["id"]] == vorher


def test_vorhandenes_wird_verknuepft_und_wieder_geloest():
    sp = _sp()
    gid = L.geraet_setzen(sp, {"name": "Sauger Keller", "seriennummer": "SN 0001 XY", "haendler": "Laden"}, ZEIT)["id"]
    r = E.verarbeiten(sp, _mit(SAUGER), ZEIT)
    e = sp["geraete"][gid]
    assert "gab es schon" in r["text"] and len(sp["geraete"]) == 1
    assert e["haendler"] == "Laden" and e["kaufdatum"] == "2026-12-01" and e["name"] == "Sauger Keller"
    e["modell"] = "von Hand geändert"
    r, _g = E.korrektur(sp, {**RECHNUNG, "aktion": "weg", "id": _stand(sp)[0]["id"]}, ZEIT)
    e = sp["geraete"][gid]
    assert r["ok"] and not e["dokumente"] and e["kaufdatum"] is None and e["modell"] == "von Hand geändert"


def test_aehnliches_und_unsicheres_wird_gefragt():
    sp = _sp()
    gid = L.geraet_setzen(sp, {"name": "Mustermarke Staubsauger", "modell": "XS-100"}, ZEIT)["id"]
    ohne_sn = {k: v for k, v in SAUGER.items() if k != "seriennummer"}
    E.verarbeiten(sp, _mit(ohne_sn, {"name": "Beispielkabel", "sicherheit": "mittel"}), ZEIT)
    assert len(sp["geraete"]) == 1
    offen = {x["titel"]: x for x in E.offen(sp)[0]["eintraege"]}
    frage = offen["Ist das doppelt? " + SAUGER["name"]]
    assert "eventuell schon" in frage["hinweis"] and frage["aktionen"][0]["key"] == "gleich"
    assert frage["paperless_id"] == 41 and frage["felder"][0]["optionen"][0]["wert"] == gid
    assert [a["key"] for a in offen["Beispielkabel"]["aktionen"]] == ["neu", "anderes", "kein"]
    assert E.entscheiden(sp, {"id": frage["id"], "aktion": "gleich"}, ZEIT)["ok"]
    assert sp["geraete"][gid]["dokumente"][0]["paperless_id"] == 41
    assert E.entscheiden(sp, {"id": offen["Beispielkabel"]["id"], "aktion": "kein"}, ZEIT)["ok"]
    assert not E.offen(sp)[0]["eintraege"] and len(sp["geraete"]) == 1
    assert not E.entscheiden(sp, {"id": frage["id"], "aktion": "neu"}, ZEIT)["ok"]  # schon entschieden
    r, _g = E.korrektur(sp, {**RECHNUNG, "aktion": "aendern", "id": frage["id"], "wert": "neu"}, ZEIT)
    assert r["ok"] and len(sp["geraete"]) == 2 and not sp["geraete"][gid]["dokumente"]


def test_andere_seriennummer_ist_ein_anderes_geraet():
    sp = _sp()
    L.geraet_setzen(sp, {"name": SAUGER["name"], "seriennummer": "SN-0002-XY"}, ZEIT)
    E.verarbeiten(sp, _mit(SAUGER), ZEIT)
    assert len(sp["geraete"]) == 2


def test_mehrere_gleiche_in_einem_dokument_und_geloeschtes():
    sp = _sp()
    E.verarbeiten(sp, _mit({**SAUGER, "seriennummer": "SN-0001"}, {**SAUGER, "seriennummer": "SN-0002"}), ZEIT)
    assert len(sp["geraete"]) == 2
    L.geraet_aktion(sp, next(iter(sp["geraete"])), "loeschen", ZEIT)
    E.verarbeiten(sp, _mit({**SAUGER, "seriennummer": "SN-0001"}, {**SAUGER, "seriennummer": "SN-0002"}), ZEIT)
    assert len(sp["geraete"]) == 1  # von Hand gelöscht: kommt nicht wieder


def test_geraet_mit_weiterem_dokument_bleibt():
    sp = _sp()
    E.verarbeiten(sp, _mit(SAUGER), ZEIT)
    E.verarbeiten(sp, _mit(SAUGER, dokument="d9z9z", paperless_id=42, art="Handbuch", titel="Handbuch"), ZEIT)
    assert len(sp["geraete"]) == 1
    r, _g = E.korrektur(sp, {**RECHNUNG, "aktion": "weg", "id": _stand(sp)[0]["id"]}, ZEIT)
    e = next(iter(sp["geraete"].values()))
    assert r["ok"] and "bleibt" in r["text"] and [d["paperless_id"] for d in e["dokumente"]] == [42]


def test_von_hand_angehaengtes_loesen_und_annehmen():
    sp = _sp()
    a = L.geraet_setzen(sp, {"name": "Beispiel A"}, ZEIT)["id"]
    b = L.geraet_setzen(sp, {"name": "Beispiel B"}, ZEIT)["id"]
    L.dokument_setzen(sp, {"id": a, "paperless_id": 41, "titel": "Rechnung"}, ZEIT)
    p = _stand(sp)[0]
    assert p["treffer"] == a and p["weg_text"] == "Gehört nicht dazu"
    r, _g = E.korrektur(sp, {**RECHNUNG, "aktion": "aendern", "id": p["id"], "wert": b}, ZEIT)
    assert r["ok"] and not sp["geraete"][a]["dokumente"] and sp["geraete"][b]["dokumente"]
    neu = {"dokument": "d7x7x", "paperless_id": 77, "aktion": "annehmen",
           "angaben": {"titel": "Typenschild", "eckdaten": [{"name": "Modell", "wert": "ZZ 900"}]}}
    r, geaendert = E.korrektur(sp, neu, ZEIT)
    assert r["ok"] and geaendert and len(sp["geraete"]) == 3
    assert not E.korrektur(sp, {**RECHNUNG, "aktion": "weg", "id": "gibtsnicht"}, ZEIT)[0]["ok"]


def test_dienste(hass):
    async def los():
        await _einrichten(hass)
        assert (await _dienst(hass, "geraete_erkannt", _mit(SAUGER)))["ok"]
        assert (await _dienst(hass, "assistent_offen"))["gruppen"][0]["eintraege"] == []
        st = await _dienst(hass, "verbund_korrektur", RECHNUNG)
        assert st["ok"] and st["posten"][0]["wahl"]
        treffer = (await _dienst(hass, "verbund_suchen", {"bezuege": ["paperless:41"]}))["treffer"]
        assert treffer[0]["id"] == st["posten"][0]["treffer"]
        assert not (await _dienst(hass, "verbund_korrektur", {**RECHNUNG, "aktion": "weg"}, "gast"))["ok"]
        assert (await _dienst(hass, "verbund_korrektur", {**RECHNUNG, "aktion": "weg", "id": st["posten"][0]["id"]}))["ok"]
        assert (await _dienst(hass, "daten"))["geraete"] == []

    asyncio.run(los())


def test_frage_zeigt_beide_geraete():
    """Ab 2.11.0: neues und vorhandenes Gerät direkt unter der Frage, Abweichendes hervorgehoben."""
    sp = _sp()
    gid = L.geraet_setzen(sp, {"name": "Staubsauger Mustermarke XS 100", "modell": "XS 100", "haendler": "Laden"}, ZEIT)["id"]
    sp["geraete"][gid]["dokumente"] = [L.dokument_sauber({"paperless_id": 7, "titel": "Alt"})]
    E.verarbeiten(sp, _mit({**SAUGER, "seriennummer": ""}), ZEIT)
    (e,) = E.offen(sp)[0]["eintraege"]
    neu, alt = e["paar"]
    assert e["titel"].startswith("Ist das doppelt?") and neu["paperless_id"] == 41 and alt["paperless_id"] == 7
    assert ["Händler", "Laden", True] in alt["angaben"] and ["Modell", "XS 100", False] in neu["angaben"]
