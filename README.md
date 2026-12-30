# peBs Geräteverwaltung

Home-Assistant-Integration mit Karte: alle Geräte im Haus an einer Stelle.

- **Je Gerät:** Name, Bereich, Gerätekategorie (Auswahl mit Suche, erweiterbar), Standort, Hersteller, Modell, eigene Nummer, Einsatzzweck, Serien- und Artikelnummer, Zustand, Anzahl,
  Einzel- und Gesamtpreis, Kaufdatum, Lieferant, Garantie, Link zum Handbuch, Bedienoberfläche, IP- und MAC-Adresse, Softwareversion, Notiz,
  beliebige weitere Angaben und Dokumente aus Paperless-ngx.
- **Überschrift automatisch:** Haken je Gerät – die Überschrift folgt einem frei festgelegten Aufbau aus Variablen, z. B.
  `{Gerätekategorie} {Hersteller} {Modell} - {Eigene Nummer} {Einsatzzweck}` (Standard: Gerätekategorie, Hersteller, Modell).
  Der Aufbau wird zentral gespeichert („Aufbau ändern …“ unter dem Haken oder in den Einstellungen, mit Vorschau) und gilt
  sofort für alle Geräte mit dem Haken. Der eigene Name bleibt gespeichert.
- **Eigene Nummer und Einsatzzweck:** eigene Nummerierung (z. B. „S12“, wie sie auf dem Gerät steht) und wofür das Gerät
  gerade benutzt wird – beide auch als Variablen für die Überschrift.
- **Name beim Import:** Der Name, mit dem ein Gerät aus Home Assistant, einem Dokument oder der Garantieliste hereinkam,
  steht immer in einem eigenen, schreibgeschützten Feld.
- **Packungen:** „Stück je Packung“ (aus dem Titel erkannt, z. B. „3er-Pack“) – die Liste zeigt die Stückzahl, dazu den Stückpreis.
- **Packung aufteilen:** Ein Eintrag mit mehreren Stück wird auf Knopfdruck zu einzelnen Geräten in einer Gruppe (Preis
  verteilt, Angaben und Dokumente kopiert) – und mit „Wieder zusammenfassen“ zurück. Dienst `geraet`, `aktion: aufteilen`.
- **Liste in drei Ebenen:** Bereich, darunter eingerückt und farbig abgesetzt die Gerätekategorie, darin Geräte und Gruppen.
- **Auswahllisten von A bis Z:** alle Auswahllisten sind alphabetisch sortiert.
- **Auf- und Zuklappen:** alle Bereiche, alle Geräte eines Bereichs, alle Artikel einer Gruppe. Nach dem Speichern bleibt die
  Liste stehen, das nächste Gerät folgt.
- **Mehrfachauswahl:** Bereich, Gerätekategorie, Standort, Person, Zustand und automatische Überschrift für viele Geräte auf
  einmal setzen, sie zu einer Gruppe machen oder einer hinzufügen, aus Gruppen nehmen oder löschen (Karte oder Dienst `mehrere`).
- **Gruppen:** Käufe aus mehreren Artikeln stehen als ein Teil in der Liste – zusammenfügen, ändern und trennen in der
  Karte oder mit dem Dienst `gruppe`.
- **Vorschläge** aus Home Assistant, mit Suchfeld beim Verknüpfen („Gehört zu …“). Nichts wird ohne Zustimmung eingetragen.
- **Aus Dokumenten:** „Als Gerät übernehmen“ im peBs Assistenten (ab 1.81.0).
- **Führend für die Garantie:** Kaufdaten und Garantie stehen am Gerät. peBs Garantieablaufliste (ab 2.0.0) entsteht
  daraus; ihre bisherigen Einträge werden einmalig übernommen.
- **IP-Adresse** als freies Feld, die Adressen der FRITZ!Box (FRITZ!Box Tools) erscheinen als Auswahl. Keine Prüfung,
  keine regelmäßigen Abfragen.

## Einrichten

1. Repo im Marketplace als Integration hinzufügen, herunterladen, Home Assistant neu starten.
2. Einstellungen › Geräte & Dienste › Integration hinzufügen › „peBs Geräteverwaltung“.
3. Karte `custom:pebs-geraeteverwaltung-karte` auf ein Dashboard legen (sie wird automatisch geladen).

Zugangsdaten braucht die Integration keine; Passwörter gehören nicht in die Liste.

## Lizenz

MIT – siehe [LICENSE](LICENSE).

## Haftungsausschluss

Privates Hobbyprojekt – kostenlos und ohne Gewähr. Die Nutzung erfolgt auf eigene Gefahr; prüfe Ergebnisse und
Einstellungen selbst, bevor du dich darauf verlässt.

*Private hobby project, provided free of charge and without any warranty – use at your own risk.*
