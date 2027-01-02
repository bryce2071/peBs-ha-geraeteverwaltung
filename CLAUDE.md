# Hinweise für Claude

**Erster Schritt bei jeder Änderung** (Regel des Nutzers vom 2.1.2027): die Prüfliste durchgehen – `docs/pruefliste.md` im Repo
peBs-ha-assistent. Sind alle festen Regeln in dieser Karte enthalten und richtig umgesetzt, und stimmen die Hilfetexte hinter dem
Fragezeichen noch? Was fehlt oder falsch ist, gleich mit ändern und ihm danach sagen. Schnellprüfung (zeigt nur Abweichungen):
`python werkzeuge/karten_pruefen.py <Repo-Ordner>` im Repo peBs-ha-assistent.

## Versionsnummern und Releases

- Jede Änderung an `custom_components/` bekommt eine neue Nummer `x.y.z`, überall gleich: `manifest.json`, `const.py`
  (`VERSION`), Karte (`VERSION`, muss die erste `…VERSION = "…"` der Datei bleiben). `tests/test_paket.py` prüft das.
- Push auf `main` → Action „Release“ legt Tag und Release an. Betreff „x.y.z: Was ist neu“, darunter kurz auf Deutsch.
- Neue Funktionen auch in den zugeklappten Erklärungen der Karte beschreiben.
- Vor einem Neustart von Home Assistant prüfen, ob ein Update oder Backup läuft.
- Home Assistant nie selbst neu starten (Regel seit 29.12.2026): Neustart über die Neustart-Zentrale eintragen
  (`pebs_logs_auswertung.neustart`: vor der Installation `aktion: arbeite`, danach `aktion: wunsch`).

## Datenschutz

- Öffentliches Repo: keine echten Geräte, Seriennummern, Adressen, Händler oder Beträge. Beispiele sind erfunden
  (IP-Adressen aus 192.0.2.0/24). Für Zahlen aus dem echten System reicht der Dienst `diagnose`.

## Aufbau

- `logik.py` (ohne Home Assistant): Speicher (`geraete` mit Kennung `v…`, `verworfen`, `einstellungen`), `geraet_setzen`,
  `dokument_uebernehmen` (Eckdaten → Felder über `_FELD`, Rest → `weitere`), `vorschlaege_bilden` (`ha:<device_id>`),
  `garantie`, `garantie_daten`, `garantie_speichern`, `auswerten`, `verbund_suchen`.
- `quellen.py`: Paperless (nur lesen), Geräteverzeichnis (`HA_OHNE` = Integrationen ohne echte Geräte), FRITZ!Box Tools
  (`entry.runtime_data.devices`, sonst `device_tracker`).
- `kern.py`: Speicher, Dienste, Fundstelle der Karte. `nach_start.py` siehe „Zeitgeber erst nach dem Start“.
- Karte: gemeinsame Bausteine (`PebsPosition` … `PebsVerbund`) wie in allen peBs-Karten – Änderungen überall mitziehen.
- peBs Assistent ab 1.81.0 ruft `aus_dokument` auf und springt mit `?pebs_geraet=<id>&pebs_geraet_form=1` hierher.

## Entscheidungen des Nutzers (ab 2.0.0)

- Diese Liste ist führend für Kaufdaten und Garantie, die Garantieablaufliste entsteht daraus (`garantie_daten`,
  `garantie_speichern`, Zuordnung in `_ZU_GERAET`; v1234abcd ↔ g1234abcd). Nie umgekehrt.
- IP-Adresse: freies Feld ohne Prüfung und ohne Abfragen (feste Adressen). Aus der FRITZ!Box kommt nur die Adresse –
  keine Vorschläge und keine Geräte. Kein Takt: gelesen wird beim Öffnen der Karte.
- IP-Adresse eintragen: beim Tippen Auswahl aus den Adressen der FRITZ!Box; ist das Feld beim Speichern leer und die
  MAC-Adresse bekannt, wird sie einmal gefüllt (`kern._ip_ergaenzen`). Danach ändert sie sich nie von selbst.
- In die Garantieablaufliste kommt jedes Gerät mit Kaufdatum oder Garantieangabe (`in_garantieliste`). Beleg dort sind nur
  Dokumente der Art Rechnung oder Garantiekarte (`GARANTIE_DOKUMENTE`). Löschen hier entfernt das Gerät auch dort, und der
  Kauf kommt dort nicht wieder als Vorschlag. „Rechnung hochladen“ (`_a_hochladen`) geht über deren Dienst `beleg`
  (`erwarten`) und den peBs Assistenten.
- Einmalige Übernahme am 26.12.2026: alle Einträge der Garantieablaufliste wurden Geräte (`garantie_uebernommen`);
  sie läuft kein zweites Mal.
- Vorschläge aus Home Assistant (ab 2.0.1): ohne „FRITZ!Box Tracked device“ (alles, was nur die FRITZ!Box kennt), ohne
  reine Software (`HA_OHNE`) und ohne Teile der NAS (`_TEIL`). Hängt ein Gerät an der FRITZ!Box (Thermostat, Steckdose),
  werden deren Adresse und Link nicht übernommen.
- `kaufpreis` ist immer der Gesamtpreis (Anzahl × Einzelpreis); `einzelpreis` gibt es nur als Eingabe des Dienstes `geraet`.
- `bereich` heißt überall „Bereich“ (nicht mehr Verwendungsbereich). `kategorie` (ab 2.4.0): was für ein Gerät es ist;
  Auswahl `KATEGORIEN` plus benutzte eigene Werte. Geraten (`kategorie_raten`) wird nur bei neuen Geräten.
- Nach dem Speichern eines vorhandenen Geräts nicht hinterherspringen (ab 2.7.0, `_stelleHalten`): Der Nutzer arbeitet die
  Liste von oben nach unten durch, das nächste Gerät soll an dieser Stelle stehen.
- Überschrift automatisch (ab 2.9.0, `titel_auto`): `anzeige` entsteht aus Kategorie, Hersteller, Modell (ab 2.19.0: nach dem
  Aufbau des Nutzers, siehe unten) und folgt jeder Änderung.
  `name` bleibt dabei stehen (Originaltitel für die Bestellliste, „K1 Partyraum Fenster“ …) und wird nur mitgezogen, wenn er
  selbst bloß die alte Vorgabe war. An bei von Hand neu angelegten Geräten, sonst aus – nie von selbst einschalten.
  Die Anzahl steht nie im Namen, die Karte setzt sie davor.
- Eigene Nummer, Einsatzzweck, Aufbau der Überschrift, Name beim Import (ab 2.19.0, Wunsch vom 30.12.2026):
  - Felder `eigene_nr` („Eigene Nummer“, z. B. „S12“ – schreibt der Nutzer mit Edding aufs Gerät) und `zweck`
    („Einsatzzweck“, z. B. „Aquarium Heizstab“, ändert er laufend; Auswahl `zwecke` aus `auswerten`, auch im Dienst
    `mehrere` und unter „Mehrere ändern“). Beim Aufteilen bleibt `eigene_nr` bei Teil 1.
  - Aufbau der Überschrift: Einstellung `titel_muster` (zentral, Dienst `einstellungen`, nur Administratoren) – freier Text
    mit Variablen `{Bezeichnung}` aus `const.TITEL_FELDER` (Bereich, Gerätekategorie, Standort, Hersteller, Modell, Eigene
    Nummer, Einsatzzweck, Seriennummer, Artikelnummer, Für, Name beim Import; Groß/klein egal, auch die Kennung geht).
    Standard `TITEL_STANDARD` = wie vor 2.19.0. `logik.titel_auto(e, muster)`: leere Variablen fallen weg
    (`titel_aufraeumen`: keine doppelten Leerzeichen, leeren Klammern, verwaisten Trennzeichen), Hersteller entfällt, wenn
    das Modell schon damit beginnt und im Aufbau steht. `titel_muster_pruefen`: unbekannte Variable, offene Klammer oder
    gar keine Variable → Fehler; leer → Standard. `einstellungen_setzen` zieht nach einem neuen Aufbau `name` der Geräte
    mit, deren Name nur die alte Vorgabe war. Der Haken je Gerät (`titel_auto`) bleibt – nie von selbst einschalten.
  - Karte: `pebsTitel` und `titelFehler` (oben bei `azPaare`) sind dieselbe Regel wie in `logik` – immer beide ändern;
    `tests/test_paket.py` vergleicht sie mit node. `_musterZeile(ort)` (unter dem Haken im Formular und in den
    Einstellungen) zeigt den Aufbau und öffnet `_musterHtml`: Feld `data-muster`, Variablen als Knöpfe von A bis Z
    (`_a_musterVar` setzt an die Schreibmarke), Vorschau am Gerät im Formular (`_musterVorschau`, ohne Neuzeichnen),
    „Aufbau speichern“ (`_a_musterSpeichern`), „Standard einsetzen“. Zustand `_musterAuf = { ort, text }`.
    Keine geschweiften Klammern in `translations/*.json` (Home Assistant liest sie als Platzhalter).
  - `name_import` („Name beim Import“): wird beim Anlegen aus Vorschlag, Dokument oder Garantieliste gesetzt
    (`geraet_setzen` mit `quelle != "hand"`, `garantie_speichern`, beim Verknüpfen eines Vorschlags, wenn leer) und
    ändert sich danach nie von selbst; `ergaenzen` fasst ihn nicht an. Im Formular immer sichtbar und schreibgeschützt
    (Wunsch: „immer in einem Feld stehen“), aufgeklappt unter „Gerät“. Korrigieren geht nur über den Dienst `geraet`.
    Einmaliges Nachtragen für ältere Geräte: `import_nachtragen` (Merker `import_nachgetragen`, in `kern._lesen`) – aus
    Home Assistant der Name von dort, sonst der gespeicherte Name; von Hand angelegte bleiben leer.
  - Die Karte verträgt eine ältere Integration (zwischen Installation und Neustart): ohne `titel_felder` in den Daten
    gibt es keinen Knopf „Aufbau ändern …“, die neuen Felder speichert erst die neue Integration.
- Packungen (ab 2.6.0): `menge` = gekaufte Packungen (wie Bestellung und Rechnung), `packung` = Stück je Packung. `name` bleibt
  der Originaltitel (Zuordnung zur Bestellliste); gezeigt werden `stueck` und `anzeige` aus `auswerten`. Erkannt wird nur bei
  neuen Geräten und einmalig beim Update (`packung_erkannt`), nie über Eingetragenes hinweg.
- Alles auf- und zuklappen (ab 2.7.0): „Alle ausklappen/einklappen“ über der Liste gilt für die Bereiche (`_a_alleBereiche`,
  `_zu`), der Doppelpfeil an der Überschrift für die Geräte darin und in einer offenen Gruppe für ihre Artikel (`_a_alleDrin`,
  `_offen`). Kommt eine neue Ebene dazu, dort dasselbe anbieten.
- Mehrfachauswahl (ab 2.5.0): `_mehr` in der Karte, Dienst `mehrere` (`bereich`, `kategorie`, `zustand`, ab 2.9.0 `titel_auto`;
  nur Übergebenes ändert sich, bei einem Fehler nichts). „Nicht mehr in Verwendung“ ist kein Zustand, sondern
  `archiviert` (Ausgemustert).
  - Ab 2.15.0 (Wunsch vom 30.12.2026: mit der Auswahl auch löschen, zur Gruppe hinzufügen „oder was auch immer“): Dienst
    `mehrere` nimmt auch `standort`, `person` und `gruppe` (Kennung oder Name: vorhandene Gruppe → alle kommen dazu, neuer
    Name → neue Gruppe aus mindestens zwei Geräten) sowie `aktion: heraus` (aus ihren Gruppen nehmen) und
    `aktion: loeschen`. Alles wird vor der ersten Änderung geprüft – bei einem Fehler ändert sich nichts.
  - Karte: Felder Standort, Für, Gruppe (mit Auswahlliste) in `_mehrHtml`; Knöpfe „aus Gruppe nehmen“ und „löschen …“
    (`_a_mehrAktion`). Die Rückfrage vor dem Löschen (`_frage === "mehrLoeschen"`) zeigt immer alle betroffenen Geräte,
    nie gekürzt (Regel des Nutzers: Er bestätigt nur, was er vollständig sieht). Leeren eines Felds für mehrere geht
    nicht – leer heißt „nicht ändern“.
  - Ab 2.18.0 (Wunsch vom 30.12.2026: „die ganzen Formularfelder“ auch für mehrere bzw. eine ganze Gruppe vergeben und
    den Namen automatisch erzeugen): `logik.MEHRERE_FELDER` – dazu Hersteller, Modell, Artikelnummer, In Betrieb seit,
    Lieferant, Bestellnummer, Kaufdatum, Garantiedauer, Art der Garantie, Garantiestart, Link zum Handbuch,
    Softwareversion. Bewusst nicht: Name von Hand, Seriennummer, Preis, Anzahl, IP/MAC, Garantiefall, Notiz (gehören
    zu einem Stück). `mehrere_setzen` prüft erst alle Geräte (`_uebernehmen`) und trägt dann ein – ein Fehler bei einem
    Gerät ändert keins. Karte: Felder über `feld()` in `_mehrHtml`, „Name / Überschrift“ = `titel_auto`; Knopf
    „Alle Artikel ändern“ in der geöffneten Gruppe (`_a_mehrGruppe`) wählt ihre Artikel aus. Kommt ein Feld ins
    Formular, das für mehrere Sinn hat, auch hier ergänzen.
- Gruppen (ab 2.3.0): Käufe aus mehreren Artikeln soll der Nutzer als ein Teil sehen. Die Artikel bleiben eigene Geräte
  mit dem Feld `gruppe` (`u…`), Name in `gruppen`. Legt Claude Geräte an, die zusammen ein Teil ergeben, gleich als Gruppe:
  Dienst `geraet` mit `gruppe: "<Name>"` oder danach `gruppe` (`speichern` mit `name` und `ids`). Unabhängige Geräte aus
  einer Bestellung bleiben einzeln. Von Hand Getrenntes (`gruppen_nicht`) nicht wieder zusammenfügen.
  - Logik: `gruppe_dienst` (`speichern` = Name und alle Teile, `dazu`, `heraus`, `aufloesen`, `nicht` = Vorschlag
    ausblenden); die Geräte selbst ändern sich dabei nie. Bleibt nur ein Teil übrig, löst `_gruppen_pruefen` die Gruppe auf.
  - Neuer Artikel mit derselben Bestellnummer kommt von selbst in die Gruppe (`_gleiche_bestellung`). Bestellungen mit
    mehreren einzelnen Artikeln stehen als Hinweis über der Liste (`gruppen_vorschlagen`, Karte `_zusammenHtml`).
  - Eine Gruppe zählt in den Zählern als ein Gerät (`anzahl` in `auswerten`). An die Garantieablaufliste gehen die Artikel einzeln.
  - Karte: `_paketHtml` (Gruppe in der Liste), `_gruppeFormHtml` (anlegen und bearbeiten), Aktionen `_a_gr…`.
- Packung aufteilen (ab 2.14.0, Wunsch vom 30.12.2026: ein als Einzelartikel angelegter Eintrag mit mehreren Stück soll auf
  Knopfdruck zu einzelnen Teilen in einer Gruppe werden): Dienst `geraet` mit `aktion: aufteilen` (`logik.aufteilen`).
  - Aus `menge × packung` Stück (2 bis `MAX_AUFTEILEN`) werden so viele Geräte mit `menge = packung = 1`. Der Eintrag selbst
    bleibt Teil 1 (Kennung, Garantie-Kennung, Links bleiben gültig), die anderen sind Kopien mit allen Angaben und
    Dokumenten, aber ohne Seriennummer, IP, MAC, Netzwerkname, `ha_id`, `garantie_id` und Garantiefall. Preis auf den Cent
    verteilt (32,99 € → 11,00 / 11,00 / 10,99). `name` bleibt der Originaltitel.
  - Felder je Teil: `teil` (Nummer), `teil_von`, `teil_packung` (Stück je Packung vorher – damit `_anzeige` „3er-Pack“ aus dem
    Titel nimmt und das Zusammenfassen die Packung wiederherstellt), `teil_aus` (Kennung von Teil 1). `auswerten` gibt
    `teil_text` („Teil 1 von 3“) – steht in der Zeile und unter „Kauf“.
  - Gruppe: die vorhandene des Eintrags, sonst eine neue mit der Überschrift des Eintrags als Namen.
  - Zurück: `aktion: zusammenfassen` an einem beliebigen Teil (`logik.zusammenfassen`) – alle noch vorhandenen Teile werden
    wieder ein Eintrag (Angaben von Teil 1, Preise addiert, Dokumente dazu, Seriennummern der anderen in die Notiz); sind
    nicht mehr alle Teile da, wird die Anzahl die Zahl der Teile mit Packung 1.
  - Karte: Knöpfe „Aufteilen“ (nur bei `stueck > 1`) und „Wieder zusammenfassen“ (nur bei `teil_text`) in `_detailsHtml`,
    beide mit Rückfrage an Ort und Stelle über `_frage` (`teil:<id>`, `zus:<id>`), ausgeführt über `_a_geraet`; nach dem
    Aufteilen ist die Gruppe offen. Hilfe: „Packung aufteilen“ in „Wichtig zu wissen“.
- Auswahllisten von A bis Z (ab 2.16.0, Wunsch vom 30.12.2026: „alle Pull-Down-Felder alphabetisch von A bis Z“; am selben
  Tag als Regel für ALLE peBs-Karten festgelegt – diese Karte ist das Vorbild, die Helfer für andere Karten von hier nehmen): Jede
  Auswahlliste der Karte ist sortiert – `<select>` über `azPaare` (leerer Wert „nicht ändern“ bleibt oben), `<datalist>`
  und Listen mit Suche über `az` bzw. `azVergleich` (deutsch, Groß/klein egal, Umlaute beim Grundbuchstaben, Zahlen
  nach Wert). `auswerten` liefert `bereiche`, `kategorien`, `standorte` und `gruppen` schon sortiert (`logik.az`); die
  feste Reihenfolge von `BEREICHE` gilt nicht mehr. Neue Auswahllisten immer über diese Helfer bauen.
- Liste in drei Ebenen (ab 2.17.0, Wunsch vom 30.12.2026: oben der Bereich, darunter eingerückt mit anderer
  Hintergrundfarbe die Gerätekategorie, darin die Artikel): `_listeHtml` bildet je Bereich eine Zwischenebene je
  Gerätekategorie (`h4.katkopf` grün, `.kat-ebene`/`.kat-inhalt` eingerückt; „Ohne Kategorie“ zuletzt, sonst A bis Z).
  Eine Gruppe steht bei der häufigsten Kategorie ihrer Artikel (`_katVon`). Zugeklappte Kategorien stehen wie Bereiche in
  `_zu`, mit dem Schlüssel `k:<Bereich>|<Kategorie>`; `_bereichAuf` öffnet einen Bereich samt seinen Kategorien (Sprung
  aus anderen Karten, Doppelpfeil). Zahl, orange Claude-Zahl, Doppelpfeil und „Alle“ der Mehrfachauswahl gibt es auf
  jeder Ebene.
- Anzahl, Einzelpreis, Gesamtpreis sind im Formular eigene Felder und rechnen gegenseitig mit (`_preisRechnen`).
- Angaben am aufgeklappten Gerät (ab 2.2.0, Wunsch: „schnell erfassbar fürs Auge“, stärker abgetrennt): jede Angabe ein
  eigenes Kästchen (`.werte > div`, erzeugt von `z()` und `gruppe()` in `_detailsHtml`) – grau hinterlegt, farbiger
  Trennstrich links, Bezeichnung klein oben, Wert kräftig direkt darunter. Nie wieder Bezeichnung links und Wert
  rechtsbündig. Spalten in allen Blöcken gleich breit (`auto-fill`), unter 520 px Kartenbreite zwei Spalten; Notiz und
  Garantiefall über die ganze Breite (`breit`). Neue Angaben über `z()` ergänzen.
- „Gehört zu …“ bei den Vorschlägen (ab 2.1.0): Suchfeld mit Trefferliste statt `<select>`, weil die Liste zu lang wurde
  (`_zuKnopfHtml`, `_zuListeHtml`, `_zuTreffer`). Lange Auswahllisten immer mit Suche; beim Tippen nur die Treffer neu
  zeichnen, nicht das Feld.

## Weitere zeigen: Ansicht bleibt stehen (ab 2.9.2)

- Jeder Knopf, der Zeilen nachlädt („Weitere zeigen“, „Alle … zeigen“), bekommt das Attribut `data-pebs-weiter` (bei
  Umschaltern nur zugeklappt). `PebsPosition` hält dann fest, was über dem Knopf steht; die neuen Zeilen wachsen nach unten.

## Geräte aus Dokumenten (ab 2.10.0)

- Wunsch des Nutzers: Geräte legt der peBs Assistent automatisch an, aber erst nach der Prüfung, ob es sie schon gibt; im
  Zweifel fragen („gibt es eventuell schon, ist das dasselbe?“); alles zurücknehmbar („War kein Gerät“).
- `erkannt.py` (ohne Home Assistant), Speicher `sp["erkannt"]` (je Gerät eines Dokuments: `dok`, `pid`, `werte`, `status`
  angelegt | verknuepft | frage | nein, `gid`, `felder` = ergänzte Angaben für das Zurücknehmen, `kopie` = entferntes Gerät).
  `verarbeiten` (Dienst `geraete_erkannt`): gleiche Seriennummer oder Dokument hängt schon daran → verknüpfen (nur leere
  Felder); gleiches Modell, gleiche Artikelnummer oder ähnlicher Name → fragen; `sicherheit` hoch und nichts Ähnliches →
  anlegen; sonst fragen. „nein“ und von Hand Gelöschtes gelten auch nach dem neuen Auswerten.
- `assistent_offen`/`assistent_entscheiden`: die Fragen unter „Zu entscheiden“ im Assistenten. `verbund_korrektur`:
  Vertrag in `docs/verbund.md` im Repo peBs-ha-assistent, Punkt 9.
- Hat ein automatisch angelegtes Gerät noch andere Dokumente oder ein Home-Assistant-Gerät, löst „War kein Gerät“ nur das
  Dokument – das Gerät bleibt.

## Dubletten (Regel für alle peBs-Integrationen, festgelegt am 27.12.2026)

- Wunsch des Nutzers: Vor jedem automatischen Anlegen oder Übernehmen prüfen, ob es das schon gibt.
  - Sicher doppelt: das neue Exemplar von selbst weg, das ältere bleibt mit allem, was daran hängt. Nur eine Meldung
    „… war eine Dublette“ – keine Aufgabe, zählt nirgends mit –, mit „Zurückholen“, wo es geht.
  - Unsicher: eine Frage „Ist das doppelt?“ mit Ja und Nein und beiden Dokumenten bzw. Einträgen direkt darunter
    (nebeneinander, am Handy untereinander). Nur dann eine Aufgabe.
  - Anderes Datum, anderer Betrag, andere Nummer oder eine andere Person im Haushalt: kein Doppel, keine Frage.
- Dokumente (Paperless, Synology Drive) prüft und löscht nur peBs Assistent; hier geht es um die eigenen Einträge.
  Vorbild: Repo peBs-ha-assistent, `dubletten_logik.py`, `dubletten.py`, in der Karte `_dublettenHtml` und
  `_dubletteFrageHtml` (dort in der CLAUDE.md: „Dubletten ab“).
- Umgesetzt für Geräte aus Dokumenten (`erkannt._einordnen`: gleiche Seriennummer → Dokument anhängen, kein zweites
  Gerät; ähnlich → fragen); ab 2.11.0 beide direkt unter der Frage (`erkannt._paar`, Feld `paar`, Vertrag in
  `docs/verbund.md` im Repo peBs-ha-assistent, „Dubletten“). Schon doppelt in der Liste stehende Geräte werden nicht gesucht.

## Aktualisieren-Knopf und „Zuletzt aktualisiert“ (feste Regel für alle peBs-Karten, 27.12.2026)

- Jeder Knopf, der Daten neu holt, nutzt den gemeinsamen Baustein `PebsAktualisieren` (Attribut `data-pebs-ak`, unverändert
  aus den anderen Karten): Solange es läuft, dreht sich das ⟳; danach kurz ✓ (grün) oder rot mit dem Grund. Holt die
  Integration von selbst Daten, setzt die Karte `data-pebs-ak="laeuft"`.
- Beim Knopf steht immer `pebsStand(zeit)`: „Zuletzt aktualisiert: TT.MM.JJJJ, HH:MM Uhr“ – mit Datum, nicht „Stand“,
  „heute“ oder „vor 5 Min.“. `zeit` ist der letzte gelungene Abruf der Integration; lädt der Knopf nur die Ansicht neu,
  der Zeitpunkt dieses Ladens. Nach dem Aktualisieren muss dort die neue Zeit stehen.
- `pebsStand` steht direkt hinter `PebsAktualisieren` und ist in allen peBs-Karten gleich.

## „Antworten“ im Baustein „Weitergeben“ (gemeinsamer Baustein, von Anfang an; Erklärung in der Karte ab 2.12.1)

- Wunsch des Nutzers (20.12.2026): direkt unter Claudes Antwort antworten können, ohne woandershin zu springen.
- Unter der letzten beantworteten Rückfrage aus „Claude fragen“ steht „Antworten“ – das Feld öffnet sich genau dort
  (`fragenFormular(karte, k, auf)`), gesendet über `pebs_assistent.frage` mit `antwort_auf`; Claude sieht dabei Frage
  und Antwort davor. Erklärung zugeklappt in der Hilfe („Claude antworten“). Abhaken durch Claude
  (`erledigen` → `<domain>.eintrag_erledigt`, peBs Assistent ab 1.68.0) gibt diese Karte nicht mit – ohne ändert sich
  nichts. Den Baustein in allen peBs-Karten gleich halten (Vorlage: eine aktuelle Karte, z. B. peBs Kontoauszüge).

## Fragen an Claude als orange Zahl (ab 2.13.0, Regel für alle peBs-Karten mit „Claude fragen“)

- Wunsch des Nutzers (27.12.2026): Alles, was er in Home Assistant in ein Claude-Feld eingibt, bekommt eine orange Zahl
  und zählt in jedem Bereich mit, wo das geht – vom Absenden, bis die Antwort gesehen ist.
- Der Baustein „Weitergeben“ (gleich in allen peBs-Karten, Stand peBs Assistent 1.97.0) schickt beim Fragen den Reiter
  mit (`pebsReiter()` der Karte) und hat die Helfer `claudeAnzahl` (je Eintrag, Schlüssel wie bei
  `PebsWeitergeben.knoepfe`), `claudeJeReiter` (Fragen ohne oder mit unbekanntem Reiter zählen beim angegebenen Reiter,
  so ergeben die Reiter zusammen alle Fragen der Karte), `claudeZahl` (orange mit Sprechblase, `.pebs-claude-zahl`) und
  `claudeNeu` (in `set hass`: neu zeichnen, wenn sich die Zahlen ändern). Daten: `sensor.pebs_assistent_in_arbeit`,
  Attribute `claude_schluessel` und `claude_reiter`. peBs Menü-Zahlen färbt die Zahl grau, wenn „Fragen an Claude“ der
  Karte nicht mitzählt.
- Hier: keine Reiter – `_cz(...ids)` je Gerät (`geraet:<id>`) und je Bereich (Summe der Geräte, auch in Gerätegruppen). Hilfe: Punkt in „Wichtig zu wissen“.
- Neue Einträge mit „Claude fragen“ bekommen die Zahl ebenso, neue Bereiche die Summe ihrer Einträge.

## Zeitgeber erst nach dem Start (gemeinsamer Baustein)

- `nach_start.py` ist in allen Integrationen mit diesem Baustein gleich (Änderungen überall mitziehen): `async_call_later`
  und `async_track_time_interval` von dort statt aus `homeassistant.helpers.event` nehmen – `tests/test_nach_start.py`
  prüft das. Die Zeit läuft erst ab dem fertigen Start. Grund: Home Assistant wartet am Ende des Starts auf alle
  angemeldeten Aufgaben, höchstens 5 Minuten; das Einlesen hielt den Start so lange auf. Auch der erste Lauf beim Start
  gehört dahin – kein `hass.async_create_task` in `async_start`.
  Eingebaut in (Stand 27.12.2026): Assistent, Kostenaufstellung, Versicherungen, Strom & Wasser, Gehaltsabrechnungen,
  Kontoauszüge, Krankenkassenleistungen, Diabetes-Live, Hausanalyse, Garantieablaufliste, Google Play, Laborwerte,
  Einkäufe, Update-Überwachung, Grundlast, YouTube-Serien, FRITZ!Box-Infos, BVB-Infos, Geräteverwaltung. Bewusst nicht:
  YourLoops und Medikamente (Alarme und Erinnerungen sollen nach einem Neustart nicht später kommen), Warmwasser und
  Aquarium (Steuerung), Logs-Auswertung (misst den Start selbst); Fahrtenbuch und Dawarich warten schon selbst mit
  `async_at_started`; die übrigen haben beim Start keine solche Aufgabe.

## Veröffentlichung: Lizenz, Haftungsausschluss, keine echten Daten

Das Repo ist öffentlich. Seit 6.12.2026 gilt (so für alle peBs-Repos festgelegt):

- Lizenz MIT (Datei `LICENSE`). Die README endet mit dem Abschnitt „Haftungsausschluss“ (privates Hobbyprojekt,
  kostenlos und ohne Gewähr, Nutzung auf eigene Gefahr, darunter eine englische Zeile) – beim Überarbeiten der
  README stehen lassen.
- Tests, Beispiele und Kommentare nur mit erfundenen Namen und Orten (z. B. „Musterstadt“): keine echten Namen,
  Adressen, Koordinaten, Kennzeichen, Vertrags- oder Versichertennummern, Zugangsdaten oder Messwerte.

## Mit zwei Fingern zoomen (ab 2.25, gemeinsamer Baustein)

- Wunsch des Nutzers vom 2.1.2027: jede angezeigte oder geöffnete Datei (PDF, Bild, Foto) mit zwei Fingern größer und kleiner
  ziehen – Regel für alle peBs-Karten, auch für neue Stellen, die eine Datei zeigen.
- Baustein `PebsZoom` (steht vor „✕ zum Leeren“, Beschreibung in seinem Kopf) – gleich in Geräteverwaltung, Garantieablaufliste,
  Krankenkassenleistungen, Fahrtenbuch, Hausanalyse, Medikamente (Dexcom-Teil) und News; Änderungen überall mitziehen. Der
  peBs Assistent hat seit 1.120.0 ein eigenes Verfahren (`_fingerZoom`) mit gleichem Verhalten: 50 bis 500 %, knapp neben
  100 % rastet es ein, die Stelle zwischen den Fingern bleibt stehen.
- Hier: Rahmen `.ansicht .seiten`, Zoom in `v.zoom` (`_ansichtZu`, `_zoomVonHand`); Bilder rechnen über `calc(min(100%, 640px) * Zoom)`.
- Erklärt zugeklappt unter „Wichtig zu wissen“ (Punkt „Mit zwei Fingern zoomen“).

## ✕ zum Leeren (gemeinsamer Baustein)

- Regel für alle peBs-Karten (Wunsch des Nutzers vom 8.12.2026): in jedem Eingabe- und Suchfeld ein ✕ zum Löschen des
  Eingetippten. `PebsLeeren` in `custom_components/pebs_geraeteverwaltung/frontend/pebs-geraeteverwaltung-karte.js`
  steht vor „Markieren und kopieren“ und ist in allen peBs-Karten mit Eingabefeldern gleich – Änderungen in allen
  Karten mitziehen; für neue Karten unverändert aus einer bestehenden nehmen. Eingebunden mit
  `PebsLeeren.anbinden(this.shadowRoot)` in `GeraeteKarte`. Neue Felder brauchen nichts: Der Baustein kennzeichnet sie
  selbst (MutationObserver, Attribut `data-pebs-x`).
- Verhalten: Steht etwas im Feld, zeigt es rechts ein ✕ – in Suchfeldern immer (`type="search"` oder „such“, „search“,
  „filter“ in Name, Klasse, Platzhalter bzw. `data-*` → `data-pebs-x="suche"`), in anderen Feldern nur mit Fokus, am
  Rechner auch beim Darüberfahren. Schmale Felder (unter 110 px, `data-pebs-x-eng`) bekommen ein kleineres ✕,
  mehrzeilige eins oben rechts (links vom Rollbalken). Tipp aufs ✕: Feld leer, `input` sofort, `change` beim Verlassen
  des Felds wie beim Tippen – oder sofort, wenn es nicht ausgewählt war; ein nicht ausgewähltes Suchfeld bekommt dabei
  keinen Fokus (am Handy geht keine Tastatur auf). Strg+Z gleich danach holt den Text zurück.
- Technik: Das ✕ ist ein Hintergrundbild im Feld (kein zusätzliches Element, das Layout bleibt); der Tipp in seinen
  Bereich wird in der Capture-Phase der Wurzel abgefangen (`pointerdown`, `mousedown`, `click`). Felder ohne
  Platzhalter bekommen `placeholder=" "`, damit `:placeholder-shown` „leer“ erkennt. Seit 28.12.2026 (Version 2.13.1)
  prüft auch `mousedown` den Tipp, wenn kein `pointerdown` ankam – am Handy schluckt der Griff zum Vergrößern
  niedriger Textfelder (unten rechts, für Finger rund 30 px groß) sonst die Berührung, nur `mousedown` und `click`
  kommen an.
- Ohne ✕ bleiben Datum und Uhrzeit, Haken, Schieber und Dateiauswahl, schreibgeschützte Felder und Felder mit
  `data-pebs-x="aus"` – für Felder mit eigenem Knopf zum Leeren (hier keins).
- Erklärt zugeklappt unter „Wichtig zu wissen“ (Punkt „✕ zum Leeren“, seit 2.13.2).

## Fragezeichen und Zahnrad (ab 2.20.0, gemeinsamer Baustein `PebsLeiste`)

- Regel des Nutzers für alle peBs-Karten (30.12.2026, Muster: peBs FRITZ!Box-Infos 1.14.0): Erklärungen stehen nur hinter
  einem Fragezeichen, Einstellungen nur hinter einem Zahnrad – beide rechts außen in einer schmalen Zeile über der Karte.
  Nur die Zeichen öffnen (nicht die Zeile, kein Pfeil nach unten). Der Bereich geht direkt darunter auf: Erklärungen grün
  umrandet, Einstellungen blau (`#1976d2`), Kopf- und Fußzeile in der Rahmenfarbe mit Pfeil nach oben, beide schließen auf
  ganzer Breite. Abschnitte der Erklärungen als kräftige Balken: „Zu den Einstellungen“ (nur solange sie offen sind),
  „Zum Reiter …“ (nur der gerade offene Reiter – nicht überall dieselbe Hilfe), „Allgemein“.
- Baustein `PebsLeiste` (Block „Fragezeichen und Zahnrad (gleich in allen peBs-Karten)“, Vorlage: peBs-ha-update-ueberwachung (ab 1.3.0)) –
  unverändert übernehmen. Er hält Zeile und Bereiche in einem eigenen Knoten (`#pl`) und setzt ihn nach jedem Zeichnen an
  den Anfang des Schattenbaums: `PebsLeiste.zeichnen(this, { hilfe, einst, einstHilfe, geaendert, neu })` direkt nach
  dem Zeichnen, vor dem Anbinden der Klicks. Offen/zu: `PebsLeiste.offen(karte, name)`, `PebsLeiste.oeffnen(…)`.
- peBs Menü-Zahlen (ab 2.14.0): `pebsEinstellungenPlatz()` gibt `PebsLeiste.platz(this)` zurück – bei offenen
  Einstellungen `#pl-mz`, sonst `null`. Dort stehen die Schalter „Im Menü mitzählen“; Menü-Zahlen zeigt für die Karte kein
  eigenes Zahnrad mehr. Hat die Karte keine eigenen Einstellungen, zeigt sie das Zahnrad nur, wenn Menü-Zahlen nachfragt.
- In dieser Karte:
  - `this._einst` ist jetzt ein Zugriff auf `PebsLeiste` (offen/zu); `_einstHtml()` steht im blauen Bereich, das Zahnrad in der Kopfzeile der Karte gibt es nicht mehr. Erklärungen aus `_einstHtml()` stehen bei offenen Einstellungen als „Zu den Einstellungen“ hinter dem Fragezeichen. Nur Administratoren haben eigene Einstellungen.
  - `_darstellen` sammelt alle `_hilfe`-Blöcke in `this._plTeile` (Paare aus Schlüssel und HTML): `allgemein` steht unter „Allgemein“, der Rest unter dem Abschnitt zur offenen Ansicht bzw. zum offenen Reiter.
- Auf- und Zuklappen: gemeinsamer Baustein `PebsKlappen` (unverändert aus peBs News 1.10.0), eingebunden mit
  `PebsKlappen.anbinden(shadowRoot)` – Doppelpfeil rechts an jeder aufklappbaren Zeile, ganze Zeile antippbar, Zeile
  „Zuklappen“ am Ende; ausnehmen mit `data-pebs-klapp="aus"`. Keine eigene `summary::after`-Gestaltung in der Karte.
- Neue Erklärungen weiter mit `_hilfe(…)` im betroffenen Reiter schreiben – sie landen von selbst hinter dem Fragezeichen.
  Nicht wieder unten in den Reiter oder als eigenen Reiter „Hilfe“/„Einstellungen“ bauen.
- Geprüft am 30.12.2026 im Test-Browser (echtes Chrome mit nachgebautem Home Assistant: Fragezeichen, Reiterwechsel,
  Zuklappen, Platz für Menü-Zahlen übersteht das Neuzeichnen); im echten Home Assistant vom Nutzer noch nicht angesehen.

### Zeilenfarben, Version in der Kopfzeile (ab 2.20.1, Baustein `PebsLeiste` wie in peBs-ha-youtube 1.26.5)

- Aufklappbare Zeilen im grünen und blauen Bereich hinterlegt (`--pl-zeile` grau, `--pl-zeile-offen` hellgrün/hellblau, oben und „Zuklappen“ unten) und schmaler.
- Im blauen Bereich keine Trennlinien (`section`, `hr`) und kein Leerraum vor den Überschriften-Balken.
- Versionsnummer rechts in der Kopfzeile: Getter `pebsVersion` der Karte (oder `version` an `PebsLeiste.zeichnen`); eigene Versionszeilen in Erklärungen/Einstellungen entfernt.

## Kleines Fragezeichen am Abschnitt (ab 2.21.0)

- Wunsch des Nutzers (31.12.2026, Regel für alle peBs-Karten, Vorbild peBs Assistent 1.113.0): Die Erklärung zu einem
  einzelnen Abschnitt oder Kasten steht nicht oben hinter dem großen Fragezeichen, sondern hinter einem kleinen grünen
  Fragezeichen rechts in der Überschrift des Abschnitts. Hinter dem großen Fragezeichen bleibt, was die ganze Karte, einen
  ganzen Reiter oder die Einstellungen erklärt.
- Baustein in der Karte: `_hilfeK(key, titel, punkte, nachsatz)` → `{ knopf, text }` (gleich in allen Karten mit diesem
  Umbau; Stil `.hk-knopf`, `.hk-text`, `.hk-zu`, `.hk-kopf`). `knopf` gehört in die Überschrift, `text` direkt darunter.
  Auf und zu geht ohne Neuzeichnen (ein Klick-Hörer an der Wurzel, Attribut `data-hk`); offen bleibt über `_hkOffen`
  auch nach dem Neuzeichnen. Kein Knopf in einen `<button>` setzen.
- Hier: „Aufbau der Überschrift“ (`muster`).
- Neue Abschnitte mit eigener Erklärung genauso bauen, nicht mit `_hilfe(…)`.
- Geprüft am 31.12.2026: Baustein für sich im Test-Browser (öffnen, schließen, Neuzeichnen, 40 px Tippfläche), die Karte
  selbst nur mit `node --check` und den Tests – nicht im Bild und nicht im echten Home Assistant.

## Entscheiden im peBs Assistenten: Gruppen-Vorschläge (ab 2.22.0)

- Wunsch des Nutzers (31.12.2026/1.1.2027): Fragen stehen nur noch im Persönlichen Assistenten (peBs Assistent ab
  1.114.0, „Zu entscheiden“), ein Tipp in der Karte springt direkt zum Eintrag. Neu dort: Gruppe `gruppen` („Geräte:
  als Gruppe zeigen?“) neben `erkannt` – `logik.gruppen_entscheidungen(erg)` und `logik.gruppen_entscheiden` (Aktionen
  `zusammen` mit Feld `name`, `dazu`, `nicht` → `gruppe_dienst`); `kern` hängt sie an `assistent_offen` an und leitet
  `assistent_entscheiden` nach dem Feld `gruppe` weiter. Test: `tests/test_logik.py::test_gruppen_im_assistenten`.
- Karte: `_imBerater()` (nur Administratoren), `_a_berater(gruppe, eintrag)`; `_zusammenHtml` zeigt mit Assistent
  statt „Zusammenfassen“/„Einzeln lassen“ den Knopf „Im Berater entscheiden“ (Kennung = Schlüssel des Vorschlags).
- Es bleiben in der Karte (Linie des Nutzers: Korrekturen sind keine Fragen): Gruppe bearbeiten, Geräte aufteilen,
  Zusammenführen, Korrigieren, Ort benennen.

## Auswahl als helles Feld mit Liste (ab 2.23.0, gemeinsamer Baustein `PebsAuswahl`, Fassung 2)

- Entscheidung des Nutzers (1.1.2027, aus der Liste aller 166 Auswahlfelder): Nur die von ihm genannten Felder bekommen
  das helle Feld mit Liste wie „Gerätekategorie“ in peBs Geräteverwaltung – hier: Zustand, Bereich, Standort, Hersteller (Formular und „Mehrere ändern“). Alle anderen Auswahlfelder
  (Filter, Sortierung, Person, Einstellungen, Einheiten …) bleiben normale Auswahlfelder – nicht von selbst umbauen.
- `PebsAuswahl` (Fassung 2) steht vor „✕ zum Leeren“ und ist in allen Karten mit diesem Baustein gleich – Änderungen
  überall mitziehen. Eingebunden mit `PebsAuswahl.anbinden(wurzel, "<Auswahl>")` nach `PebsLeeren.anbinden(…)`; welche
  Felder, steht nur in dieser Auswahl. Das `<select>` bzw. `<input list>` bleibt im HTML, der Baustein blendet es aus
  und löst beim Wählen `change` (bei Feldern auch `input`) aus.
- Fassung 2 kann: `<input list="…">` (Vorschläge als Liste, Neues über „Suchen oder neu …“, leeren über die erste
  Zeile; `data-pebs-aw-neu="aus"` = nur Vorhandenes), `<select data-pebs-aw-neu>` (Neues über das Suchfeld, die neue
  `<option>` trägt `data-pebs-aw-eigen`; der Wert des Attributs nennt eine Option, die nicht gezeigt wird),
  `data-pebs-aw-schmal` (nur so breit wie der Text).
- Die Gerätekategorie (`_katHtml`) ist die ältere, eigene Fassung derselben Bedienung und bleibt, wie sie ist.
- Geprüft am 1.1.2027: der Baustein allein im Test-Browser (Handybreite); diese Karte nicht im Bild.

## Jede Frage bringt ihre Belege mit (ab 2.24.0)

- Regel des Nutzers vom 2.1.2027 für alle peBs-Integrationen: Was er entscheiden soll, muss er dort ansehen können, wo er
  entscheidet – Dokumente, Buchungen, Messwerte, Quellen. Kein „ansehen in der Karte“, kein bloßer Dateiname; und erst
  selbst nachsehen, dann fragen. Neue Fragen ohne Belege nicht ausliefern (Prüfung: `pebs_assistent.fragen_pruefen`).
- „Als Gruppe zeigen?“ (`logik.gruppen_entscheidungen`): je Artikel eine Zeile in `details` mit Preis, Angaben und Beleg.

## Dokument laden, ohne hängen zu bleiben (ab 2.26.0, gemeinsamer Baustein `PebsLaden`)

- Wunsch des Nutzers vom 2.1.2027: Ein Dokument blieb öfter bei „Wird geladen …“ stehen, und nur das Neuladen der ganzen Seite
  half – danach war alles zu, was offen war. Ursache: `fetch` ohne Zeitgrenze; der hängende Abruf blieb auch nach Zu- und
  Aufklappen gemerkt und hielt eine der wenigen gleichzeitigen Verbindungen des Browsers besetzt.
- Baustein `PebsLaden` (steht vor „✕ zum Leeren“, Beschreibung in seinem Kopf) – gleich in Assistent, Geräteverwaltung,
  Garantieablaufliste und Krankenkassenleistungen; Änderungen überall mitziehen, für neue Vorschauen unverändert übernehmen:
  „Neu laden“ lädt nur dieses Dokument; nach 20, 40 und 90 Sekunden ohne Lebenszeichen wird wirklich abgebrochen
  (`AbortController`) und von selbst neu versucht; danach steht da, woran es hing (Anmelden, Abholen, Öffnen).
- Hier: `_ansichtLaden` (lädt), `_ansichtLeeren` (bricht ab; Zoom und Seitenzahl bleiben), Knopf `data-ansicht="neu"`.
- Nie wieder eine Vorschau mit eigenem `fetch`/`getDocument` bauen – `test_vorschau_haengt_nicht` prüft das.
- Erklärt zugeklappt unter „Wichtig zu wissen“ (Punkt „Dokument neu laden“). Geprüft im echten Browser mit einem Abruf, der nie
  antwortet (`tests/browser_laden.py` im Repo peBs-ha-assistent); den ursprünglichen Hänger beim Nutzer hat niemand gemessen –
  steht bei ihm „hing beim …“, ist das der nächste Anhaltspunkt.

## Signierte Links gelten mindestens eine Stunde (ab 2.24.1, Regel für alle peBs-Karten)

- Anlass 2.1.2027: Vorschauen luden mit `auth/sign_path` und `expires: 120`; die Abrufe kamen erst nach Ablauf an. Home
  Assistant zählt jeden abgelaufenen Link als falsche Anmeldung (`http.ban`) und sperrte die Internet-Adresse des Hauses
  (403 in der App, für alle Geräte im WLAN über Nabu Casa). Deshalb nie kürzer als `expires: 3600`.
- Die Sperre steht in `/config/ip_bans.yaml` und bleibt über einen Neustart bestehen; aufgehoben ist sie erst, wenn der
  Eintrag dort gelöscht und Home Assistant danach neu gestartet ist.

## Groß ansehen und drucken (ab 2.27.0, gemeinsame Ansicht im peBs Assistenten)

- Wunsch des Nutzers vom 2.1.2027: „Drucken“ und Zoomen mit zwei Fingern überall, wo ein Dokument, ein Foto „oder sonst
  irgendwas“ angezeigt oder geöffnet wird. Die Ansicht liegt einmal im peBs Assistenten (ab 1.122.0,
  `frontend/pebs-ansehen.js`; Abschnitt „Gemeinsame Ansicht“ in dessen CLAUDE.md, Angaben in dessen README).
- Hier nur das Merkmal `data-pebs-ansehen` (Helfer `pebsAnsehen`, `pebsAnsehenDa`, `pebsPaperless` – gleich in allen
  peBs-Karten): Den Tipp fängt der Assistent am `document` ab, die Karte sieht ihn nicht. Ohne Assistenten bleibt alles wie
  vorher. Stelle: „Drucken“ in `_ansichtLeiste` (`_ansichtTitel` = Name des Druckauftrags).
- Neue Stellen, die eine Datei zeigen oder öffnen, ebenso bauen – nicht mit `window.open` auf eine Datei. Ausdrückliche
  Knöpfe „In Paperless“ und „Öffnen“ bleiben.


## Aufklappen statt Springen, Doppelpfeil an jeder Zeile (ab 2.28.0)

- Regeln des Nutzers (2.1.2027) für alle peBs-Karten: (1) „So wenig wie möglich rumspringen“ – was er antippt, öffnet sich
  genau dort als aufklappender Bereich; springen darf nur der Weg in den Persönlichen Berater. (2) Jede aufklappbare Zeile
  hat rechts einen Doppelpfeil (kein einfacher Pfeil links – der sieht aus wie ein Haken), reagiert auf ganzer Breite und
  hat unten eine Zeile „Zuklappen“, ebenfalls auf ganzer Breite.
- Baustein `PebsKlappen` (Stand 02.01.2027, gleich in allen Karten) kann das auch für Bereiche mit eigenem Verfahren:
  `${PebsKlappen.kopf(offen)}` in die Zeile oben (`kopf(offen, true)` mit dem Wort „aufklappen“, `kopf(offen, false, true)`,
  wenn der Inhalt in derselben Zeile steckt), `${PebsKlappen.fuss('data-aktion="…"')}` ans Ende mit denselben data-Angaben,
  `${PebsKlappen.kopfKlein(offen)}` an kleine Knöpfe. Keine eigenen `mdi:chevron-up/down` mehr in solche Zeilen.

## Volle Breite

Regel des Nutzers (30.12.2026) für alle peBs-Karten: Die Karte nutzt immer die ganze Breite, passend zum Gerät. Keine feste
Höchstbreite (`max-width` in Pixeln) und kein `margin: 0 auto` am äußeren Rahmen (`:host`, `ha-card`, äußerster Behälter); begrenzt
werden dürfen nur Teile im Inneren. Steht eine Karte allein auf einer Ansicht, gehört sie in eine Ansicht vom Typ `panel`.
In der Karte hinter dem Fragezeichen erklärt („Volle Breite“).

## Treffer der Dokumentsuche öffnen groß (ab 2.28.1)

- „Ansehen“ an einem Treffer unter „Dokument suchen“ trägt `data-pebs-ansehen` (gemeinsame Ansicht, zoomen und drucken); vorher ging
  ein neues Fenster auf. `_a_belegOeffnen` bleibt für „Öffnen“ und ohne Assistenten.

## Rückweg aus dem peBs Assistenten (Erklärung ab 2.28.2)

- Regel des Nutzers vom 2.1.2027 für alle peBs-Karten: Ein Sprung in den Berater endet genau beim Eintrag, „Zurück zu …“ und die
  Zurück-Geste führen wieder an dieselbe Stelle hier – ist der Eintrag dort erledigt, zum nächsten.
- Das macht allein `pebs-rueckweg.js` im Repo peBs-ha-assistent (ab 1.126.0, Abschnitt „Sprung direkt zum Eintrag“ in dessen
  CLAUDE.md); hier ist dafür kein Code nötig. Voraussetzung: Der Knopf trägt die Kennung in einem `data-`Merkmal, und dieselbe geht
  als `eintrag` an `oeffnen`. Neue Felder für Reiter oder Filter dort in `FELDER` aufnehmen oder in `pebsZustand()` nennen.
- Erklärt hinter dem Fragezeichen („Sprung in den Berater – und genau dorthin zurück“); `werkzeuge/karten_pruefen.py` prüft das.
