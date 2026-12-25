# Hinweise für Claude

## Versionsnummern und Releases

- Jede Änderung an `custom_components/` bekommt eine neue Nummer `x.y.z`, überall gleich: `manifest.json`, `const.py`
  (`VERSION`), Karte (`VERSION`, muss die erste `…VERSION = "…"` der Datei bleiben). `tests/test_paket.py` prüft das.
- Push auf `main` → Action „Release“ legt Tag und Release an. Betreff „x.y.z: Was ist neu“, darunter kurz auf Deutsch.
- Neue Funktionen auch in den zugeklappten Erklärungen der Karte beschreiben.
- Vor einem Neustart von Home Assistant prüfen, ob ein Update oder Backup läuft.

## Datenschutz

- Öffentliches Repo: keine echten Geräte, Seriennummern, Adressen, Händler oder Beträge. Beispiele sind erfunden
  (IP-Adressen aus 192.0.2.0/24). Für Zahlen aus dem echten System reicht der Dienst `diagnose`.

## Aufbau

- `logik.py` (ohne Home Assistant): Speicher (`geraete` mit Kennung `v…`, `verworfen`, `einstellungen`), `geraet_setzen`,
  `dokument_uebernehmen` (Eckdaten → Felder über `_FELD`, Rest → `weitere`), `vorschlaege_bilden` (`ha:<device_id>`),
  `garantie`, `garantie_daten`, `garantie_speichern`, `auswerten`, `verbund_suchen`.
- `quellen.py`: Paperless (nur lesen), Geräteverzeichnis (`HA_OHNE` = Integrationen ohne echte Geräte), FRITZ!Box Tools
  (`entry.runtime_data.devices`, sonst `device_tracker`).
- `kern.py`: Takt, Dienste, Fundstelle der Karte. `nach_start.py` ist in allen peBs-Integrationen gleich.
- Karte: gemeinsame Bausteine (`PebsPosition` … `PebsVerbund`) wie in allen peBs-Karten – Änderungen überall mitziehen.
- peBs Assistent ab 1.81.0 ruft `aus_dokument` auf und springt mit `?pebs_geraet=<id>&pebs_geraet_form=1` hierher.

## Entscheidungen des Nutzers (ab 2.0.0)

- Diese Liste ist führend für Kaufdaten und Garantie, die Garantieablaufliste entsteht daraus (`garantie_daten`,
  `garantie_speichern`, Zuordnung in `_ZU_GERAET`; v1234abcd ↔ g1234abcd). Nie umgekehrt.
- IP-Adresse: freies Feld ohne Prüfung und ohne Abfragen (feste Adressen). Aus der FRITZ!Box kommt nur die Adresse –
  keine Vorschläge und keine Geräte. Kein Takt: gelesen wird beim Öffnen der Karte.
