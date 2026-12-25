# peBs Geräteverwaltung

Home-Assistant-Integration mit Karte: alle Geräte im Haus an einer Stelle.

- **Je Gerät:** Name, Verwendungsbereich, Standort, Hersteller, Modell, Serien- und Artikelnummer, Zustand, Kaufpreis,
  Kaufdatum, Lieferant, Garantie, Link zum Handbuch, Bedienoberfläche, IP- und MAC-Adresse, Softwareversion, Notiz,
  beliebige weitere Angaben und Dokumente aus Paperless-ngx.
- **Vorschläge** aus Home Assistant und der FRITZ!Box (FRITZ!Box Tools). Nichts wird ohne Zustimmung eingetragen.
- **Aus Dokumenten:** „Als Gerät übernehmen“ im peBs Assistenten (ab 1.81.0).
- **Kaufdaten und Garantie** aus peBs Garantieablaufliste, bei gleicher Seriennummer von selbst.
- **Aktuell:** IP-Adresse und Softwareversion verknüpfter Geräte werden alle 30 Minuten neu gelesen.

## Einrichten

1. Repo im Marketplace als Integration hinzufügen, herunterladen, Home Assistant neu starten.
2. Einstellungen › Geräte & Dienste › Integration hinzufügen › „peBs Geräteverwaltung“.
3. Karte `custom:pebs-geraeteverwaltung-karte` auf ein Dashboard legen (sie wird automatisch geladen).

Zugangsdaten braucht die Integration keine; Passwörter gehören nicht in die Liste. Alle anderen Quellen werden nur gelesen.
