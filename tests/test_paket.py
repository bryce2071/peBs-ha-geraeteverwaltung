"""Paket: Versionsnummern gleich, Dienste übersetzt, Übersetzungen gleich, Karte passt, nichts Echtes im Repo."""

import json
import re
import shutil
import subprocess
from pathlib import Path

import yaml
from conftest import PAKET

from custom_components.pebs_geraeteverwaltung import logik
from custom_components.pebs_geraeteverwaltung.const import DIENSTE, KARTE_DATEI, NUR_ANTWORT, TITEL_FELDER, TITEL_STANDARD


def test_versionen_gleich():
    manifest = json.loads((PAKET / "manifest.json").read_text())["version"]
    const = re.search(r'^VERSION = "([^"]+)"', (PAKET / "const.py").read_text(), re.M).group(1)
    js = re.search(r'const VERSION = "([^"]+)"', (PAKET / "frontend" / KARTE_DATEI).read_text()).group(1)
    assert manifest == const == js


def test_release_findet_die_richtige_nummer_in_der_karte():
    """Die Action „Release“ nimmt die erste Zuweisung …VERSION = "x.y.z" der Karte – das muss VERSION sein."""
    js = (PAKET / "frontend" / KARTE_DATEI).read_text()
    erste = re.search(r"""\b([A-Z_]*VERSION)\s*=\s*["'](\d+\.\d+\.\d+[^"']*)["']""", js)
    assert erste.group(1) == "VERSION"


def test_karte_und_pdfjs():
    js = (PAKET / "frontend" / KARTE_DATEI).read_text()
    assert 'const TAG = "pebs-geraeteverwaltung-karte";' in js
    stand = re.search(r'const PDFJS_STAND = "([^"]+)"', js).group(1)
    assert stand in (PAKET / "frontend" / "pdfjs" / "README.md").read_text()
    for datei in ("pdf.min.js", "pdf.worker.min.js", "wasm/openjpeg.wasm", "LICENSE"):
        assert (PAKET / "frontend" / "pdfjs" / datei).is_file(), datei
    # gemeinsame Bausteine aller peBs-Karten sind drin
    for baustein in ("class PebsPosition", "class PebsSpeichern", "class PebsAktualisieren", "class PebsLeeren",
                     "class PebsMarkieren", "class PebsWeitergeben"):
        assert baustein in js, baustein


def test_dienste_vollstaendig_und_uebersetzt():
    dienste = yaml.safe_load((PAKET / "services.yaml").read_text())
    assert set(dienste) == set(DIENSTE) and set(NUR_ANTWORT) <= set(DIENSTE)
    for sprache in ("de", "en"):
        t = json.loads((PAKET / "translations" / f"{sprache}.json").read_text())
        for name, inhalt in dienste.items():
            assert name in t["services"], (sprache, name)
            for feld in ((inhalt or {}).get("fields") or {}):
                assert feld in t["services"][name]["fields"], (sprache, name, feld)


def test_uebersetzungen_gleiche_schluessel_ohne_klammern():
    def schluessel(d, p=""):
        aus = set()
        for k, v in d.items():
            aus.add(p + k)
            if isinstance(v, dict):
                aus |= schluessel(v, p + k + ".")
        return aus

    def texte(x):
        if isinstance(x, dict):
            for v in x.values():
                yield from texte(v)
        elif isinstance(x, str):
            yield x

    de = json.loads((PAKET / "translations" / "de.json").read_text())
    en = json.loads((PAKET / "translations" / "en.json").read_text())
    assert schluessel(de) == schluessel(en)
    for t in (de, en):
        assert not [s for s in texte(t) if "{" in s or "}" in s]


def test_keine_echten_dateien_im_repo():
    wurzel = Path(__file__).resolve().parents[1]
    verboten = [p for p in wurzel.rglob("*") if p.suffix.lower() in (".pdf", ".xlsx", ".csv", ".jpg", ".jpeg")
                and ".git" not in p.parts]
    assert not verboten


def test_aufbau_der_ueberschrift_in_karte_und_integration_gleich():
    """pebsTitel (Karte, für die Vorschau) und logik.titel_auto müssen dasselbe ergeben; auch Variablen und Standard."""
    js = (PAKET / "frontend" / KARTE_DATEI).read_text()
    block = js[js.index("  const TITEL_FELDER = "):js.index("  // Was am Aufbau nicht stimmt")]
    felder = re.search(r"const TITEL_FELDER = (\{[^\n]*\});", block).group(1)
    assert json.loads(re.sub(r"(\w+):", r'"\1":', felder)) == TITEL_FELDER
    assert f'const TITEL_STANDARD = "{TITEL_STANDARD}";' in block
    geraete = [
        {"kategorie": "Steckdose", "hersteller": "Muster", "modell": "MD 1", "eigene_nr": "S12", "zweck": "Testlampe"},
        {"kategorie": "Steckdose", "hersteller": "Muster", "modell": "Muster MD 1", "bereich": "Smart Home", "person": "Pia"},
        {"hersteller": "Muster", "standort": "Flur,", "name_import": "Dose  (alt)", "seriennummer": "MU-1"},
        {"modell": "{Bereich}", "artikelnummer": "A/7", "eigene_nr": "-"},
        {},
    ]
    muster = [TITEL_STANDARD, "{Gerätekategorie} {Hersteller} {Modell} - {Eigene Nummer} {Einsatzzweck}",
              "{eigene nummer}: {Bereich}, {Standort} ({Standort}) / {Für} - {MODELL}", "{Hersteller} | {Eigene Nummer}",
              "Nr. {Eigene Nummer} [{Seriennummer}] – {Name beim Import}; {Artikelnummer}", "{Standort}, - {zweck} · {person}",
              "  {Modell}   {Gibtsnicht} + & {Einsatzzweck}: "]
    erwartet = [[logik.titel_auto({**logik.leeres_geraet(), **g}, m) for m in muster] for g in geraete]
    assert erwartet[0][1] == "Steckdose Muster MD 1 - S12 Testlampe"
    node = shutil.which("node")
    if node is None:  # ohne node (nur lokal) bleibt der Vergleich aus
        return
    code = block + f"\nconsole.log(JSON.stringify({json.dumps(geraete)}.map((g) => {json.dumps(muster)}.map((m) => pebsTitel(g, m)))));"
    aus = subprocess.run([node, "-e", code], capture_output=True, text=True, check=True).stdout
    assert json.loads(aus) == erwartet


def test_vorschau_haengt_nicht():
    """Dokumente kommen nur über den Baustein PebsLaden (Zeitgrenze, neuer Versuch, „Neu laden“) – nie mit eigenem fetch,
    das hängen bleiben kann (Anlass 2.1.2027: „Wird geladen …“ blieb stehen)."""
    karte = (PAKET / "frontend" / KARTE_DATEI).read_text(encoding="utf-8")
    assert karte.count("getDocument(") == 1 and karte.count("await fetch(s.path") == 1
    assert "await PebsLaden.los(" in karte and "PebsLaden.stopp(" in karte
