"""Regeln ohne Home Assistant."""

from conftest import HEUTE, ZEIT

from custom_components.pebs_geraeteverwaltung import logik as L

HA = [{"ha_id": "h1", "name": "Musterdose", "macs": ["00:11:22:33:44:55"], "hersteller": "Muster", "modell": "MD 1",
       "artikelnummer": "", "seriennummer": "MU-12345", "firmware": "2.0", "web_url": "http://192.0.2.5",
       "standort": "Küche", "integration": "muster"}]
NETZ = {"00:11:22:33:44:55": {"ip": "192.0.2.5", "name": "musterdose", "online": True},
        "02:11:22:33:44:66": {"ip": "192.0.2.6", "name": "handy", "online": False}}
DOK = {"dokument": "d1a2b3", "paperless_id": 41, "titel": "Muster Solar 8.0 – Systeminformation", "absender": "Muster",
       "art": "Systembericht", "datum": "2026-11-21", "eckdaten": [
           {"name": "Gerät", "wert": "Muster Solar 8.0"}, {"name": "Seriennummer", "wert": "99887766"},
           {"name": "Artikelnummer", "wert": "4,210,000"}, {"name": "Softwareversion", "wert": "1.2.3"},
           {"name": "Nennleistung", "wert": "8.000 W"}, {"name": "IP-Adresse", "wert": "automatisch"}],
       "zusammenfassung": "Bericht des PV-Wechselrichters."}


def test_adressen():
    assert L.mac_sauber("00-11-22-aa-bb-cc") == "00:11:22:AA:BB:CC" and L.mac_sauber("00:11") == ""
    assert L.mac_wechselnd("02:11:22:33:44:66") and not L.mac_wechselnd("00:11:22:33:44:55")
    assert L.ip_sauber("192.0.2.300") == "" and L.ip_sauber("fe80::1%eth0") == "fe80::1"
    assert L.url_sauber("javascript:alert(1)") == "" and L.url_sauber("http://u:p@example.org") == ""
    assert L.url_sauber("example.org/a.pdf") == "https://example.org/a.pdf"


def test_speichern_pruefen_und_laden():
    sp = L.speicher_sauber({})
    assert not L.geraet_setzen(sp, {"name": ""}, ZEIT)["ok"]
    assert "IP-Adresse" in L.geraet_setzen(sp, {"name": "x", "ip": "abc"}, ZEIT)["fehler"]
    assert not L.geraet_setzen(sp, {"name": "x", "kaufdatum": "31.02.2026"}, ZEIT)["ok"] and not sp["geraete"]
    r = L.geraet_setzen(sp, {"name": "Pumpe", "kaufpreis": "1.299,00", "weitere": [{"name": "A", "wert": "1"}]}, ZEIT)
    assert L.speicher_sauber(sp) == sp and sp["geraete"][r["id"]]["kaufpreis"] == 1299
    L.geraet_setzen(sp, {"id": r["id"], "kaufpreis": ""}, ZEIT)
    assert sp["geraete"][r["id"]]["kaufpreis"] is None and sp["geraete"][r["id"]]["weitere"]


def test_aus_dokument_neu_und_ergaenzen():
    sp = L.speicher_sauber({})
    r = L.dokument_uebernehmen(sp, DOK, ZEIT)
    e = sp["geraete"][r["id"]]
    assert r["neu"] and (e["name"], e["hersteller"], e["modell"]) == ("Muster Solar 8.0", "Muster", "Solar 8.0")
    assert (e["seriennummer"], e["artikelnummer"], e["firmware"]) == ("99887766", "4,210,000", "1.2.3")
    assert e["bereich"] == "PV-Anlage" and e["dokumente"][0]["art"] == "protokoll" and e["doks"] == ["d1a2b3"]
    assert {"name": "IP-Adresse", "wert": "automatisch"} in e["weitere"] and e["ip"] == ""  # nichts geht verloren
    L.geraet_setzen(sp, {"id": r["id"], "name": "Mein Wechselrichter", "firmware": "9"}, ZEIT)
    nochmal = L.dokument_uebernehmen(sp, {**DOK, "dokument": "d9", "paperless_id": 42, "absender": "Musterhandel",
                                          "art": "Rechnung", "eckdaten": [{"name": "Seriennummer", "wert": "9988 7766"},
                                                                          {"name": "Kaufpreis", "wert": "2.100,00 €"}]}, ZEIT)
    assert not nochmal["neu"] and nochmal["id"] == r["id"] and len(sp["geraete"]) == 1
    e = sp["geraete"][r["id"]]
    assert (e["name"], e["firmware"], e["kaufpreis"], e["haendler"]) == ("Mein Wechselrichter", "9", 2100, "Musterhandel")


def test_vorschlaege_zusammengefasst_uebernehmen_verwerfen():
    sp = L.speicher_sauber({})
    v = L.vorschlaege_bilden(sp, HA, NETZ)
    assert [x["key"] for x in v] == ["ha:h1", "mac:02:11:22:33:44:66"] and v[1]["wechselnd"]
    assert v[0]["werte"]["ip"] == "192.0.2.5"
    r = L.vorschlag_entscheiden(sp, v, {"key": "ha:h1", "aktion": "uebernehmen"}, ZEIT)
    L.vorschlag_entscheiden(sp, v, {"key": "mac:02:11:22:33:44:66", "aktion": "verwerfen"}, ZEIT)
    assert not L.vorschlaege_bilden(sp, HA, NETZ)
    x = L.auswerten(sp, HA, NETZ, [], HEUTE)["geraete"][0]
    assert x["live"] == {"ha": True, "firmware": "2.0", "ip": "192.0.2.5", "netzname": "musterdose", "online": True}
    L.geraet_aktion(sp, r["id"], "loeschen", ZEIT)
    assert not L.vorschlaege_bilden(sp, HA, NETZ)  # gelöscht: kommt nicht von selbst wieder
    L.vorschlag_entscheiden(sp, [], {"aktion": "wieder"}, ZEIT)
    assert len(L.vorschlaege_bilden(sp, HA, NETZ)) == 2


def test_vorschlag_mit_vorhandenem_verknuepfen():
    sp = L.speicher_sauber({})
    r = L.geraet_setzen(sp, {"name": "Dose", "seriennummer": "mu12345", "standort": "Bad"}, ZEIT)
    v = L.vorschlaege_bilden(sp, HA, {})
    assert v[0]["gleich"] == r["id"]
    L.vorschlag_entscheiden(sp, v, {"key": "ha:h1", "aktion": "uebernehmen", "zu": r["id"]}, ZEIT)
    e = sp["geraete"][r["id"]]
    assert len(sp["geraete"]) == 1 and (e["name"], e["standort"], e["hersteller"]) == ("Dose", "Bad", "Muster")
    assert not L.vorschlaege_bilden(sp, HA, {})


def test_kaufdaten_aus_garantie():
    sp = L.speicher_sauber({})
    a = L.geraet_setzen(sp, {"name": "Muster Bohrer BX 200", "haendler": "Eigener"}, ZEIT)["id"]
    b = L.geraet_setzen(sp, {"name": "Lampe", "seriennummer": "SN-55555"}, ZEIT)["id"]
    g = [{"id": "g1", "artikel": "Muster Akku Bohrer BX 200 blau", "kaufpreis": 100.0, "menge": 2, "belege": 1,
          "kaufdatum": "2026-01-02", "haendler": "Musterhandel", "ende": "2028-01-02", "seriennummer": ""},
         {"id": "g2", "artikel": "Leuchte", "kaufpreis": 9.0, "seriennummer": "sn55555", "ende": None}]
    x = {y["id"]: y for y in L.auswerten(sp, [], {}, g, HEUTE)["geraete"]}
    assert x[a]["garantie"] is None and [m["id"] for m in x[a]["garantie_moeglich"]] == ["g1"]  # nur Vorschlag
    assert x[b]["garantie"]["id"] == "g2" and x[b]["kauf"]["kaufpreis"] == 9  # Seriennummer: sicher
    L.geraet_setzen(sp, {"id": a, "garantie_id": "g1"}, ZEIT)
    erg = L.auswerten(sp, [], {}, g, HEUTE)
    x = next(y for y in erg["geraete"] if y["id"] == a)
    assert x["kauf"]["kaufpreis"] == 50 and x["kauf"]["haendler"] == "Eigener" and x["kauf"]["garantie_laeuft"]
    assert "Rechnung" not in x["fehlt"] and erg["zaehler"]["wert"] == 59
    ohne = L.ohne_garantie(erg)
    y = next(y for y in ohne["geraete"] if y["id"] == a)
    assert y["kauf"]["kaufpreis"] is None and y["kauf"]["haendler"] == "Eigener" and ohne["zaehler"]["wert"] == 0
    assert not y["kauf"]["garantie_laeuft"] and x["kauf"]["garantie_laeuft"]


def test_verbund():
    sp = L.speicher_sauber({})
    L.dokument_uebernehmen(sp, DOK, ZEIT)
    liste = L.auswerten(sp, [], {}, [], HEUTE)["geraete"]
    t = L.verbund_suchen(liste, ["paperless:41"], "custom:k")
    assert t[0]["bezug"] == "paperless:41" and t[0]["link"]["parameter"] == {"pebs_geraet": liste[0]["id"]}
    assert L.verbund_suchen(liste, ["dokument:d1a2b3"], "k") and not L.verbund_suchen(liste, ["paperless:4"], "k")
