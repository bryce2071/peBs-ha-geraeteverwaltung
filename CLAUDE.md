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
- `kaufpreis` ist immer der Gesamtpreis (Anzahl × Einzelpreis); `einzelpreis` gibt es nur als Eingabe des Dienstes `geraet`.
- `bereich` heißt überall „Bereich“ (nicht mehr Verwendungsbereich). `kategorie` (ab 2.4.0): was für ein Gerät es ist;
  Auswahl `KATEGORIEN` plus benutzte eigene Werte. Geraten (`kategorie_raten`) wird nur bei neuen Geräten.
- Nach dem Speichern eines vorhandenen Geräts nicht hinterherspringen (ab 2.7.0, `_stelleHalten`): Der Nutzer arbeitet die
  Liste von oben nach unten durch, das nächste Gerät soll an dieser Stelle stehen.
- Überschrift automatisch (ab 2.9.0, `titel_auto`): `anzeige` entsteht aus Kategorie, Hersteller, Modell und folgt jeder Änderung.
  `name` bleibt dabei stehen (Originaltitel für die Bestellliste, „K1 Partyraum Fenster“ …) und wird nur mitgezogen, wenn er
  selbst bloß die alte Vorgabe war. An bei von Hand neu angelegten Geräten, sonst aus – nie von selbst einschalten.
  Die Anzahl steht nie im Namen, die Karte setzt sie davor.
- Packungen (ab 2.6.0): `menge` = gekaufte Packungen (wie Bestellung und Rechnung), `packung` = Stück je Packung. `name` bleibt
  der Originaltitel (Zuordnung zur Bestellliste); gezeigt werden `stueck` und `anzeige` aus `auswerten`. Erkannt wird nur bei
  neuen Geräten und einmalig beim Update (`packung_erkannt`), nie über Eingetragenes hinweg.
- Mehrfachauswahl (ab 2.5.0): `_mehr` in der Karte, Dienst `mehrere`. „Nicht mehr in Verwendung“ ist kein Zustand, sondern
  `archiviert` (Ausgemustert).
- Gruppen (ab 2.3.0): Käufe aus mehreren Artikeln soll der Nutzer als ein Teil sehen. Die Artikel bleiben eigene Geräte
  mit dem Feld `gruppe` (`u…`), Name in `gruppen`. Legt Claude Geräte an, die zusammen ein Teil ergeben, gleich als Gruppe:
  Dienst `geraet` mit `gruppe: "<Name>"` oder danach `gruppe` (`speichern` mit `name` und `ids`). Unabhängige Geräte aus
  einer Bestellung bleiben einzeln. Von Hand Getrenntes (`gruppen_nicht`) nicht wieder zusammenfügen.

## Weitere zeigen: Ansicht bleibt stehen (ab 2.9.2)

- Jeder Knopf, der Zeilen nachlädt („Weitere zeigen“, „Alle … zeigen“), bekommt das Attribut `data-pebs-weiter` (bei
  Umschaltern nur zugeklappt). `PebsPosition` hält dann fest, was über dem Knopf steht; die neuen Zeilen wachsen nach unten.
