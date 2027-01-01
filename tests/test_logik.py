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
    assert L.ip_aus_url("http://192.0.2.5:80/x") == "192.0.2.5" and L.ip_aus_url("http://geraet.local") == ""
    assert L.url_sauber("javascript:alert(1)") == "" and L.url_sauber("http://u:p@example.org") == ""
    assert L.url_sauber("example.org/a.pdf") == "https://example.org/a.pdf"


def test_speichern_pruefen_und_laden():
    sp = L.speicher_sauber({})
    assert not L.geraet_setzen(sp, {"name": ""}, ZEIT)["ok"]
    assert not L.geraet_setzen(sp, {"name": "x", "kaufdatum": "31.02.2026"}, ZEIT)["ok"] and not sp["geraete"]
    r = L.geraet_setzen(sp, {"name": "Pumpe", "kaufpreis": "1.299,00", "weitere": [{"name": "A", "wert": "1"}]}, ZEIT)
    L.geraet_setzen(sp, {"id": r["id"], "ip": "192.0.2.7 (Keller)"}, ZEIT)  # freies Feld, keine Prüfung
    assert sp["geraete"][r["id"]]["ip"] == "192.0.2.7 (Keller)"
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


def test_vorschlaege_nur_aus_home_assistant():
    sp = L.speicher_sauber({})
    v = L.vorschlaege_bilden(sp, HA, NETZ)
    assert [x["key"] for x in v] == ["ha:h1"]  # die FRITZ!Box allein gibt kein Gerät, nur die IP-Adresse
    assert v[0]["werte"]["ip"] == "192.0.2.5"
    assert L.vorschlaege_bilden(sp, HA, {})[0]["werte"]["ip"] == "192.0.2.5"  # sonst aus der Bedienoberfläche
    r = L.vorschlag_entscheiden(sp, v, {"key": "ha:h1", "aktion": "uebernehmen"}, ZEIT)
    assert not L.vorschlaege_bilden(sp, HA, NETZ)
    andere = {"00:11:22:33:44:55": {"ip": "192.0.2.99", "name": "neu"}}
    assert L.auswerten(sp, HA, andere, HEUTE)["geraete"][0]["ip"] == "192.0.2.5"  # ändert sich nie von selbst
    L.geraet_aktion(sp, r["id"], "loeschen", ZEIT)
    assert not L.vorschlaege_bilden(sp, HA, NETZ)
    L.vorschlag_entscheiden(sp, [], {"aktion": "wieder"}, ZEIT)
    assert len(L.vorschlaege_bilden(sp, HA, NETZ)) == 1


def test_vorschlag_mit_vorhandenem_verknuepfen():
    sp = L.speicher_sauber({})
    r = L.geraet_setzen(sp, {"name": "Dose", "seriennummer": "mu12345", "standort": "Bad"}, ZEIT)
    v = L.vorschlaege_bilden(sp, HA, {})
    assert v[0]["gleich"] == r["id"]
    L.vorschlag_entscheiden(sp, v, {"key": "ha:h1", "aktion": "uebernehmen", "zu": r["id"]}, ZEIT)
    e = sp["geraete"][r["id"]]
    assert len(sp["geraete"]) == 1 and (e["name"], e["standort"], e["hersteller"]) == ("Dose", "Bad", "Muster")
    assert not L.vorschlaege_bilden(sp, HA, {})


def test_garantie_am_geraet():
    sp = L.speicher_sauber({})
    r = L.geraet_setzen(sp, {"name": "Pumpe", "kaufdatum": "2025-01-31", "garantie_monate": 25, "kaufpreis": 50}, ZEIT)
    x = L.auswerten(sp, [], {}, HEUTE)
    g = x["geraete"][0]["garantie"]
    assert (g["ende"], g["stand"]) == ("2027-02-28", "aktiv") and x["zaehler"]["garantie"] == 1
    L.geraet_setzen(sp, {"id": r["id"], "garantie_bis": "2027-01-10"}, ZEIT)
    assert L.auswerten(sp, [], {}, HEUTE)["geraete"][0]["garantie"]["stand"] == "bald"
    assert not L.geraet_setzen(sp, {"id": r["id"], "garantie_bis": "2020-01-10"}, ZEIT)["ok"]
    assert not L.in_garantieliste(L.leeres_geraet())


def _eintrag(gid="g1234abcd", **mehr):
    return {"id": gid, "artikel": "Muster Bohrer BX 200", "menge": 1, "kaufpreis": 100.0, "kaufdatum": "2026-01-02",
            "haendler": "Musterhandel", "start": None, "dauer_monate": 24, "ende_hand": None, "art": "gewaehrleistung",
            "person": "", "seriennummer": "", "bestellnummer": "MH-1", "notiz": "", "belege": [
                {"paperless_id": 41, "titel": "Beleg", "datum": "2026-01-02", "typ": "Bon", "korrespondent": "",
                 "von": "auto", "zeit": ZEIT}], "beleg_nicht": [7], "fall": None, "archiviert": None,
            "quelle": {"art": "bestellung", "key": "b5", "gruppe": "Werkzeug", "dok": ""}, "beleg_gesucht": ZEIT,
            "angelegt": ZEIT, "geaendert": ZEIT, **mehr}


def test_garantieliste_uebernehmen_hin_und_zurueck():
    sp = L.speicher_sauber({})
    assert not L.garantie_speichern(sp, {"eintraege": [_eintrag()]}, ZEIT)["ok"]  # erst die einmalige Übernahme
    vorhanden = L.geraet_setzen(sp, {"name": "Mein Gerät", "seriennummer": "SN-55555", "kaufpreis": 9}, ZEIT)["id"]
    alle = [_eintrag(), _eintrag("g2222", artikel="Anderes", seriennummer="sn 55555", belege=[])]
    assert L.garantie_speichern(sp, {"eintraege": alle, "erstmals": True}, ZEIT)["anzahl"] == 2
    assert set(sp["geraete"]) == {"v1234abcd", vorhanden}
    m = sp["geraete"][vorhanden]
    assert (m["name"], m["kaufpreis"], m["haendler"]) == ("Mein Gerät", 9, "Musterhandel")
    zurueck = {x["id"]: x for x in L.garantie_daten(sp)}
    assert zurueck["g1234abcd"] == {**_eintrag(), "geraet": "v1234abcd"} and "g2222" in zurueck
    assert L.speicher_sauber(sp) == sp
    assert L.garantie_speichern(sp, {"eintraege": alle, "erstmals": True}, ZEIT)["anzahl"] == 0  # nur einmal


def test_aenderung_aus_der_garantieliste_laesst_anderes_stehen():
    sp = L.speicher_sauber({})
    L.garantie_speichern(sp, {"eintraege": [_eintrag()], "erstmals": True}, ZEIT)
    L.geraet_setzen(sp, {"id": "v1234abcd", "ip": "192.0.2.1", "bereich": "Pool"}, ZEIT)
    L.dokument_setzen(sp, {"id": "v1234abcd", "paperless_id": 50, "titel": "Handbuch"}, ZEIT)
    neu = {**L.garantie_daten(sp)[0], "belege": [], "fall": {"datum": "2026-05-01", "notiz": "defekt"}}
    assert L.garantie_speichern(sp, {"eintraege": [neu]}, ZEIT)["ok"]
    e = sp["geraete"]["v1234abcd"]
    assert (e["ip"], e["bereich"], e["fall"]["notiz"]) == ("192.0.2.1", "Pool", "defekt")
    assert [d["paperless_id"] for d in e["dokumente"]] == [50]
    assert not L.garantie_speichern(sp, {"eintraege": [neu, {"id": "x"}]}, ZEIT)["ok"]


def test_verbund():
    sp = L.speicher_sauber({})
    L.dokument_uebernehmen(sp, DOK, ZEIT)
    liste = L.auswerten(sp, [], {}, HEUTE)["geraete"]
    t = L.verbund_suchen(liste, ["paperless:41"], "custom:k")
    assert t[0]["bezug"] == "paperless:41" and t[0]["link"]["parameter"] == {"pebs_geraet": liste[0]["id"]}
    assert L.verbund_suchen(liste, ["dokument:d1a2b3"], "k") and not L.verbund_suchen(liste, ["paperless:4"], "k")


def _schrank():
    sp = L.speicher_sauber({})
    ids = [L.geraet_setzen(sp, {"name": n, "bestellnummer": "MH-4711", "bereich": "Möbel", "kaufdatum": "2026-01-02",
                                "menge": m, "einzelpreis": p}, ZEIT)["id"] for n, m, p in (
        ("Korpus", 4, "80,00"), ("Boden", 16, 15), ("Tür", 2, 180))]
    return sp, ids


def test_anzahl_und_einzelpreis():
    sp, ids = _schrank()
    assert [sp["geraete"][i]["kaufpreis"] for i in ids] == [320, 240, 360]
    assert not L.geraet_setzen(sp, {"name": "x", "einzelpreis": "abc"}, ZEIT)["ok"]
    r = L.geraet_setzen(sp, {"name": "x", "menge": 2, "einzelpreis": 5, "kaufpreis": 9}, ZEIT)
    assert sp["geraete"][r["id"]]["kaufpreis"] == 9  # der Gesamtpreis gilt


def test_gruppe_bilden_aendern_und_trennen():
    sp, ids = _schrank()
    v = L.auswerten(sp, [], {}, HEUTE)["gruppen_vorschlaege"]
    assert len(v) == 1 and set(v[0]["ids"]) == set(ids)
    assert not L.gruppe_dienst(sp, {"name": "", "ids": ids}, ZEIT)["ok"]
    assert not L.gruppe_dienst(sp, {"name": "A", "ids": ids[:1]}, ZEIT)["ok"] and not sp["gruppen"]
    gid = L.gruppe_dienst(sp, {"name": "Schrank", "ids": ids}, ZEIT)["id"]
    x = L.auswerten(sp, [], {}, HEUTE)
    assert x["zaehler"]["geraete"] == 1 and x["zaehler"]["wert"] == 920 and not x["gruppen_vorschlaege"]
    assert x["gruppen"][0]["bereich"] == "Möbel" and set(x["gruppen"][0]["ids"]) == set(ids)
    assert L.speicher_sauber(sp) == sp
    # ein weiterer Artikel derselben Bestellung kommt von selbst dazu
    neu = L.geraet_setzen(sp, {"name": "Griff", "bestellnummer": "mh 4711"}, ZEIT)["id"]
    assert sp["geraete"][neu]["gruppe"] == gid
    L.gruppe_dienst(sp, {"aktion": "heraus", "ids": [neu]}, ZEIT)
    assert not sp["geraete"][neu]["gruppe"] and not L.auswerten(sp, [], {}, HEUTE)["gruppen_vorschlaege"]
    L.gruppe_dienst(sp, {"aktion": "dazu", "id": gid, "ids": [neu]}, ZEIT)
    L.gruppe_dienst(sp, {"id": gid, "name": "Kleiderschrank"}, ZEIT)  # nur umbenennen
    assert sp["gruppen"][gid]["name"] == "Kleiderschrank" and len(L._teile(sp, gid)) == 4
    L.gruppe_dienst(sp, {"id": gid, "name": "Kleiderschrank", "ids": ids[:2]}, ZEIT)
    assert len(L._teile(sp, gid)) == 2
    L.geraet_aktion(sp, ids[0], "loeschen", ZEIT)  # ein Teil allein ist keine Gruppe
    assert not sp["gruppen"] and not sp["geraete"][ids[1]]["gruppe"]


def test_gruppe_aufloesen_verschieben_und_beim_anlegen():
    sp, ids = _schrank()
    a = L.gruppe_dienst(sp, {"name": "A", "ids": ids[:2]}, ZEIT)["id"]
    L.gruppe_dienst(sp, {"name": "B", "ids": ids[1:]}, ZEIT)  # Teil wandert, A hätte nur noch eins
    assert a not in sp["gruppen"] and len(sp["gruppen"]) == 1 and not sp["geraete"][ids[0]]["gruppe"]
    b = next(iter(sp["gruppen"]))
    assert L.gruppe_dienst(sp, {"aktion": "aufloesen", "id": b}, ZEIT)["ok"] and not sp["gruppen"]
    assert len(sp["geraete"]) == 3 and not L.auswerten(sp, [], {}, HEUTE)["gruppen_vorschlaege"]
    x, y = (L.geraet_setzen(sp, {"name": n, "gruppe": "Neue Gruppe"}, ZEIT)["id"] for n in "xy")
    assert sp["geraete"][x]["gruppe"] == sp["geraete"][y]["gruppe"] != ""
    assert not L.gruppe_dienst(sp, {"aktion": "dazu", "id": b, "ids": [x]}, ZEIT)["ok"]
    alt = {k: w for k, w in L.speicher_sauber(sp).items() if not k.startswith("gruppen")}
    assert not any(e["gruppe"] for e in L.speicher_sauber(alt)["geraete"].values())


def test_kategorie_auswahl_erweiterbar_und_nur_bei_neuen_geraten():
    sp = L.speicher_sauber({})
    gid = L.geraet_setzen(sp, {"name": "Teichpumpe", "kategorie": "Teichtechnik"}, ZEIT)["id"]
    zwei = L.geraet_setzen(sp, {"name": "S1", "modell": "mss210p", "kategorie": "steckdose"}, ZEIT)["id"]
    ohne = L.geraet_setzen(sp, {"name": "Steckdose Flur"}, ZEIT)["id"]
    sp = L.speicher_sauber(sp)
    assert [sp["geraete"][i]["kategorie"] for i in (gid, zwei, ohne)] == ["Teichtechnik", "steckdose", ""]
    kat = L.auswerten(sp, [], {}, HEUTE)["kategorien"]
    assert "Teichtechnik" in kat and "Steckdose" in kat and "steckdose" not in kat and len(kat) == len(set(kat))
    L.geraet_setzen(sp, {"id": gid, "kategorie": ""}, ZEIT)
    assert "Teichtechnik" not in L.auswerten(sp, [], {}, HEUTE)["kategorien"]


def test_kategorie_raten():
    for text, soll in (("Comet DECT", "Heizkörperthermostat"), ("mss425f-eu", "Steckdose"), ("lumi.sensor_magnet.aq2", "Kontaktsensor"),
                       ("lumi.weather", "Temperatur-/Luftfeuchtigkeitssensor"), ("Heißluftfritteuse", "Küchengerät"),
                       ("Poolunterlage", "Poolartikel"), ("irgendwas", "")):
        assert L.kategorie_raten(text) == soll, text
    from custom_components.pebs_geraeteverwaltung.const import KATEGORIEN
    assert {k for k, _ in L._KATEGORIE} <= set(KATEGORIEN)


def test_mehrere_auf_einmal():
    sp = L.speicher_sauber({})
    a, b, c = (L.geraet_setzen(sp, {"name": n, "bereich": "Pool", "standort": "Keller"}, ZEIT)["id"] for n in "ABC")
    spaeter = "2026-12-27T10:00:00+01:00"
    r = L.mehrere_setzen(sp, {"ids": [a, b, a], "kategorie": "Steckdose", "zustand": "defekt"}, spaeter)
    assert r["ok"] and r["anzahl"] == 2
    g = sp["geraete"]
    assert [(g[i]["kategorie"], g[i]["zustand"], g[i]["bereich"], g[i]["standort"]) for i in (a, b, c)] == [
        ("Steckdose", "defekt", "Pool", "Keller")] * 2 + [("", "betrieb", "Pool", "Keller")]
    assert g[c]["geaendert"] == ZEIT and g[a]["geaendert"] == spaeter
    assert L.mehrere_setzen(sp, {"ids": [a, b], "zustand": "ausgemustert"}, spaeter)["ok"] and g[a]["archiviert"] == spaeter
    assert L.mehrere_setzen(sp, {"ids": [a], "zustand": "betrieb", "bereich": "Garten"}, spaeter)["ok"]
    assert (g[a]["archiviert"], g[a]["zustand"], g[a]["bereich"]) == (None, "betrieb", "Garten") and g[b]["archiviert"]
    for falsch in ({"ids": []}, {"ids": [a]}, {"ids": [a, "vweg"], "bereich": "X"}, {"ids": [a], "bereich": "X", "zustand": "kaputt"}):
        assert not L.mehrere_setzen(sp, falsch, spaeter)["ok"]
    assert g[a]["bereich"] == "Garten"


def test_packung_aus_dem_titel():
    for t in ("Sensor, 3er-Pack", "Sensor 3er Set", "Sensor (3-Pack)", "Sensor, 3 Stück", "3x Sensor", "Sensor 3x", "Sensor (3x)",
              "Sensor (Pack of 3)", "Sensor, 3 pcs", "Sensor 3er-Pack (3 Stück)", "Sensor – 3 Stk."):
        assert (L.packung_lesen(t), L.ohne_packung(t, 3)) == (3, "Sensor"), t
    assert L.ohne_packung("Sensor, 3er-Pack, weiß", 3) == "Sensor, weiß"
    for t in ("Decke 2-in-1, 180×200 cm", "Bitsatz 39-teilig", "Pool-Set 457 x 122 cm", "Akku 2 x 4 Ah", "Netzteil 200 W, 6 Ports",
              "Serie 5 Set", "Lampe 1 Stück", "Schrank 100×58×201 cm", "2x 4 Ah Akku", "Kamera 5x Zoom"):
        assert (L.packung_lesen(t), L.ohne_packung(t, 1)) == (1, t), t
    assert L.ohne_packung("Sensor, 3er-Pack", 4) == "Sensor, 3er-Pack"


def test_packung_speichern_und_einmal_nachtragen():
    alt = L.speicher_sauber({})
    gid = L.geraet_setzen(alt, {"name": "Sensor, 3er-Pack", "menge": 2, "einzelpreis": "37,99"}, ZEIT)["id"]
    x = L.auswerten(alt, [], {}, HEUTE)["geraete"][0]
    assert (x["packung"], x["stueck"], x["anzeige"], x["name"], x["menge"], x["kaufpreis"]) == (
        3, 6, "Sensor", "Sensor, 3er-Pack", 2, 75.98)
    hand = L.geraet_setzen(alt, {"name": "Dose, 4er-Pack", "packung": "1"}, ZEIT)["id"]
    assert alt["geraete"][hand]["packung"] == 1 == L.speicher_sauber(alt)["geraete"][hand]["packung"]
    assert not L.geraet_setzen(alt, {"id": gid, "packung": "0"}, ZEIT)["ok"]
    vorher = {**alt, "geraete": {gid: {k: v for k, v in alt["geraete"][gid].items() if k != "packung"}}}
    del vorher["packung_erkannt"]  # Speicher vor 2.6.0
    neu = L.speicher_sauber(vorher)
    assert neu["geraete"][gid]["packung"] == 3 and neu["packung_erkannt"]


def test_netzteil_ist_keine_beleuchtung():
    assert L.kategorie_raten("LED-Schaltnetzteil 12 V") == "Ladegerät & Netzteil"


def test_ueberschrift_automatisch():
    sp = L.speicher_sauber({})
    zeige = lambda i: next(x for x in L.auswerten(sp, [], {}, HEUTE)["geraete"] if x["id"] == i)["anzeige"]
    alt = L.geraet_setzen(sp, {"name": "S7 Kühlschrank", "hersteller": "Muster", "modell": "MD 1"}, ZEIT)["id"]
    assert zeige(alt) == "S7 Kühlschrank" and sp["geraete"][alt]["titel_auto"] is False
    assert L.mehrere_setzen(sp, {"ids": [alt], "titel_auto": "ja", "kategorie": "Steckdose"}, ZEIT)["ok"]
    assert zeige(alt) == "Steckdose Muster MD 1" and sp["geraete"][alt]["name"] == "S7 Kühlschrank"
    L.geraet_setzen(sp, {"id": alt, "modell": "Muster MD 2"}, ZEIT)
    assert zeige(alt) == "Steckdose Muster MD 2"
    L.geraet_setzen(sp, {"id": alt, "titel_auto": False}, ZEIT)
    assert zeige(alt) == "S7 Kühlschrank"
    neu = L.geraet_setzen(sp, {"name": "Lampe Muster", "kategorie": "Lampe", "hersteller": "Muster", "titel_auto": True}, ZEIT)["id"]
    L.geraet_setzen(sp, {"id": neu, "name": "Lampe Muster", "modell": "L2"}, ZEIT)
    assert sp["geraete"][neu]["name"] == zeige(neu) == "Lampe Muster L2"
    assert L.speicher_sauber(sp)["geraete"][neu]["titel_auto"] is True
    leer = L.geraet_setzen(sp, {"name": "Nur Name", "titel_auto": True}, ZEIT)["id"]
    assert zeige(leer) == "Nur Name"


def test_packung_aufteilen_und_wieder_zusammenfassen():
    sp = L.speicher_sauber({})
    r = L.geraet_setzen(sp, {"name": "Mustersensor mit App, 3er-Pack", "kaufpreis": 32.99, "kaufdatum": "2025-04-01",
                             "bestellnummer": "000-1111111-2222222", "seriennummer": "MU-1", "garantie_monate": 24}, ZEIT)
    gid = r["id"]
    L.dokument_setzen(sp, {"id": gid, "paperless_id": 7, "titel": "Rechnung Musterhandel", "art": "rechnung"}, ZEIT)
    assert sp["geraete"][gid]["packung"] == 3
    t = L.geraet_aktion(sp, gid, "aufteilen", ZEIT)
    assert t["ok"] and len(t["ids"]) == 3 and t["ids"][0] == gid and len(sp["geraete"]) == 3
    teile = [sp["geraete"][i] for i in t["ids"]]
    assert [x["kaufpreis"] for x in teile] == [11.0, 11.0, 10.99]  # auf den Cent genau verteilt
    assert [x["seriennummer"] for x in teile] == ["MU-1", "", ""] and all(x["menge"] == x["packung"] == 1 for x in teile)
    assert all(x["gruppe"] == t["gruppe"] and x["dokumente"] and x["kaufdatum"] == "2025-04-01" for x in teile)
    assert sp["gruppen"][t["gruppe"]]["name"] == "Mustersensor mit App"
    assert L.speicher_sauber(sp) == sp
    erg = L.auswerten(sp, [], {}, HEUTE)
    assert sorted(x["teil_text"] for x in erg["geraete"]) == ["Teil 1 von 3", "Teil 2 von 3", "Teil 3 von 3"]
    assert {x["anzeige"] for x in erg["geraete"]} == {"Mustersensor mit App"} and erg["zaehler"]["geraete"] == 1
    assert erg["zaehler"]["wert"] == 32.99 and len(L.garantie_daten(sp)) == 3 and not erg["gruppen_vorschlaege"]
    assert not L.geraet_aktion(sp, gid, "aufteilen", ZEIT)["ok"]  # ein einzelnes Stück lässt sich nicht teilen

    L.geraet_setzen(sp, {"id": t["ids"][1], "seriennummer": "MU-2", "standort": "Keller"}, ZEIT)
    L.dokument_setzen(sp, {"id": t["ids"][2], "paperless_id": 8, "titel": "Handbuch", "art": "handbuch"}, ZEIT)
    z = L.geraet_aktion(sp, t["ids"][2], "zusammenfassen", ZEIT)
    e = sp["geraete"][gid]
    assert z["ok"] and z["id"] == gid and list(sp["geraete"]) == [gid] and not sp["gruppen"] and e["gruppe"] == ""
    assert (e["menge"], e["packung"], e["kaufpreis"], e["seriennummer"]) == (1, 3, 32.99, "MU-1")
    assert "MU-2" in e["notiz"] and {d["paperless_id"] for d in e["dokumente"]} == {7, 8} and not e["teil_aus"]
    assert not L.geraet_aktion(sp, gid, "zusammenfassen", ZEIT)["ok"] and L.speicher_sauber(sp) == sp


def test_aufteilen_in_vorhandener_gruppe_und_ohne_preis():
    sp = L.speicher_sauber({})
    a = L.geraet_setzen(sp, {"name": "Musterschrank Korpus", "gruppe": "Musterschrank"}, ZEIT)["id"]
    b = L.geraet_setzen(sp, {"name": "Musterschrank Tür", "menge": 2, "gruppe": "Musterschrank"}, ZEIT)["id"]
    t = L.geraet_aktion(sp, b, "aufteilen", ZEIT)
    assert t["ok"] and len(sp["gruppen"]) == 1 and t["gruppe"] == sp["geraete"][a]["gruppe"]
    assert all(sp["geraete"][i]["kaufpreis"] is None for i in t["ids"])
    del sp["geraete"][t["ids"][1]]  # ein Teil gelöscht: der Rest wird ein Eintrag mit dem, was noch da ist
    L.geraet_aktion(sp, b, "aufteilen", ZEIT)
    assert L.geraet_aktion(sp, b, "zusammenfassen", ZEIT)["ok"] and sp["geraete"][b]["menge"] == 1
    L.geraet_aktion(sp, a, "archivieren", ZEIT)
    L.geraet_setzen(sp, {"id": a, "menge": 2}, ZEIT)
    assert not L.geraet_aktion(sp, a, "aufteilen", ZEIT)["ok"]


def test_mehrere_gruppe_standort_herausnehmen_loeschen():
    sp = L.speicher_sauber({})
    a, b, c, d = (L.geraet_setzen(sp, {"name": n}, ZEIT)["id"] for n in "ABCD")
    g = sp["geraete"]
    assert not L.mehrere_setzen(sp, {"ids": [a], "gruppe": "Musterbecken", "standort": "Keller"}, ZEIT)["ok"]
    assert g[a]["standort"] == "" and not sp["gruppen"]  # neue Gruppe braucht zwei – nichts geändert
    r = L.mehrere_setzen(sp, {"ids": [a, b], "gruppe": "Musterbecken", "standort": "Keller", "person": "Cora"}, ZEIT)
    assert r["ok"] and g[a]["gruppe"] == g[b]["gruppe"] == r["gruppe"] and sp["gruppen"][r["gruppe"]]["name"] == "Musterbecken"
    assert (g[b]["standort"], g[b]["person"], g[c]["standort"]) == ("Keller", "Cora", "")
    r2 = L.mehrere_setzen(sp, {"ids": [c], "gruppe": "musterbecken"}, ZEIT)  # vorhandene Gruppe: auch ein einzelnes Gerät
    assert r2["ok"] and g[c]["gruppe"] == r["gruppe"] and len(sp["gruppen"]) == 1 and "1 ist jetzt" in r2["text"]
    assert not L.mehrere_setzen(sp, {"ids": [d], "aktion": "heraus"}, ZEIT)["ok"]
    assert not L.mehrere_setzen(sp, {"ids": [d], "aktion": "weg"}, ZEIT)["ok"]
    h = L.mehrere_setzen(sp, {"ids": [c, d], "aktion": "heraus"}, ZEIT)
    assert h["ok"] and h["anzahl"] == 1 and g[c]["gruppe"] == "" and g[a]["gruppe"]
    assert not L.mehrere_setzen(sp, {"ids": [a, "vweg"], "aktion": "loeschen"}, ZEIT)["ok"] and len(g) == 4
    w = L.mehrere_setzen(sp, {"ids": [a, d], "aktion": "loeschen"}, ZEIT)
    assert w["ok"] and w["anzahl"] == 2 and set(g) == {b, c} and not sp["gruppen"] and g[b]["gruppe"] == ""
    assert L.speicher_sauber(sp) == sp


def test_auswahllisten_von_a_bis_z():
    sp = L.speicher_sauber({})
    for name, bereich, ort in (("A", "Überdachung", "Öltank"), ("B", "aquarium 2", "Keller"), ("C", "Zelt", "abstellraum")):
        L.geraet_setzen(sp, {"name": name, "bereich": bereich, "standort": ort, "kategorie": "Ölofen"}, ZEIT)
    erg = L.auswerten(sp, [], {}, HEUTE)
    for liste in (erg["bereiche"], erg["kategorien"], erg["standorte"]):
        assert liste == sorted(liste, key=L.az)
    assert erg["standorte"] == ["abstellraum", "Keller", "Öltank"]
    b = erg["bereiche"]
    assert b.index("Aquarium") < b.index("aquarium 2") < b.index("E-Auto & Wallbox") and b.index("Überdachung") < b.index("Werkzeug & Garten") < b.index("Zelt")


def test_mehrere_fast_alle_felder_und_nichts_bei_fehler():
    sp = L.speicher_sauber({})
    a = L.geraet_setzen(sp, {"name": "Mustersensor, 3er-Pack", "kaufdatum": "2025-04-01"}, ZEIT)["id"]
    b = L.geraet_setzen(sp, {"name": "Zweiter Sensor", "seriennummer": "MU-9"}, ZEIT)["id"]
    g = sp["geraete"]
    r = L.mehrere_setzen(sp, {"ids": [a, b], "hersteller": "Muster", "modell": "MS 5", "artikelnummer": "A-77",
                              "kategorie": "Kontaktsensor", "haendler": "Musterhandel", "bestellnummer": "000-123",
                              "garantie_monate": "24", "garantie_art": "gewaehrleistung", "titel_auto": "ja",
                              "handbuch_url": "example.org/ms5.pdf", "inbetrieb": "02.04.2025"}, ZEIT)
    assert r["ok"] and r["anzahl"] == 2
    for i in (a, b):
        assert (g[i]["hersteller"], g[i]["modell"], g[i]["artikelnummer"], g[i]["haendler"]) == ("Muster", "MS 5", "A-77", "Musterhandel")
        assert (g[i]["garantie_monate"], g[i]["garantie_art"], g[i]["inbetrieb"]) == (24, "gewaehrleistung", "2025-04-02")
        assert g[i]["handbuch_url"] == "https://example.org/ms5.pdf" and g[i]["titel_auto"]
    assert g[b]["seriennummer"] == "MU-9" and g[a]["name"] == "Mustersensor, 3er-Pack"  # Einzelnes bleibt
    assert {x["anzeige"] for x in L.auswerten(sp, [], {}, HEUTE)["geraete"]} == {"Kontaktsensor Muster MS 5"}
    # ein Fehler bei einem Gerät (Garantiestart vor seinem Kaufdatum): bei keinem ändert sich etwas
    f = L.mehrere_setzen(sp, {"ids": [b, a], "garantie_start": "2025-01-01", "modell": "MS 6"}, ZEIT)
    assert not f["ok"] and "Nichts geändert" in f["fehler"] and g[b]["modell"] == "MS 5" and g[b]["garantie_start"] is None
    assert not L.mehrere_setzen(sp, {"ids": [a, b], "garantie_monate": "viele"}, ZEIT)["ok"]
    assert not L.mehrere_setzen(sp, {"ids": [a], "name": "X", "seriennummer": "Y", "kaufpreis": 5}, ZEIT)["ok"]  # nicht für mehrere


def test_eigene_nummer_einsatzzweck_und_aufbau_der_ueberschrift():
    """Ab 2.19.0: zwei neue Felder, die Überschrift nach eigenem Aufbau, „Name beim Import“ bleibt stehen."""
    sp = L.speicher_sauber({})
    assert sp["einstellungen"]["titel_muster"] == "{Gerätekategorie} {Hersteller} {Modell}"
    r = L.geraet_setzen(sp, {"name": "Dose", "kategorie": "Steckdose", "hersteller": "Muster", "modell": "MD 1",
                             "eigene_nr": "S12", "zweck": "Testlampe", "bereich": "Smart Home", "titel_auto": True}, ZEIT)
    e = sp["geraete"][r["id"]]
    assert (e["eigene_nr"], e["zweck"], e["name_import"]) == ("S12", "Testlampe", "")  # von Hand: kein Import
    assert L.auswerten(sp, [], {}, HEUTE)["geraete"][0]["anzeige"] == "Steckdose Muster MD 1"
    # eigener Aufbau, zentral gespeichert – gilt sofort für alle mit dem Haken
    for falsch in ("fester Text", "{Gibtsnicht} {Modell}", "{Modell", "x" * 301 + "{Modell}"[:0]):
        assert not L.einstellungen_setzen(sp, {"titel_muster": falsch})["ok"], falsch
    erg = L.einstellungen_setzen(sp, {"titel_muster": "{Gerätekategorie} {Hersteller} {Modell} - {Eigene Nummer} {Einsatzzweck}"})
    assert erg["ok"] and erg["anzahl"] == 1
    a = L.auswerten(sp, [], {}, HEUTE)
    assert a["geraete"][0]["anzeige"] == "Steckdose Muster MD 1 - S12 Testlampe" and a["zwecke"] == ["Testlampe"]
    # Einsatzzweck geändert: Überschrift folgt; leere Variablen hinterlassen keinen Strich am Ende
    L.geraet_setzen(sp, {"id": r["id"], "zweck": "Aquarium Heizstab"}, ZEIT)
    assert L.auswerten(sp, [], {}, HEUTE)["geraete"][0]["anzeige"] == "Steckdose Muster MD 1 - S12 Aquarium Heizstab"
    L.geraet_setzen(sp, {"id": r["id"], "zweck": "", "eigene_nr": ""}, ZEIT)
    assert L.auswerten(sp, [], {}, HEUTE)["geraete"][0]["anzeige"] == "Steckdose Muster MD 1"
    # Haken aus: der gespeicherte Name steht wieder da; leerer Aufbau = Standard; andere Einstellungen bleiben
    L.geraet_setzen(sp, {"id": r["id"], "titel_auto": False}, ZEIT)
    assert L.auswerten(sp, [], {}, HEUTE)["geraete"][0]["anzeige"] == "Dose"
    assert L.einstellungen_setzen(sp, {"titel_muster": "", "aus_ha": False})["ok"]
    assert sp["einstellungen"] == {"nur_admins": False, "aus_ha": False, "titel_muster": "{Gerätekategorie} {Hersteller} {Modell}"}
    assert L.speicher_sauber(sp) == sp


def test_aufbau_regeln():
    e = {**L.leeres_geraet(), "kategorie": "Steckdose", "hersteller": "Muster", "modell": "Muster MD 1", "eigene_nr": "S3",
         "standort": "", "bereich": "Smart Home"}
    assert L.titel_auto(e) == "Steckdose Muster MD 1"  # Hersteller steht schon im Modell
    assert L.titel_auto(e, "{Hersteller} | {Eigene Nummer}") == "Muster | S3"  # ohne Modell im Aufbau bleibt er
    assert L.titel_auto(e, "{eigene nummer}: {Bereich}, {Standort} ({Standort}) / {Für} - {MODELL}") == "S3: Smart Home / Muster MD 1"
    assert L.titel_auto(e, "{Standort} - {Für}") == ""
    assert L.titel_auto({**e, "modell": "{Bereich}"}, "{Modell}") == "{Bereich}"  # Werte werden nicht noch einmal ersetzt


def test_name_beim_import():
    sp = L.speicher_sauber({})
    v = L.vorschlaege_bilden(sp, HA, NETZ)
    r = L.vorschlag_entscheiden(sp, v, {"aktion": "uebernehmen", "key": v[0]["key"]}, ZEIT)
    e = sp["geraete"][r["id"]]
    assert e["name_import"] == "Musterdose"
    L.geraet_setzen(sp, {"id": e["id"], "name": "Steckdose Flur"}, ZEIT)  # umbenennen ändert ihn nicht
    assert sp["geraete"][e["id"]]["name_import"] == "Musterdose"
    # einmaliges Nachtragen für Geräte von vor 2.19.0: aus Home Assistant der Name von dort, sonst der gespeicherte
    alt = L.speicher_sauber({"geraete": {
        "vaa1": {"id": "vaa1", "name": "Umbenannt", "quelle": "ha", "ha_id": "h1"},
        "vaa2": {"id": "vaa2", "name": "Pumpe aus Rechnung", "quelle": "dokument"},
        "vaa3": {"id": "vaa3", "name": "Von Hand", "quelle": "hand"}}})
    assert L.import_nachtragen(alt, HA) and not L.import_nachtragen(alt, HA)
    assert [alt["geraete"][i]["name_import"] for i in ("vaa1", "vaa2", "vaa3")] == ["Musterdose", "Pumpe aus Rechnung", ""]
    assert L.titel_auto(alt["geraete"]["vaa1"], "{Name beim Import}") == "Musterdose"


def test_gruppen_im_assistenten():
    """Ab 2.22.0: „als Gruppe zeigen?“ steht im peBs Assistenten – erfundene Geräte."""
    erg = {"geraete": [{"id": "a", "name": "Schrank", "anzeige": "Schrank", "kaufpreis": 300, "gruppe": ""},
                       {"id": "b", "name": "Griff", "anzeige": "Griff", "kaufpreis": 5, "gruppe": ""}],
           "gruppen": [], "gruppen_vorschlaege": [{"key": "b123", "bestellnummer": "123", "haendler": "Musterladen",
                                                   "kaufdatum": "2026-11-01", "gruppe": "", "ids": ["a", "b"]}]}
    g = L.gruppen_entscheidungen(erg)
    e = g["eintraege"][0]
    assert g["key"] == "gruppen" and e["id"] == "b123" and e["felder"][0]["wert"] == "Schrank"
    assert [a["key"] for a in e["aktionen"]] == ["zusammen", "nicht"] and "• Griff" in e["hinweis"]
    assert L.gruppen_entscheiden({}, erg, {"id": "x", "aktion": "nicht"}, "")["ok"] is False
    assert "Namen" in L.gruppen_entscheiden({}, erg, {"id": "b123", "aktion": "zusammen", "werte": {}}, "")["fehler"]

