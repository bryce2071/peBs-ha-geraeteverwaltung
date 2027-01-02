"""Konstanten von peBs Geräteverwaltung."""

from __future__ import annotations

DOMAIN = "pebs_geraeteverwaltung"
NAME = "peBs Geräteverwaltung"
VERSION = "2.24.1"
REPO = "https://github.com/bryce2071/peBs-ha-geraeteverwaltung"

SPEICHER_VERSION = 1
SPEICHER_SCHLUESSEL = DOMAIN

STATIC_URL = f"/{DOMAIN}_dateien"
KARTE_DATEI = "pebs-geraeteverwaltung-karte.js"
KARTE_URL = f"{STATIC_URL}/{KARTE_DATEI}?v={VERSION}"
KARTE_TYP = "custom:pebs-geraeteverwaltung-karte"
BELEG_URL = f"/api/{DOMAIN}/dokument"  # + /<Paperless-Kennung> – Dokument über Home Assistant (auch ohne VPN)
SIGNAL_NEU = f"{DOMAIN}_neu"
WS_ORT = f"{DOMAIN}/ort"
WS_ABO = f"{DOMAIN}/abonnieren"
SENSOR_ID = f"sensor.{DOMAIN}"
PARAM = "pebs_geraet"

# ---------------------------------------------------------------- Quellen
PAPERLESS_DOMAIN = "paperless_ngx"  # Zugang aus der Paperless-ngx-Integration – kein eigener
FRITZ_DOMAIN = "fritz"  # FRITZ!Box Tools: nur die IP-Adresse beim Eintragen – keine Vorschläge, keine Abfragen
ZEITLIMIT_S = 60
MAX_DATEI = 60 * 1024 * 1024
NAMEN_S = 15 * 60
SUCHE_MAX = 25
START_VERZOEGERUNG_S = 120  # einmal nach dem Start; danach nur, wenn die Karte geöffnet wird

# Integrationen, deren „Geräte“ in Home Assistant keine Geräte zum Anfassen sind
HA_OHNE = frozenset({
    "hassio", "hacs", "marketplace", "homeassistant", "sun", "moon", "met", "backup", "analytics", "workday",
    "template", "group", "utility_meter", "energy", "forecast_solar", "open_meteo", "openweathermap", "dwd_weather_warnings",
    "waqi", "google", "google_translate", "caldav", "local_calendar", "imap", "github", "version", "systemmonitor",
    "openai_conversation", "anthropic", "google_generative_ai_conversation", "ollama", "paperless_ngx", "portainer",
    "adguard", "browser_mod", "scheduler", "nordpool", "tibber_prices", "season", "tod", "threshold", "derivative",
    "integration", "statistics", "min_max", "generic_thermostat", "generic_hygrostat", "powercalc", "adaptive_lighting",
    "speedtestdotnet", "uptime", "ping", "mcp_server", "ha_mcp_tools", "radio_browser", "shopping_list", "todo",
    "evcc_intg", "wa_bridge", "sleep_as_android", "upnp", "fritzmesh", "abrp", "bluetooth", "yourloops",
})

# ---------------------------------------------------------------- Auswahl
BEREICHE = ("PV-Anlage", "Heizung & Warmwasser", "E-Auto & Wallbox", "Netzwerk & Server", "Smart Home", "Küche",
            "Haushalt", "Unterhaltung", "Computer & Handy", "Werkzeug & Garten", "Aquarium", "Pool", "Gesundheit",
            "Sicherheit", "Sonstiges")
# Gerätekategorie: was für ein Gerät es ist (Bereich: wofür). Nur der Anfang der Auswahl – eigene Werte kommen dazu.
KATEGORIEN = ("Aquarientechnik", "Batteriespeicher", "Beleuchtung", "Bewegungsmelder", "Computer & Zubehör", "Drucker",
              "Fernseher & Streaming", "Gartengerät", "Haushaltsgerät", "Heizgerät", "Heizkörperthermostat",
              "Kontaktsensor", "Küchengerät", "Ladegerät & Netzteil", "Lautsprecher & Kopfhörer", "Möbel",
              "Netzwerkgerät", "Poolartikel", "Smarthome-Zentrale", "Smartphone, Tablet & Uhr", "Steckdose",
              "Stromzähler", "Temperatur-/Luftfeuchtigkeitssensor", "Türklingel & Türschloss", "Wallbox & Ladekabel",
              "Wechselrichter", "Werkzeug", "Sonstiges")
ZUSTAENDE = {"betrieb": "in Betrieb", "reserve": "Reserve", "defekt": "defekt", "reparatur": "in Reparatur"}
DOK_ARTEN = {"handbuch": "Handbuch", "rechnung": "Rechnung / Kassenzettel", "garantie": "Garantiekarte", "typenschild": "Typenschild", "protokoll": "Protokoll",
             "sonst": "Dokument"}
QUELLEN = {"hand": "von Hand", "dokument": "Dokument im peBs Assistenten", "ha": "Home Assistant",
           "garantie": "peBs Garantieablaufliste"}
# Art der Garantie (Kennungen wie in peBs Garantieablaufliste)
GARANTIE_ARTEN = {"garantie": "Herstellergarantie", "gewaehrleistung": "Gewährleistung (gesetzlich)",
                  "haendler": "Händlergarantie", "verlaengert": "Garantieverlängerung"}
GARANTIE_DOKUMENTE = ("rechnung", "garantie")  # diese Dokumente gehen als Beleg an die Garantieablaufliste
BALD_TAGE = 60

# Überschrift automatisch (ab 2.19.0): Der Nutzer baut sie selbst aus diesen Variablen, im Aufbau als „{Bezeichnung}“.
TITEL_FELDER = {"bereich": "Bereich", "kategorie": "Gerätekategorie", "standort": "Standort", "hersteller": "Hersteller",
                "modell": "Modell", "eigene_nr": "Eigene Nummer", "zweck": "Einsatzzweck", "seriennummer": "Seriennummer",
                "artikelnummer": "Artikelnummer", "person": "Für", "name_import": "Name beim Import"}
TITEL_STANDARD = "{Gerätekategorie} {Hersteller} {Modell}"
MAX_MUSTER = 300

# ---------------------------------------------------------------- Grenzen
MAX_EINTRAEGE = 3000
MAX_GRUPPEN = 500
MAX_DOKUMENTE = 12
MAX_WEITERE = 40
MAX_TEXT = 160
MAX_NOTIZ = 3000
MAX_VERWORFEN = 6000
MAX_MONATE = 600
MAX_MENGE = 999
MAX_AUFTEILEN = 50  # so viele einzelne Geräte entstehen höchstens aus einem Eintrag

DIENSTE = ("daten", "aktualisieren", "geraet", "mehrere", "gruppe", "dokument", "dokumente_suchen", "vorschlag", "aus_dokument",
           "einstellungen", "diagnose", "verbund_suchen", "garantie_daten", "garantie_speichern",
           "geraete_erkannt", "assistent_offen", "assistent_entscheiden", "verbund_korrektur")
NUR_ANTWORT = ("daten", "garantie_daten", "dokumente_suchen", "diagnose", "verbund_suchen", "assistent_offen")
