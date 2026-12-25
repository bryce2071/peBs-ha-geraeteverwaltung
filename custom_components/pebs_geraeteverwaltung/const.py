"""Konstanten von peBs Geräteverwaltung."""

from __future__ import annotations

DOMAIN = "pebs_geraeteverwaltung"
NAME = "peBs Geräteverwaltung"
VERSION = "1.0.0"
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
GARANTIE_DOMAIN = "pebs_garantieablaufliste"  # Kaufdaten, Rechnung und Garantie (nur lesend)
GARANTIE_SIGNAL = "pebs_garantieablaufliste_neu"
FRITZ_DOMAIN = "fritz"  # FRITZ!Box Tools: IP-Adresse, MAC-Adresse und Netzwerkname
ZEITLIMIT_S = 60
MAX_DATEI = 60 * 1024 * 1024
NAMEN_S = 15 * 60
SUCHE_MAX = 25
START_VERZOEGERUNG_S = 120
INTERVALL_MIN = 30
NACHLAUF_S = 20

# Integrationen, deren „Geräte“ in Home Assistant keine Geräte zum Anfassen sind
HA_OHNE = frozenset({
    "hassio", "hacs", "marketplace", "homeassistant", "sun", "moon", "met", "backup", "analytics", "workday",
    "template", "group", "utility_meter", "energy", "forecast_solar", "open_meteo", "openweathermap", "dwd_weather_warnings",
    "waqi", "google", "google_translate", "caldav", "local_calendar", "imap", "github", "version", "systemmonitor",
    "openai_conversation", "anthropic", "google_generative_ai_conversation", "ollama", "paperless_ngx", "portainer",
    "adguard", "browser_mod", "scheduler", "nordpool", "tibber_prices", "season", "tod", "threshold", "derivative",
    "integration", "statistics", "min_max", "generic_thermostat", "generic_hygrostat", "powercalc", "adaptive_lighting",
    "speedtestdotnet", "uptime", "ping", "mcp_server", "ha_mcp_tools", "radio_browser", "shopping_list", "todo",
})

# ---------------------------------------------------------------- Auswahl
BEREICHE = ("PV-Anlage", "Heizung & Warmwasser", "E-Auto & Wallbox", "Netzwerk & Server", "Smart Home", "Küche",
            "Haushalt", "Unterhaltung", "Computer & Handy", "Werkzeug & Garten", "Aquarium", "Pool", "Gesundheit",
            "Sicherheit", "Sonstiges")
ZUSTAENDE = {"betrieb": "in Betrieb", "reserve": "Reserve", "defekt": "defekt", "reparatur": "in Reparatur"}
DOK_ARTEN = {"handbuch": "Handbuch", "rechnung": "Rechnung", "typenschild": "Typenschild", "protokoll": "Protokoll",
             "sonst": "Dokument"}
QUELLEN = {"hand": "von Hand", "dokument": "Dokument im peBs Assistenten", "ha": "Home Assistant",
           "fritz": "FRITZ!Box"}

# ---------------------------------------------------------------- Grenzen
MAX_EINTRAEGE = 3000
MAX_DOKUMENTE = 12
MAX_WEITERE = 40
MAX_TEXT = 160
MAX_NOTIZ = 3000
MAX_VERWORFEN = 6000

DIENSTE = ("daten", "aktualisieren", "geraet", "dokument", "dokumente_suchen", "vorschlag", "aus_dokument",
           "einstellungen", "diagnose", "verbund_suchen")
NUR_ANTWORT = ("daten", "dokumente_suchen", "diagnose", "verbund_suchen")
