/*
 * peBs Geräteverwaltung – Karte für Home Assistant
 *
 * type: custom:pebs-geraeteverwaltung-karte
 * titel: Geräteverwaltung    # optional
 *
 * Alle Daten kommen von der Integration „peBs Geräteverwaltung“ (Dienst pebs_geraeteverwaltung.daten): je Gerät
 * Hersteller, Modell, Nummern, Bereich, Kategorie, Kaufdaten, Handbuch, Netzwerk und Dokumente aus Paperless. Dokumente
 * zeigt die Karte selbst über Home Assistant (/api/pebs_geraeteverwaltung/dokument/<Kennung>, PDF mit pdf.js).
 * Sprung hierher: ?pebs_geraet=<Kennung>, mit &pebs_geraet_form=1 gleich zum Bearbeiten;
 * ?pebs_geraet=neu öffnet das leere Formular.
 * Quelle: peBs (MIT-Lizenz)
 */
(() => {
  const TAG = "pebs-geraeteverwaltung-karte";
  const VERSION = "2.28.2";
  if (customElements.get(TAG)) return;
  const DOMAIN = "pebs_geraeteverwaltung";
  const HERKUNFT = "peBs Geräteverwaltung";
  const PARAM = "pebs_geraet";
  const BELEG_URL = `/api/${DOMAIN}/dokument`;
  // pdf.js liefert die Integration mit aus (unveränderte Dateien, siehe frontend/pdfjs/README.md)
  const PDFJS_BASIS = `/${DOMAIN}_dateien/pdfjs/`;
  const PDFJS_STAND = "6.2.108";
  const ROT = "var(--error-color, #db4437)";
  const GRUEN = "var(--success-color, #43a047)";
  const ORANGE = "#f47230";
  const ZOOM = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

  // ------------------------------------------------------------------ Hilfen
  const ok = (v) => typeof v === "number" && Number.isFinite(v);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  /* Groß ansehen, zoomen und drucken in der gemeinsamen Ansicht des peBs Assistenten (ab dessen 1.122.0; gleich in allen
     peBs-Karten): Merkmal für einen Link, Knopf oder ein Bild, den Tipp fängt der Assistent ab. Ohne ihn bleibt ein Link ein
     gewöhnlicher Link; Knöpfe nur zeigen, wenn pebsAnsehenDa(). */
  const pebsAnsehen = (o) => ` data-pebs-ansehen="${esc(JSON.stringify(o))}"`;
  const pebsAnsehenDa = () => typeof window.pebsAssistent?.ansehen === "function";
  const nf = {};
  const zahlF = (v, d = 2) => {
    if (!ok(v)) return "–";
    const k = String(d);
    nf[k] = nf[k] || new Intl.NumberFormat("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
    return nf[k].format(v).replace("-", "−");
  };
  const NB = "\u00a0";
  const eur = (v, d = 2) => (ok(v) ? `${zahlF(v, d)}${NB}€` : "–");
  const datum = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "–");
  const zeit = (iso) => (iso ? `${datum(iso.slice(0, 10))} ${iso.slice(11, 16)}` : "–");
  const zahlLesen = (t) => {
    let s = String(t ?? "").trim().replace(/\s/g, "").replace("€", "");
    if (!s) return null;
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    const x = Number(s);
    return Number.isFinite(x) ? x : NaN;
  };
  // Auswahllisten immer von A bis Z (Wunsch des Nutzers, ab 2.16.0): Umlaute wie im Deutschen, Groß/klein egal, „Raum 2“ vor „Raum 10“
  const azVergleich = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), "de", { sensitivity: "base", numeric: true });
  const az = (l) => [...(l || [])].sort(azVergleich);
  const azPaare = (o) => Object.entries(o || {}).sort(([a, x], [b, y]) => (a === "" ? -1 : b === "" ? 1 : azVergleich(x, y))); // „nicht ändern“ (leerer Wert) bleibt oben
  // Aufbau der Überschrift (ab 2.19.0): freier Text mit Variablen wie „{Gerätekategorie}“. pebsTitel ist dieselbe Regel wie
  // logik.titel_auto in der Integration – beide müssen gleich bleiben (tests/test_paket.py vergleicht sie mit node).
  const TITEL_FELDER = { bereich: "Bereich", kategorie: "Gerätekategorie", standort: "Standort", hersteller: "Hersteller", modell: "Modell", eigene_nr: "Eigene Nummer", zweck: "Einsatzzweck", seriennummer: "Seriennummer", artikelnummer: "Artikelnummer", person: "Für", name_import: "Name beim Import" };
  const TITEL_STANDARD = "{Gerätekategorie} {Hersteller} {Modell}";
  const TITEL_VAR = /\{([^{}]*)\}/g;
  const TRENNER = "-–—|·/,;:+&";
  const nurTrenner = (w) => [...w].every((c) => TRENNER.includes(c));
  const titelKey = (felder, name) => { const n = String(name).trim().split(/\s+/).join(" ").toLowerCase(); return Object.keys(felder).find((k) => k === n || felder[k].toLowerCase() === n) || null; };
  const pebsTitel = (werte, muster, felder = TITEL_FELDER) => {
    const sauber = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
    const h = sauber(werte.hersteller);
    const doppelt = !!h && sauber(werte.modell).toLowerCase().startsWith(h.toLowerCase()) && [...muster.matchAll(TITEL_VAR)].some((m) => titelKey(felder, m[1]) === "modell");
    const roh = muster.replace(TITEL_VAR, (_a, n) => { const k = titelKey(felder, n); return !k || (k === "hersteller" && doppelt) ? "" : sauber(werte[k]); });
    const aus = [];
    for (const w of roh.replace(/\(\s*\)|\[\s*\]/g, " ").split(/\s+/).filter(Boolean)) {
      if (nurTrenner(w)) {
        if (!aus.length || nurTrenner(aus[aus.length - 1])) continue;
        aus[aus.length - 1] = aus[aus.length - 1].replace(/[,;]+$/, "") || aus[aus.length - 1]; // „Flur, - S3“ → „Flur - S3“
      }
      aus.push(w);
    }
    while (aus.length && nurTrenner(aus[aus.length - 1])) aus.pop();
    return sauber(aus.join(" ").replace(/^[ ,;:]+|[ ,;:]+$/g, "")).slice(0, 160);
  };
  // Was am Aufbau nicht stimmt (leer = in Ordnung) – wie logik.titel_muster_pruefen
  const titelFehler = (muster, felder = TITEL_FELDER) => {
    const m = String(muster || "").trim();
    if (!m) return "";
    const namen = [...m.matchAll(TITEL_VAR)].map((x) => x[1]);
    const fremd = namen.find((n) => !titelKey(felder, n));
    if (fremd !== undefined) return `„{${fremd}}“ gibt es nicht – bitte eine der Variablen darunter antippen.`;
    if (/[{}]/.test(m.replace(TITEL_VAR, ""))) return "Eine geschweifte Klammer ist nicht geschlossen.";
    if (!namen.length) return "Bitte mindestens eine Variable einsetzen, sonst hießen alle Geräte gleich.";
    return "";
  };
  const anzahlVor = (x) => (x.stueck > 1 ? `${x.stueck}${NB}×${NB}` : ""); // „6 × “ vor dem Namen (Packungen × Stück je Packung)
  const packungText = (x) => (x.packung > 1 ? `${x.menge > 1 ? `${x.menge}${NB}×${NB}` : ""}${x.packung}er-Pack` : ""); // „2 × 3er-Pack“
  const webOk = (u) => typeof u === "string" && /^https?:\/\/[^\s<>"'`]+$/.test(u);

  const ICONS = {
    "PV-Anlage": "mdi:solar-power-variant", "Heizung & Warmwasser": "mdi:heat-pump-outline", "E-Auto & Wallbox": "mdi:ev-station",
    "Netzwerk & Server": "mdi:router-network", "Smart Home": "mdi:home-automation", "Küche": "mdi:fridge-outline",
    "Haushalt": "mdi:washing-machine", "Unterhaltung": "mdi:television", "Computer & Handy": "mdi:laptop",
    "Werkzeug & Garten": "mdi:tools", "Aquarium": "mdi:fish", "Pool": "mdi:pool", "Gesundheit": "mdi:heart-pulse",
    "Sicherheit": "mdi:shield-home-outline",
  };
  const iconVon = (b) => ICONS[b] || "mdi:devices";
  const DOK_ICON = { handbuch: "mdi:book-open-page-variant-outline", rechnung: "mdi:receipt-text-outline", typenschild: "mdi:card-text-outline", protokoll: "mdi:clipboard-text-outline" };
  // Felder des Formulars: Gruppe, dann [Feld, Beschriftung, Eigenschaften, Datenliste]
  const FORM = [
    ["Gerät", "mdi:devices", [["name", "Name *", `maxlength="160" placeholder="entsteht automatisch nach dem Aufbau der Überschrift"`], ["name_import", "Name beim Import (bleibt immer stehen)", `readonly tabindex="-1" placeholder="von Hand angelegt – kein Import"`], ["bereich", "Bereich", "", "bereiche"], ["kategorie", "Gerätekategorie"], ["standort", "Standort", "", "standorte"],
      ["hersteller", "Hersteller", "", "hersteller"], ["modell", "Modell"], ["eigene_nr", "Eigene Nummer", `maxlength="30" placeholder="z. B. S12"`], ["zweck", "Einsatzzweck", `maxlength="80" placeholder="z. B. Aquarium Heizstab"`, "zwecke"], ["seriennummer", "Seriennummer"], ["artikelnummer", "Artikelnummer"], ["person", "Für (leer = Familie)", "", "personen"], ["inbetrieb", "In Betrieb seit", `type="date"`]]],
    ["Kauf", "mdi:cart-outline", [["menge", "Anzahl", `inputmode="numeric" placeholder="1"`], ["packung", "Stück je Packung", `inputmode="numeric" placeholder="1 oder aus dem Namen"`], ["einzelpreis", "Einzelpreis (€)", `inputmode="decimal" placeholder="z. B. 129,99"`], ["kaufpreis", "Gesamtpreis (€)", `inputmode="decimal" placeholder="wird berechnet"`], ["kaufdatum", "Kaufdatum", `type="date"`], ["haendler", "Lieferant / Händler", "", "haendler"], ["bestellnummer", "Bestellnummer"]]],
    ["Garantie", "mdi:shield-check-outline", [["garantie_monate", "Garantiedauer (Monate)", `inputmode="numeric" placeholder="z. B. 24"`], ["garantie_bis", "Garantieende (leer = berechnet)", `type="date"`], ["garantie_start", "Garantiestart (leer = Kaufdatum)", `type="date"`], ["fall_datum", "Garantiefall am", `type="date"`], ["fall_notiz", "Garantiefall – was wurde gemeldet?", `maxlength="600"`]]],
    ["Links", "mdi:link-variant", [["handbuch_url", "Link zum Handbuch", `type="url" inputmode="url" placeholder="https://…"`], ["web_url", "Bedienoberfläche im Browser", `type="url" inputmode="url" placeholder="http://…"`]]],
    ["Netzwerk", "mdi:lan", [["ip", "IP-Adresse", "", "netz"], ["mac", "MAC-Adresse"], ["netzname", "Netzwerkname"], ["firmware", "Softwareversion"]]],
  ];

  const STIL = `
    :host { display:block; }
    ha-card { overflow:hidden; position:relative; container-type:inline-size; }
    /* Home Assistant sperrt im Dashboard das Markieren (hui-root: user-select:none) – Texte der Karte wieder markierbar */
    ha-card { -webkit-user-select:text; user-select:text; -webkit-touch-callout:default; }
    button, select, label, summary, .chips, .tip, .zeile .pfeil { -webkit-user-select:none; user-select:none; }
    .kopf { display:flex; align-items:center; gap:10px; padding:14px 16px 4px; }
    .kopf > ha-icon { color:var(--primary-color); }
    .kopf .t { font-size:1.2rem; font-weight:600; flex:1; min-width:0; }
    .kopf .stand { font-size:.74rem; font-weight:400; color:var(--secondary-text-color); }
    .kopf button.rund { border:0; background:transparent; color:var(--secondary-text-color); border-radius:50%; width:38px; height:38px; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; padding:0; flex:none; }
    .kopf button.rund:hover, .kopf button.rund.an { background:rgba(127,127,127,.12); color:var(--primary-color); }
    .kopf button.rund ha-icon { --mdc-icon-size:22px; }
    .inhalt { padding:6px 16px 16px; }
    .leiste { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin:8px 0 6px; }
    .chips { display:flex; gap:5px; flex-wrap:wrap; }
    .chips button { font:inherit; font-size:.8rem; border:1px solid var(--divider-color); background:transparent; color:var(--primary-text-color); border-radius:14px; padding:4px 11px; cursor:pointer; display:inline-flex; align-items:center; gap:5px; }
    .chips button.an { background:var(--primary-color); border-color:var(--primary-color); color:var(--text-primary-color, #fff); }
    .chips button .zahl { font-size:.72rem; font-weight:700; color:var(--secondary-text-color); }
    .chips button.warn .zahl { color:${ORANGE}; }
    .chips button.an .zahl { color:inherit; }
    .such { display:flex; gap:6px; align-items:center; flex-wrap:wrap; width:100%; }
    .such input, .such select, .feld input, .feld select, .feld textarea { font:inherit; font-size:.88rem; padding:7px 9px; border-radius:10px; border:1px solid var(--divider-color); background:var(--card-background-color); color:var(--primary-text-color); box-sizing:border-box; }
    .such input { flex:1 1 180px; min-width:0; }
    .such select { flex:0 1 auto; }
    .kpis { display:grid; grid-template-columns:repeat(auto-fill, minmax(min(140px, 46%), 1fr)); gap:8px; margin:6px 0 8px; }
    .kpi { background:var(--secondary-background-color, rgba(127,127,127,.08)); border-radius:12px; padding:9px 11px; min-width:0; }
    .kpi .l { font-size:.74rem; color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .kpi .w { font-size:1.08rem; font-weight:700; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-variant-numeric:tabular-nums; }
    .kpi.orange .w { color:${ORANGE}; } .kpi.gruen .w { color:${GRUEN}; }
    .liste { margin-top:4px; }
    .eintrag { border:1px solid var(--divider-color); border-radius:14px; margin:8px 0; overflow:hidden; background:var(--card-background-color); }
    .eintrag.auf { border-color:var(--primary-color); box-shadow:0 0 0 1px var(--primary-color) inset; }
    .eintrag.s-bald { border-left:4px solid ${ORANGE}; }
    .eintrag.s-abgelaufen, .eintrag.s-archiviert { opacity:.82; }
    .zeile { display:flex; gap:10px; align-items:flex-start; padding:10px 12px; cursor:pointer; }
    .zeile > ha-icon.st { --mdc-icon-size:24px; flex:none; margin-top:2px; }
    .zeile .mitte { flex:1; min-width:0; }
    .zeile .titel { font-weight:600; font-size:.96rem; overflow-wrap:anywhere; }
    .zeile .unter { font-size:.8rem; color:var(--secondary-text-color); margin-top:1px; overflow-wrap:anywhere; }
    .zeile .rechts { display:flex; flex-direction:column; align-items:flex-end; gap:4px; flex:none; }
    .zeile .preis { font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; }
    .zeile .pfeil { --mdc-icon-size:20px; color:var(--secondary-text-color); }
    .balken { height:6px; border-radius:3px; background:rgba(127,127,127,.18); margin:6px 0 3px; overflow:hidden; }
    .balken > div { height:100%; border-radius:3px; background:${GRUEN}; }
    .s-bald .balken > div { background:${ORANGE}; }
    .s-abgelaufen .balken > div, .s-archiviert .balken > div { background:var(--secondary-text-color); }
    .bis { font-size:.8rem; display:flex; gap:6px; flex-wrap:wrap; align-items:center; }
    .bis b { font-variant-numeric:tabular-nums; }
    .s-bald .bis .rest { color:${ORANGE}; font-weight:600; }
    button.beleg-knopf { border:1px solid var(--divider-color); background:transparent; color:var(--primary-color); border-radius:10px; padding:3px 7px; cursor:pointer; display:inline-flex; align-items:center; gap:3px; font:inherit; font-size:.74rem; }
    button.beleg-knopf ha-icon { --mdc-icon-size:18px; }
    .marke { display:inline-block; font-size:.7rem; font-weight:600; padding:1px 7px; border-radius:8px; background:rgba(127,127,127,.15); color:var(--secondary-text-color); white-space:nowrap; }
    .marke.gruen { background:rgba(67,160,71,.15); color:#2e7d32; }
    .marke.orange { background:rgba(244,114,48,.15); color:#c2410c; }
    .marke.rot { background:rgba(219,68,55,.14); color:#c62828; }
    .marke.blau { background:rgba(37,125,224,.14); color:#257de0; }
    .details { padding:0 12px 12px; cursor:default; }
    /* Jede Angabe ein eigenes Kästchen mit Trennstrich: Bezeichnung klein oben, Wert kräftig direkt darunter */
    .werte { display:grid; grid-template-columns:repeat(auto-fill, minmax(min(200px, 100%), 1fr)); gap:8px 10px; margin:4px 0 6px; }
    .werte > div { min-width:0; padding:5px 10px 6px; background:rgba(127,127,127,.10); border-left:3px solid var(--primary-color); border-radius:4px 8px 8px 4px; }
    .werte > div > span { display:block; overflow-wrap:anywhere; }
    .werte > div > span:first-child { font-size:.74rem; line-height:1.3; color:var(--secondary-text-color); }
    .werte > div > span:last-child { font-size:.95rem; line-height:1.35; font-weight:600; }
    .werte > div > span:last-child .klein { font-weight:400; }
    .werte > div.breit { grid-column:1 / -1; }
    .werte > div.breit > span:last-child { font-weight:400; white-space:pre-wrap; }
    @container (max-width:520px) { .werte { grid-template-columns:repeat(2, minmax(0, 1fr)); gap:6px; } .werte > div { padding:5px 6px 6px 8px; } .werte > div > span:last-child { font-size:.86rem; } }
    h4 { margin:10px 0 4px; font-size:.9rem; display:flex; align-items:center; gap:6px; }
    h4 ha-icon { --mdc-icon-size:18px; color:var(--primary-color); }
    .beleg { border:1px solid var(--divider-color); border-radius:12px; padding:7px 10px; margin:6px 0; }
    .beleg .bt { display:flex; gap:8px; align-items:center; flex-wrap:wrap; font-size:.86rem; }
    .beleg .bt b { overflow-wrap:anywhere; }
    .beleg .bt ha-icon { --mdc-icon-size:18px; color:var(--primary-color); flex:none; }
    .knoepfe { display:flex; gap:6px; flex-wrap:wrap; margin-top:6px; align-items:center; }
    button.k { font:inherit; font-size:.8rem; border:1px solid var(--divider-color); background:var(--card-background-color); color:var(--primary-text-color); border-radius:14px; padding:4px 11px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; }
    button.k ha-icon { --mdc-icon-size:16px; }
    button.k.haupt { background:var(--primary-color); color:var(--text-primary-color, #fff); border-color:var(--primary-color); }
    button.k.rot { color:${ROT}; border-color:rgba(219,68,55,.4); }
    button.k.rot-voll { background:${ROT}; color:#fff; border-color:${ROT}; }
    button.k.mini { padding:2px 8px; font-size:.74rem; }
    button.k[disabled] { opacity:.5; cursor:default; }
    a { color:var(--primary-color); }
    a.link { display:inline-flex; align-items:center; gap:4px; font-size:.8rem; }
    a.link ha-icon { --mdc-icon-size:16px; }
    .form { border:1px solid var(--divider-color); border-radius:12px; padding:10px; margin:8px 0; background:var(--card-background-color); }
    .form h4 { margin:0 0 6px; }
    .feld { display:grid; grid-template-columns:repeat(auto-fill, minmax(min(170px, 100%), 1fr)); gap:8px; margin:6px 0; }
    .feld label { font-size:.74rem; color:var(--secondary-text-color); display:block; min-width:0; }
    .feld label > span { display:block; margin-bottom:2px; }
    .feld input, .feld select, .feld textarea { width:100%; }
    .feld textarea { min-height:56px; resize:vertical; }
    .feld .breit { grid-column:1 / -1; }
    .feld small { display:block; margin-top:2px; color:var(--secondary-text-color); }
    .feld input[readonly] { background:var(--secondary-background-color); color:var(--secondary-text-color); }
    .muster-zeile { display:flex; gap:8px; flex-wrap:wrap; align-items:center; font-size:.8rem; color:var(--secondary-text-color); margin:-2px 0 4px; }
    .muster-zeile code, .muster code { font-family:inherit; color:var(--primary-text-color); background:var(--secondary-background-color); border-radius:6px; padding:1px 6px; overflow-wrap:anywhere; }
    .muster { border:1px solid var(--primary-color); border-left-width:4px; border-radius:10px; padding:8px 10px; margin:2px 0 8px; background:var(--card-background-color); }
    .muster input[data-muster] { width:100%; margin:6px 0 2px; }
    .muster .vorschau { font-size:.9rem; margin:6px 0 2px; color:var(--primary-text-color); overflow-wrap:anywhere; }
    .muster .vorschau.fehler { color:var(--error-color); }
    .dauer { display:flex; gap:6px; }
    .dauer input { flex:1 1 60px; min-width:0; }
    .dauer select { flex:0 1 96px; }
    .feld label.haken { display:flex; font-size:.84rem; margin:0 0 4px; color:var(--primary-text-color); }
    .feld label.haken input { width:auto; flex:none; }
    label.haken { display:flex; gap:6px; align-items:center; font-size:.84rem; margin:6px 0; cursor:pointer; color:var(--primary-text-color); }
    .hinweis { border-left:4px solid var(--primary-color); padding:8px 10px; margin:8px 0; border-radius:8px; background:var(--secondary-background-color, rgba(127,127,127,.06)); font-size:.86rem; display:flex; gap:8px; align-items:flex-start; }
    .hinweis > ha-icon { --mdc-icon-size:20px; color:var(--primary-color); flex:none; margin-top:1px; }
    .hinweis > div { min-width:0; flex:1; }
    .hinweis.orange { border-color:${ORANGE}; } .hinweis.orange > ha-icon { color:${ORANGE}; }
    .hinweis.fehler { border-color:${ROT}; } .hinweis.fehler > ha-icon { color:${ROT}; }
    .hinweis .t { font-weight:600; }
    .frage { border:1px solid rgba(219,68,55,.4); border-radius:10px; padding:8px 10px; margin:8px 0; font-size:.86rem; }
    .klein { font-size:.78rem; color:var(--secondary-text-color); }
    .leer { color:var(--secondary-text-color); font-size:.86rem; padding:14px 0; text-align:center; }
    .lade { padding:24px; text-align:center; color:var(--secondary-text-color); }
    .fehlertext { color:${ROT}; font-size:.84rem; }
    .meldung { margin:0 16px 6px; padding:7px 10px; border-radius:10px; background:var(--secondary-background-color, rgba(127,127,127,.08)); font-size:.84rem; }
    .einst { border:1px dashed var(--divider-color); border-radius:12px; padding:8px 12px; margin:6px 0 10px; }
    .haken-liste { display:grid; grid-template-columns:repeat(auto-fill, minmax(min(230px, 100%), 1fr)); gap:0 12px; }
    .haken-liste label.haken { margin:3px 0; }
    .treffer { border-top:1px dashed var(--divider-color); padding:6px 0; font-size:.84rem; }
    .treffer:first-child { border-top:0; }
    .treffer .tt { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
    button.k.zu-knopf { max-width:100%; min-width:0; }
    .zu-knopf span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .zu-liste { max-height:300px; overflow-y:auto; overscroll-behavior:contain; margin-top:6px; }
    button.zu-treffer { display:block; width:100%; box-sizing:border-box; text-align:left; font:inherit; font-size:.86rem; color:inherit; background:none; border:0; border-top:1px solid var(--divider-color); padding:9px 8px; cursor:pointer; overflow-wrap:anywhere; }
    button.zu-treffer:first-child { border-top:0; }
    button.zu-treffer b { display:block; font-weight:500; }
    button.zu-treffer.an { background:rgba(37,125,224,.12); }
    button.zu-treffer:hover { background:rgba(127,127,127,.12); }
    .feld .kat { min-width:0; font-size:.88rem; }
    .kat > span { display:block; font-size:.74rem; color:var(--secondary-text-color); margin-bottom:2px; }
    button.kat-knopf { display:flex; align-items:center; gap:6px; width:100%; box-sizing:border-box; font:inherit; text-align:left; padding:7px 9px; border-radius:10px; border:1px solid var(--divider-color); background:var(--card-background-color); color:var(--primary-text-color); cursor:pointer; }
    .kat-knopf span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .kat-knopf span.leer-wert { color:var(--secondary-text-color); }
    .kat-knopf ha-icon { --mdc-icon-size:18px; flex:none; }
    .kat .suche-box { margin-top:6px; }
    .klappen { display:flex; justify-content:flex-end; flex-wrap:wrap; gap:6px; margin:8px 0 0; }
    h3.bereich button.klapp { border:0; background:transparent; color:var(--primary-color); cursor:pointer; padding:2px 6px; border-radius:8px; display:inline-flex; flex:none; }
    h3.bereich button.klapp:hover { background:rgba(127,127,127,.15); }
    ha-card.wahl { overflow:clip; } /* sonst haftet die Leiste nicht am oberen Rand */
    .mehr-leiste { position:sticky; z-index:3; display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin:8px 0; padding:8px 10px; border-radius:12px; border:1px solid var(--primary-color); background:var(--card-background-color); box-shadow:0 2px 6px rgba(0,0,0,.18); }
    .mehr-leiste b { flex:1 1 auto; font-size:.9rem; }
    .eintrag.gewaehlt { border-color:var(--primary-color); background:rgba(37,125,224,.10); }
    h3.bereich button.k { flex:none; }
    .titel .anz { color:var(--primary-color); }
    .teile { margin:0 10px 6px; padding-left:8px; border-left:3px solid var(--primary-color); }
    .teile .klein { padding:2px 4px; }
    .zeile-knopf { display:flex; align-items:center; gap:6px; cursor:pointer; }
    .zeile-knopf ha-icon { --mdc-icon-size:20px; flex:none; margin-left:auto; }
    label.gf-teil { display:flex; gap:10px; align-items:center; padding:8px 6px; border-top:1px solid var(--divider-color); font-size:.86rem; cursor:pointer; overflow-wrap:anywhere; }
    label.gf-teil:first-child { border-top:0; }
    label.gf-teil input { flex:none; width:20px; height:20px; margin:0; }
    label.gf-teil > span { min-width:0; }
    label.gf-teil b { display:block; font-weight:500; }
    .suche-box { border:1px solid var(--divider-color); border-radius:12px; padding:8px 10px; margin:6px 0; background:var(--secondary-background-color, rgba(127,127,127,.04)); }
    .ansicht { margin:6px 0 8px; }
    .ansicht .seiten { display:flex; flex-direction:column; gap:8px; align-items:center; overflow:auto; max-height:80vh; border:1px solid var(--divider-color); border-radius:10px; padding:6px; background:rgba(127,127,127,.08); }
    .ansicht .seiten { align-items:safe center; touch-action:pan-x pan-y; }
    .ansicht canvas, .ansicht img { flex:none; max-width:none; box-shadow:0 1px 4px rgba(0,0,0,.25); background:#fff; }
    .ansicht .seiten.passt canvas { max-width:100%; }
    .ansicht .seiten.passt img { max-width:min(100%, 640px); }
    .tip { position:absolute; z-index:5; pointer-events:none; background:var(--card-background-color, #fff); color:var(--primary-text-color); border:1px solid var(--divider-color); border-radius:8px; padding:6px 8px; font-size:.78rem; box-shadow:0 2px 8px rgba(0,0,0,.18); max-width:260px; display:none; line-height:1.45; }
    /* Kleines Fragezeichen am Abschnitt (gleich in allen peBs-Karten mit Abschnitts-Erklärungen) */
    .hk-knopf { flex: none; align-self: center; width: 40px; height: 40px; margin: -9px -8px -9px auto; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--success-color, #43a047); cursor: pointer; display: inline-grid; place-items: center; font: inherit; vertical-align: middle; }
    .hk-knopf ha-icon, h2 .hk-knopf ha-icon, h3 .hk-knopf ha-icon, h4 .hk-knopf ha-icon { --mdc-icon-size: 22px; color: var(--success-color, #43a047); }
    .hk-knopf:hover, .hk-knopf:focus-visible { background: color-mix(in srgb, var(--success-color, #43a047) 18%, transparent); outline: none; }
    .hk-kopf { display: flex; align-items: center; gap: 6px; }
    .hk-text { margin: 6px 0 8px; border: 2px solid var(--success-color, #43a047); border-radius: 10px; overflow: hidden; background: color-mix(in srgb, var(--success-color, #43a047) 9%, var(--card-background-color, #fff)); font-weight: 400; text-align: left; }
    .hk-text[hidden] { display: none; }
    .hk-inhalt { padding: 8px 12px; font-size: 13px; line-height: 1.45; color: var(--primary-text-color); }
    .hk-inhalt ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; } .hk-inhalt p { margin: 6px 0 0; } .hk-inhalt b { font-weight: 600; }
    .hk-zu { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; margin: 0; padding: 2px 12px; border: 0; border-radius: 0; background: var(--success-color, #43a047); color: #fff; font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; text-align: left; --mdc-icon-size: 16px; }
    .hk-zu ha-icon { color: #fff; --mdc-icon-size: 16px; }
    details.pebs-hilfe { border:1px dashed var(--divider-color); border-radius:10px; padding:6px 10px; margin:6px 0 8px; }
    details.pebs-hilfe > summary { cursor:pointer; list-style:none; display:flex; gap:6px; align-items:center; color:var(--primary-color); font-size:.86rem; font-weight:500; }
    details.pebs-hilfe > summary::-webkit-details-marker { display:none; }
    details.pebs-hilfe > summary ha-icon { --mdc-icon-size:18px; flex:none; }
    details.pebs-hilfe .pebs-hilfe-pfeil { margin-left:auto; transition:transform .2s; }
    details.pebs-hilfe[open] .pebs-hilfe-pfeil { transform:rotate(180deg); }
    .pebs-hilfe-text { font-size:.84rem; line-height:1.45; padding-top:6px; color:var(--primary-text-color); }
    .pebs-hilfe-text ul { margin:0; padding-left:18px; }
    .pebs-hilfe-text li { margin:3px 0; }
    @container (max-width: 520px) {
      .zeile .rechts .preis { display:none; }
    }
    h3.bereich { margin:14px 0 4px; padding:8px 12px; border-radius:10px; font-size:.95rem; display:flex; gap:8px; align-items:center; cursor:pointer; background:rgba(37,125,224,.10); border-left:4px solid var(--primary-color); user-select:none; }
    h3.bereich ha-icon { --mdc-icon-size:20px; color:var(--primary-color); flex:none; }
    h3.bereich span { flex:1; }
    h3.bereich .klein { flex:none; }
    /* Zwischenebene Gerätekategorie (ab 2.17.0): eingerückt, eigene Farbe, darin die Geräte und Gruppen */
    .kat-ebene { margin-left:12px; }
    .kat-inhalt { margin-left:10px; }
    h4.katkopf { margin:8px 0 2px; padding:6px 10px; border-radius:8px; font-size:.88rem; cursor:pointer; background:rgba(0,150,136,.16); border-left:4px solid #009688; user-select:none; gap:8px; }
    h4.katkopf ha-icon { --mdc-icon-size:18px; color:#009688; flex:none; }
    h4.katkopf span { flex:1; }
    h4.katkopf .klein, h4.katkopf button.k { flex:none; }
    h4.katkopf button.klapp { border:0; background:transparent; color:#009688; cursor:pointer; padding:2px 6px; border-radius:8px; display:inline-flex; flex:none; }
    h4.katkopf button.klapp:hover { background:rgba(127,127,127,.15); }
    .eintrag.s-defekt { border-left:4px solid ${ROT}; }
    .gruppe { border:1px solid var(--divider-color); border-radius:12px; padding:4px 12px 8px; margin:8px 0; }
    .gruppe h4 { margin:6px 0 2px; }
    .kopier { border:0; background:transparent; color:var(--secondary-text-color); cursor:pointer; padding:0 0 0 4px; vertical-align:middle; }
    .kopier ha-icon { --mdc-icon-size:15px; }
    .punkt { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--secondary-text-color); margin-right:5px; }
    .punkt.an { background:${GRUEN}; }
    .paar { display:flex; gap:6px; margin:4px 0; }
    .paar input { font:inherit; font-size:.88rem; padding:7px 9px; border-radius:10px; border:1px solid var(--divider-color); background:var(--card-background-color); color:var(--primary-text-color); box-sizing:border-box; min-width:0; flex:2; }
    .paar input:first-child { flex:1; }
    .treffer select { font:inherit; font-size:.8rem; max-width:100%; padding:4px; border-radius:10px; border:1px solid var(--divider-color); background:var(--card-background-color); color:var(--primary-text-color); }
  `;

  // ------------------------------------------------------------------ Position halten (gleich in allen peBs-Karten)
  // Was man antippt, bleibt beim Neuzeichnen der Karte genau an seiner Stelle auf dem Bildschirm – auch wenn sie kurz
  // nachlädt (solange hält die Karte ihre Höhe). Verschwindet es (z. B. ein erledigter Eintrag), rückt das Nächste an
  // seine Stelle. Zeichnet die Karte ohne Tippen neu (neue Daten), bleibt stehen, was oben im Bild ist. Rollt man selbst
  // (Wischen, Mausrad, Tasten), tippt man außerhalb der Karte oder ändert sich die Größe des Bildes (Tastatur auf dem
  // Handy), hält der Baustein nichts mehr fest; Elemente in einem Fenster über der Seite hält er nie. Von selbst rollt
  // eine Karte nie mehr ganz nach oben: PebsPosition.zeigen(el) bringt Aufgeklapptes nur so weit ins Bild, dass sein
  // Anfang zu sehen ist ({ ganz: true }: das ganze Element, wenn es passt); nur Sprünge aus einer anderen Karte dürfen
  // mit { oben: true } an den oberen Rand. Erkannt werden Elemente am Merkmal (data-…, id, name, for, href; sonst Tag und
  // Klassen) und ihrer Nummer darunter – so übersteht der Halt das Neuzeichnen (innerHTML).
  // „Weitere zeigen“ (Attribut data-pebs-weiter am Knopf, bei Umschaltern nur im zugeklappten Zustand): gehalten wird,
  // was über dem Knopf steht, nicht der Knopf oder das Nächste – neue Zeilen wachsen nach unten, die Ansicht bleibt stehen.
  // Einbinden: PebsPosition.anbinden(this.shadowRoot) direkt nach attachShadow; mehrfaches Anbinden schadet nicht.
  class PebsPosition {
    static anbinden(wurzel) {
      if (!wurzel || typeof MutationObserver === "undefined" || typeof wurzel.addEventListener !== "function") return null;
      let p = PebsPosition.gebunden.get(wurzel);
      if (!p) {
        try {
          p = new PebsPosition(wurzel);
        } catch (_e) {
          return null; // Tests ohne echtes DOM: ohne Halt
        }
        PebsPosition.gebunden.set(wurzel, p);
      }
      return p;
    }

    // Element ins Bild bringen, ohne zu springen: nur wenn sein Anfang nicht zu sehen ist, und nur so weit wie nötig.
    static zeigen(el, { oben = false, ganz = false, glatt = true } = {}) {
      if (!el?.isConnected || typeof el.getBoundingClientRect !== "function") return;
      for (const w of [el.shadowRoot, el.getRootNode?.()]) {
        const p = w && PebsPosition.gebunden.get(w);
        if (!p) continue;
        p.loslassen(); // die Karte will selbst dorthin – nichts mehr festhalten …
        p.frei = Date.now() + 1200; // … auch nicht beim gleich folgenden Neuzeichnen
      }
      const r = el.getBoundingClientRect();
      if (!r.height && !r.width) return;
      const kopf = PebsPosition.kopf(el);
      const hoehe = window.innerHeight || document.documentElement.clientHeight || 0;
      let dy = 0;
      if (oben || r.top < kopf) dy = r.top - kopf - 8;
      else {
        // so viel vom Anfang soll zu sehen sein: ein Drittel des Bildes – mit ganz das ganze Element, wenn es passt
        const passt = ganz && r.height <= hoehe - kopf - 16;
        const anfang = passt ? r.height : Math.min(r.height, Math.max(80, (hoehe - kopf) * 0.33));
        if (r.top + anfang > hoehe) dy = Math.min(r.top + anfang - hoehe + 8, r.top - kopf - 8);
      }
      if (Math.abs(dy) >= 1) PebsPosition.rollen(el, dy, glatt);
    }

    // Unterkante der Kopfleiste von Home Assistant (Titel und Tabs) – darunter beginnt das Sichtbare
    static kopf(start) {
      let n = start;
      for (let i = 0; i < 40 && n; i += 1) {
        const host = n.getRootNode?.()?.host;
        if (!host) break;
        if (host.localName === "hui-root") {
          const r = host.shadowRoot?.querySelector(".header")?.getBoundingClientRect();
          if (r) return r.height > 0 ? Math.max(0, r.bottom) : 0;
          break;
        }
        n = host;
      }
      try {
        const h = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height"));
        return Number.isFinite(h) && h > 0 ? h : 56;
      } catch (_e) {
        return 56;
      }
    }

    // Der Bereich, in dem die Karte rollt (in Home Assistant meist die ganze Seite)
    static rollbar(start) {
      for (let n = start; n;) {
        n = n.assignedSlot || n.parentElement || n.parentNode?.host || null;
        if (!n || n === document.body || n === document.documentElement) break;
        let oy = "";
        try {
          oy = getComputedStyle(n).overflowY;
        } catch (_e) {
          oy = "";
        }
        if (["auto", "scroll", "overlay"].includes(oy) && n.scrollHeight > n.clientHeight + 1) return n;
      }
      return document.scrollingElement || document.documentElement;
    }

    // Rollen; gibt den Bereich zurück und wie weit er sich (sofort) bewegt hat
    static rollen(start, dy, glatt = false) {
      const s = PebsPosition.rollbar(start);
      const vorher = s.scrollTop;
      let ruhig = false;
      try {
        ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
      } catch (_e) {
        ruhig = false;
      }
      try {
        s.scrollBy({ top: dy, behavior: glatt && !ruhig ? "smooth" : "instant" });
      } catch (_e) {
        s.scrollTop += dy;
      }
      return { s, bewegt: s.scrollTop - vorher };
    }

    // Merkmal eines Elements, das das Neuzeichnen übersteht (leer: keins)
    static merkmal(el) {
      if (!el || el.nodeType !== 1 || !el.attributes) return "";
      const teile = [];
      for (const a of el.attributes) {
        const stark = (a.name.startsWith("data-") && !a.name.startsWith("data-pebs")) ||
          ["id", "name", "for", "href"].includes(a.name);
        if (stark && a.value.length <= 300) teile.push(`[${a.name}="${window.CSS.escape(a.value)}"]`);
      }
      if (teile.length) return el.localName + teile.join("");
      const klassen = [...(el.classList || [])].filter((k) => !/^(auf|zu|offen|aktiv|an|aus|busy|laeuft|neu|gewaehlt|markiert)$/.test(k));
      return klassen.length ? el.localName + klassen.map((k) => `.${window.CSS.escape(k)}`).join("") : "";
    }

    static global() {
      if (PebsPosition.angemeldet) return;
      PebsPosition.angemeldet = true;
      const nutzer = () => {
        const t = Date.now();
        for (const p of PebsPosition.alle) {
          if (!p.wurzel.host?.isConnected) PebsPosition.alle.delete(p); // kommt beim nächsten Tippen wieder dazu
          p.bewegt = t;
          p.loslassen();
        }
      };
      let startY = null;
      window.addEventListener("wheel", nutzer, { passive: true, capture: true });
      window.addEventListener("touchstart", (ev) => { startY = ev.touches?.[0]?.clientY ?? null; }, { passive: true, capture: true });
      window.addEventListener("touchmove", (ev) => {
        const y = ev.touches?.[0]?.clientY;
        if (startY === null || y === undefined || Math.abs(y - startY) > 10) nutzer(); // kleines Zittern beim Tippen zählt nicht
      }, { passive: true, capture: true });
      window.addEventListener("keydown", (ev) => {
        const t = ev.composedPath?.()[0];
        if (t && (t.isContentEditable || ["input", "textarea", "select"].includes(t.localName))) return;
        if (["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(ev.key)) nutzer();
      }, true);
      // Ein Tipp außerhalb einer Karte (auch auf die Bildlaufleiste) beendet ihren Halt
      window.addEventListener("pointerdown", (ev) => {
        const pfad = ev.composedPath?.() || [];
        for (const p of PebsPosition.alle) if (!pfad.includes(p.wurzel)) p.loslassen();
      }, { passive: true, capture: true });
      // Tastatur auf dem Handy, Drehen, anderes Fenster: das Bild ändert sich – der Browser rollt dann selbst
      window.addEventListener("resize", nutzer, { passive: true });
      window.visualViewport?.addEventListener("resize", nutzer, { passive: true });
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.halt = null; // nach dem Tippen: { kette, seit, ende, max, hoehe }
      this.oben = null; // ohne Tippen: was oben im Bild ist
      this.bewegt = 0;
      this.gerollt = 0;
      this.min = null;
      this.box = null;
      this.uhr = null;
      this.bild = 0;
      this.frei = 0; // bis dahin hält der Baustein nichts fest (die Karte rollt selbst, zeigen)
      const merken = (ev) => this.tippen(ev);
      wurzel.addEventListener("pointerdown", merken, true);
      wurzel.addEventListener("click", merken, true);
      wurzel.addEventListener("change", merken, true);
      wurzel.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") merken(ev); }, true);
      PebsPosition.global();
      this.zeichnenAbfangen();
      this.beob = new MutationObserver(() => this.neu());
      this.beob.observe(wurzel, { childList: true, subtree: true });
    }

    // Zeichnet die Karte alles neu (wurzel.innerHTML = …), ist die neue ha-card einen Moment lang leer. Der Browser
    // rollte dann ganz nach oben. Deshalb vorher die Höhe festhalten; neu() gibt sie wieder frei.
    zeichnenAbfangen() {
      const art = typeof ShadowRoot === "undefined" ? null : Object.getOwnPropertyDescriptor(ShadowRoot.prototype, "innerHTML")
        || Object.getOwnPropertyDescriptor(window.Element?.prototype || {}, "innerHTML");
      if (!art?.set || !(this.wurzel instanceof ShadowRoot)) return;
      const p = this;
      Object.defineProperty(this.wurzel, "innerHTML", {
        configurable: true,
        get() { return art.get.call(this); },
        set(html) {
          const host = this.host;
          if (!p.min && host?.isConnected && host.style) {
            const h = host.getBoundingClientRect().height;
            if (h && PebsPosition.rollbar(host).scrollTop >= 1) {
              p.min = { alt: host.style.minHeight };
              host.style.minHeight = `${Math.round(h)}px`;
            }
          }
          art.set.call(this, html);
        },
      });
    }

    // Die neue ha-card, solange sie ihren Inhalt noch nicht zeigt (Lit zeichnet erst im nächsten Schritt)
    unfertig() {
      const k = this.wurzel.querySelector("ha-card");
      return k?.shadowRoot && !k.shadowRoot.querySelector("slot") ? k : null;
    }

    tippen(ev) {
      const jetzt = Date.now();
      if (ev.type !== "pointerdown" && this.halt && jetzt - this.halt.seit < 800) return; // schon gemerkt
      const host = this.wurzel.host;
      if (!host?.isConnected) return;
      const pfad = ev.composedPath?.() || [];
      const ziel = pfad.find((n) => n?.nodeType === 1 && n.getRootNode?.() === this.wurzel);
      const kette = [];
      for (let el = ziel; el && kette.length < 8; el = el.parentElement) {
        const k = this.eintrag(el);
        if (k) kette.push(k);
      }
      // Eindeutige Merkmale (data-…, id) zuerst: Klassen allein treffen nach dem Aufklappen leicht die nächste Zeile
      kette.sort((a, b) => b.sel.includes("[") - a.sel.includes("["));
      const oben = this.obenFinden();
      if (oben) kette.push(oben); // zur Not: was oben im Bild ist
      const weiter = pfad.find((n) => n?.nodeType === 1 && n.hasAttribute?.("data-pebs-weiter"));
      const fest = weiter ? this.darueber(weiter) : null;
      if (fest) kette.splice(0, kette.length, fest);
      if (!kette.length) return;
      PebsPosition.alle.add(this);
      this.anschliessen();
      this.mindestEnde();
      this.halt = { kette, seit: jetzt, ende: jetzt + PebsPosition.FENSTER, max: jetzt + PebsPosition.MAX,
        hoehe: host.getBoundingClientRect().height || 0 };
      this.wecker();
    }

    // Was über einem Knopf „Weitere zeigen“ steht (am Knopf hochsteigen, bis davor etwas mit Merkmal kommt)
    darueber(knopf) {
      for (let n = knopf; n && n.getRootNode?.() === this.wurzel; n = n.parentElement) {
        const oben = n.getBoundingClientRect().top;
        for (let v = n.previousElementSibling; v; v = v.previousElementSibling) {
          const k = v.getBoundingClientRect().bottom <= oben + 1 ? this.eintrag(v) : null;
          if (k) return { ...k, danach: null, davor: null };
        }
      }
      return null;
    }

    eintrag(el) {
      const sel = PebsPosition.merkmal(el);
      if (!sel) return null;
      const r = el.getBoundingClientRect();
      if (!r.height && !r.width) return null;
      return { sel, nr: this.nummer(el, sel), top: r.top, danach: this.nachbar(el, "nextElementSibling"),
        davor: this.nachbar(el, "previousElementSibling") };
    }

    nachbar(el, richtung) {
      let n = el[richtung];
      for (let i = 0; n && i < 6; i += 1, n = n[richtung]) {
        const sel = PebsPosition.merkmal(n);
        const r = n.getBoundingClientRect();
        if (sel && (r.height || r.width)) return { sel, nr: this.nummer(n, sel), top: r.top };
      }
      return null;
    }

    nummer(el, sel) {
      try {
        return Math.max(0, [...this.wurzel.querySelectorAll(sel)].indexOf(el));
      } catch (_e) {
        return 0;
      }
    }

    finden(sel, nr) {
      try {
        return this.wurzel.querySelectorAll(sel)[nr] || null;
      } catch (_e) {
        return null;
      }
    }

    // Nach dem Neuzeichnen (MutationObserver – noch vor dem nächsten Bild)
    neu(versuch = 0) {
      const jetzt = Date.now();
      if (this.halt && jetzt > this.halt.ende) this.loslassen(false);
      const host = this.wurzel.host;
      if (!host?.isConnected) {
        this.mindestEnde();
        return;
      }
      const karte = versuch < 5 ? this.unfertig() : null;
      if (karte) { // erst messen, wenn die ha-card fertig ist – noch vor dem nächsten Bild, notfalls im nächsten
        const weiter = () => this.neu(versuch + 1);
        if (versuch < 4) Promise.resolve(karte.updateComplete).then(weiter, weiter);
        else requestAnimationFrame(weiter);
        return;
      }
      PebsPosition.alle.add(this);
      this.anschliessen(); // ab jetzt merkt sich der Baustein beim Rollen, was oben im Bild ist
      if (jetzt < this.frei) {
        // die Karte rollt gerade selbst (zeigen) – nichts festhalten
      } else if (this.halt) {
        this.halt.ende = Math.min(this.halt.max, Math.max(this.halt.ende, jetzt + PebsPosition.NACHLAUF));
        this.mindestHalten(); // erst die Höhe halten, dann messen – sonst rollt der Browser schon nach oben
        if (this.halten(this.halt.kette, true)) this.mindestEnde();
        this.wecker();
      } else if (this.oben && jetzt - this.bewegt > 400 && jetzt - this.gerollt > 200) {
        this.halten([this.oben], false); // nicht, während die Seite noch rollt (Schwung nach dem Wischen)
      }
      if (!this.halt) this.mindestEnde();
      this.oben = this.obenFinden();
    }

    halten(kette, tipp) {
      for (const k of kette) {
        let el = this.finden(k.sel, k.nr);
        let soll = k.top;
        if (!el && k.danach) el = this.finden(k.danach.sel, k.danach.nr); // das Nächste rückt an die Stelle
        if (!el && k.davor) {
          el = this.finden(k.davor.sel, k.davor.nr);
          soll = k.davor.top;
        }
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (!r.height && !r.width) continue;
        const dy = r.top - soll;
        if (Math.abs(dy) < 1) return true;
        const { s, bewegt } = PebsPosition.rollen(this.wurzel.host, dy, false);
        if (Math.abs(bewegt) >= 1 && Math.abs(el.getBoundingClientRect().top - r.top) < 0.5) {
          // bleibt beim Rollen stehen (z. B. in einem Fenster über der Seite): zurück, das Nächste versuchen
          try {
            s.scrollBy({ top: -bewegt, behavior: "instant" });
          } catch (_e) {
            s.scrollTop -= bewegt;
          }
          continue;
        }
        return true;
      }
      return !tipp;
    }

    // Was oben im Bild ist (nur wenn die Karte oben aus dem Bild ragt)
    obenFinden() {
      const host = this.wurzel.host;
      if (!host?.isConnected || typeof this.wurzel.elementFromPoint !== "function") return null;
      const kopf = PebsPosition.kopf(host);
      const h = host.getBoundingClientRect();
      if (h.top >= kopf || h.bottom <= kopf + 20) return null;
      const x = Math.min(Math.max(h.left + h.width / 2, 1), (window.innerWidth || 1) - 1);
      let el = this.wurzel.elementFromPoint(x, kopf + 12);
      for (; el && el.getRootNode?.() === this.wurzel; el = el.parentElement) {
        const k = this.eintrag(el);
        if (k) return k;
      }
      return null;
    }

    anschliessen() {
      const s = PebsPosition.rollbar(this.wurzel.host);
      if (s === this.box) return;
      const auf = s === document.scrollingElement || s === document.documentElement ? window : s;
      if (this.box) (this.box === document.scrollingElement || this.box === document.documentElement ? window : this.box)
        .removeEventListener("scroll", this.beimRollen);
      this.beimRollen = this.beimRollen || (() => {
        this.gerollt = Date.now();
        if (this.bild) return;
        this.bild = requestAnimationFrame(() => {
          this.bild = 0;
          if (!this.halt) this.oben = this.obenFinden();
        });
      });
      auf.addEventListener("scroll", this.beimRollen, { passive: true });
      this.box = s;
    }

    mindestHalten() {
      const host = this.wurzel.host;
      if (this.min || !host?.style || !this.halt?.hoehe) return;
      this.min = { alt: host.style.minHeight };
      host.style.minHeight = `${Math.round(this.halt.hoehe)}px`;
    }

    mindestEnde() {
      const host = this.wurzel.host;
      if (!this.min) return;
      if (host?.style) host.style.minHeight = this.min.alt;
      this.min = null;
    }

    wecker() {
      clearTimeout(this.uhr);
      const h = this.halt;
      if (!h) return;
      this.uhr = setTimeout(() => {
        if (this.halt === h && Date.now() >= h.ende) this.loslassen();
        else if (this.halt === h) this.wecker();
      }, Math.max(50, h.ende - Date.now() + 20));
    }

    loslassen(freigeben = true) {
      this.halt = null;
      clearTimeout(this.uhr);
      if (freigeben) this.mindestEnde();
    }
  }
  PebsPosition.gebunden = new WeakMap();
  PebsPosition.alle = new Set();
  PebsPosition.angemeldet = false;
  PebsPosition.FENSTER = 2500; // so lange nach dem Tippen hält der Baustein fest …
  PebsPosition.NACHLAUF = 1500; // … und nach jedem Neuzeichnen noch so lange (die Antwort des Diensts kommt später) …
  PebsPosition.MAX = 10000; // … höchstens aber so lange

  // ------------------------------------------------------------------ Rückmeldung beim Speichern (gleich in allen peBs-Karten)
  // Der gedrückte Knopf blinkt „Wird gespeichert …“, danach steht dort „✓ Gespeichert“ oder „✗ Nicht gespeichert“ mit dem
  // Grund darunter. Der Zustand hängt am Merkmal des Knopfs (Aktion, Formular, Kennung, Beschriftung) und übersteht so
  // das Neuzeichnen der Karte. arbeit() meldet: false = nicht gespeichert, Text = nicht gespeichert mit Grund,
  // Fehler werfen = nicht gespeichert mit Fehlertext, null = abgebrochen bzw. Rückfrage (keine Anzeige),
  // alles andere = gespeichert.
  class PebsSpeichern {
    constructor(wurzel) {
      this.wurzel = wurzel;
      this.stand = null;
      this.geaendert = new Set();
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsSpeichern.STIL);
        wurzel.adoptedStyleSheets = [...wurzel.adoptedStyleSheets, blatt];
      } catch (e) {
        /* ohne eigenen Stil: nur der Text am Knopf wechselt */
      }
      this.beobachter = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.anwenden());
    }

    static merkmal(knopf) {
      const attr = (el) => [...el.attributes]
        .filter((a) => /^(data-|id$|name$|value$|type$)/.test(a.name))
        .map((a) => `${a.name}=${a.value}`).join(",");
      const teile = [`${knopf.tagName}[${attr(knopf)}]`];
      const form = knopf.closest("form");
      if (form) {
        teile.push(`form[${attr(form)}]`);
        form.querySelectorAll('input[type="hidden"]').forEach((i) => teile.push(`${i.name}=${i.value}`));
      }
      for (let el = knopf.parentElement; el; el = el.parentElement) {
        const d = el.dataset || {};
        if (el !== form && (d.id || d.key || d.uid)) {
          teile.push(`${el.tagName}[${d.id || ""},${d.key || ""},${d.uid || ""}]`);
          break;
        }
      }
      teile.push(knopf._pebsSp ? knopf._pebsSp.text : (knopf.textContent || "").trim());
      return teile.join("|");
    }

    // arbeit ausführen und den Stand am Knopf zeigen; texte: {laeuft, ok, fehler} ersetzt die Standardtexte
    async speichern(knopf, arbeit, texte = {}) {
      if (!knopf || !knopf.isConnected) return arbeit();
      const merkmal = PebsSpeichern.merkmal(knopf);
      if (this.stand && this.stand.merkmal === merkmal && this.stand.phase === "laeuft") return undefined; // läuft schon
      this.beenden();
      const s = {
        merkmal, phase: "laeuft", grund: "",
        texte: { laeuft: "Wird gespeichert …", ok: "✓ Gespeichert", fehler: "✗ Nicht gespeichert", ...texte },
      };
      this.stand = s;
      this.anwenden();
      const beginn = Date.now();
      let ergebnis;
      let grund = "";
      try {
        ergebnis = await arbeit();
      } catch (e) {
        ergebnis = false;
        grund = String(e?.message || e || "");
      }
      if (ergebnis === null && !grund) {
        if (this.stand === s) this.beenden();
        return null;
      }
      if (typeof ergebnis === "string") grund = ergebnis;
      const ok = ergebnis !== false && typeof ergebnis !== "string" && !grund;
      const rest = 450 - (Date.now() - beginn); // „Wird gespeichert …“ kurz sichtbar lassen
      if (rest > 0) await new Promise((fertig) => setTimeout(fertig, rest));
      if (this.stand !== s) return ergebnis;
      s.phase = ok ? "ok" : "fehler";
      s.grund = ok ? "" : grund;
      this.anwenden();
      clearTimeout(this.uhr);
      this.uhr = setTimeout(() => {
        if (this.stand === s) this.beenden();
      }, ok ? 2500 : 6000);
      return ergebnis;
    }

    anwenden() {
      const s = this.stand;
      if (!s || !this.wurzel) return;
      this.beobachter?.disconnect();
      try {
        for (const k of this.wurzel.querySelectorAll("button")) {
          const merk = k._pebsSp ? k._pebsSp.merkmal : PebsSpeichern.merkmal(k);
          if (merk === s.merkmal) this.zeigen(k, s);
        }
      } finally {
        this.beobachter?.observe(this.wurzel, { childList: true, subtree: true });
      }
    }

    zeigen(k, s) {
      if (!k._pebsSp) {
        k._pebsSp = { merkmal: s.merkmal, html: k.innerHTML, text: (k.textContent || "").trim(), phase: "" };
        this.geaendert.add(k);
      }
      if (k._pebsSp.phase === s.phase) return;
      k._pebsSp.phase = s.phase;
      k.classList.remove("pebs-sp-laeuft", "pebs-sp-ok", "pebs-sp-fehler");
      k.classList.add(`pebs-sp-${s.phase}`);
      k.textContent = s.texte[s.phase];
      if (s.phase === "laeuft") k.setAttribute("aria-busy", "true");
      else k.removeAttribute("aria-busy");
      // Liegt der Knopf nach dem Neuzeichnen in einem zugeklappten Bereich, steht der Stand an dessen Überschrift
      let zu = null;
      for (let el = k.parentElement; el && el !== this.wurzel; el = el.parentElement) {
        if (el.tagName === "DETAILS" && !el.open) zu = el;
      }
      const ueberschrift = zu && zu.querySelector(":scope > summary");
      k._pebsSpMarke?.remove();
      k._pebsSpMarke = null;
      if (ueberschrift) {
        const m = document.createElement("span");
        m.className = `pebs-sp-marke pebs-sp-${s.phase}`;
        m.textContent = s.texte[s.phase];
        ueberschrift.appendChild(m);
        k._pebsSpMarke = m;
      }
      k._pebsSpGrund?.remove();
      if (s.phase === "fehler" && s.grund) {
        const g = document.createElement("span");
        g.className = "pebs-sp-grund";
        g.setAttribute("role", "alert");
        g.textContent = s.grund;
        if (k.parentElement) k.parentElement.appendChild(g); // unter die Knopfreihe, nicht zwischen die Knöpfe
        else k.insertAdjacentElement("afterend", g);
        k._pebsSpGrund = g;
      }
    }

    beenden() {
      clearTimeout(this.uhr);
      this.stand = null;
      this.beobachter?.disconnect();
      for (const k of this.geaendert) {
        k._pebsSpGrund?.remove();
        k._pebsSpMarke?.remove();
        if (k.isConnected && k._pebsSp) {
          k.innerHTML = k._pebsSp.html;
          k.classList.remove("pebs-sp-laeuft", "pebs-sp-ok", "pebs-sp-fehler");
          k.removeAttribute("aria-busy");
        }
        delete k._pebsSp;
        delete k._pebsSpGrund;
        delete k._pebsSpMarke;
      }
      this.geaendert.clear();
    }
  }
  PebsSpeichern.STIL = `
    .pebs-sp-laeuft { pointer-events:none; cursor:progress; animation:pebs-sp-blinken .9s ease-in-out infinite; }
    .pebs-sp-ok { background:var(--success-color, #43a047) !important; border-color:var(--success-color, #43a047) !important; color:#fff !important; }
    .pebs-sp-fehler { background:var(--error-color, #db4437) !important; border-color:var(--error-color, #db4437) !important; color:#fff !important; }
    .pebs-sp-marke { display:inline-block; margin-left:8px; padding:1px 8px; border-radius:10px; font-size:.78rem; font-weight:600; vertical-align:middle; }
    .pebs-sp-grund { display:block; flex-basis:100%; margin-top:4px; color:var(--error-color, #db4437); font-size:.8rem; line-height:1.3; }
    @keyframes pebs-sp-blinken { 50% { opacity:.35; } }
    @media (prefers-reduced-motion: reduce) { .pebs-sp-laeuft { animation:none; opacity:.6; } }
  `;

  // ------------------------------------------------------------------ Animierter Aktualisieren-Knopf (gleich in allen peBs-Karten)
  // Knöpfe, die Daten neu holen, tragen data-pebs-ak. Gedrückt dreht sich das ⟳, ein Lichtstreifen läuft über den Knopf und
  // dort steht „Wird aktualisiert …“; danach steht kurz „Aktualisiert“ mit ✓ (grün) oder „Nicht aktualisiert“ (rot, Grund
  // darunter). Läuft eine Aktualisierung im Hintergrund (Zeitplan, anderes Gerät), setzt die Karte data-pebs-ak="laeuft" –
  // dann dreht sich der Knopf ebenso (ohne ✓ am Ende). Der Zustand hängt am Merkmal des Knopfs (Aktion,
  // Kennung, Beschriftung) und übersteht das Neuzeichnen der Karte; die Drehung läuft dabei ohne Sprung weiter. Eigene
  // Texte: data-pebs-ak-text="Wird eingelesen …|Eingelesen|Nicht eingelesen" am Knopf oder optionen beim Drücken.
  // Einbinden: PebsAktualisieren.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  // Drücken: PebsAktualisieren.anbinden(wurzel).aktualisieren(knopf, arbeit, optionen). arbeit() meldet: false = nicht
  // aktualisiert, Text = nicht aktualisiert mit Grund, Fehler werfen = nicht aktualisiert mit Fehlertext, null = abgebrochen
  // (keine Anzeige), alles andere = aktualisiert. optionen: { laeuft, ok, fehler } ersetzt die Texte; warten (ms, Standard
  // 15 s): so lange weiterdrehen, wie die Karte den Knopf danach noch als laufend zeigt.
  class PebsAktualisieren {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let a = PebsAktualisieren.gebunden.get(wurzel);
      if (!a) {
        a = new PebsAktualisieren(wurzel);
        PebsAktualisieren.gebunden.set(wurzel, a);
      }
      return a;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.staende = new Map(); // Merkmal → { phase, beginn, texte, grund }
      this.extern = new Map(); // Merkmal → Beginn einer Aktualisierung, die die Karte als laufend zeigt
      this.geaendert = new Set();
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsAktualisieren.STIL);
        wurzel.adoptedStyleSheets = [...wurzel.adoptedStyleSheets, blatt];
      } catch (e) {
        /* ohne eigenen Stil: nur Symbol und Text wechseln */
      }
      this.beobachter = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.anwenden());
      this.anwenden();
    }

    static merkmal(knopf) {
      if (knopf._pebsAk) return knopf._pebsAk.merkmal;
      const attr = (el) => [...el.attributes]
        .filter((a) => /^(data-|id$|name$|value$|type$)/.test(a.name) && !a.name.startsWith("data-pebs-"))
        .map((a) => `${a.name}=${a.value}`).join(",");
      const teile = [`${knopf.tagName}[${attr(knopf)}]`];
      for (let el = knopf.parentElement; el; el = el.parentElement) {
        const d = el.dataset || {};
        if (d.id || d.key || d.uid) {
          teile.push(`${el.tagName}[${d.id || ""},${d.key || ""},${d.uid || ""}]`);
          break;
        }
      }
      teile.push((knopf.textContent || "").trim());
      return teile.join("|");
    }

    static texte(knopf, s) {
      const [laeuft, ok, fehler] = String(knopf.getAttribute("data-pebs-ak-text") || "").split("|");
      const eigen = Object.fromEntries(Object.entries({ laeuft, ok, fehler }).filter(([, t]) => t));
      return { ...PebsAktualisieren.TEXTE, ...eigen, ...(s ? s.texte : {}) };
    }

    // Zeigt die Karte den Knopf (nach dem Neuzeichnen) als laufend?
    laeuftExtern(merkmal) {
      if (typeof this.wurzel.querySelectorAll !== "function") return false;
      return [...this.wurzel.querySelectorAll('[data-pebs-ak="laeuft"]')].some((k) => PebsAktualisieren.merkmal(k) === merkmal);
    }

    // arbeit ausführen und den Stand am Knopf zeigen
    async aktualisieren(knopf, arbeit, optionen = {}) {
      if (!knopf || !knopf.isConnected) return arbeit();
      if (!knopf.hasAttribute("data-pebs-ak")) knopf.setAttribute("data-pebs-ak", "");
      const merkmal = PebsAktualisieren.merkmal(knopf);
      const alt = this.staende.get(merkmal);
      if (alt && alt.phase === "laeuft") return undefined; // läuft schon
      clearTimeout(alt?.uhr);
      const { warten = 15000, ...texte } = optionen || {};
      const s = { merkmal, phase: "laeuft", beginn: this.extern.get(merkmal) ?? Date.now(), grund: "", texte };
      this.staende.set(merkmal, s);
      this.anwenden();
      const start = Date.now();
      let ergebnis;
      let grund = "";
      try {
        ergebnis = await arbeit();
      } catch (e) {
        ergebnis = false;
        grund = String(e?.message || e || "");
      }
      if (ergebnis === null && !grund) {
        if (this.staende.get(merkmal) === s) this.loesen(merkmal);
        return null;
      }
      if (typeof ergebnis === "string") grund = ergebnis;
      const ok = ergebnis !== false && typeof ergebnis !== "string" && !grund;
      const rest = 1000 - (Date.now() - start); // mindestens eine Umdrehung – man sieht, dass der Druck ankam
      if (rest > 0) await new Promise((fertig) => setTimeout(fertig, rest));
      // Zeigt die Karte noch „läuft“ (Arbeit im Hintergrund), weiterdrehen, bis sie fertig meldet
      const bis = Date.now() + warten;
      while (ok && this.staende.get(merkmal) === s && Date.now() < bis && this.laeuftExtern(merkmal)) {
        await new Promise((fertig) => setTimeout(fertig, 250));
      }
      if (this.staende.get(merkmal) !== s) return ergebnis;
      this.extern.delete(merkmal); // das ✓ kommt von hier, nicht noch einmal vom Ende im Hintergrund
      s.phase = ok ? "ok" : "fehler";
      s.grund = ok ? "" : grund;
      this.anwenden();
      s.uhr = setTimeout(() => {
        if (this.staende.get(merkmal) === s) this.loesen(merkmal);
      }, ok ? 2200 : 6000);
      return ergebnis;
    }

    loesen(merkmal) {
      clearTimeout(this.staende.get(merkmal)?.uhr);
      this.staende.delete(merkmal);
      this.anwenden();
    }

    anwenden() {
      if (!this.wurzel || typeof this.wurzel.querySelectorAll !== "function") return;
      this.beobachter?.disconnect();
      try {
        const jetzt = Date.now();
        const knoepfe = [...this.wurzel.querySelectorAll("[data-pebs-ak]")];
        const gesehen = new Map(); // Merkmal → läuft laut Karte
        for (const k of knoepfe) {
          const m = PebsAktualisieren.merkmal(k);
          gesehen.set(m, gesehen.get(m) || k.getAttribute("data-pebs-ak") === "laeuft");
        }
        // Lauf im Hintergrund zu Ende (oder Knopf nicht mehr zu sehen): einfach wieder normal – das ✓ gibt es nur nach dem Drücken
        for (const m of this.extern.keys()) {
          if (!gesehen.get(m)) this.extern.delete(m);
        }
        for (const [m, laeuft] of gesehen) {
          if (laeuft && !this.extern.has(m)) this.extern.set(m, this.staende.get(m)?.beginn ?? jetzt);
        }
        for (const k of this.geaendert) {
          if (!k.isConnected) {
            k._pebsAkGrund?.remove();
            this.geaendert.delete(k);
          }
        }
        for (const k of knoepfe) {
          const m = PebsAktualisieren.merkmal(k);
          const s = this.staende.get(m);
          const phase = s ? s.phase : this.extern.has(m) ? "laeuft" : "";
          this.zeigen(k, phase, s, s?.beginn ?? this.extern.get(m) ?? jetzt);
        }
      } finally {
        this.beobachter?.observe(this.wurzel, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-pebs-ak"] });
      }
    }

    zeigen(k, phase, s, beginn) {
      if (!phase) {
        if (k._pebsAk) this.zuruecksetzen(k);
        return;
      }
      const grund = phase === "fehler" && s ? s.grund : "";
      if (!k._pebsAk) {
        k._pebsAk = {
          merkmal: PebsAktualisieren.merkmal(k), html: k.innerHTML, phase: "", grund: "",
          titel: k.getAttribute("title"), aria: k.getAttribute("aria-label"),
        };
        this.geaendert.add(k);
      }
      if (k._pebsAk.phase === phase && k._pebsAk.grund === grund) return;
      if (phase === "laeuft" && k._pebsAk.phase !== "laeuft") {
        k.style.setProperty("--pebs-ak-phase", `-${(Date.now() - beginn) % 1000}ms`); // Drehung ohne Sprung fortsetzen
      }
      k._pebsAk.phase = phase;
      k._pebsAk.grund = grund;
      const texte = PebsAktualisieren.texte(k, s);
      const vorlage = document.createElement("template");
      vorlage.innerHTML = k._pebsAk.html;
      const inhalt = vorlage.content;
      const symbol = { laeuft: "mdi:refresh", ok: "mdi:check", fehler: "mdi:alert-circle-outline" }[phase];
      let ikon = inhalt.querySelector("ha-icon");
      if (!ikon) {
        ikon = document.createElement("ha-icon");
        const anderes = inhalt.querySelector("ha-svg-icon, svg");
        if (anderes) anderes.replaceWith(ikon);
        else inhalt.prepend(ikon);
      }
      ikon.setAttribute("icon", symbol);
      ikon.classList.add("pebs-ak-ikon");
      // Beschriftung: der erste Text außerhalb des Symbols bekommt den neuen Text (Leerzeichen davor und danach bleiben),
      // weitere Texte werden leer
      let beschriftet = false;
      const gang = document.createTreeWalker(inhalt, NodeFilter.SHOW_TEXT);
      for (let t = gang.nextNode(); t; t = gang.nextNode()) {
        if (ikon.contains(t) || !t.nodeValue.trim()) continue;
        const [, vor, , nach] = t.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/);
        t.nodeValue = beschriftet ? "" : vor + texte[phase] + nach;
        beschriftet = true;
      }
      k.replaceChildren(inhalt);
      k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler");
      k.classList.add(`pebs-ak-${phase}`);
      k.classList.toggle("pebs-ak-rund", !beschriftet);
      if (phase === "laeuft") k.setAttribute("aria-busy", "true");
      else k.removeAttribute("aria-busy");
      const titel = grund ? `${texte[phase]}: ${grund}` : texte[phase];
      k.setAttribute("title", titel);
      if (!beschriftet) k.setAttribute("aria-label", titel);
      k._pebsAkGrund?.remove();
      k._pebsAkGrund = null;
      if (grund && beschriftet) {
        const g = document.createElement("span");
        g.className = "pebs-ak-grund";
        g.setAttribute("role", "alert");
        g.textContent = grund;
        if (k.parentElement) k.parentElement.appendChild(g); // unter die Knopfreihe, nicht zwischen die Knöpfe
        else k.insertAdjacentElement("afterend", g);
        k._pebsAkGrund = g;
      }
    }

    zuruecksetzen(k) {
      const a = k._pebsAk;
      k._pebsAkGrund?.remove();
      k.innerHTML = a.html;
      k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler", "pebs-ak-rund");
      k.removeAttribute("aria-busy");
      k.style.removeProperty("--pebs-ak-phase");
      if (a.titel === null) k.removeAttribute("title");
      else k.setAttribute("title", a.titel);
      if (a.aria === null) k.removeAttribute("aria-label");
      else k.setAttribute("aria-label", a.aria);
      delete k._pebsAk;
      delete k._pebsAkGrund;
      this.geaendert.delete(k);
    }
  }
  PebsAktualisieren.gebunden = new WeakMap();
  PebsAktualisieren.TEXTE = { laeuft: "Wird aktualisiert …", ok: "Aktualisiert", fehler: "Nicht aktualisiert" };
  PebsAktualisieren.STIL = `
    [data-pebs-ak] { transition:transform .12s ease, background-color .25s ease, border-color .25s ease, color .25s ease; }
    [data-pebs-ak]:active { transform:scale(.94); }
    [data-pebs-ak] ha-icon { display:inline-flex; transition:transform .45s ease; }
    @media (hover: hover) {
      [data-pebs-ak]:not(.pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler, :disabled):hover ha-icon { transform:rotate(180deg); }
    }
    .pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler { position:relative; overflow:hidden; opacity:1 !important; }
    .pebs-ak-laeuft { pointer-events:none; cursor:progress; }
    .pebs-ak-laeuft .pebs-ak-ikon { animation:pebs-ak-drehen 1s linear infinite; animation-delay:var(--pebs-ak-phase, 0ms); }
    .pebs-ak-laeuft:not(.pebs-ak-rund)::after {
      content:""; position:absolute; inset:0; border-radius:inherit; pointer-events:none;
      background:linear-gradient(105deg, transparent 30%, rgba(255,255,255,.5) 50%, transparent 70%) no-repeat;
      background:linear-gradient(105deg, transparent 30%, color-mix(in srgb, currentColor 40%, transparent) 50%, transparent 70%) no-repeat;
      background-size:250% 100%; animation:pebs-ak-streifen 1.4s ease-in-out infinite;
    }
    .pebs-ak-laeuft.pebs-ak-rund { color:var(--primary-color, #03a9f4) !important; animation:pebs-ak-puls 1.2s ease-out infinite; }
    .pebs-ak-ok { background:var(--success-color, #43a047) !important; border-color:var(--success-color, #43a047) !important; color:#fff !important; }
    .pebs-ak-fehler { background:var(--error-color, #db4437) !important; border-color:var(--error-color, #db4437) !important; color:#fff !important;
      animation:pebs-ak-wackeln .45s ease-in-out; }
    .pebs-ak-ok .pebs-ak-ikon { animation:pebs-ak-hupf .5s cubic-bezier(.3, 1.6, .5, 1) both; }
    .pebs-ak-grund { display:block; flex-basis:100%; margin-top:4px; color:var(--error-color, #db4437); font-size:.8rem; line-height:1.3; }
    @keyframes pebs-ak-drehen { to { transform:rotate(360deg); } }
    @keyframes pebs-ak-streifen { from { background-position:130% 0; } to { background-position:-30% 0; } }
    @keyframes pebs-ak-puls {
      from { box-shadow:0 0 0 0 rgba(3, 169, 244, .45); box-shadow:0 0 0 0 color-mix(in srgb, var(--primary-color, #03a9f4) 45%, transparent); }
      to { box-shadow:0 0 0 10px rgba(3, 169, 244, 0); box-shadow:0 0 0 10px color-mix(in srgb, var(--primary-color, #03a9f4) 0%, transparent); }
    }
    @keyframes pebs-ak-hupf { from { transform:scale(.2) rotate(-120deg); opacity:0; } to { transform:none; opacity:1; } }
    @keyframes pebs-ak-wackeln { 20%, 60% { transform:translateX(-3px); } 40%, 80% { transform:translateX(3px); } }
    @media (prefers-reduced-motion: reduce) {
      .pebs-ak-laeuft .pebs-ak-ikon { animation-duration:2.5s; }
      .pebs-ak-laeuft::after, .pebs-ak-laeuft.pebs-ak-rund, .pebs-ak-ok .pebs-ak-ikon, .pebs-ak-fehler { animation:none; }
    }
  `;

  // ------------------------------------------------------------------ Zeile „Zuletzt aktualisiert“ (gleich in allen peBs-Karten)
  // Steht neben jedem Aktualisieren-Knopf: immer mit Datum und Uhrzeit, z. B. „Zuletzt aktualisiert: 27.12.2026, 17:13 Uhr“.
  // zeit: ISO-Text, Millisekunden oder leer (dann „noch nie“). Reiner Text ohne HTML.
  const pebsStand = (zeit) => {
    const d = new Date(typeof zeit === "string" ? zeit.trim().replace(/^(\d{4}-\d{2}-\d{2}) (?=\d)/, "$1T") : zeit || NaN);
    if (Number.isNaN(d.getTime())) return "Zuletzt aktualisiert: noch nie";
    const z = (n) => String(n).padStart(2, "0");
    return `Zuletzt aktualisiert: ${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}, ${z(d.getHours())}:${z(d.getMinutes())} Uhr`;
  };
  // ------------------------------------------------------------------ Ende „Animierter Aktualisieren-Knopf“

  // ─── Auswahl als helles Feld mit Liste (gemeinsamer Baustein „PebsAuswahl“, Fassung 2 vom 1.1.2027) ───────────────────────────
  // Wunsch des Nutzers (1.1.2027): Auswahlfelder sollen überall aussehen wie „Gerätekategorie“ in peBs Geräteverwaltung –
  // helles Feld mit dem jetzigen Wert und Pfeil, antippen klappt darunter die Liste auf (ab 9 Einträgen mit Suchfeld).
  // Gleich in allen peBs-Karten; Änderungen in allen Karten mitziehen.
  // Einbinden: PebsAuswahl.anbinden(shadowRoot, "select.st-wahl") – das <select> bleibt im HTML der Karte (und in den
  // Tests) unverändert; der Baustein blendet es aus, setzt beim Antippen einer Zeile seinen Wert und löst „change“ aus,
  // die Karte merkt also nichts. Nach dem Neuzeichnen der Karte wird eine offene Liste wieder geöffnet.
  // Fassung 2: (a) auch für <input list="…"> (Feld mit Vorschlägen): die Vorschläge stehen als Liste da, ein neuer Text
  // wird über das Suchfeld angelegt („… neu anlegen“), der Baustein setzt den Wert und löst „input“ und „change“ aus
  // (data-pebs-aw-neu="aus": nur Vorhandenes). (b) <select data-pebs-aw-neu>: Neues über das Suchfeld – der Baustein hängt
  // eine <option> mit dem Text an und wählt sie; der Wert des Attributs nennt eine Option, die dann nicht gezeigt wird
  // (z. B. „Neuer Grund …“). (c) Felder ohne st-wahl füllen die Zeile (pebs-aw-feld); data-pebs-aw-schmal: nur so breit
  // wie der Text.
  class PebsAuswahl {
    static anbinden(wurzel, auswahl = "select[data-pebs-auswahl]") {
      if (!wurzel || typeof wurzel.querySelectorAll !== "function" || typeof document === "undefined") return null;
      if (!wurzel.__pebsAuswahl) wurzel.__pebsAuswahl = new PebsAuswahl(wurzel, auswahl);
      return wurzel.__pebsAuswahl;
    }

    constructor(wurzel, auswahl) {
      this.wurzel = wurzel;
      this.auswahl = auswahl;
      this.offen = null; // { key, text, rollen }
      this.geplant = false;
      const an = (art, f) => { if (typeof wurzel.addEventListener === "function") wurzel.addEventListener(art, f, true); };
      an("click", (e) => this.klick(e));
      an("input", (e) => this.tippen(e));
      an("keydown", (e) => this.taste(e));
      if (typeof MutationObserver === "function") new MutationObserver(() => this.planen()).observe(wurzel, { childList: true, subtree: true });
      this.planen();
    }

    planen() {
      if (this.geplant) return;
      this.geplant = true;
      Promise.resolve().then(() => { this.geplant = false; try { this.pruefen(); } catch (e) { /* die Karte bleibt bedienbar */ } });
    }

    stil() {
      const w = this.wurzel;
      if (w.querySelector && w.querySelector("style[data-pebs-auswahl]")) return;
      const s = document.createElement("style");
      s.setAttribute("data-pebs-auswahl", "");
      s.textContent = PebsAuswahl.CSS;
      w.appendChild(s);
    }

    schluessel(sel, nr) {
      const teile = [...sel.attributes].filter((a) => a.name.startsWith("data-") && !["data-vorher", "data-spaeter", "data-pebs-aw", "data-pebs-x"].includes(a.name)).map((a) => `${a.name}=${a.value}`);
      return `${teile.join("|") || sel.name || sel.className.replace(/\s*pebs-aw-quelle/, "").replace(/\bst-(?!wahl)\S+/g, "").trim()}#${nr}`;
    }

    istFeld(sel) { return sel.tagName === "INPUT"; }

    // Einträge der Quelle: [{ gruppe }] und [{ wert, text, an, aus }]
    eintraege(sel) {
      if (this.istFeld(sel)) {
        const id = sel.getAttribute("list");
        const dl = id ? [...this.wurzel.querySelectorAll("datalist")].find((d) => d.id === id) : null;
        const werte = dl ? [...dl.querySelectorAll("option")].map((o) => o.value).filter(Boolean) : [];
        if (sel.value && !werte.some((w) => w.toLowerCase() === sel.value.toLowerCase())) werte.push(sel.value);
        const leer = sel.value && !sel.required ? [{ wert: "", text: (sel.getAttribute("placeholder") || "").trim() || "– kein Eintrag –", an: false }] : [];
        return [...leer, ...[...new Set(werte)].map((w) => ({ wert: w, text: w, an: w === sel.value }))];
      }
      const weg = sel.hasAttribute("data-pebs-aw-neu") ? sel.getAttribute("data-pebs-aw-neu") : null;
      const aus = [];
      const eine = (o) => { if (!o.hidden && !(weg && o.value === weg)) aus.push({ wert: o.value, text: o.textContent, an: o.selected, aus: o.disabled }); };
      for (const kind of sel.children) {
        if (kind.tagName === "OPTGROUP") { aus.push({ gruppe: kind.label }); [...kind.children].forEach(eine); } else if (kind.tagName === "OPTION") eine(kind);
      }
      return aus;
    }

    neuErlaubt(sel) { return this.istFeld(sel) ? sel.getAttribute("data-pebs-aw-neu") !== "aus" && !sel.readOnly : sel.hasAttribute("data-pebs-aw-neu"); }

    text(sel) {
      if (this.istFeld(sel)) return sel.value;
      const o = sel.options && sel.options[sel.selectedIndex];
      return o ? o.textContent : "";
    }

    pruefen() {
      const w = this.wurzel;
      const alle = [...w.querySelectorAll(this.auswahl)];
      if (!alle.length) { this.offen = null; return; }
      this.stil();
      const zahl = new Map();
      for (const sel of alle) {
        const roh = this.schluessel(sel, 0);
        const nr = zahl.get(roh) || 0;
        zahl.set(roh, nr + 1);
        const key = this.schluessel(sel, nr);
        let k = sel.nextElementSibling;
        if (!k || !k.classList || !k.classList.contains("pebs-aw-knopf")) {
          k = document.createElement("button");
          k.type = "button";
          k.innerHTML = `<span></span><ha-icon icon="mdi:chevron-down"></ha-icon>`;
          sel.classList.add("pebs-aw-quelle");
          sel.after(k);
        }
        const feld = !sel.classList.contains("st-wahl");
        const klassen = `pebs-aw-knopf ${feld ? (sel.hasAttribute("data-pebs-aw-schmal") ? "pebs-aw-schmal" : "pebs-aw-feld") : ""} ${[...sel.classList].filter((c) => /^st-/.test(c) && c !== "st-wahl").join(" ")}`.replace(/\s+/g, " ").trim();
        if (k.className !== klassen) k.className = klassen;
        if (k.dataset.pebsAw !== key) k.dataset.pebsAw = key;
        if (sel.dataset.pebsAw !== key) sel.dataset.pebsAw = key;
        const t = this.text(sel);
        const zeigen = t || (this.istFeld(sel) ? (sel.getAttribute("placeholder") || "").trim() || "Auswählen …" : "");
        if (k.firstElementChild.textContent !== zeigen) k.firstElementChild.textContent = zeigen;
        if (k.firstElementChild.classList.contains("pebs-aw-leer") !== !t) k.firstElementChild.classList.toggle("pebs-aw-leer", !t);
        const titel = sel.getAttribute("aria-label") || sel.title || "Auswahl";
        if (k.title !== (sel.title || "")) k.title = sel.title || "";
        if (k.getAttribute("aria-label") !== `${titel}: ${t}`) k.setAttribute("aria-label", `${titel}: ${t}`);
        if (k.disabled !== !!sel.disabled) k.disabled = !!sel.disabled;
        const auf = !!this.offen && this.offen.key === key;
        if (k.getAttribute("aria-expanded") !== String(auf)) {
          k.setAttribute("aria-expanded", String(auf));
          k.lastElementChild.setAttribute("icon", `mdi:chevron-${auf ? "up" : "down"}`);
        }
        const box = k.nextElementSibling && k.nextElementSibling.classList && k.nextElementSibling.classList.contains("pebs-aw-box") ? k.nextElementSibling : null;
        if (auf && !box) this.kasten(sel, k);
        if (!auf && box) box.remove();
      }
      if (this.offen && !alle.some((s) => s.dataset.pebsAw === this.offen.key)) this.offen = null;
    }

    zeilen(sel, text) {
      const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
      const klein = String(text || "").trim().toLowerCase();
      const alle = this.eintraege(sel);
      let html = "";
      let kopf = "";
      for (const o of alle) {
        if (o.gruppe !== undefined) { kopf = `<div class="pebs-aw-gruppe">${esc(o.gruppe)}</div>`; continue; }
        if (klein && !o.text.toLowerCase().includes(klein)) continue;
        html += `${kopf}<button type="button" class="pebs-aw-zeile${o.an ? " an" : ""}" data-wert="${esc(o.wert)}"${o.aus ? " disabled" : ""}>${esc(o.text)}</button>`;
        kopf = "";
      }
      const neu = String(text || "").trim().replace(/\s+/g, " ");
      if (neu && this.neuErlaubt(sel) && !alle.some((o) => o.gruppe === undefined && o.wert !== "" && o.text.trim().toLowerCase() === klein)) html += `<button type="button" class="pebs-aw-zeile pebs-aw-neu" data-wert="${esc(neu)}" data-neu="1">„${esc(neu)}“ neu anlegen</button>`;
      if (!html && this.istFeld(sel) && !klein) return `<div class="pebs-aw-gruppe">noch nichts vorhanden – oben eintippen</div>`;
      return html || `<div class="pebs-aw-gruppe">nichts gefunden</div>`;
    }

    kasten(sel, k) {
      const o = this.offen;
      const box = document.createElement("div");
      box.className = "pebs-aw-box";
      box.dataset.pebsAwBox = o.key;
      const neu = this.neuErlaubt(sel);
      const viele = neu || this.eintraege(sel).length > 8;
      box.innerHTML = `${viele ? `<input type="search" class="pebs-aw-suche" maxlength="${Number(sel.getAttribute("maxlength")) || 80}" placeholder="${neu ? "Suchen oder neu …" : "Suchen …"}" aria-label="${neu ? "In der Liste suchen oder neu eingeben" : "In der Liste suchen"}" autocomplete="off">` : ""}<div class="pebs-aw-liste"></div>`;
      const liste = box.lastElementChild;
      if (viele) box.firstElementChild.value = o.text || "";
      liste.innerHTML = this.zeilen(sel, o.text);
      k.after(box);
      if (o.rollen) liste.scrollTop = o.rollen;
      liste.addEventListener("scroll", () => { if (this.offen) this.offen.rollen = liste.scrollTop; }, { passive: true });
      if (o.fokus && viele) { try { box.firstElementChild.focus({ preventScroll: true }); } catch (e) { /* ohne Fokus weiter */ } }
    }

    quelle(el) {
      const key = el && el.dataset && (el.dataset.pebsAw || (el.closest(".pebs-aw-box") || {}).dataset?.pebsAwBox);
      return key ? [...this.wurzel.querySelectorAll(this.auswahl)].find((s) => s.dataset.pebsAw === key) : null;
    }

    ziel(e) {
      const weg = typeof e.composedPath === "function" ? e.composedPath() : [e.target];
      for (const el of weg) {
        if (el === this.wurzel) break;
        if (el && el.classList && (el.classList.contains("pebs-aw-knopf") || el.classList.contains("pebs-aw-zeile") || el.classList.contains("pebs-aw-box"))) return el;
      }
      return null;
    }

    klick(e) {
      const el = this.ziel(e);
      if (!el) return;
      e.stopPropagation();
      if (el.classList.contains("pebs-aw-box")) return; // Suchfeld und Zwischenraum: nichts weiter
      e.preventDefault();
      if (el.classList.contains("pebs-aw-knopf")) {
        if (el.disabled) return;
        const key = el.dataset.pebsAw;
        this.offen = this.offen && this.offen.key === key ? null : { key, text: "", rollen: 0 };
        this.pruefen();
        const box = this.offen && el.nextElementSibling;
        if (box && typeof PebsPosition !== "undefined" && typeof PebsPosition.zeigen === "function") { try { PebsPosition.zeigen(box, { ganz: true }); } catch (x) { /* bleibt, wo es ist */ } }
        return;
      }
      const sel = this.quelle(el);
      if (!sel || el.disabled) return;
      this.waehlen(sel, el.dataset.wert);
    }

    waehlen(sel, wert) {
      const anders = sel.value !== wert;
      this.offen = null;
      if (!this.istFeld(sel) && ![...sel.options].some((o) => o.value === wert)) { // neu angelegt
        const o = document.createElement("option");
        o.value = wert;
        o.textContent = wert;
        o.setAttribute("data-pebs-aw-eigen", ""); // die Karte erkennt daran: eben neu angelegt
        sel.appendChild(o);
      }
      sel.value = wert;
      this.pruefen();
      if (anders && this.istFeld(sel)) sel.dispatchEvent(new Event("input", { bubbles: true }));
      if (anders) sel.dispatchEvent(new Event("change", { bubbles: true }));
      this.planen();
    }

    tippen(e) {
      const feld = e.target && e.target.classList && e.target.classList.contains("pebs-aw-suche") ? e.target : (typeof e.composedPath === "function" ? e.composedPath()[0] : null);
      if (!feld || !feld.classList || !feld.classList.contains("pebs-aw-suche") || !this.offen) return;
      e.stopPropagation();
      const sel = this.quelle(feld);
      if (!sel) return;
      this.offen.text = feld.value;
      this.offen.fokus = true;
      this.offen.rollen = 0;
      feld.nextElementSibling.innerHTML = this.zeilen(sel, feld.value);
    }

    taste(e) {
      const feld = typeof e.composedPath === "function" ? e.composedPath()[0] : e.target;
      if (!feld || !feld.classList || !feld.classList.contains("pebs-aw-suche") || !this.offen) return;
      if (e.key === "Escape") { e.stopPropagation(); this.offen = null; this.pruefen(); return; }
      if (e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      const z = feld.nextElementSibling.querySelectorAll("button.pebs-aw-zeile:not([disabled])");
      const sel = this.quelle(feld);
      if (z.length === 1 && sel) this.waehlen(sel, z[0].dataset.wert);
    }
  }
  PebsAuswahl.CSS = `
    select.pebs-aw-quelle, input.pebs-aw-quelle { display:none !important; }
    button.pebs-aw-knopf.pebs-aw-feld { display:flex; width:100%; justify-content:space-between; min-height:36px; font-size:inherit; }
    button.pebs-aw-knopf.pebs-aw-schmal { font-size:inherit; min-height:36px; }
    button.pebs-aw-knopf > span.pebs-aw-leer { color:var(--secondary-text-color, #727272); }
    button.pebs-aw-zeile.pebs-aw-neu { color:var(--primary-color, #257de0); font-weight:600; }
    button.pebs-aw-knopf { display:inline-flex; align-items:center; gap:6px; max-width:100%; min-height:30px; box-sizing:border-box; margin:0; font:inherit; font-size:.86rem; line-height:1.2; font-weight:400; text-align:left; padding:5px 8px 5px 10px; border-radius:10px; border:1px solid var(--divider-color, rgba(127,127,127,.35)); background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); cursor:pointer; }
    button.pebs-aw-knopf > span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    button.pebs-aw-knopf ha-icon { --mdc-icon-size:18px; flex:none; color:var(--secondary-text-color, #727272); }
    button.pebs-aw-knopf[disabled] { opacity:.55; cursor:default; }
    button.pebs-aw-knopf:focus-visible, button.pebs-aw-zeile:focus-visible { outline:2px solid var(--primary-color, #257de0); outline-offset:1px; }
    button.pebs-aw-knopf.st-zu_pruefen > span { color: color-mix(in srgb, var(--warning-color, #ffa600) 70%, var(--primary-text-color, #212121)); font-weight:600; }
    button.pebs-aw-knopf.st-zu_klaeren > span { color: color-mix(in srgb, #e65100 75%, var(--primary-text-color, #212121)); font-weight:600; }
    button.pebs-aw-knopf.st-wartet > span, button.pebs-aw-knopf.st-spaeter > span { color: var(--primary-color, #257de0); font-weight:600; }
    button.pebs-aw-knopf.st-erledigt > span { color: var(--success-color, #43a047); }
    .pebs-aw-box { flex:1 1 100%; width:100%; box-sizing:border-box; border:1px solid var(--divider-color, rgba(127,127,127,.35)); border-radius:12px; padding:8px 10px; margin:6px 0; background:var(--secondary-background-color, rgba(127,127,127,.04)); color:var(--primary-text-color, #212121); font-size:.86rem; font-weight:400; font-style:normal; text-align:left; white-space:normal; cursor:default; }
    input.pebs-aw-suche { display:block; width:100%; box-sizing:border-box; font:inherit; font-size:.88rem; padding:7px 9px; margin:0 0 6px; border-radius:10px; border:1px solid var(--divider-color, rgba(127,127,127,.35)); background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
    .pebs-aw-liste { max-height:min(70vh, 560px); overflow-y:auto; overscroll-behavior:contain; }
    button.pebs-aw-zeile { display:block; width:100%; box-sizing:border-box; margin:0; text-align:left; font:inherit; color:inherit; background:none; border:0; border-top:1px solid var(--divider-color, rgba(127,127,127,.35)); border-radius:0; padding:9px 8px; cursor:pointer; overflow-wrap:anywhere; }
    button.pebs-aw-zeile:first-child, .pebs-aw-gruppe + button.pebs-aw-zeile { border-top:0; }
    button.pebs-aw-zeile.an { background:rgba(37,125,224,.12); }
    button.pebs-aw-zeile:hover { background:rgba(127,127,127,.12); }
    button.pebs-aw-zeile[disabled] { opacity:.5; cursor:default; }
    .pebs-aw-gruppe { font-size:.72rem; letter-spacing:.04em; text-transform:uppercase; color:var(--secondary-text-color, #727272); padding:8px 8px 3px; }
  `;

  // ------------------------------------------------------------------ Mit zwei Fingern zoomen (gleich in allen peBs-Karten)
  // Jede angezeigte Datei (Seiten eines PDFs, Bild, Foto) lässt sich mit zwei Fingern größer und kleiner ziehen – die Stelle
  // zwischen den Fingern bleibt dabei stehen. Am Rechner dasselbe mit Strg + Mausrad bzw. der Zwei-Finger-Geste am Touchpad.
  // Gezoomt wird nur die Datei in ihrem Rahmen (der Behälter mit eigenem Rollbalken), nie die ganze Seite.
  // Einbinden: PebsZoom.anbinden(shadowRoot, { wahl, stand, ende, min, max }) – mehrfaches Anbinden schadet nicht.
  //   wahl   CSS-Auswahl der Behälter (rollbar, enthalten <img> bzw. <canvas>), z. B. ".ent-dok-seiten"
  //   stand  (behaelter) → jetziger Zoom der Karte (1 = so breit wie der Platz); fehlt er, merkt sich der Baustein den Zoom
  //   ende   (behaelter, zoom) → nach der Geste: die Karte übernimmt den Zoom (Knöpfe, Prozent, PDF scharf neu zeichnen)
  // Während der Geste setzt der Baustein nur die Breite der Bilder/Seiten (Höhe folgt) und hält die Stelle fest; der Behälter
  // trägt solange die Klasse „pebs-zoomt“, mit Zoom über 1 die Klasse „pebs-gezoomt“ (z. B. für align-items: flex-start).
  // Im CSS der Karte für die Behälter: touch-action: pan-x pan-y (sonst zoomt mancher Browser die ganze Seite).
  // Einzelnes Foto ohne Zoom-Knöpfe: <div class="pebs-zb"><img …></div>, dazu { wahl: ".pebs-zb", min: 1 } ohne stand/ende und
  // im CSS .pebs-zb { overflow: auto; max-height: …; touch-action: pan-x pan-y; } – bei 100 % sieht es aus wie vorher.
  // PDF nach der Geste: PebsZoom.scharf(…) zeichnet die Seiten in der neuen Größe nach und tauscht sie erst aus, wenn sie
  // fertig sind (kein weißes Aufblitzen, der Ausschnitt bleibt). PebsZoom.skala(…) begrenzt die Bildpunkte je Seite.
  const PebsZoom = {
    MIN: 0.5,
    MAX: 5, // gleiche Grenzen wie in der Vorschau des peBs Assistenten (dort eigenes Verfahren: _fingerZoom)
    PIXEL: 16000000, // höchstens so viele Bildpunkte je gezeichneter Seite – mehr zeigt das Gerät als leere Fläche
    PIXEL_ALLE: 80000000, // und für alle gezeichneten Seiten zusammen (Arbeitsspeicher am Handy)
    /* Maßstab für pdf.js: Seite v1 (Maßstab 1) in css Pixel Breite, scharf für die Pixeldichte, aber nie zu groß */
    skala(v1, css, seiten = 1) {
      const dichte = Math.min(window.devicePixelRatio || 1, 3);
      const grenze = Math.min(PebsZoom.PIXEL, PebsZoom.PIXEL_ALLE / Math.max(1, seiten));
      return Math.min((css / v1.width) * dichte, Math.sqrt(grenze / Math.max(1, v1.width * v1.height)));
    },
    /* Gezeichnete Seiten (canvas 1 = Seite 1 …) in ihrer jetzigen Breite scharf neu zeichnen. gilt() = false bricht ab. */
    async scharf(pdf, behaelter, gilt, aufgaben = []) {
      const alte = [...behaelter.querySelectorAll("canvas")];
      for (let i = 0; i < alte.length; i++) {
        if (!gilt()) return;
        try {
          const seite = await pdf.getPage(i + 1);
          const alt = alte[i];
          const viewport = seite.getViewport({ scale: PebsZoom.skala(seite.getViewport({ scale: 1 }), alt.offsetWidth, alte.length) });
          const neu = document.createElement("canvas");
          neu.width = Math.floor(viewport.width);
          neu.height = Math.floor(viewport.height);
          neu.className = alt.className;
          neu.style.cssText = alt.style.cssText;
          const aufgabe = seite.render({ canvas: neu, viewport });
          aufgaben.push(aufgabe);
          await aufgabe.promise;
          if (!gilt()) return;
          neu.style.cssText = alt.style.cssText;
          alt.replaceWith(neu);
        } catch (_err) { return; } // abgebrochen: die bisherigen Seiten bleiben stehen
      }
    },
    anbinden(wurzel, wahlen = {}) {
      if (!wurzel || !wahlen.wahl) return;
      const liste = wurzel.__pebsZoom || (wurzel.__pebsZoom = []);
      if (liste.some((w) => w.wahl === wahlen.wahl)) return;
      liste.push(wahlen);
      if (liste.length > 1) return; // die Hörer gibt es schon
      let g = null; // laufende Geste
      const finde = (ziel) => {
        for (const w of liste) {
          const el = ziel?.closest?.(w.wahl);
          if (el) return { el, w };
        }
        return null;
      };
      const teile = (el) => [...el.querySelectorAll("img, canvas")].filter((t) => t.offsetWidth > 0);
      const beginnen = (el, w, x, y) => {
        const jetzt = Number(w.stand ? w.stand(el) : el.__pebsZ) || 1;
        const alle = teile(el);
        // die Stelle unter den Fingern: das Bild bzw. die Seite dort und der Punkt darin als Anteil
        const weg = (t) => { const q = t.getBoundingClientRect(); return Math.max(q.top - y, y - q.bottom, 0); };
        const bei = alle.length ? alle.reduce((m, t) => (weg(t) < weg(m) ? t : m)) : null;
        const q = bei?.getBoundingClientRect();
        return {
          el, w, z0: jetzt, z: jetzt, bei,
          rx: q ? (x - q.left) / q.width : 0, ry: q ? (y - q.top) / q.height : 0,
          teile: alle.map((t) => ({ t, basis: t.offsetWidth / jetzt })),
        };
      };
      const setzen = (z, x, y) => {
        z = Math.min(g.w.max || PebsZoom.MAX, Math.max(g.w.min || PebsZoom.MIN, z));
        g.z = z; g.x = x; g.y = y;
        const normal = !g.w.ende && z <= 1.01; // einzelnes Foto: bei 100 % wieder genau wie vorher
        for (const { t, basis } of g.teile) {
          t.style.maxWidth = t.style.maxHeight = normal ? "" : "none";
          t.style.width = normal ? "" : `${Math.round(basis * z)}px`;
          t.style.height = normal ? "" : "auto";
        }
        g.el.classList.add("pebs-zoomt");
        g.el.classList.toggle("pebs-gezoomt", z > 1.01);
        const q = g.bei?.getBoundingClientRect();
        if (!q) return;
        g.el.scrollLeft += q.left + g.rx * q.width - x;
        g.el.scrollTop += q.top + g.ry * q.height - y;
      };
      const beenden = () => {
        if (!g) return;
        if (g.x !== undefined && g.z !== 1 && Math.abs(g.z - 1) < 0.06) setzen(1, g.x, g.y); // knapp daneben: wieder volle Breite
        const fertig = g;
        g = null;
        fertig.el.classList.remove("pebs-zoomt");
        const z = Math.round(fertig.z * 100) / 100;
        fertig.el.__pebsZ = z;
        if (Math.abs(z - fertig.z0) < 0.005) return;
        try { fertig.w.ende?.(fertig.el, z); } catch (_err) { /* die Ansicht bleibt, wie sie ist */ }
      };
      const mitte = (a, b) => [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2];
      const abstand = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;

      wurzel.addEventListener("touchstart", (ev) => {
        if (ev.touches.length !== 2) { if (ev.touches.length > 2) beenden(); return; }
        const f = finde(ev.target);
        if (!f) return;
        const [a, b] = ev.touches;
        const [x, y] = mitte(a, b);
        g = beginnen(f.el, f.w, x, y);
        g.d0 = abstand(a, b);
        if (ev.cancelable) ev.preventDefault();
      }, { passive: false });
      wurzel.addEventListener("touchmove", (ev) => {
        if (!g || ev.touches.length !== 2) return;
        if (ev.cancelable) ev.preventDefault();
        const [a, b] = ev.touches;
        const [x, y] = mitte(a, b);
        setzen(g.z0 * (abstand(a, b) / g.d0), x, y);
      }, { passive: false });
      const los = (ev) => { if (g && ev.touches.length < 2) beenden(); };
      wurzel.addEventListener("touchend", los);
      wurzel.addEventListener("touchcancel", los);

      // Rechner: Strg + Mausrad, Zwei-Finger-Geste am Touchpad (kommt als Mausrad mit Strg an)
      let radZeit = 0;
      wurzel.addEventListener("wheel", (ev) => {
        if (!ev.ctrlKey) return;
        const f = finde(ev.target);
        if (!f) return;
        ev.preventDefault();
        if (!g || g.el !== f.el || g.rad !== true) {
          beenden();
          g = beginnen(f.el, f.w, ev.clientX, ev.clientY);
          g.rad = true;
        }
        const schritt = Math.max(-60, Math.min(60, ev.deltaY));
        setzen(g.z * Math.exp(-schritt / 300), ev.clientX, ev.clientY);
        clearTimeout(radZeit);
        radZeit = setTimeout(() => { if (g?.rad) beenden(); }, 260);
      }, { passive: false });
    },
  };

  // ------------------------------------------------------------------ Dokument laden, ohne hängen zu bleiben (gemeinsamer Baustein)
  // Gleich in allen peBs-Karten, die Dokumente selbst anzeigen (Wunsch des Nutzers vom 2.1.2027: Ein Dokument blieb öfter bei
  // „Wird geladen …“ stehen, und nur das Neuladen der ganzen Seite half – danach war alles zu, was offen war).
  // Ursache: Der Abruf hatte keine Zeitgrenze, hing er, hing er für immer – auch nach Zu- und Aufklappen, und er hielt eine der
  // wenigen gleichzeitigen Verbindungen des Browsers besetzt. Deshalb:
  //   - „Neu laden“ steht beim Laden daneben und lädt nur dieses Dokument neu; nichts klappt zu, nichts rollt weg.
  //   - Kommt STUFEN[n] Sekunden lang nichts an, bricht der Baustein den Abruf wirklich ab und versucht es von selbst noch einmal.
  //     Solange Daten ankommen, läuft er weiter (große Dateien, langsames Netz). War das Gerät im Schlaf, beginnt er neu.
  //   - Nach dem letzten Versuch steht da, woran es hing (Anmelden, Abholen, Öffnen) – mit „Neu laden“.
  // Einbinden: PebsLaden.los(c, arbeit, fehler, knopf) und beim Entfernen der Vorschau PebsLaden.stopp(c).
  //   c       Objekt der Vorschau mit c.el (das Element bleibt beim Neuzeichnen bestehen); der Baustein merkt sich c.laden
  //   arbeit  async (v) → PebsLaden.holen(v, hass, pfad) → {typ, daten}, PebsLaden.pdf(v, basis, stand, daten) → PDF;
  //           vor dem Zeichnen v.fertig() aufrufen – das Zeichnen selbst hat keine Zeitgrenze
  //   fehler  (err) → Anzeige der Karte; err.haengt ist true, wenn auch der letzte Versuch hing
  //   knopf   HTML des Knopfs „Neu laden“ im Stil der Karte
  const PebsLaden = {
    STUFEN: [20, 40, 90], // Sekunden ohne Lebenszeichen je Versuch
    SCHLAF: 10, // so viele Sekunden zwischen zwei Takten: das Gerät war im Schlaf
    PAUSE: 1500, // Millisekunden bis zum nächsten Versuch, wenn die Verbindung abgerissen ist
    _bib: null,
    _bibNr: 0,
    STIL: `<style>.pebs-laden { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 8px 4px; font-size: 13.5px; color: var(--secondary-text-color); }
      .pebs-laden > ha-icon { --mdc-icon-size: 20px; flex: none; animation: pebs-laden-dreht 1.1s linear infinite; } .pebs-laden-text { min-width: 9em; }
      @keyframes pebs-laden-dreht { to { transform: rotate(360deg); } }</style>`,

    async los(c, arbeit, fehler, knopf = "") {
      PebsLaden.stopp(c);
      const lauf = { v: null };
      c.laden = lauf;
      const hoehe = c.el.offsetHeight; // beim Neuladen die Höhe halten, damit darunter nichts springt
      if (hoehe > 80) c.el.style.minHeight = `${hoehe}px`;
      // einmal aufgebaut, danach ändert sich nur der Text – sonst ginge ein Tipp auf den Knopf ins Leere
      c.el.innerHTML = `${PebsLaden.STIL}<div class="pebs-laden"><ha-icon icon="mdi:loading"></ha-icon><span class="pebs-laden-text">Wird geladen …</span>${knopf}</div>`;
      let hing = "";
      for (let nr = 0; ; nr += 1) {
        const v = PebsLaden._versuch(c, nr, hing);
        lauf.v = v;
        try {
          await Promise.race([arbeit(v), v.haengt]);
          v.ende(false);
          if (c.laden === lauf) { c.laden = null; c.el.style.minHeight = ""; }
          return;
        } catch (err) {
          v.ende(true);
          if (c.laden !== lauf) return; // neu gestartet oder geschlossen
          // Verbindung abgerissen: „Failed to fetch“ bzw. Websocket von Home Assistant getrennt (Fehlercode 3)
          const netz = (err instanceof TypeError && v.was === "Abholen") || (err?.error?.code ?? err?.code) === 3;
          if (err?.geweckt) { nr = -1; hing = ""; continue; }
          if ((err?.haengt || netz) && nr < PebsLaden.STUFEN.length - 1) {
            hing = netz ? "Verbindung abgerissen" : `Hing beim ${v.was}`;
            if (netz) await new Promise((ok) => { setTimeout(ok, PebsLaden.PAUSE); });
            if (c.laden !== lauf) return;
            continue;
          }
          c.laden = null;
          c.el.style.minHeight = "";
          fehler(netz ? new Error(`Die Verbindung ist beim ${v.was} abgerissen.`) : err);
          return;
        }
      }
    },

    /* Laufenden Versuch wirklich abbrechen (Vorschau geschlossen oder neu gestartet). */
    stopp(c) {
      const lauf = c?.laden;
      if (!lauf) return;
      c.laden = null;
      lauf.v?.ende(true);
    },

    _versuch(c, nr, hing) {
      const abbruch = new AbortController();
      const beginn = Date.now();
      let takt = 0;
      let letzter = beginn;
      const v = {
        nr, signal: abbruch.signal, was: "Anmelden", zeit: beginn, hat: 0, von: 0, tot: false, weg: [],
        lebt() { if (v.tot) throw new Error("abgebrochen"); v.zeit = Date.now(); },
        schritt(was) { v.lebt(); v.was = was; },
        fertig() { v.lebt(); clearInterval(takt); },
        ende(abbrechen) {
          clearInterval(takt);
          if (v.tot) return;
          v.tot = true;
          if (!abbrechen) return;
          try { abbruch.abort(); } catch (_err) { /* schon fertig */ }
          for (const f of v.weg) { try { f(); } catch (_err) { /* egal */ } }
        },
      };
      v.haengt = new Promise((_ok, nein) => {
        takt = setInterval(() => {
          const jetzt = Date.now();
          const pause = (jetzt - letzter) / 1000;
          letzter = jetzt;
          if (document.hidden) { v.zeit = jetzt; return; } // im Hintergrund läuft die Zeit nicht
          if (pause > PebsLaden.SCHLAF) { nein(Object.assign(new Error("geweckt"), { geweckt: true })); return; }
          if ((jetzt - v.zeit) / 1000 >= PebsLaden.STUFEN[nr]) {
            nein(Object.assign(new Error(`Es kam auch beim ${nr + 1}. Versuch nichts mehr an (hing beim ${v.was}).`), { haengt: true }));
            return;
          }
          const el = c.el.querySelector(".pebs-laden-text");
          if (!el) return;
          const s = Math.round((jetzt - beginn) / 1000);
          const mb = (b) => (b / 1048576).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
          const stand = v.hat > 524288 ? ` ${mb(v.hat)}${v.von > v.hat ? ` von ${mb(v.von)}` : ""} MB` : s >= 3 ? ` ${s} s` : "";
          el.textContent = nr ? `${hing} – ${nr + 1}. Versuch …${stand}` : `Wird geladen …${stand}`;
        }, 1000);
      });
      v.haengt.catch(() => { /* wertet los() aus */ });
      return v;
    },

    /* Datei über einen signierten Link holen (gilt eine Stunde – nie kürzer, sonst sperrt Home Assistant die Adresse). */
    async holen(v, hass, pfad) {
      v.schritt("Anmelden");
      const s = await hass.callWS({ type: "auth/sign_path", path: pfad, expires: 3600 });
      v.schritt("Abholen");
      const antwort = await fetch(s.path, { signal: v.signal });
      v.lebt();
      if (!antwort.ok) {
        const text = (await antwort.text().catch(() => "")).trim().slice(0, 200);
        throw new Error(text && !text.startsWith("<") ? text : `Fehler ${antwort.status}`);
      }
      const typ = (antwort.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
      if (!antwort.body?.getReader) {
        const daten = new Uint8Array(await antwort.arrayBuffer());
        v.schritt("Öffnen");
        return { typ, daten };
      }
      v.von = antwort.headers.get("Content-Encoding") ? 0 : Number(antwort.headers.get("Content-Length")) || 0;
      const leser = antwort.body.getReader();
      const teile = [];
      for (;;) {
        const { done, value } = await leser.read();
        v.lebt();
        if (done) break;
        teile.push(value);
        v.hat += value.length;
      }
      const daten = new Uint8Array(v.hat);
      let stelle = 0;
      for (const t of teile) { daten.set(t, stelle); stelle += t.length; }
      v.schritt("Öffnen");
      return { typ, daten };
    },

    /* PDF mit pdf.js öffnen. Hing schon das Laden von pdf.js, holt der nächste Versuch es unter neuer Adresse – der Browser
       gäbe für dieselbe sonst denselben hängenden Abruf zurück. */
    async pdf(v, basis, stand, daten) {
      if (!PebsLaden._bib) {
        const neu = PebsLaden._bibNr ? `&n=${PebsLaden._bibNr}` : "";
        const b = { da: false };
        b.lib = import(`${basis}pdf.min.js?v=${stand}${neu}`).then((m) => {
          m.GlobalWorkerOptions.workerSrc = `${basis}pdf.worker.min.js?v=${stand}${neu}`;
          b.da = true;
          return m;
        });
        b.weg = () => { if (PebsLaden._bib === b && !b.da) { PebsLaden._bib = null; PebsLaden._bibNr += 1; } };
        b.lib.catch(b.weg);
        PebsLaden._bib = b;
      }
      const b = PebsLaden._bib;
      v.weg.push(b.weg);
      const lib = await b.lib;
      v.schritt("Öffnen");
      const aufgabe = lib.getDocument({ data: daten, wasmUrl: `${basis}wasm/`, useSystemFonts: true, enableXfa: false });
      v.weg.push(() => { Promise.resolve(aufgabe.destroy()).catch(() => { /* egal */ }); });
      const pdf = await aufgabe.promise;
      v.lebt();
      v.weg = []; // ab jetzt gehört das PDF der Karte
      return pdf;
    },
  };
  // ------------------------------------------------------------------ Ende „Dokument laden, ohne hängen zu bleiben“

  // ------------------------------------------------------------------ ✕ zum Leeren (gleich in allen peBs-Karten)
  // Jedes Eingabe- und Suchfeld (Text, Zahl, Suche, E-Mail, Telefon, Passwort, mehrzeilig) zeigt rechts ein ✕, sobald etwas
  // drinsteht: in Suchfeldern immer, in den anderen Feldern, solange man darin schreibt (am Rechner auch beim Darüberfahren).
  // Ein Tipp aufs ✕ leert das Feld und meldet das der Karte wie getippt: „input“ sofort, „change“ beim Verlassen des Felds –
  // oder sofort, wenn das Feld nicht ausgewählt war. Ein Suchfeld, das nicht ausgewählt war, wird dabei nicht ausgewählt
  // (am Handy geht keine Tastatur auf). Strg+Z direkt danach holt den Text zurück. Am Aufbau der Karte ändert sich nichts:
  // Das ✕ ist ein Hintergrundbild im Feld, ein Tipp in seinen Bereich wird abgefangen. Ohne ✕ bleiben Datum und Uhrzeit,
  // schreibgeschützte Felder und Felder mit data-pebs-x="aus" (z. B. mit eigenem Knopf zum Leeren).
  // Einbinden: PebsLeeren.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  class PebsLeeren {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let l = PebsLeeren.gebunden.get(wurzel);
      if (!l) {
        l = new PebsLeeren(wurzel);
        PebsLeeren.gebunden.set(wurzel, l);
      }
      return l;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.treffer = null;
      this.ueber = null;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsLeeren.stil());
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
      } catch (e) {
        return; // ältere Browser oder Tests ohne echtes DOM: ohne ✕
      }
      if (typeof wurzel.addEventListener !== "function") return;
      this.markieren(wurzel);
      if (typeof MutationObserver !== "undefined") {
        new MutationObserver((liste) => {
          for (const m of liste) for (const n of m.addedNodes) if (n.nodeType === 1) this.markieren(n);
        }).observe(wurzel, { childList: true, subtree: true });
      }
      const an = (art, f) => wurzel.addEventListener(art, f, true);
      an("pointerdown", (e) => this.runter(e));
      an("mousedown", (e) => {
        // Ohne frisches pointerdown hier prüfen: Am Handy schluckt der Griff zum Vergrößern niedriger Textfelder (unten rechts,
        // für Finger größer) die Berührung, nur mousedown und click kommen an (seit 28.12.2026).
        const t = this.treffer;
        if (!t || t.el !== e.target || Date.now() - t.zeit > 2500) this.runter(e);
        if (this.treffer && this.treffer.el === e.target) e.preventDefault(); // Fokus und Einfügemarke bleiben, wo sie sind
      });
      an("click", (e) => this.klick(e));
      an("pointerover", (e) => {
        if (e.pointerType === "mouse") this.breite(e.target);
      });
      an("pointermove", (e) => this.zeiger(e));
      an("pointerout", (e) => {
        if (e.target === this.ueber) this.zeiger(null);
      });
      an("focusin", (e) => this.breite(e.target));
      an("focusout", (e) => this.verlassen(e.target));
      an("input", (e) => {
        if (e.isTrusted && e.target) delete e.target._pebsLeerAlt; // danach selbst getippt: Strg+Z wie gewohnt
        if (e.target && e.target.localName === "textarea") this.breite(e.target); // Rollbalken kann dazukommen
      });
      an("change", (e) => {
        if (e.target) delete e.target._pebsLeerOffen;
      });
      an("keydown", (e) => this.taste(e));
    }

    static feld(el) {
      if (!el || el.nodeType !== 1) return false;
      if (el.localName === "textarea") return true;
      return el.localName === "input" && PebsLeeren.TYPEN.includes(el.type);
    }

    static suche(el) {
      if (el.type === "search" || el.getAttribute("role") === "searchbox") return true;
      const d = el.dataset ? Object.values(el.dataset) : [];
      const text = [el.name, el.getAttribute("class"), el.getAttribute("aria-label"), el.getAttribute("placeholder"), ...d].join(" ");
      return /such|search|filter/i.test(text);
    }

    // Felder kennzeichnen; ohne Platzhalter bekommen sie einen leeren, damit :placeholder-shown „leer“ anzeigt
    markieren(knoten) {
      const liste = PebsLeeren.feld(knoten) ? [knoten] : knoten.querySelectorAll ? knoten.querySelectorAll("input, textarea") : [];
      for (const el of liste) {
        if (!PebsLeeren.feld(el) || el.hasAttribute("data-pebs-x")) continue;
        const suche = PebsLeeren.suche(el);
        el.setAttribute("data-pebs-x", suche ? "suche" : "");
        if (!(el.getAttribute("placeholder") || "").trim()) el.setAttribute("placeholder", " ");
        if (suche && el.isConnected) this.breite(el);
      }
    }

    aktiv(el) {
      const a = el && el.getAttribute("data-pebs-x");
      return a !== null && a !== undefined && a !== "aus";
    }

    // Schmale Felder bekommen ein kleineres ✕; in mehrzeiligen Feldern rückt es links neben den Rollbalken
    breite(el) {
      if (!PebsLeeren.feld(el) || !this.aktiv(el)) return;
      if (el.localName === "textarea") {
        const st = getComputedStyle(el);
        const rb = el.offsetWidth - el.clientWidth - (parseFloat(st.borderLeftWidth) || 0) - (parseFloat(st.borderRightWidth) || 0);
        const neu = rb > 0 ? `${rb}px` : "";
        if (el.style.getPropertyValue("--pebs-x-rb") !== neu) {
          if (neu) el.style.setProperty("--pebs-x-rb", neu);
          else el.style.removeProperty("--pebs-x-rb");
        }
        return;
      }
      const w = el.offsetWidth;
      if (w) el.toggleAttribute("data-pebs-x-eng", w < 110);
    }

    leer(el) {
      try {
        return el.matches(":placeholder-shown");
      } catch (e) {
        return !el.value;
      }
    }

    // Ist das ✕ gerade zu sehen?
    sichtbar(el, e) {
      if (!this.aktiv(el) || el.readOnly || el.disabled || this.leer(el)) return false;
      if (el.getAttribute("data-pebs-x") === "suche" || this.wurzel.activeElement === el) return true;
      if (!e || e.pointerType !== "mouse") return false;
      try {
        return matchMedia("(any-hover: hover)").matches;
      } catch (x) {
        return true;
      }
    }

    // Liegt der Zeiger auf dem ✕? Rechts im Feld, bei mehrzeiligen Feldern oben rechts
    imX(el, e) {
      const r = el.getBoundingClientRect();
      if (!r.width) return false;
      const st = getComputedStyle(el);
      const rechts = el.localName === "textarea" // mehrzeilig: links vom Rollbalken
        ? r.left + (parseFloat(st.borderLeftWidth) || 0) + el.clientWidth
        : r.right - (parseFloat(st.borderRightWidth) || 0);
      const breite = el.hasAttribute("data-pebs-x-eng") ? 26 : 34;
      if (e.clientX < rechts - breite || e.clientX > rechts + 1) return false;
      if (el.localName === "textarea") return e.clientY <= r.top + (parseFloat(st.borderTopWidth) || 0) + 34;
      return true;
    }

    runter(e) {
      this.treffer = null;
      const el = e.target;
      if (e.button || !PebsLeeren.feld(el) || !this.sichtbar(el, e) || !this.imX(el, e)) return;
      this.treffer = { el, fokus: this.wurzel.activeElement === el, zeit: Date.now() };
    }

    klick(e) {
      const t = this.treffer;
      this.treffer = null;
      if (!t || t.el !== e.target || e.button || Date.now() - t.zeit > 2500 || !this.imX(t.el, e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.leeren(t.el, t.fokus);
    }

    leeren(el, fokus) {
      el._pebsLeerAlt = el.value;
      el.value = "";
      this.melden(el, fokus);
      if (fokus && !el.isConnected) this.wiederfinden(el); // die Karte hat das Feld neu gezeichnet: dort weiterschreiben
    }

    // input sofort; change beim Verlassen des Felds wie beim Tippen – oder sofort, wenn es nicht ausgewählt ist
    melden(el, fokus) {
      let ereignis;
      try {
        ereignis = new InputEvent("input", { bubbles: true, composed: true, inputType: "deleteContentBackward" });
      } catch (x) {
        ereignis = new Event("input", { bubbles: true, composed: true });
      }
      el.dispatchEvent(ereignis);
      if (fokus && el.isConnected && this.wurzel.activeElement === el) el._pebsLeerOffen = true;
      else el.dispatchEvent(new Event("change", { bubbles: true }));
    }

    verlassen(el) {
      if (!el || !el._pebsLeerOffen) return;
      delete el._pebsLeerOffen;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }

    wiederfinden(alt) {
      const merkmal = (el) => [el.localName, el.type, el.name, el.getAttribute("class"),
        ...[...el.attributes].filter((a) => a.name.startsWith("data-") && !a.name.startsWith("data-pebs-x")).map((a) => `${a.name}=${a.value}`)].join("|");
      const m = merkmal(alt);
      const gleich = [...this.wurzel.querySelectorAll("input, textarea")].filter((el) => merkmal(el) === m);
      if (gleich.length === 1) {
        try {
          gleich[0].focus({ preventScroll: true });
        } catch (x) {
          /* nichts */
        }
      }
    }

    // Strg+Z gleich nach dem Leeren holt den Text zurück
    taste(e) {
      const el = e.target;
      if (!el || el._pebsLeerAlt === undefined || el.value !== "") return;
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== "z") return;
      e.preventDefault();
      const alt = el._pebsLeerAlt;
      delete el._pebsLeerAlt;
      el.value = alt;
      const offen = el._pebsLeerOffen;
      delete el._pebsLeerOffen;
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      if (!offen) el.dispatchEvent(new Event("change", { bubbles: true })); // war das Leeren schon gemeldet, auch das Zurückholen
    }

    // Maus über dem ✕: Hand als Zeiger, ✕ dunkler
    zeiger(e) {
      const el = e && e.pointerType === "mouse" && PebsLeeren.feld(e.target) && this.sichtbar(e.target, e) && this.imX(e.target, e)
        ? e.target : null;
      if (el === this.ueber) return;
      if (this.ueber) this.ueber.removeAttribute("data-pebs-x-ueber");
      this.ueber = el;
      if (el) el.setAttribute("data-pebs-x-ueber", "");
    }

    static stil() {
      const bild = (deckung) => `url("data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><circle cx='12' cy='12' r='10' fill='#7a7a7a' fill-opacity='${deckung}'/>`
        + "<path d='M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6' stroke='#fff' stroke-width='2.2' stroke-linecap='round'/></svg>")}")`;
      const v = '[data-pebs-x]:not([data-pebs-x="aus"]):not(:placeholder-shown):read-write';
      const zu = (z) => [`${v}:is(:focus, [data-pebs-x="suche"])${z}`];
      const ueber = (z) => [`${v}:hover${z}`];
      const regel = (sel, inhalt) => `${sel.join(", ")} { ${inhalt} }`;
      const an = `padding-right:30px !important; background-image:${bild(0.6)} !important; background-repeat:no-repeat !important;
        background-size:18px 18px !important; background-position:right 7px center !important; background-origin:padding-box !important;`;
      const eng = "padding-right:24px !important; background-size:15px 15px !important; background-position:right 5px center !important;";
      const oben = "background-position:right calc(7px + var(--pebs-x-rb, 0px)) top 7px !important;";
      const ohneDreher = "-webkit-appearance:none; appearance:none; margin:0;";
      return `
        ${regel(zu(""), an)}
        ${regel(zu("[data-pebs-x-eng]"), eng)}
        ${regel(zu("").map((s) => `textarea${s}`), oben)}
        ${regel(zu("[data-pebs-x-eng]").map((s) => `input[type="number"]${s}::-webkit-inner-spin-button`), ohneDreher)}
        @media (any-hover: hover) {
          ${regel(ueber(""), an)}
          ${regel(ueber("[data-pebs-x-eng]"), eng)}
          ${regel(ueber("").map((s) => `textarea${s}`), oben)}
          ${regel(ueber("[data-pebs-x-eng]").map((s) => `input[type="number"]${s}::-webkit-inner-spin-button`), ohneDreher)}
          ${v}[data-pebs-x-ueber] { cursor:pointer !important; background-image:${bild(0.9)} !important; }
        }
        textarea[data-pebs-x]:not([data-pebs-x="aus"]):read-write { padding-right:30px !important; }
        input[type="search"][data-pebs-x]:not([data-pebs-x="aus"])::-webkit-search-cancel-button { -webkit-appearance:none; appearance:none; display:none; }
      `;
    }
  }
  PebsLeeren.TYPEN = ["text", "search", "number", "email", "url", "tel", "password"];
  PebsLeeren.gebunden = new WeakMap();
  // ------------------------------------------------------------------ Ende „✕ zum Leeren“

  // ------------------------------------------------------------------ Markieren und kopieren (gleich in allen peBs-Karten)
  // Home Assistant sperrt im Dashboard das Markieren (hui-root: user-select:none). Der Baustein macht Texte und Zahlen der
  // Karte wieder markierbar (am Handy lange drücken, am Rechner ziehen oder doppelklicken); Knöpfe, Reiter und Schalter
  // bleiben ausgenommen. Solange etwas markiert oder ein Zettel offen ist, hält halten() das Neuzeichnen an und holt es
  // danach nach. Der Klick am Ende einer Markierung löst nichts aus. In Diagrammen öffnet ein Tipp auf einen Teil mit
  // data-tip (HTML) oder SVG-<title> einen Zettel mit den Werten: Er bleibt stehen, bis woanders getippt wird, lässt sich
  // markieren und kopiert mit „Kopieren“ alles. zeigen(html|{text}, ereignis, element[, behaelter]) öffnet ihn auch für eigene Tooltips.
  // Optionen: nurIn = nur diese Teile markierbar, tips = eigene Tooltips der Karte (bei offenem Zettel ausgeblendet),
  // aktionen = weitere Teile, die selbst etwas tun (dort kein Zettel), titel = auch der Hinweistext (title) von HTML-Teilen.
  class PebsMarkieren {
    constructor(wurzel, optionen = {}) {
      this.wurzel = wurzel;
      this.opt = optionen;
      this.wartet = new Map(); // aufgeschobenes Neuzeichnen, je Aufruf nur das letzte
      this.zettelEl = null;
      this.tippsBlatt = null;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsMarkieren.stil(optionen));
        const neu = [blatt];
        if (optionen.tips) {
          this.tippsBlatt = new CSSStyleSheet();
          this.tippsBlatt.replaceSync(`${optionen.tips} { visibility:hidden !important; }`);
          this.tippsBlatt.disabled = true;
          neu.push(this.tippsBlatt);
        }
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), ...neu];
      } catch (e) {
        /* ältere Browser: ohne eigenen Stil */
      }
      if (!wurzel || typeof wurzel.addEventListener !== "function") return; // ohne echtes DOM (Tests)
      wurzel.addEventListener("pointerdown", (e) => this._runter(e), true);
      wurzel.addEventListener("click", (e) => this._klickVorher(e), true);
      wurzel.addEventListener("click", (e) => this._klickNachher(e));
      PebsMarkieren.global();
    }

    static stil(o) {
      return `${o.nurIn || ":host"} { -webkit-user-select:text; user-select:text; -webkit-touch-callout:default; }
      ${PebsMarkieren.NICHT_MARKIERBAR} { -webkit-user-select:none; user-select:none; }
      input, textarea, [contenteditable]:not([contenteditable="false"]) { -webkit-user-select:text; user-select:text; }
      .pebs-mk-zettel { position:absolute; z-index:30; box-sizing:border-box; min-width:130px; max-width:min(300px, calc(100% - 8px));
        padding:8px 10px 6px; border-radius:10px; border:1px solid var(--divider-color, #ddd); text-align:left; white-space:normal;
        background:var(--card-background-color, var(--ha-card-background, #fff)); color:var(--primary-text-color, #212121);
        box-shadow:0 4px 14px rgba(0,0,0,.22); font-size:.82rem; line-height:1.4; font-weight:normal; letter-spacing:normal;
        -webkit-user-select:text; user-select:text; pointer-events:auto; cursor:auto; }
      .pebs-mk-inhalt { overflow-wrap:anywhere; }
      .pebs-mk-inhalt.pebs-mk-text { white-space:pre-line; }
      .pebs-mk-leiste { display:flex; justify-content:flex-end; gap:6px; margin-top:6px; }
      .pebs-mk-zettel button { all:unset; display:inline-flex; align-items:center; box-sizing:border-box; padding:3px 10px; min-height:26px;
        border-radius:13px; border:1px solid var(--divider-color, #ddd); font:inherit; font-size:.78rem; line-height:1.2;
        color:var(--primary-color, #03a9f4); background:transparent; cursor:pointer; -webkit-user-select:none; user-select:none; }
      .pebs-mk-zettel button:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
      .pebs-mk-zettel button.pebs-mk-zu { color:var(--secondary-text-color, #727272); }`;
    }

    // Markierter Text in dieser Karte?
    markiert() {
      let s = null;
      try {
        s = this.wurzel.getSelection ? this.wurzel.getSelection() : document.getSelection();
      } catch (e) {
        s = null;
      }
      if (!s || s.isCollapsed || !s.rangeCount || !String(s).trim()) return false;
      const drin = (n) => !!n && (n === this.wurzel.host || this.wurzel.contains(n));
      if (drin(s.anchorNode) || drin(s.focusNode)) return true;
      try {
        const r = s.getComposedRanges ? s.getComposedRanges({ shadowRoots: [this.wurzel] })[0] : null;
        return !!r && (drin(r.startContainer) || drin(r.endContainer));
      } catch (e) {
        return false;
      }
    }

    belegt() {
      if (this.zettelEl && !this.zettelEl.isConnected) this.zettelZu(false);
      return !!this.zettelEl || this.markiert();
    }

    // Am Anfang des Neuzeichnens: if (this._mk.halten(() => this._render())) return; – später kommt jeder Aufruf einmal dran
    halten(weiter) {
      if (!this.belegt()) return false;
      const k = String(weiter);
      this.wartet.delete(k);
      this.wartet.set(k, weiter);
      PebsMarkieren.wartende.add(this);
      return true;
    }

    nachholen() {
      if (PebsMarkieren.unten || this.belegt()) return;
      PebsMarkieren.wartende.delete(this);
      const alle = [...this.wartet.values()];
      this.wartet.clear();
      alle.forEach((f) => {
        try {
          f();
        } catch (e) {
          console.error(e);
        }
      });
    }

    // Knopf antippen beendet die Markierung, damit er wirkt; in Text tippen erledigt der Browser selbst
    _runter(e) {
      if (e.button || !this.markiert()) return;
      let weg = !!this.opt.nurIn;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.matches(PebsMarkieren.STEUERUNG)) {
          weg = true;
          break;
        }
        const st = getComputedStyle(el);
        const us = st.userSelect || st.webkitUserSelect;
        if (us && us !== "auto") {
          weg = us === "none";
          break;
        }
      }
      if (weg) {
        try {
          document.getSelection().removeAllRanges();
        } catch (e2) {
          /* nichts */
        }
      }
    }

    // Ende einer Markierung (ziehen, doppelt oder dreifach klicken): nicht auf- und zuklappen oder auswählen
    _klickVorher(e) {
      if (e.button || !this.markiert()) return;
      let zusammenfassung = false;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.matches(PebsMarkieren.STEUERUNG)) return;
        if (el.localName === "summary") zusammenfassung = true;
      }
      e.stopImmediatePropagation();
      e.stopPropagation();
      if (zusammenfassung) e.preventDefault();
    }

    _klickNachher(e) {
      if (e.button || this.markiert()) return;
      let quelle = null;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.classList.contains("pebs-mk-zettel") || el.matches(PebsMarkieren.AKTION)) return;
        if (this.opt.aktionen && el.matches(this.opt.aktionen)) return;
        if (!quelle) quelle = PebsMarkieren.quelle(el, this.opt.titel);
      }
      if (!quelle) return;
      // erst nach den Klick-Handlern der Karte: zeichnet sie dabei neu, war es eine Aktion – dann kein Zettel
      const pfad = e.composedPath();
      const ort = { clientX: e.clientX, clientY: e.clientY, composedPath: () => pfad };
      setTimeout(() => {
        if (quelle.el.isConnected && !this.markiert()) {
          this.zeigen(quelle.html != null ? quelle.html : { text: quelle.text }, ort, quelle.el);
        }
      }, 0);
    }

    static quelle(el, mitTitel) {
      const tip = el.getAttribute("data-tip");
      if (tip && tip.trim()) return { el, html: tip };
      if (typeof SVGElement !== "undefined" && el instanceof SVGElement) {
        const t = [...el.children].find((k) => k.localName === "title");
        const text = t ? t.textContent.trim() : "";
        if (text) return { el, text };
      }
      const titel = mitTitel ? (el.getAttribute("title") || "").trim() : "";
      return titel ? { el, text: titel } : null;
    }

    // Zettel mit den Werten (html: Text mit HTML der Karte, sonst { text }); behaelter: wohin (auch die Wurzel selbst)
    zeigen(inhaltWert, ereignis, el, behaelter) {
      this.zettelZu(false);
      const pfad = ereignis && ereignis.composedPath ? ereignis.composedPath() : [];
      // Kind ohne eigenes Schatten-DOM (dort würde der Zettel nicht gezeigt), sonst die Wurzel selbst
      const ohne = (x) => x && x.nodeType === 1 && !x.shadowRoot && !/^(style|link|script|template)$/.test(x.localName);
      behaelter = behaelter
        || pfad.find((x) => x && x.localName === "ha-card" && this.wurzel.contains(x))
        || (el && el.closest && el.closest("ha-card"))
        || this.wurzel.querySelector("ha-card")
        || [...this.wurzel.children].find(ohne)
        || this.wurzel;
      const mass = behaelter.host || behaelter; // an der Wurzel selbst: an der Karte messen
      const z = document.createElement("div");
      z.className = "pebs-mk-zettel";
      z.setAttribute("role", "dialog");
      z.setAttribute("aria-label", "Werte");
      z.innerHTML = '<div class="pebs-mk-inhalt"></div><div class="pebs-mk-leiste">'
        + '<button type="button" class="pebs-mk-kopieren">Kopieren</button>'
        + '<button type="button" class="pebs-mk-zu" title="Schließen" aria-label="Schließen">✕</button></div>';
      const inhalt = z.firstElementChild;
      if (typeof inhaltWert === "string") inhalt.innerHTML = inhaltWert;
      else {
        inhalt.textContent = (inhaltWert && inhaltWert.text) || "";
        inhalt.classList.add("pebs-mk-text");
      }
      z.querySelector(".pebs-mk-kopieren").addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const k = ev.currentTarget;
        const ok = await PebsMarkieren.kopieren(inhalt.innerText.trim());
        k.textContent = ok ? "✓ Kopiert" : "✗ Nicht kopiert";
        clearTimeout(k._uhr);
        k._uhr = setTimeout(() => { k.textContent = "Kopieren"; }, 1800);
      });
      z.querySelector(".pebs-mk-zu").addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.zettelZu();
      });
      if (getComputedStyle(mass).position === "static") mass.style.position = "relative";
      behaelter.appendChild(z);
      this.zettelEl = z;
      PebsMarkieren.offen.add(this);
      if (this.tippsBlatt) this.tippsBlatt.disabled = false;
      this._legen(z, mass, ereignis, el);
    }

    _legen(z, b, e, el) {
      const er = el && el.getBoundingClientRect ? el.getBoundingClientRect() : b.getBoundingClientRect();
      const x = e && e.clientX ? e.clientX : er.left + er.width / 2;
      const y = e && e.clientY ? e.clientY : er.top + er.height / 2;
      const br = b.getBoundingClientRect();
      const ox = br.left + b.clientLeft;
      const oy = br.top + b.clientTop;
      const zb = z.offsetWidth;
      const zh = z.offsetHeight;
      const bb = b.clientWidth;
      const bh = b.clientHeight;
      const links = Math.max(4, Math.min(x - ox - zb / 2, bb - zb - 4));
      let oben = y - oy + 16;
      if (oben + zh > bh - 4 && y - oy - zh - 16 >= 4) oben = y - oy - zh - 16;
      const st = getComputedStyle(b);
      const schneidet = st.overflowX !== "visible" || st.overflowY !== "visible";
      if (schneidet && (oben + zh > bh - 2 || oben < 2 || zb > bb - 8)) {
        // Karte zu klein und schneidet ab: über allem am Bildschirm festmachen
        z.style.position = "fixed";
        const fl = Math.max(4, Math.min(x - zb / 2, window.innerWidth - zb - 4));
        const fo = y + 16 + zh > window.innerHeight - 4 ? Math.max(4, y - zh - 16) : y + 16;
        z.style.left = `${fl}px`;
        z.style.top = `${fo}px`;
        const ist = z.getBoundingClientRect(); // ein Vorfahr mit transform verschiebt „fixed“ – ausgleichen
        z.style.left = `${2 * fl - ist.left}px`;
        z.style.top = `${2 * fo - ist.top}px`;
        return;
      }
      z.style.left = `${links}px`;
      z.style.top = `${oben}px`;
    }

    zettelZu(nachholen = true) {
      if (this.zettelEl) this.zettelEl.remove();
      this.zettelEl = null;
      PebsMarkieren.offen.delete(this);
      if (this.tippsBlatt) this.tippsBlatt.disabled = true;
      if (nachholen) PebsMarkieren.spaeter();
    }

    static async kopieren(text) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (e) {
        /* weiter mit dem alten Weg */
      }
      const feld = document.createElement("textarea");
      feld.value = text;
      feld.setAttribute("readonly", "");
      feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      document.body.appendChild(feld);
      feld.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      feld.remove();
      return ok;
    }

    static spaeter(ms = 150) {
      clearTimeout(PebsMarkieren.uhr);
      PebsMarkieren.uhr = setTimeout(() => [...PebsMarkieren.wartende].forEach((m) => m.nachholen()), ms);
    }

    static global() {
      if (PebsMarkieren.bereit || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
      PebsMarkieren.bereit = true;
      document.addEventListener("selectionchange", () => PebsMarkieren.spaeter());
      window.addEventListener("pointerdown", (e) => {
        PebsMarkieren.unten = true;
        const pfad = e.composedPath();
        [...PebsMarkieren.offen].forEach((m) => {
          if (!pfad.includes(m.zettelEl)) m.zettelZu();
        });
        // Tipp außerhalb einer wartenden Karte beendet deren Markierung – wo nichts markierbar ist, hebt der Browser
        // sie sonst nicht auf und die Karte bliebe angehalten
        if (!e.button) {
          [...PebsMarkieren.wartende].forEach((m) => {
            if (!pfad.includes(m.wurzel.host) && m.markiert()) {
              try {
                document.getSelection().removeAllRanges();
              } catch (e2) {
                /* nichts */
              }
            }
          });
        }
      }, true);
      const hoch = () => {
        PebsMarkieren.unten = false;
        PebsMarkieren.spaeter(300);
      };
      window.addEventListener("pointerup", hoch, true);
      window.addEventListener("pointercancel", hoch, true);
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") [...PebsMarkieren.offen].forEach((m) => m.zettelZu());
      }, true);
    }
  }
  PebsMarkieren.wartende = new Set();
  PebsMarkieren.offen = new Set();
  PebsMarkieren.unten = false;
  PebsMarkieren.LEER = { halten: () => false, zeigen() {}, zettelZu() {}, markiert: () => false };
  PebsMarkieren.STEUERUNG = "button, a[href], input, select, textarea, label, option, [role=tab], [role=link], [role=menuitem], "
    + "[role=option], [role=checkbox], [role=switch], [role=slider], [contenteditable]:not([contenteditable=false]), ha-icon-button, "
    + "ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-select, ha-textfield, ha-slider, ha-formfield";
  PebsMarkieren.AKTION = `${PebsMarkieren.STEUERUNG}, summary, [role=button], [data-aktion], [data-action], [data-a], [data-tab], [data-pick], [onclick]`;
  PebsMarkieren.NICHT_MARKIERBAR = "button, label, select, option, [role=tab], [role=switch], [role=checkbox], [draggable=true], "
    + "ha-icon, ha-svg-icon, ha-state-icon, ha-icon-button, ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-slider, ha-select";
  // ------------------------------------------------------------------ Ende „Markieren und kopieren“

  // ------------------------------------------------------------------ Weitergeben (gleich in allen peBs-Karten)
  // Unter jeder Einschätzung und jedem Eintrag – Befunden, Hinweisen, Empfehlungen, Fristen, Buchungen, Antworten von
  // Claude … – stehen vier Knöpfe: „Kopieren“ legt Titel und Text in die Zwischenablage (auch ohne HTTPS). „Teilen“ schickt
  // sie an eine App: in der Android-App von Home Assistant über die Android-Auswahl „Teilen mit …“ (ein intent:-Link, den
  // die App an Android weiterreicht), im Browser mit HTTPS über die Teilen-Funktion des Systems, sonst wird kopiert.
  // „Als Aufgabe“ öffnet das Formular „Neue Aufgabe“ von peBs Familienaufgaben vorausgefüllt über der Seite (ohne
  // Familienaufgaben fehlt der Knopf). „Claude fragen“ schickt eine Frage samt Text des Eintrags an den peBs Assistenten
  // (Dienst frage); dieselbe Claude-Aufgabe, die dort die Dokumente auswertet, beantwortet sie. Frage, Stand und Antwort
  // stehen danach unter dem Eintrag (Websocket pebs_assistent/fragen) – die Antwort wieder mit Kopieren, Teilen, Als
  // Aufgabe. Unter der letzten Antwort steht „Antworten“: Das Feld öffnet sich genau dort, die Antwort geht mit
  // antwort_auf als weitere Frage zum selben Eintrag (Assistent ab 1.68.0). Mit erledigen = { domain, ziel, was } – nur
  // bei Einträgen, die sich abhaken lassen, z. B. offenen Hinweisen – darf Claude den Eintrag abhaken, wenn die Frage
  // sagt, dass er erledigt ist: Der Assistent ruft dann <domain>.eintrag_erledigt auf (ziel, auftrag, grund, antwort →
  // ok, text, ziele); das Ergebnis steht unter der Antwort, mit „Rückgängig“ (Dienst auftrag, aktion erledigt_zurueck).
  // Angelegte Aufgaben merkt sich peBs Familienaufgaben (ab 1.13.0, Feld „verweis“ = Schlüssel des Eintrags,
  // Dienst verweise): Unter dem Eintrag steht dann auf jedem Gerät „Als Aufgabe angelegt: …“ mit Link, erledigte mit
  // „erledigt“, gelöschte nicht mehr (bei älteren Fassungen nur auf dem Gerät, das sie angelegt hat).
  // Karte: PebsWeitergeben.knoepfe(this, { id, titel, text, quelle, tags, aufgabe, notiz, kopieren, betreff, frist,
  // geplant, fragen, dom }[, { klasse, kompakt }]) gibt die Leiste als HTML zurück – id = fester Schlüssel des Eintrags
  // (sonst der Titel), quelle = Name der Integration, aufgabe = Titel der Aufgabe (sonst titel), notiz = Notiz der Aufgabe
  // (sonst Titel, Text und Herkunft), kopieren = nur dieser Text beim Kopieren, frist bzw. geplant = Frist bzw. Termin der
  // Aufgabe (JJJJ-MM-TT; vergangene Daten bleiben leer), fragen: false = ohne „Claude fragen“ (z. B. wo die Karte eigene
  // Rückfragen hat), dom: true bzw. ein CSS-Selektor = den Text erst beim Tippen aus dem umgebenden Bereich lesen (was
  // dort zu sehen ist, ohne Knöpfe und Eingabefelder) – für Abschnitte, deren Text sich schwer zusammensetzen lässt.
  // Klicks und Eingaben fängt der Baustein selbst an this.shadowRoot ab, in der Erfassungsphase – so klappt ein
  // umgebender Klick-Bereich nichts auf oder zu. PebsWeitergeben.text(...teile) setzt Zeilen ohne leere Teile zusammen.
  class PebsWeitergeben {
    static knoepfe(karte, e, opt = {}) {
      if (!karte || !e || !(e.titel || e.text)) return "";
      const k = PebsWeitergeben.schluessel(e);
      PebsWeitergeben.ablegen(karte, k, e);
      PebsWeitergeben.binden(karte);
      if (!PebsWeitergeben.karten) PebsWeitergeben.karten = new Set();
      PebsWeitergeben.karten.add(karte);
      PebsWeitergeben.verweiseLaden(karte);
      const esc = PebsWeitergeben.esc;
      const knopf = (art, icon, text, hinweis) => `<button type="button" class="pebs-wg-knopf" data-pebs-wg="${art}" data-pebs-wg-k="${k}" title="${esc(hinweis)}"><ha-icon icon="${icon}"></ha-icon><span>${text}</span></button>`;
      const fragen = PebsWeitergeben.fragenDa(karte, e);
      if (fragen) PebsWeitergeben.fragenLaden(karte, e.quelle);
      const klassen = ["pebs-wg", opt.klasse || "", opt.kompakt ? "pebs-wg-kompakt" : ""].filter(Boolean).join(" ");
      return `<div class="${esc(klassen)}" data-pebs-wg-leiste="${k}">`
        + knopf("kopieren", "mdi:content-copy", "Kopieren", "Text in die Zwischenablage kopieren")
        + knopf("teilen", "mdi:share-variant", "Teilen", "An eine App senden, z. B. WhatsApp oder E-Mail")
        + (PebsWeitergeben.aufgabenDa(karte) ? knopf("aufgabe", "mdi:clipboard-plus-outline", "Als Aufgabe", "Als Aufgabe in peBs Familienaufgaben anlegen – das Formular öffnet sich vorausgefüllt") : "")
        + (fragen ? knopf("fragen", "mdi:chat-question-outline", "Claude fragen", "Frage zu diesem Eintrag an Claude – die Antwort erscheint hier") : "")
        + `<div class="pebs-wg-unten" data-pebs-wg-unten="${k}">${PebsWeitergeben.untenHtml(karte, k, e)}</div></div>`;
    }

    // Zeilen zusammensetzen: leere Teile fallen weg, Listen werden aufgelöst
    static text(...teile) {
      return teile.flat(3).map((t) => (t === null || t === undefined || t === false ? "" : String(t).trim())).filter(Boolean).join("\n");
    }

    static schluessel(e) {
      const s = `${e.quelle || ""}|${e.id || e.titel || e.text || ""}`;
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i += 1) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return `w${h.toString(36)}`;
    }

    static ablegen(karte, k, e) {
      if (!karte.__pebsWg) karte.__pebsWg = new Map();
      const m = karte.__pebsWg;
      m.delete(k);
      m.set(k, e);
      if (m.size > 800) [...m.keys()].slice(0, 400).forEach((alt) => m.delete(alt));
    }

    static binden(karte) {
      const w = karte.shadowRoot;
      if (!w || typeof w.addEventListener !== "function") return;
      if (!w.__pebsWgBlatt) {
        try {
          w.__pebsWgBlatt = new CSSStyleSheet();
          w.__pebsWgBlatt.replaceSync(PebsWeitergeben.STIL);
        } catch (x) {
          w.__pebsWgBlatt = "ohne"; // ältere Browser: ohne eigenen Stil
        }
      }
      // Setzt eine Karte ihre Stile später neu, den eigenen wieder dazunehmen
      if (w.__pebsWgBlatt !== "ohne" && Array.isArray(w.adoptedStyleSheets) && !w.adoptedStyleSheets.includes(w.__pebsWgBlatt)) {
        try {
          w.adoptedStyleSheets = [...w.adoptedStyleSheets, w.__pebsWgBlatt];
        } catch (x) {
          /* ohne eigenen Stil */
        }
      }
      if (w.__pebsWgAn) return;
      w.__pebsWgAn = true;
      w.addEventListener("click", (ev) => {
        const el = ev.target && ev.target.closest ? ev.target.closest("[data-pebs-wg]") : null;
        if (el) {
          ev.preventDefault();
          ev.stopPropagation();
          PebsWeitergeben.klick(karte, el);
        } else if (ev.target && ev.target.closest && ev.target.closest(".pebs-wg-form")) {
          ev.stopPropagation(); // Tipp ins Frage-Feld: nichts auf- oder zuklappen
        }
      }, true);
      // Eingaben im Frage-Feld merken (übersteht das Neuzeichnen der Karte) und nicht an die Karte weitergeben
      const eingabe = (ev) => {
        const el = ev.target;
        if (!el || !el.dataset || !el.dataset.pebsWgFeld) return;
        ev.stopPropagation();
        const f = karte.__pebsWgFrage;
        if (f) f[el.dataset.pebsWgFeld] = el.value;
        PebsWeitergeben.schreibmarke(karte, el);
      };
      w.addEventListener("input", eingabe, true);
      w.addEventListener("change", eingabe, true);
      w.addEventListener("keydown", (ev) => {
        if (ev.target && ev.target.dataset && ev.target.dataset.pebsWgFeld) ev.stopPropagation();
      }, true);
      ["focusin", "keyup", "pointerup"].forEach((art) => w.addEventListener(art, (ev) => PebsWeitergeben.schreibmarke(karte, ev.target), true));
      // Verlässt man das Frage-Feld selbst (es ist danach noch da), bleibt es beim Neuzeichnen unausgewählt
      w.addEventListener("focusout", (ev) => {
        const el = ev.target;
        if (!el || !el.dataset || el.dataset.pebsWgFeld !== "text") return;
        setTimeout(() => {
          const f = karte.__pebsWgFrage;
          if (f && el.isConnected && w.activeElement !== el) f.tippt = 0;
        }, 0);
      }, true);
      // Zeichnet die Karte neu, während im Frage-Feld getippt wird: Feld wieder auswählen, Schreibmarke an dieselbe Stelle
      if (!w.__pebsWgBeobachter && typeof MutationObserver === "function") {
        w.__pebsWgBeobachter = new MutationObserver(() => {
          const f = karte.__pebsWgFrage;
          if (!f || !f.tippt || Date.now() - f.tippt > 300000) return;
          const feld = w.querySelector(`[data-pebs-wg-unten="${f.k}"] textarea`);
          if (!feld || w.activeElement === feld || (w.activeElement && w.activeElement !== feld)) return;
          const pos = Math.min(typeof f.pos === "number" ? f.pos : feld.value.length, feld.value.length);
          try {
            feld.focus({ preventScroll: true }); // löst „focusin“ aus und würde die Stelle überschreiben – daher vorher gemerkt
            feld.setSelectionRange(pos, pos);
            f.pos = pos;
          } catch (x) {
            /* Feld nicht auswählbar */
          }
        });
        w.__pebsWgBeobachter.observe(w, { childList: true, subtree: true });
      }
    }

    // Merkt, dass im Frage-Feld getippt wird, und wo die Schreibmarke steht
    static schreibmarke(karte, el) {
      if (!el || !el.dataset || el.dataset.pebsWgFeld !== "text") return;
      const f = karte.__pebsWgFrage;
      if (!f) return;
      f.tippt = Date.now();
      if (typeof el.selectionStart === "number") f.pos = el.selectionStart;
    }

    static async klick(karte, el) {
      const art = el.dataset.pebsWg;
      if (art === "oeffnen") {
        PebsWeitergeben.navigieren(el.getAttribute("href"));
        return;
      }
      if (el.disabled) return;
      const k = el.dataset.pebsWgK;
      const e = karte.__pebsWg && karte.__pebsWg.get(k);
      if (art === "frage-weg") {
        await PebsWeitergeben.frageWeg(karte, el);
        return;
      }
      if (art === "erledigt-zurueck") {
        await PebsWeitergeben.erledigtZurueck(karte, el);
        return;
      }
      if (!e) return;
      if (e.dom) {
        e.text = PebsWeitergeben.bereichText(el, e);
        if (e.text.startsWith(`${e.titel}\n`)) e.text = e.text.slice(e.titel.length + 1);
      }
      if (art === "kopieren") {
        const ok = await PebsWeitergeben.kopieren(PebsWeitergeben.kopierText(e));
        PebsWeitergeben.meldung(karte, el, ok ? "Kopiert" : "Kopieren ging nicht", ok);
      } else if (art === "teilen") {
        await PebsWeitergeben.teilen(karte, el, e);
      } else if (art === "aufgabe") {
        await PebsWeitergeben.alsAufgabe(karte, el, e, k);
      } else if (art === "fragen") {
        PebsWeitergeben.fragenFormular(karte, k);
      } else if (art === "antworten") {
        PebsWeitergeben.fragenFormular(karte, k, el.dataset.pebsWgQ || "");
      } else if (art === "fragen-zu") {
        karte.__pebsWgFrage = null;
        PebsWeitergeben.aktualisieren(karte, k);
      } else if (art === "senden") {
        await PebsWeitergeben.fragenSenden(karte, el, e, k);
      }
    }

    // Sichtbarer Text des Bereichs um die Leiste (ohne Knöpfe, Felder, Symbole und Erklärungen)
    static bereichText(el, e) {
      const leiste = el && el.closest ? el.closest("[data-pebs-wg-leiste]") : null;
      if (!leiste) return e.text || "";
      const wurzel = (typeof e.dom === "string" && leiste.closest(e.dom)) || leiste.parentElement;
      return PebsWeitergeben.domText(wurzel);
    }

    static domText(wurzel) {
      if (!wurzel) return "";
      const BLOCK = /^(DIV|P|LI|TR|H[1-6]|SECTION|TABLE|THEAD|TBODY|UL|OL|DL|DT|DD|DETAILS|SUMMARY|FIGURE|ARTICLE|HEADER|FOOTER|BLOCKQUOTE|PRE|HA-CARD)$/;
      const WEG = /^(BUTTON|SELECT|OPTION|INPUT|TEXTAREA|SCRIPT|STYLE|SVG|HA-ICON|DATALIST|TEMPLATE|CANVAS|IMG)$/;
      // Anzeigeart laut Stil: Ausgeblendetes fällt weg; Kästchen in der Zeile (Chips, Marken) bekommen Abstand
      const anzeige = (n) => {
        try {
          return typeof getComputedStyle === "function" && n.isConnected ? getComputedStyle(n).display || "" : "";
        } catch (_) {
          return "";
        }
      };
      let aus = "";
      const gehe = (n) => {
        if (n.nodeType === 3) {
          aus += n.nodeValue.replace(/\s+/g, " ");
          return;
        }
        if (n.nodeType !== 1) return;
        const t = String(n.tagName).toUpperCase();
        const kl = n.classList;
        if (WEG.test(t) || (kl && (kl.contains("pebs-wg") || kl.contains("pebs-hilfe") || kl.contains("pebs-mk-zettel")))) return;
        if (t === "BR") {
          aus += "\n";
          return;
        }
        const d = n === wurzel ? "" : anzeige(n);
        if (d === "none") return;
        const block = BLOCK.test(t);
        const kaestchen = !block && d !== "" && d !== "inline" && d !== "contents" && !/^table-/.test(d);
        if (block) aus += "\n";
        else if (kaestchen) aus += " ";
        if (t === "DETAILS" && !n.open) {
          const kopf = [...n.children].find((c) => String(c.tagName).toUpperCase() === "SUMMARY");
          if (kopf) gehe(kopf);
          aus += "\n";
          return;
        }
        n.childNodes.forEach(gehe);
        if (t === "TH") aus += ": ";
        else if (t === "TD") aus += "  ";
        if (block) aus += "\n";
        else if (kaestchen) aus += " ";
      };
      gehe(wurzel);
      return aus.split("\n").map((z) => z.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
    }

    static kopierText(e) {
      if (e.kopieren !== undefined && e.kopieren !== null) return String(e.kopieren);
      return [e.titel, e.text].map((x) => String(x || "").trim()).filter(Boolean).join("\n\n");
    }

    static teilText(e) {
      const teile = [e.titel, e.text].map((x) => String(x || "").trim()).filter(Boolean);
      if (e.quelle) teile.push(`– aus ${e.quelle} (Home Assistant)`);
      return teile.join("\n\n");
    }

    static kuerzen(t, n) {
      const x = String(t || "").trim();
      return x.length <= n ? x : `${x.slice(0, n - 1).trimEnd()}…`;
    }

    // Zwischenablage – ohne HTTPS (lokale Adresse, VPN) gibt es navigator.clipboard nicht, dann über ein Textfeld
    static async kopieren(text) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (x) {
        /* weiter mit dem alten Weg */
      }
      const feld = document.createElement("textarea");
      feld.value = text;
      feld.setAttribute("readonly", "");
      feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      document.body.appendChild(feld);
      feld.select();
      try {
        feld.setSelectionRange(0, text.length);
      } catch (x) {
        /* nicht überall nötig */
      }
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (x) {
        ok = false;
      }
      feld.remove();
      return ok;
    }

    // Android-App von Home Assistant (WebView mit der Schnittstelle „externalApp“)
    static androidApp() {
      const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
      return !!window.externalApp || (/Android/i.test(ua) && /Home ?Assistant\//i.test(ua));
    }

    // Die WebView der Android-App kennt navigator.share nicht – dort öffnet ein intent:-Link die Auswahl „Teilen mit …“
    static async teilen(karte, el, e) {
      const titel = e.betreff || e.titel || "";
      const text = PebsWeitergeben.teilText(e);
      if (PebsWeitergeben.androidApp()) {
        const k = encodeURIComponent;
        window.location.href = `intent:#Intent;action=android.intent.action.SEND;type=text/plain;S.android.intent.extra.SUBJECT=${k(titel)};S.android.intent.extra.TEXT=${k(text)};end`;
        return;
      }
      if (navigator.share) {
        try {
          await navigator.share({ title: titel, text });
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return; // Auswahl geschlossen
        }
      }
      const ok = await PebsWeitergeben.kopieren(text);
      PebsWeitergeben.meldung(karte, el, ok ? "Kopiert – in der App einfügen" : "Teilen geht hier nicht", ok);
    }

    static aufgabenDa(karte) {
      const h = karte && karte._hass;
      return !!((h && h.services && h.services.familienaufgaben)
        || (typeof customElements !== "undefined" && customElements.get(PebsWeitergeben.FA_KARTE)));
    }

    // Sprunglink zur Aufgabe auf der Seite mit der Karte von peBs Familienaufgaben (Option „Link“ der Integration)
    static faLink(hass, id) {
      const st = (hass && hass.states) || {};
      let s = st["sensor.familienaufgaben"];
      if (!s) {
        const n = Object.keys(st).find((x) => x.startsWith("sensor.familienaufgaben") && "in_planung" in ((st[x] && st[x].attributes) || {}));
        s = n ? st[n] : null;
      }
      const basis = (s && s.attributes && s.attributes.link) || "/familienaufgaben";
      return `${basis}${basis.includes("?") ? "&" : "?"}aufgabe=${encodeURIComponent(id)}`;
    }

    // Formular von peBs Familienaufgaben vorausgefüllt über dieser Seite (ab Familienaufgaben 1.10.0); ältere Fassungen
    // legen nach Rückfrage direkt an. Abbrechen, Schließen oder die Zurück-Taste legen nichts an.
    static async alsAufgabe(karte, el, e, k) {
      const hass = karte._hass;
      const vorlage = {
        titel: PebsWeitergeben.kuerzen(String(e.aufgabe || e.titel || e.text || "").replace(/\s+/g, " "), 120),
        notiz: PebsWeitergeben.kuerzen(e.notiz || PebsWeitergeben.teilText(e), 5000),
        tags: Array.isArray(e.tags) ? e.tags : e.tags ? [e.tags] : [],
        quelle: e.quelle || "",
        verweis: k,
      };
      const tag = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(String(x || "")) ? String(x) : "");
      if (tag(e.frist)) vorlage.frist = tag(e.frist);
      if (tag(e.geplant)) vorlage.geplant = tag(e.geplant);
      const K = typeof customElements !== "undefined" ? customElements.get(PebsWeitergeben.FA_KARTE) : null;
      let r = null;
      el.disabled = true;
      try {
        if (K && typeof K.neueAufgabe === "function") {
          r = await K.neueAufgabe(hass, vorlage); // null = abgebrochen
        } else if (hass && hass.services && hass.services.familienaufgaben && hass.services.familienaufgaben.speichern) {
          // eslint-disable-next-line no-alert
          if (!confirm(`Aufgabe „${vorlage.titel}“ in peBs Familienaufgaben anlegen?`)) return;
          const aufgabe = { titel: vorlage.titel, notiz: vorlage.notiz, tags: vorlage.tags, verweis: k };
          if (vorlage.frist && vorlage.frist >= PebsWeitergeben.heute()) aufgabe.frist = vorlage.frist;
          if (vorlage.geplant && vorlage.geplant >= PebsWeitergeben.heute()) aufgabe.geplant = vorlage.geplant;
          const w = await hass.callWS({ type: "call_service", domain: "familienaufgaben", service: "speichern", service_data: { aufgabe }, return_response: true });
          const a = (w && w.response) || {};
          if (!a.ok || !a.aufgabe) throw new Error(a.fehler || "Speichern ging nicht.");
          r = { id: a.aufgabe.id, titel: a.aufgabe.titel };
          PebsWeitergeben.meldung(karte, el, "Aufgabe angelegt", true);
        } else {
          PebsWeitergeben.meldung(karte, el, "peBs Familienaufgaben fehlt", false);
        }
      } catch (err) {
        PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
      } finally {
        el.disabled = false;
      }
      if (r && r.id) {
        const mitVerweis = !!(hass && hass.services && hass.services.familienaufgaben && hass.services.familienaufgaben.verweise);
        PebsWeitergeben.merken(k, { id: r.id, titel: r.titel || vorlage.titel, link: r.link || PebsWeitergeben.faLink(hass, r.id), verweis: mitVerweis });
        PebsWeitergeben.aktualisieren(karte, k);
        PebsWeitergeben.verweiseLaden(karte, true);
      }
    }

    static heute() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    // Angelegte Aufgaben aus peBs Familienaufgaben (ab 1.13.0): Verweis → { id, titel, status, link } – für alle Karten
    // der Seite zusammen, höchstens einmal je Minute (sofort = nach dem Anlegen); ohne den Dienst bleibt es beim Gerät
    static async verweiseLaden(karte, sofort = false) {
      const hass = karte && karte._hass;
      if (!hass || !hass.services || !hass.services.familienaufgaben || !hass.services.familienaufgaben.verweise) return;
      if (typeof hass.callWS !== "function") return;
      const s = PebsWeitergeben.server || (PebsWeitergeben.server = { zeit: 0, laeuft: null, liste: null });
      if (s.laeuft) {
        if (!sofort) return;
        await s.laeuft;
      }
      if (!sofort && Date.now() - s.zeit < 60000) return;
      const start = Date.now();
      s.zeit = start;
      s.laeuft = (async () => {
        try {
          const w = await hass.callWS({ type: "call_service", domain: "familienaufgaben", service: "verweise", service_data: {}, return_response: true });
          const v = w && w.response && w.response.verweise;
          if (v && typeof v === "object") {
            s.liste = v;
            s.stand = start;
          }
        } catch (x) {
          /* ohne Liste: nur, was dieses Gerät sich gemerkt hat */
        }
      })();
      await s.laeuft;
      s.laeuft = null;
      for (const kk of [...(PebsWeitergeben.karten || [])]) {
        if (!kk.isConnected) PebsWeitergeben.karten.delete(kk);
        else if (kk.shadowRoot && typeof kk.shadowRoot.querySelectorAll === "function") {
          kk.shadowRoot.querySelectorAll("[data-pebs-wg-unten]").forEach((u) => PebsWeitergeben.angelegtZeigen(kk, u.dataset.pebsWgUnten));
        }
      }
    }

    // Aufgabe zu einem Eintrag: aus peBs Familienaufgaben (jedes Gerät), sonst was sich dieses Gerät gemerkt hat
    static angelegt(k) {
      const liste = PebsWeitergeben.server && PebsWeitergeben.server.liste;
      const a = liste && liste[k];
      if (a && a.id) return { id: a.id, titel: a.titel, link: a.link, erledigt: a.status === "erledigt" };
      const g = PebsWeitergeben.gemerkt()[k] || null;
      // mit Verweis angelegt, laut der Liste (geholt nach dem Anlegen) aber nicht mehr da: inzwischen gelöscht
      if (g && (g.verweis || g.server) && liste && (PebsWeitergeben.server.stand || 0) > (g.zeit || 0)) return null;
      return g;
    }

    static angelegtHtml(k) {
      const a = PebsWeitergeben.angelegt(k);
      if (!a || !a.link) return "";
      const esc = PebsWeitergeben.esc;
      return `<span class="pebs-wg-angelegt"><ha-icon icon="mdi:clipboard-check-outline"></ha-icon><span>Als Aufgabe angelegt: <a href="${esc(a.link)}" data-pebs-wg="oeffnen" title="In peBs Familienaufgaben öffnen">${esc(a.titel || "öffnen")}</a>${a.erledigt ? " · erledigt" : ""}</span></span>`;
    }

    // Nur den Hinweis „Als Aufgabe angelegt“ unter einer Leiste erneuern (das Frage-Feld bleibt, wie es ist)
    static angelegtZeigen(karte, k) {
      const w = karte.shadowRoot;
      if (!w || typeof w.querySelectorAll !== "function") return;
      const neu = PebsWeitergeben.angelegtHtml(k);
      w.querySelectorAll(`[data-pebs-wg-unten="${k}"]`).forEach((u) => {
        const alt = u.querySelector(".pebs-wg-angelegt");
        if ((alt ? alt.outerHTML : "") === neu) return;
        if (alt) alt.remove();
        if (neu) u.insertAdjacentHTML("afterbegin", neu);
      });
    }

    // Angelegte Aufgaben je Eintrag auf diesem Gerät (Browser bzw. App) – peBs Familienaufgaben gleicht den Speicher ab,
    // daher nach 20 Sekunden neu lesen
    static gemerkt() {
      if (!PebsWeitergeben.liste || Date.now() - (PebsWeitergeben.listeZeit || 0) > 20000) {
        PebsWeitergeben.listeZeit = Date.now();
        let d = {};
        try {
          d = JSON.parse(window.localStorage.getItem(PebsWeitergeben.SPEICHER) || "{}") || {};
        } catch (x) {
          d = {};
        }
        PebsWeitergeben.liste = d && typeof d === "object" ? d : {};
      }
      return PebsWeitergeben.liste;
    }

    static merken(k, a) {
      PebsWeitergeben.liste = null; // andere Karten haben vielleicht inzwischen etwas gemerkt
      const d = PebsWeitergeben.gemerkt();
      d[k] = { ...a, zeit: Date.now() };
      const alle = Object.entries(d);
      if (alle.length > 300) alle.sort((x, y) => (x[1].zeit || 0) - (y[1].zeit || 0)).slice(0, alle.length - 300).forEach(([n]) => delete d[n]);
      try {
        window.localStorage.setItem(PebsWeitergeben.SPEICHER, JSON.stringify(d));
      } catch (x) {
        /* ohne Speicher nur bis zum Neuladen */
      }
    }

    // Unter den Knöpfen: angelegte Aufgabe, Hinweis nach dem Senden, Frage-Feld, Fragen mit Antworten
    static untenHtml(karte, k, e) {
      const esc = PebsWeitergeben.esc;
      let html = PebsWeitergeben.angelegtHtml(k);
      if (!e || e.fragen === false) return html;
      const h = PebsWeitergeben.hinweise.get(k);
      if (h && Date.now() - h.zeit < 120000) html += `<div class="pebs-wg-klein">${esc(h.text)}</div>`;
      const f = karte.__pebsWgFrage;
      if (f && f.k === k && !f.auf) html += PebsWeitergeben.formularHtml(f, k, e); // „Antworten“: unter der Antwort
      return html + PebsWeitergeben.fragenHtml(karte, k, e);
    }

    // Nach einer Änderung nur die Teile unter den Knöpfen neu zeichnen (die Karte selbst bleibt, wie sie ist)
    static aktualisieren(karte, k) {
      const w = karte.shadowRoot;
      if (!w || typeof w.querySelectorAll !== "function") return;
      const e = karte.__pebsWg && karte.__pebsWg.get(k);
      w.querySelectorAll(`[data-pebs-wg-unten="${k}"]`).forEach((u) => {
        u.innerHTML = PebsWeitergeben.untenHtml(karte, k, e);
      });
    }

    // ---- Claude fragen (über den peBs Assistenten)

    static fragenDa(karte, e) {
      if (!e || e.fragen === false || !e.quelle) return false;
      const h = karte && karte._hass;
      if (!(h && h.services && h.services.pebs_assistent && h.services.pebs_assistent.frage)) return false;
      const c = PebsWeitergeben.fragenCache.get(e.quelle);
      return !(c && c.darf === false);
    }

    static fragenLaden(karte, herkunft, jetzt = false) {
      const hass = karte && karte._hass;
      if (!hass || typeof hass.callWS !== "function") return Promise.resolve();
      let c = PebsWeitergeben.fragenCache.get(herkunft);
      if (!c) {
        c = { zeit: 0, liste: [], darf: true, laedt: null, karten: new Set() };
        PebsWeitergeben.fragenCache.set(herkunft, c);
      }
      c.karten.add(karte);
      if (c.laedt) return c.laedt;
      if (!jetzt && Date.now() - c.zeit < 120000) return Promise.resolve();
      c.laedt = hass.callWS({ type: "pebs_assistent/fragen", herkunft }).then((r) => {
        c.liste = (r && r.fragen) || [];
        c.sofort = !!(r && r.sofort);
        c.naechster = (r && r.naechster_lauf) || "";
        c.darf = true;
      }).catch((err) => {
        if (err && (err.code === "unauthorized" || /unauthori/i.test(String(err.message || err.code || "")))) c.darf = false;
      }).finally(() => {
        c.zeit = Date.now();
        c.laedt = null;
        [...c.karten].forEach((kt) => {
          if (kt.isConnected === false) {
            c.karten.delete(kt);
            return;
          }
          (kt.__pebsWg ? [...kt.__pebsWg.entries()] : []).forEach(([k, e]) => {
            if (e.quelle === herkunft) PebsWeitergeben.aktualisieren(kt, k);
          });
        });
        // Offene Fragen: in einer Minute wieder nachsehen
        clearTimeout(c.uhr);
        if (c.karten.size && c.liste.some((f) => (f.auftraege || []).some((x) => PebsWeitergeben.OFFEN.includes(x.status)))) {
          c.uhr = setTimeout(() => {
            const kt = [...c.karten].find((x) => x.isConnected !== false);
            if (kt) PebsWeitergeben.fragenLaden(kt, herkunft, true);
          }, 60000);
        }
      });
      return c.laedt;
    }

    // auf = Kennung der Antwort von Claude, auf die man antwortet („Antworten“) – das Feld steht dann unter ihr
    static fragenFormular(karte, k, auf = "") {
      const alt = karte.__pebsWgFrage;
      karte.__pebsWgFrage = alt && alt.k === k && (alt.auf || "") === auf ? null : { k, text: "", wann: "sofort", auf };
      if (alt && alt.k !== k) PebsWeitergeben.aktualisieren(karte, alt.k);
      PebsWeitergeben.aktualisieren(karte, k);
      if (karte.__pebsWgFrage) {
        const feld = karte.shadowRoot && karte.shadowRoot.querySelector(`[data-pebs-wg-unten="${k}"] textarea`);
        if (feld) feld.focus();
      }
    }

    static formularHtml(f, k, e) {
      const esc = PebsWeitergeben.esc;
      const c = PebsWeitergeben.fragenCache.get(e.quelle) || {};
      const optionen = [["sofort", c.sofort === false ? "Sofort (ohne Token: beim nächsten Lauf)" : "Sofort"], ["stunden:1", "In 1 Stunde"],
        ["stunden:3", "In 3 Stunden"], ["morgen", "Morgen früh"], ["lauf", "Mit dem nächsten Lauf"]];
      const platz = f.auf ? "Deine Antwort – z. B. „Passt so, ist für mich in Ordnung“"
        : "Frage an Claude zu diesem Eintrag – z. B. „Was ist das?“ oder „Was soll ich tun?“";
      const abhaken = e.erledigen ? " Schreibst du, dass die Sache für dich erledigt oder in Ordnung ist, hakt Claude den Eintrag selbst ab – mit „Rückgängig“ darunter." : "";
      return `<div class="pebs-wg-form${f.auf ? " pebs-wg-antwort" : ""}"><textarea data-pebs-wg-feld="text" rows="2" placeholder="${esc(platz)}">${esc(f.text || "")}</textarea>`
        + `<div class="pebs-wg-zeile"><select data-pebs-wg-feld="wann">${optionen.map(([w, t]) => `<option value="${w}"${w === f.wann ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`
        + `<button type="button" class="pebs-wg-knopf" data-pebs-wg="senden" data-pebs-wg-k="${k}"><ha-icon icon="mdi:send"></ha-icon><span>Senden</span></button>`
        + `<button type="button" class="pebs-wg-knopf pebs-wg-leise" data-pebs-wg="fragen-zu" data-pebs-wg-k="${k}"><span>Abbrechen</span></button></div>`
        + `<div class="pebs-wg-klein">${f.auf ? "Claude sieht dazu seine Antwort darüber und den Text dieses Eintrags." : "Claude bekommt dazu den Text dieses Eintrags (wie bei „Kopieren“) und kann in peBs Kontoauszüge und Paperless nachsehen – nur lesend."}${abhaken} Beantwortet wird über die Claude-Aufgabe des peBs Assistenten.</div></div>`;
    }

    static async fragenSenden(karte, el, e, k) {
      const f = karte.__pebsWgFrage || {};
      const feld = karte.shadowRoot && karte.shadowRoot.querySelector(`[data-pebs-wg-unten="${k}"] textarea`);
      const text = String((feld && feld.value) || f.text || "").trim();
      if (!text) {
        PebsWeitergeben.meldung(karte, el, "Bitte eine Frage eingeben", false);
        return;
      }
      const [wann, stunden] = String(f.wann || "sofort").split(":");
      if (e.dom) e.text = PebsWeitergeben.bereichText(el, e);
      el.disabled = true;
      try {
        const r = await karte._hass.callWS({
          type: "call_service", domain: "pebs_assistent", service: "frage", return_response: true,
          service_data: {
            herkunft: e.quelle, schluessel: k, titel: PebsWeitergeben.kuerzen(e.titel || "", 160),
            kontext: PebsWeitergeben.kuerzen([e.titel, e.text].filter(Boolean).join("\n\n"), 4000), text, wann,
            ...(stunden ? { stunden: Number(stunden) } : {}), pfad: `${window.location.pathname}${window.location.search}`.slice(0, 300),
            ...(f.auf ? { antwort_auf: f.auf } : {}), ...(e.erledigen ? { erledigen: e.erledigen } : {}),
            ...(PebsWeitergeben.reiterVon(karte) ? { reiter: PebsWeitergeben.reiterVon(karte) } : {}),
          },
        });
        const a = (r && r.response) || {};
        if (!a.ok) throw new Error(a.fehler || "Senden ging nicht.");
        karte.__pebsWgFrage = null;
        PebsWeitergeben.hinweise.set(k, { text: a.hinweis || "Gesendet.", zeit: Date.now() });
        PebsWeitergeben.aktualisieren(karte, k);
        await PebsWeitergeben.fragenLaden(karte, e.quelle, true);
      } catch (err) {
        PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
      } finally {
        el.disabled = false;
      }
    }

    // ---- Fragen an Claude zählen (orange Zahl am Eintrag, am Bereich und am Reiter)

    static reiterVon(karte) {
      try {
        const r = karte && typeof karte.pebsReiter === "function" ? karte.pebsReiter() : "";
        const t = String(r || "").trim();
        return /^[^\s<>"'`\\/?#&]{1,40}$/.test(t) ? t : "";
      } catch (x) {
        return "";
      }
    }

    static claudeWerte(karte) {
      const h = karte && karte._hass;
      const st = h && h.states && h.states[PebsWeitergeben.CLAUDE_SENSOR];
      return (st && st.attributes) || {};
    }

    static claudeOffen(karte, ...eintraege) {
      const s = PebsWeitergeben.claudeWerte(karte).claude_schluessel;
      if (!s || typeof s !== "object") return 0;
      return eintraege.flat(4).filter(Boolean).reduce((n, e) => {
        const k = typeof e === "string" ? e : PebsWeitergeben.schluessel(e);
        return n + (Number(s[k]) || 0);
      }, 0);
    }

    static claudeAnzahl(karte, quelle, ...ids) {
      return PebsWeitergeben.claudeOffen(karte, ids.flat(4).filter((id) => id !== undefined && id !== null && id !== "").map((id) => ({ id: String(id), quelle })));
    }

    static claudeJeReiter(karte, quelle, reiter = [], rest = reiter[0]) {
      const r = PebsWeitergeben.claudeWerte(karte).claude_reiter;
      const q = r && typeof r === "object" && r[quelle] && typeof r[quelle] === "object" ? r[quelle] : {};
      const aus = {};
      reiter.forEach((x) => { aus[x] = 0; });
      Object.entries(q).forEach(([x, n]) => {
        const ziel = Object.prototype.hasOwnProperty.call(aus, x) ? x : rest;
        if (ziel !== undefined) aus[ziel] = (aus[ziel] || 0) + (Number(n) || 0);
      });
      return aus;
    }

    static claudeReiter(karte, quelle, reiter) {
      const r = PebsWeitergeben.claudeWerte(karte).claude_reiter;
      const q = r && typeof r === "object" ? r[quelle] : null;
      if (!q || typeof q !== "object") return 0;
      if (reiter === undefined || reiter === null) return Object.values(q).reduce((n, x) => n + (Number(x) || 0), 0);
      return Number(q[String(reiter)]) || 0;
    }

    static claudeZahl(karte, n, opt = {}) {
      const z = Number(n) || 0;
      if (z <= 0) return "";
      if (karte) PebsWeitergeben.binden(karte);
      const titel = opt.titel || `${z === 1 ? "1 Frage" : `${z} Fragen`} an Claude – offen oder die Antwort noch nicht gesehen`;
      return `<span class="pebs-claude-zahl" title="${PebsWeitergeben.esc(titel)}"><ha-icon icon="mdi:chat-question-outline"></ha-icon>${z > 99 ? "99+" : z}</span>`;
    }

    static claudeNeu(karte, hass) {
      const st = hass && hass.states && hass.states[PebsWeitergeben.CLAUDE_SENSOR];
      if (!karte || karte.__pebsClaudeObj === st) return false;
      karte.__pebsClaudeObj = st;
      const a = (st && st.attributes) || {};
      const stand = JSON.stringify([a.claude_schluessel || null, a.claude_reiter || null]);
      const erst = karte.__pebsClaudeStand === undefined;
      if (karte.__pebsClaudeStand === stand) return false;
      karte.__pebsClaudeStand = stand;
      return !erst;
    }

    static zeitText(iso) {
      if (!iso) return "";
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "";
      const heute = new Date();
      const uhr = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      if (d.toDateString() === heute.toDateString()) return `heute ${uhr}`;
      const morgen = new Date(heute.getTime() + 86400000);
      if (d.toDateString() === morgen.toDateString()) return `morgen ${uhr}`;
      return `${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} ${uhr}`;
    }

    static fragenHtml(karte, k, e) {
      const c = PebsWeitergeben.fragenCache.get(e.quelle);
      const f = c && (c.liste || []).find((x) => x.schluessel === k);
      if (!f || !(f.auftraege || []).length) return "";
      const esc = PebsWeitergeben.esc;
      const zt = PebsWeitergeben.zeitText;
      const lauf = `beim nächsten Lauf${c.naechster ? ` (${zt(c.naechster)})` : ""}`;
      const liste = f.auftraege.slice(-5);
      const offenesFeld = karte.__pebsWgFrage && karte.__pebsWgFrage.k === k ? karte.__pebsWgFrage : null;
      return liste.map((x, i) => {
        const stand = {
          geplant: `geplant für ${zt(x.faellig)}`,
          faellig: x.wann === "lauf" || !c.sofort ? `kommt ${lauf} dran` : "Claude wird gestartet …",
          laeuft: `Claude arbeitet daran${x.gestartet ? ` (seit ${zt(x.gestartet)})` : ""}`,
          beantwortet: `beantwortet ${zt(x.beantwortet)}`,
          abgebrochen: "abgebrochen",
          fehler: x.fehler || "nicht beantwortet",
        }[x.status] || x.status;
        const neu = x.status === "beantwortet" && (!x.gelesen || PebsWeitergeben.neuGezeigt.has(x.id));
        if (x.status === "beantwortet" && !x.gelesen && !PebsWeitergeben.neuGezeigt.has(x.id)) {
          PebsWeitergeben.neuGezeigt.add(x.id);
          karte._hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "auftrag", service_data: { aktion: "gelesen", auftrag: x.id } }).catch(() => {});
        }
        const offen = PebsWeitergeben.OFFEN.includes(x.status);
        let html = `<div class="pebs-wg-auftrag${neu ? " pebs-wg-neu" : ""}"><div class="pebs-wg-q"><ha-icon icon="mdi:account-question-outline"></ha-icon><div><div class="pebs-wg-text">${esc(x.text)}</div><div class="pebs-wg-klein">${esc(stand)}${neu ? " · <b>neu</b>" : ""}</div></div></div>`;
        if (x.antwort) {
          const quellen = (x.quellen || []).map((q) => q.titel || (q.paperless_id ? `Paperless #${q.paperless_id}` : "")).filter(Boolean);
          const wg = PebsWeitergeben.knoepfe(karte, {
            id: `antwort:${x.id}`, titel: `Antwort von Claude: ${e.titel || ""}`, fragen: false, quelle: e.quelle, tags: e.tags,
            aufgabe: `${e.titel || ""}: ${String(x.text || "").split("\n")[0]}`, kopieren: x.antwort,
            text: [`Frage (${zt(x.erstellt)}):\n${x.text}`, `Antwort von Claude (${zt(x.beantwortet)}):\n${x.antwort}`, x.erledigt && x.erledigt.ok && !x.erledigt.zurueck ? `Von Claude abgehakt: ${x.erledigt.text}` : "", quellen.length ? `Quellen:\n${quellen.map((q) => `• ${q}`).join("\n")}` : "", `Zum Eintrag:\n${e.text || ""}`].filter(Boolean).join("\n\n"),
          }, { kompakt: true });
          html += `<div class="pebs-wg-a"><ha-icon icon="mdi:robot-outline"></ha-icon><div><div class="pebs-wg-text">${esc(x.antwort)}</div>${quellen.length ? `<div class="pebs-wg-klein">Quellen: ${esc(quellen.join(" · "))}</div>` : ""}${PebsWeitergeben.erledigtHtml(k, x)}${wg}</div></div>`;
        }
        // „Antworten“ nur unter der letzten Antwort – das Feld öffnet sich direkt darunter
        const antworten = i === liste.length - 1 && x.status === "beantwortet" ? `<button type="button" class="pebs-wg-knopf" data-pebs-wg="antworten" data-pebs-wg-k="${k}" data-pebs-wg-q="${esc(x.id)}" title="Claude auf diese Antwort antworten – direkt hier"><ha-icon icon="mdi:reply-outline"></ha-icon><span>Antworten</span></button>` : "";
        html += `<div class="pebs-wg-zeile">${antworten}<button type="button" class="pebs-wg-knopf pebs-wg-leise" data-pebs-wg="frage-weg" data-pebs-wg-k="${k}" data-pebs-wg-q="${esc(x.id)}" data-pebs-wg-aktion="${offen ? "abbrechen" : "entfernen"}"><span>${offen ? "Abbrechen" : "Entfernen"}</span></button></div>`;
        if (offenesFeld && offenesFeld.auf === x.id) html += PebsWeitergeben.formularHtml(offenesFeld, k, e);
        return `${html}</div>`;
      }).join("");
    }

    static async frageWeg(karte, el) {
      const k = el.dataset.pebsWgK;
      const e = karte.__pebsWg && karte.__pebsWg.get(k);
      el.disabled = true;
      try {
        await karte._hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "auftrag", return_response: true, service_data: { aktion: el.dataset.pebsWgAktion, auftrag: el.dataset.pebsWgQ } });
      } catch (err) {
        PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
      }
      if (e) await PebsWeitergeben.fragenLaden(karte, e.quelle, true);
    }

    // Ab Assistent 1.68.0: Claude hat den Eintrag abgehakt (bzw. es ging nicht, bzw. es ist zurückgenommen)
    static erledigtHtml(k, x) {
      const r = x && x.erledigt;
      if (!r || !r.text) return "";
      const esc = PebsWeitergeben.esc;
      const zt = PebsWeitergeben.zeitText;
      if (r.zurueck) return `<div class="pebs-wg-erl pebs-wg-erl-zurueck"><ha-icon icon="mdi:undo-variant"></ha-icon><span>${esc(r.zurueck_text || "Abhaken zurückgenommen")} · ${esc(zt(r.zurueck))}</span></div>`;
      if (!r.ok) return `<div class="pebs-wg-erl pebs-wg-erl-fehler"><ha-icon icon="mdi:alert-circle-outline"></ha-icon><span>Nicht abgehakt: ${esc(r.text)}</span></div>`;
      return `<div class="pebs-wg-erl"><ha-icon icon="mdi:check-circle-outline"></ha-icon><span>${esc(String(r.text).replace(/\.\s*$/, ""))} – von Claude${r.zeit ? `, ${esc(zt(r.zeit))}` : ""}</span>`
        + `<button type="button" class="pebs-wg-knopf pebs-wg-leise" data-pebs-wg="erledigt-zurueck" data-pebs-wg-k="${k}" data-pebs-wg-q="${esc(x.id)}" title="Den Eintrag wieder öffnen"><ha-icon icon="mdi:undo-variant"></ha-icon><span>Rückgängig</span></button></div>`;
    }

    static async erledigtZurueck(karte, el) {
      const k = el.dataset.pebsWgK;
      const e = karte.__pebsWg && karte.__pebsWg.get(k);
      el.disabled = true;
      try {
        const r = await karte._hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "auftrag", return_response: true, service_data: { aktion: "erledigt_zurueck", auftrag: el.dataset.pebsWgQ } });
        const a = (r && r.response) || {};
        if (!a.ok) throw new Error(a.fehler || "Zurücknehmen ging nicht.");
        PebsWeitergeben.hinweise.set(k, { text: a.text || "Zurückgenommen.", zeit: Date.now() });
      } catch (err) {
        PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
      } finally {
        el.disabled = false;
      }
      if (e) await PebsWeitergeben.fragenLaden(karte, e.quelle, true);
    }

    // Kurze Rückmeldung am Knopf (ist er inzwischen neu gezeichnet, am neuen)
    static meldung(karte, el, text, ok = true) {
      const w = karte.shadowRoot;
      if (el && !el.isConnected && w && typeof w.querySelector === "function") {
        el = w.querySelector(`[data-pebs-wg="${el.dataset.pebsWg}"][data-pebs-wg-k="${el.dataset.pebsWgK}"]`) || el;
      }
      if (!el || !el.isConnected) return;
      if (el.__pebsWgVorher === undefined) el.__pebsWgVorher = el.innerHTML;
      el.innerHTML = `<ha-icon icon="${ok ? "mdi:check" : "mdi:alert-circle-outline"}"></ha-icon><span>${PebsWeitergeben.esc(text)}</span>`;
      el.classList.toggle("pebs-wg-ok", !!ok);
      el.classList.toggle("pebs-wg-fehler", !ok);
      clearTimeout(el.__pebsWgUhr);
      el.__pebsWgUhr = setTimeout(() => {
        el.innerHTML = el.__pebsWgVorher;
        el.__pebsWgVorher = undefined;
        el.classList.remove("pebs-wg-ok", "pebs-wg-fehler");
      }, 2500);
    }

    static navigieren(pfad) {
      if (!pfad) return;
      if (/^https?:/i.test(pfad)) {
        window.open(pfad, "_blank", "noopener");
        return;
      }
      window.history.pushState(null, "", pfad);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }

    static esc(s) {
      return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
  }
  PebsWeitergeben.FA_KARTE = "familienaufgaben-karte";
  PebsWeitergeben.SPEICHER = "pebs-weitergeben-aufgaben";
  PebsWeitergeben.OFFEN = ["geplant", "faellig", "laeuft"];
  PebsWeitergeben.liste = null;
  PebsWeitergeben.fragenCache = new Map(); // Herkunft → { zeit, liste, darf, sofort, naechster, laedt, karten, uhr }
  PebsWeitergeben.hinweise = new Map(); // Schlüssel → Hinweis nach dem Senden
  PebsWeitergeben.neuGezeigt = new Set(); // Antworten, die beim Zeigen neu waren (bleiben bis zum Neuladen markiert)
  PebsWeitergeben.CLAUDE_SENSOR = "sensor.pebs_assistent_in_arbeit"; // Zahlen der Fragen an Claude (Assistent ab 1.97.0)
  PebsWeitergeben.STIL = `.pebs-claude-zahl { display:inline-flex; align-items:center; justify-content:center; gap:2px; box-sizing:border-box;
      min-width:20px; height:20px; padding:0 6px 0 4px; margin-inline-start:6px; border-radius:10px; font-size:12px; font-weight:600; line-height:1;
      letter-spacing:0; vertical-align:middle; flex:none; white-space:nowrap; background:var(--accent-color, #ff9800); color:var(--text-accent-color, #fff); }
    .pebs-claude-zahl ha-icon { --mdc-icon-size:13px; width:13px; height:13px; display:inline-flex; flex:none; margin:0; color:inherit; }
    .pebs-wg { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin:8px 0 2px; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf { all:unset; box-sizing:border-box; display:inline-flex; align-items:center; gap:5px; min-height:30px;
      padding:4px 12px; margin:0; border-radius:16px; border:1px solid var(--divider-color, #ddd); font:inherit; font-size:.85rem; line-height:1.2;
      white-space:nowrap; color:var(--primary-color, #03a9f4); background:transparent; cursor:pointer; -webkit-user-select:none; user-select:none; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf ha-icon { --mdc-icon-size:18px; width:18px; height:18px; display:inline-flex; flex:none; margin:0; color:inherit; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf:hover { background:rgba(var(--rgb-primary-color, 3, 169, 244), .08); }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf[disabled] { opacity:.55; cursor:progress; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf.pebs-wg-ok { color:var(--success-color, #43a047); border-color:currentColor; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf.pebs-wg-fehler { color:var(--error-color, #db4437); border-color:currentColor; white-space:normal; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf.pebs-wg-leise { color:var(--secondary-text-color, #727272); }
    .pebs-wg.pebs-wg-kompakt { margin:6px 0 0; gap:4px; }
    .pebs-wg.pebs-wg-kompakt .pebs-wg-knopf.pebs-wg-knopf { min-height:26px; padding:2px 9px; font-size:.78rem; }
    .pebs-wg.pebs-wg-kompakt .pebs-wg-knopf.pebs-wg-knopf ha-icon { --mdc-icon-size:16px; width:16px; height:16px; }
    .pebs-wg .pebs-wg-unten { flex-basis:100%; min-width:0; display:flex; flex-direction:column; gap:6px; }
    .pebs-wg .pebs-wg-unten:empty { display:none; }
    .pebs-wg .pebs-wg-angelegt { display:flex; align-items:center; gap:6px; font-size:.82rem; color:var(--secondary-text-color, #727272); }
    .pebs-wg .pebs-wg-angelegt ha-icon { --mdc-icon-size:16px; width:16px; height:16px; display:inline-flex; flex:none; margin:0; color:var(--success-color, #43a047); }
    .pebs-wg .pebs-wg-angelegt a { color:var(--primary-color, #03a9f4); cursor:pointer; text-decoration:none; }
    .pebs-wg .pebs-wg-klein { font-size:.78rem; line-height:1.35; color:var(--secondary-text-color, #727272); }
    .pebs-wg .pebs-wg-form { display:flex; flex-direction:column; gap:6px; padding:8px; border:1px solid var(--divider-color, #ddd); border-radius:10px; }
    .pebs-wg .pebs-wg-form textarea { box-sizing:border-box; width:100%; min-height:54px; resize:vertical; margin:0; font:inherit; font-size:.9rem;
      padding:6px 8px; border-radius:8px; border:1px solid var(--divider-color, #ddd); background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
    .pebs-wg .pebs-wg-form select { box-sizing:border-box; max-width:100%; margin:0; font:inherit; font-size:.85rem; padding:4px 6px; border-radius:8px;
      border:1px solid var(--divider-color, #ddd); background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
    .pebs-wg .pebs-wg-zeile { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
    .pebs-wg .pebs-wg-auftrag { border:1px solid var(--divider-color, #ddd); border-radius:10px; padding:6px 10px; font-size:.88rem; line-height:1.4; }
    .pebs-wg .pebs-wg-auftrag.pebs-wg-neu { border-color:var(--success-color, #43a047); }
    .pebs-wg .pebs-wg-q, .pebs-wg .pebs-wg-a { display:flex; align-items:flex-start; gap:8px; }
    .pebs-wg .pebs-wg-q > div, .pebs-wg .pebs-wg-a > div { min-width:0; flex:1; }
    .pebs-wg .pebs-wg-a { margin-top:6px; padding-top:6px; border-top:1px dashed var(--divider-color, #ddd); }
    .pebs-wg .pebs-wg-q > ha-icon, .pebs-wg .pebs-wg-a > ha-icon { --mdc-icon-size:18px; width:18px; height:18px; display:inline-flex; flex:none; margin:1px 0 0; color:var(--secondary-text-color, #727272); }
    .pebs-wg .pebs-wg-a > ha-icon { color:var(--primary-color, #03a9f4); }
    .pebs-wg .pebs-wg-text { white-space:pre-line; overflow-wrap:anywhere; }
    .pebs-wg .pebs-wg-auftrag .pebs-wg-zeile { margin-top:4px; }
    .pebs-wg .pebs-wg-auftrag .pebs-wg-form.pebs-wg-antwort { margin-top:6px; }
    .pebs-wg .pebs-wg-erl { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-top:6px; padding:4px 8px; border-radius:8px;
      font-size:.85rem; line-height:1.35; background:rgba(67, 160, 71, .1); }
    .pebs-wg .pebs-wg-erl > span { flex:1; min-width:160px; overflow-wrap:anywhere; }
    .pebs-wg .pebs-wg-erl > ha-icon { --mdc-icon-size:18px; width:18px; height:18px; display:inline-flex; flex:none; margin:0; color:var(--success-color, #43a047); }
    .pebs-wg .pebs-wg-erl.pebs-wg-erl-fehler { background:rgba(219, 68, 55, .08); }
    .pebs-wg .pebs-wg-erl.pebs-wg-erl-fehler > ha-icon { color:var(--error-color, #db4437); }
    .pebs-wg .pebs-wg-erl.pebs-wg-erl-zurueck { background:transparent; padding-left:0; color:var(--secondary-text-color, #727272); }
    .pebs-wg .pebs-wg-erl.pebs-wg-erl-zurueck > ha-icon { color:inherit; }
    @media print { .pebs-wg { display:none !important; } }`;
  // ------------------------------------------------------------------ Ende „Weitergeben“

  // ------------------------------------------------------------------ Verbund (gleich in allen peBs-Karten)
  // peBs-Verbund: Unter jedem Eintrag (Meldung, Hinweis, Aufgabe, Frage …) steht eingeklappt eine Kurzzeile „Dazu in
  // anderen Integrationen: …“ – was die Zentrale im peBs Assistenten (Dienst zusammenhang, ab Assistent 1.69.0) zu
  // diesem Eintrag in den anderen peBs-Integrationen findet: dieselbe Sache dort (mit Stand), Buchungen, Bestellungen,
  // Dokumente, Mails, Claude-Fragen und Aufgaben. Antippen klappt alles auf, „Öffnen“ springt zum Eintrag. Wurde
  // dieselbe Sache woanders erledigt, steht darunter „Erledigt in … am …“. Ohne die Zentrale fehlt die Zeile; findet
  // sie nichts, auch.
  // Karte: PebsVerbund.html(karte, { herkunft, id, schluessel, bezuege }) gibt die Zeile als HTML zurück – herkunft =
  // Domain der Integration, id = Kennung des Eintrags dort, schluessel = Schlüssel aus „Weitergeben“
  // (PebsWeitergeben.schluessel, daran hängen Claude-Fragen und Aufgaben), bezuege = Liste „art:wert“ (buchung:…,
  // vertrag:…, bestellnr:…, vertragsnr:…, paperless:…, mail:…; Beschreibung in docs/verbund.md im Repo
  // peBs-Assistent). Die Kurzzeilen aller gezeigten Einträge holt der Baustein gesammelt mit einem Aufruf kurz nach
  // dem Zeichnen (gemerkt PebsVerbund.MERKEN_MS), das Aufgeklappte beim Antippen. Er zeichnet nur seine eigene Zeile
  // neu – die Karte muss dafür nichts tun. Klicks fängt er an this.shadowRoot ab (Erfassungsphase).
  // Buchungen an Ort und Stelle (ab 02.01.2027, statt Sprung in die Kontoauszüge): PebsVerbund.buchungen(karte, id, filter,
  // text) gibt eine Zeile „Buchungen: <text>“ zurück, die beim Antippen die Buchungen aus peBs Kontoauszüge darunter zeigt –
  // filter wie im Dienst „buchungen“ (suche, ids, vertraege …). Fehlt peBs Kontoauszüge, fehlt die Zeile.
  class PebsVerbund {
    static html(karte, e) {
      if (!karte || !e || !e.herkunft || !e.id || !PebsVerbund.da(karte)) return "";
      const k = PebsVerbund.schluessel(e);
      PebsVerbund.eintraege.set(k, {
        herkunft: String(e.herkunft), id: String(e.id), schluessel: e.schluessel ? String(e.schluessel) : "",
        bezuege: (Array.isArray(e.bezuege) ? e.bezuege : []).map(String).slice(0, 80),
      });
      PebsVerbund.binden(karte);
      PebsVerbund.planen(karte, k);
      return `<div class="pebs-vb" data-pebs-vb="${k}">${PebsVerbund.zeile(k)}</div>`;
    }

    static da(karte) {
      const s = karte && karte._hass && karte._hass.services;
      return !!(s && s.pebs_assistent && s.pebs_assistent.zusammenhang);
    }

    static schluessel(e) {
      const s = `${e.herkunft}|${e.id}`;
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i += 1) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return `v${h.toString(36)}`;
    }

    // Kurzzeile (zugeklappt) bzw. alles (aufgeklappt)
    static zeile(k) {
      const esc = PebsVerbund.esc;
      const r = PebsVerbund.cache.get(k);
      if (!r || !r.daten) return "";
      const d = r.daten;
      const erledigt = d.erledigt && d.erledigt.text
        ? `<div class="pebs-vb-erledigt"><ha-icon icon="mdi:check-circle-outline"></ha-icon><span>${esc(d.erledigt.text)}</span></div>` : "";
      if (!d.anzahl) return erledigt;
      const auf = PebsVerbund.offen.has(k);
      const kopf = `<div class="pebs-vb-kopf" data-pebs-vb-auf="${k}"${PebsKlappen.kopf(auf, true)} role="button" tabindex="0" title="${auf ? "Zuklappen" : "Alles zeigen, was die anderen peBs-Integrationen dazu wissen"}">`
        + `<ha-icon icon="mdi:link-variant"></ha-icon><span><b>Dazu in anderen Integrationen:</b> ${esc(d.kurz || `${d.anzahl} Treffer`)}</span></div>`;
      return kopf + erledigt + (auf ? `<div class="pebs-vb-inhalt">${PebsVerbund.voll(k)}</div>${PebsKlappen.fuss(`data-pebs-vb-auf="${k}"`)}` : "");
    }

    // Zeile „Buchungen“, die sich an Ort und Stelle öffnet
    static buchungen(karte, id, filter, text = "") {
      if (!karte?._hass?.services?.pebs_kontoauszuege?.buchungen || !filter) return "";
      const k = `b${PebsVerbund.schluessel({ herkunft: "buchungen", id: `${id}|${JSON.stringify(filter)}` })}`;
      const alt = PebsVerbund.listen.get(k) || {};
      PebsVerbund.listen.set(k, { ...alt, filter, text, zeigen: alt.zeigen || 25 });
      PebsVerbund.binden(karte);
      return `<div class="pebs-vb pebs-vb-b" data-pebs-vb="${k}">${PebsVerbund.buchZeile(k)}</div>`;
    }

    static buchZeile(k) {
      const esc = PebsVerbund.esc;
      const e = PebsVerbund.listen.get(k);
      if (!e) return "";
      const auf = PebsVerbund.offen.has(k);
      const kopf = `<div class="pebs-vb-kopf" data-pebs-vb-auf="${k}"${PebsKlappen.kopf(auf, true)} role="button" tabindex="0" aria-expanded="${auf}"><ha-icon icon="mdi:bank-outline"></ha-icon><span><b>Buchungen:</b> ${esc(e.text || "aus den Kontoauszügen")}</span></div>`;
      if (!auf) return kopf;
      const r = e.r;
      const eur = (v) => `${Number(v || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
      const tag = (s) => String(s || "").slice(0, 10).split("-").reverse().join(".");
      const liste = (r && r.buchungen) || [];
      const innen = e.fehler ? `<div class="pebs-vb-klein">${esc(e.fehler)}</div>` : !r ? `<div class="pebs-vb-klein">Buchungen werden geladen …</div>`
        : liste.map((b) => {
          const fund = b.zweck_fund || {};
          return `<div class="pebs-vb-buchung"><div class="pebs-vb-btitel"><b>${esc(b.name_eigen || b.gegenpartei || "Buchung")}</b><b class="${b.betrag < 0 ? "minus" : "plus"}">${eur(b.betrag)}</b></div>`
            + `<div class="pebs-vb-klein">${tag(b.datum)} · ${esc(b.konto || "")} · ${esc(b.kategorie || "")}${b.umbuchung ? " · Umbuchung, zählt nicht mit" : ""}</div>`
            + `<div>${b.betrag > 0 ? "Absender" : "Empfänger"}: <b>${esc(b.empfaenger || b.gegenpartei || "nicht angegeben")}</b></div>`
            + (fund.text ? `<div class="pebs-vb-zweck">${esc(fund.text)}</div>` : "")
            + (b.zweck ? `<div class="${fund.text ? "pebs-vb-klein" : "pebs-vb-zweck"}">${esc(b.zweck)}</div>` : fund.text ? "" : `<div class="minus">Kein Verwendungszweck angegeben</div>`)
            + (b.notiz ? `<div class="pebs-vb-klein">Notiz: ${esc(b.notiz)}</div>` : "") + "</div>";
        }).join("") || `<div class="pebs-vb-klein">Keine passende Buchung in den Kontoauszügen gefunden.</div>`;
      const rest = r ? r.anzahl - liste.length : 0;
      return `${kopf}<div class="pebs-vb-inhalt">${innen}${rest > 0 ? `<div><button type="button" class="pebs-vb-mehr" data-pebs-vb-mehr="${k}" data-pebs-weiter>Weitere ${Math.min(50, rest)} von ${rest} zeigen</button></div>` : ""}</div>${PebsKlappen.fuss(`data-pebs-vb-auf="${k}"`)}`;
    }

    static async buchLaden(karte, k) {
      const e = PebsVerbund.listen.get(k);
      if (!e || !karte?._hass) return;
      try {
        const w = await karte._hass.callWS({ type: "call_service", domain: "pebs_kontoauszuege", service: "buchungen", service_data: { sortierung: "datum_ab", ...e.filter, pro_seite: e.zeigen }, return_response: true });
        PebsVerbund.listen.set(k, { ...PebsVerbund.listen.get(k), r: (w && w.response) || { buchungen: [], anzahl: 0 }, fehler: "" });
      } catch (x) {
        PebsVerbund.listen.set(k, { ...PebsVerbund.listen.get(k), fehler: `Buchungen nicht geladen: ${x.message || x}` });
      }
      PebsVerbund.zeichnen(k);
    }

    // Treffer aus den Kontoauszügen: statt „Öffnen“ die Buchung bzw. die Zahlungen des Vertrags gleich dort
    static buchTreffer(t) {
      const q = new URLSearchParams(String(t.link?.pfad || "").split("?")[1] || "");
      const suche = q.get("pebs_suche"), vertrag = q.get("pebs_vertrag");
      const karte = PebsVerbund.karteZuletzt || [...PebsVerbund.karten][0];
      if ((!suche && !vertrag) || !/kontoausz/i.test(t.domain || "") && !vertrag) return "";
      return PebsVerbund.buchungen(karte, `treffer:${suche || vertrag}`, suche ? { suche } : { vertraege: [vertrag] }, suche ? "diese Buchung ganz" : "alle Zahlungen dieses Vertrags");
    }

    static voll(k) {
      const esc = PebsVerbund.esc;
      const r = PebsVerbund.cache.get(k);
      const v = r && r.voll;
      if (!v) return `<div class="pebs-vb-klein">${r && r.vollFehler ? esc(r.vollFehler) : "Wird geladen …"}</div>`;
      const gruppen = v.gruppen || [];
      if (!gruppen.length) return `<div class="pebs-vb-klein">Nichts mehr gefunden.</div>`;
      return gruppen.map((g) => `<div class="pebs-vb-gruppe"><div class="pebs-vb-gname">${g.icon ? `<ha-icon icon="${esc(g.icon)}"></ha-icon>` : ""}${esc(g.name || g.domain || "")}</div>`
        + (g.treffer || []).map((t) => {
          const stand = t.status_text ? `<span class="pebs-vb-stand${t.status && t.status !== "offen" ? " zu" : ""}">${esc(t.status_text)}</span>` : "";
          const buch = PebsVerbund.buchTreffer({ ...t, domain: g.domain || t.domain || "" });
          const link = !buch && t.link && t.link.pfad ? `<a href="#" data-pebs-vb-link="${esc(t.link.pfad)}" title="Dort öffnen">Öffnen</a>` : "";
          return `<div class="pebs-vb-treffer"><div class="pebs-vb-titel">${esc(t.titel || "")}${stand}${link}</div>${t.text ? `<div class="pebs-vb-text">${esc(t.text)}</div>` : ""}${buch}</div>`;
        }).join("") + "</div>").join("");
    }

    // Kurzzeilen gesammelt holen: alle Einträge der Karte ohne frische Antwort mit einem Aufruf
    static planen(karte, k) {
      const r = PebsVerbund.cache.get(k);
      if (r && (r.laedt || Date.now() - r.zeit < PebsVerbund.MERKEN_MS)) return;
      PebsVerbund.wartend.add(k);
      PebsVerbund.karteZuletzt = karte;
      clearTimeout(PebsVerbund.uhr);
      PebsVerbund.uhr = setTimeout(() => PebsVerbund.laden(), 80);
    }

    static async laden() {
      const karte = PebsVerbund.karteZuletzt;
      const hass = karte && karte._hass;
      const keys = [...PebsVerbund.wartend].slice(0, 120);
      PebsVerbund.wartend.clear();
      if (!hass || typeof hass.callWS !== "function" || !keys.length) return;
      const liste = keys.map((k) => ({ ref: k, ...PebsVerbund.eintraege.get(k) })).filter((e) => e.herkunft);
      keys.forEach((k) => PebsVerbund.cache.set(k, { ...(PebsVerbund.cache.get(k) || {}), laedt: true, zeit: Date.now() }));
      let antwort = null;
      try {
        const w = await hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "zusammenhang", service_data: { eintraege: liste }, return_response: true });
        antwort = (w && w.response && w.response.eintraege) || {};
      } catch (x) {
        antwort = {};
      }
      keys.forEach((k) => {
        const alt = PebsVerbund.cache.get(k) || {};
        PebsVerbund.cache.set(k, { ...alt, laedt: false, zeit: Date.now(), daten: antwort[k] || { anzahl: 0 }, voll: alt.voll && antwort[k] ? alt.voll : null });
        PebsVerbund.zeichnen(k);
      });
    }

    static async vollLaden(karte, k) {
      const hass = karte && karte._hass;
      const e = PebsVerbund.eintraege.get(k);
      if (!hass || !e) return;
      try {
        const w = await hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "zusammenhang", service_data: { eintraege: [{ ref: k, ...e }], voll: true }, return_response: true });
        const d = w && w.response && w.response.eintraege && w.response.eintraege[k];
        const alt = PebsVerbund.cache.get(k) || {};
        PebsVerbund.cache.set(k, { ...alt, daten: d || alt.daten, voll: d || { gruppen: [] }, vollFehler: "", zeit: Date.now() });
      } catch (x) {
        const alt = PebsVerbund.cache.get(k) || {};
        PebsVerbund.cache.set(k, { ...alt, vollFehler: `Nicht geladen: ${x.message || x}` });
      }
      PebsVerbund.zeichnen(k);
    }

    // nur die eigene Zeile neu zeichnen – in allen Karten, die sie zeigen
    static zeichnen(k) {
      for (const karte of PebsVerbund.karten) {
        const w = karte.shadowRoot;
        if (!w || typeof w.querySelectorAll !== "function") continue;
        w.querySelectorAll(`[data-pebs-vb="${k}"]`).forEach((el) => { el.innerHTML = PebsVerbund.listen.has(k) ? PebsVerbund.buchZeile(k) : PebsVerbund.zeile(k); });
      }
    }

    static binden(karte) {
      PebsVerbund.karten.add(karte);
      const w = karte.shadowRoot;
      if (!w || typeof w.addEventListener !== "function") return;
      if (!w.__pebsVbBlatt) {
        try {
          w.__pebsVbBlatt = new CSSStyleSheet();
          w.__pebsVbBlatt.replaceSync(PebsVerbund.STIL);
        } catch (x) {
          w.__pebsVbBlatt = "ohne";
        }
      }
      if (w.__pebsVbBlatt !== "ohne" && Array.isArray(w.adoptedStyleSheets) && !w.adoptedStyleSheets.includes(w.__pebsVbBlatt)) {
        try {
          w.adoptedStyleSheets = [...w.adoptedStyleSheets, w.__pebsVbBlatt];
        } catch (x) {
          /* ohne eigenen Stil */
        }
      }
      if (w.__pebsVbAn) return;
      w.__pebsVbAn = true;
      const handeln = (ev) => {
        const t = ev.target && ev.target.closest ? ev.target : null;
        if (!t) return;
        const link = t.closest("[data-pebs-vb-link]");
        const mehr = t.closest("[data-pebs-vb-mehr]");
        const auf = link || mehr ? null : t.closest("[data-pebs-vb-auf]");
        if (!link && !auf && !mehr) return;
        if (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ") return;
        ev.preventDefault();
        ev.stopPropagation();
        if (link) {
          PebsVerbund.navigieren(link.dataset.pebsVbLink);
          return;
        }
        if (mehr) {
          const e = PebsVerbund.listen.get(mehr.dataset.pebsVbMehr);
          if (e) e.zeigen += 50;
          PebsVerbund.buchLaden(karte, mehr.dataset.pebsVbMehr);
          return;
        }
        const k = auf.dataset.pebsVbAuf;
        if (PebsVerbund.offen.has(k)) PebsVerbund.offen.delete(k);
        else {
          PebsVerbund.offen.add(k);
          const r = PebsVerbund.cache.get(k);
          if (PebsVerbund.listen.has(k)) PebsVerbund.buchLaden(karte, k);
          else if (!r || !r.voll) PebsVerbund.vollLaden(karte, k);
        }
        PebsVerbund.zeichnen(k);
      };
      w.addEventListener("click", handeln, true);
      w.addEventListener("keydown", handeln, true);
    }

    static navigieren(pfad) {
      if (!pfad) return;
      window.history.pushState(null, "", pfad);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }

    // nach einer eigenen Antwort (Erledigt, Ignorieren …): Kurzzeilen neu holen
    static vergessen() {
      PebsVerbund.cache.clear();
    }

    static esc(s) {
      return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
  }
  PebsVerbund.MERKEN_MS = 120000;
  PebsVerbund.eintraege = new Map(); // Schlüssel → { herkunft, id, schluessel, bezuege }
  PebsVerbund.cache = new Map(); // Schlüssel → { zeit, laedt, daten, voll, vollFehler }
  PebsVerbund.listen = new Map(); // Buchungen an Ort und Stelle: Schlüssel → { filter, text, zeigen, r, fehler }
  PebsVerbund.offen = new Set();
  PebsVerbund.wartend = new Set();
  PebsVerbund.karten = new Set();
  PebsVerbund.karteZuletzt = null;
  PebsVerbund.uhr = null;
  PebsVerbund.STIL = `.pebs-vb { margin:6px 0 0; font-size:.85rem; line-height:1.35; }
    .pebs-vb:empty { display:none; }
    .pebs-vb .pebs-vb-kopf { min-height:34px; box-sizing:border-box; }
    .pebs-vb .pebs-vb-buchung { padding:5px 0; border-bottom:1px solid var(--divider-color, #ddd); overflow-wrap:anywhere; color:var(--primary-text-color, #212121); }
    .pebs-vb .pebs-vb-btitel { display:flex; justify-content:space-between; gap:10px; }
    .pebs-vb .pebs-vb-btitel .minus, .pebs-vb .minus { color:var(--error-color, #db4437); } .pebs-vb .plus { color:var(--success-color, #43a047); }
    .pebs-vb .pebs-vb-zweck { color:var(--info-color, #039be5); font-weight:500; }
    .pebs-vb .pebs-vb-mehr { font:inherit; font-size:.8rem; border:1px solid var(--divider-color, #ddd); border-radius:14px; padding:4px 10px; cursor:pointer;
      background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
    .pebs-vb .pebs-vb-kopf { display:flex; align-items:center; gap:6px; padding:5px 8px; border-radius:8px; cursor:pointer;
      border:1px dashed var(--divider-color, #ddd); color:var(--secondary-text-color, #727272); -webkit-user-select:none; user-select:none; }
    .pebs-vb .pebs-vb-kopf:hover { background:rgba(var(--rgb-primary-color, 3, 169, 244), .06); }
    .pebs-vb .pebs-vb-kopf:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
    .pebs-vb .pebs-vb-kopf b { color:var(--primary-text-color, #212121); font-weight:600; }
    .pebs-vb .pebs-vb-kopf > span { flex:1; min-width:0; overflow-wrap:anywhere; }
    .pebs-vb ha-icon { --mdc-icon-size:16px; width:16px; height:16px; display:inline-flex; flex:none; margin:1px 0 0; }
    .pebs-vb .pebs-vb-kopf > ha-icon:first-child { color:var(--primary-color, #03a9f4); }
    .pebs-vb .pebs-vb-erledigt { display:flex; align-items:center; gap:6px; margin:4px 2px 0; color:var(--success-color, #43a047); font-size:.82rem; }
    .pebs-vb .pebs-vb-inhalt { margin:4px 0 0 10px; padding-left:10px; border-left:2px solid var(--divider-color, #ddd); display:flex; flex-direction:column; gap:8px; }
    .pebs-vb .pebs-vb-gname { display:flex; align-items:center; gap:5px; font-weight:600; font-size:.8rem; color:var(--secondary-text-color, #727272);
      text-transform:none; margin-bottom:2px; }
    .pebs-vb .pebs-vb-treffer { padding:3px 0; }
    .pebs-vb .pebs-vb-titel { display:flex; flex-wrap:wrap; align-items:baseline; gap:6px; color:var(--primary-text-color, #212121); overflow-wrap:anywhere; }
    .pebs-vb .pebs-vb-titel a { color:var(--primary-color, #03a9f4); text-decoration:none; font-size:.8rem; cursor:pointer; }
    .pebs-vb .pebs-vb-text { font-size:.8rem; color:var(--secondary-text-color, #727272); white-space:pre-line; overflow-wrap:anywhere; }
    .pebs-vb .pebs-vb-stand { font-size:.72rem; padding:0 6px; border-radius:8px; border:1px solid var(--warning-color, #ffa600); color:var(--warning-color, #ffa600); }
    .pebs-vb .pebs-vb-stand.zu { border-color:var(--success-color, #43a047); color:var(--success-color, #43a047); }
    .pebs-vb .pebs-vb-klein { font-size:.8rem; color:var(--secondary-text-color, #727272); }
    @media print { .pebs-vb { display:none !important; } }`;
  // ------------------------------------------------------------------ Ende „Verbund“

  // ------------------------------------------------------------------ Die Karte
  // ------------------------------------------------------------------ Auf- und Zuklappen (gleich in allen peBs-Karten)
  // Jeder aufklappbare Bereich (<details>) zeigt rechts in seiner Überschrift einen Doppelpfeil als Markierung: nach unten =
  // lässt sich aufklappen, nach oben = ist offen. Die ganze Zeile der Überschrift reagiert auf Tipp und Klick, ein Tipp auf
  // eine offene Überschrift klappt den Bereich wieder zu. Ist ein Bereich offen, steht an seinem Ende die Zeile „Zuklappen“
  // mit Doppelpfeil nach oben – auch sie reagiert auf ganzer Breite. Danach rollt die Überschrift wieder ins Bild, falls sie
  // nach oben hinausgeschoben war. Am Aufbau der Karte ändert sich nichts: Pfeil und Zeile unten sind reine Gestaltung
  // (::after), der Tipp auf die Zeile unten wird an der Wurzel abgefangen; die Karte erfährt das Zuklappen wie gewohnt über
  // „toggle“. Ausnehmen: <details data-pebs-klapp="aus"> (z. B. Menüs, die nur wie ein Aufklapp-Bereich gebaut sind).
  // Bereiche mit eigenem Verfahren (die Karte merkt sich selbst, was offen ist, und zeichnet neu; ab 02.01.2027): In die Zeile
  // oben kommt ${PebsKlappen.kopf(offen)} – Doppelpfeil rechts, mit kopf(offen, true) steht davor „aufklappen“ bzw.
  // „zuklappen“, mit kopf(offen, false, true) sitzt der Pfeil oben (der aufgeklappte Inhalt steckt in derselben Zeile). Ans
  // Ende des offenen Bereichs kommt ${PebsKlappen.fuss(`data-aktion="…"`)} mit genau den data-Angaben der Zeile oben: eine
  // Zeile über die ganze Breite, die dasselbe auslöst; danach rollt die Zeile oben wieder ins Bild. Ein kleiner Knopf oder Link,
  // der darunter etwas aufklappt, bekommt ${PebsKlappen.kopfKlein(offen)}: kleiner Doppelpfeil hinter dem Text.
  // Einbinden: PebsKlappen.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  class PebsKlappen {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let k = PebsKlappen.gebunden.get(wurzel);
      if (!k) {
        k = new PebsKlappen(wurzel);
        PebsKlappen.gebunden.set(wurzel, k);
      }
      return k;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsKlappen.stil());
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
      } catch (e) {
        return; // ältere Browser oder Tests ohne echtes DOM: ohne Pfeil und ohne Zeile unten
      }
      if (typeof wurzel.addEventListener !== "function") return;
      wurzel.addEventListener("click", (e) => this.klick(e));
      wurzel.addEventListener("click", (e) => this.fussKlick(e), true);
      wurzel.addEventListener("keydown", (e) => {
        if (e.defaultPrevented || (e.key !== "Enter" && e.key !== " ") || !e.target?.classList?.contains("pebs-klapp-fuss")) return;
        e.preventDefault();
        e.target.click();
      });
    }

    // Angaben für die Zeile oben eines Bereichs mit eigenem Verfahren
    static kopf(auf, wort = false, innen = false) {
      return ` data-pebs-kopf="${auf ? "auf" : "zu"}"${wort ? " data-pebs-wort" : ""}${innen ? " data-pebs-innen" : ""}`;
    }

    // kleiner Doppelpfeil hinter einem Knopf oder Link, der darunter etwas aufklappt
    static kopfKlein(auf) {
      return ` data-pebs-auf="${auf ? "auf" : "zu"}"`;
    }

    // Zeile „Zuklappen“ unten; angaben = dieselben data-Angaben wie in der Zeile oben
    static fuss(angaben, text = "Zuklappen") {
      return `<div class="pebs-klapp-fuss" role="button" tabindex="0" ${angaben}>${text}</div>`;
    }

    // Tipp auf „Zuklappen“ unten: Die Karte klappt selbst zu (gleiche data-Angaben) – hier rollt nur die Zeile oben ins Bild
    fussKlick(e) {
      const f = e.target?.closest?.(".pebs-klapp-fuss");
      if (!f || typeof requestAnimationFrame !== "function") return;
      const daten = [...f.attributes].filter((a) => a.name.startsWith("data-") && !/^data-pebs-(kopf|auf|wort|innen|weiter)$/.test(a.name));
      if (!daten.length) return;
      const passt = (el) => daten.every((a) => el.getAttribute(a.name) === a.value);
      const wahl = daten.map((a) => `[${a.name}]`).join("");
      const zeigen = (rest) => {
        const kopf = [...this.wurzel.querySelectorAll(`[data-pebs-kopf]${wahl}, [data-pebs-auf]${wahl}`)].find(passt);
        if (kopf && (kopf.getAttribute("data-pebs-kopf") || kopf.getAttribute("data-pebs-auf")) === "zu") {
          if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) return PebsPosition.zeigen(kopf);
          const r = kopf.getBoundingClientRect();
          const hoehe = window.innerHeight || document.documentElement.clientHeight;
          if (r.top < 64 || r.top > hoehe - 40) kopf.scrollIntoView({ block: "center", behavior: "auto" });
        } else if (rest) setTimeout(() => zeigen(rest - 1), 120);
      };
      requestAnimationFrame(() => requestAnimationFrame(() => zeigen(5)));
    }

    // Ein Klick, der den Bereich selbst trifft (nicht seinen Inhalt), und zwar in der Zeile ganz unten
    klick(e) {
      const d = e.target;
      if (!d || d.localName !== "details" || !d.open || d.getAttribute("data-pebs-klapp") === "aus") return;
      if (!PebsKlappen.inZeileUnten(d, e.clientY)) return;
      e.preventDefault();
      d.open = false;
      const kopf = d.querySelector(":scope > summary") || d;
      const zeigen = () => {
        const r = kopf.getBoundingClientRect();
        const hoehe = window.innerHeight || document.documentElement.clientHeight;
        if (r.top < 64 || r.bottom > hoehe) kopf.scrollIntoView({ block: "center", behavior: "auto" });
      };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(zeigen);
      else zeigen();
    }

    static inZeileUnten(d, y) {
      const r = d.getBoundingClientRect();
      let hoehe = 40, rand = 0;
      try {
        const zeile = getComputedStyle(d, "::after"), eigen = getComputedStyle(d);
        const px = (v) => parseFloat(v) || 0;
        hoehe = (px(zeile.height) || 20) + px(zeile.paddingTop) + px(zeile.paddingBottom) + px(zeile.borderTopWidth);
        rand = px(eigen.paddingBottom) + px(eigen.borderBottomWidth);
      } catch (e) {
        /* dann mit den üblichen Maßen */
      }
      return y >= r.bottom - rand - hoehe - 1 && y <= r.bottom;
    }

    static pfeil(pfad) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#8a8a8a" d="${pfad}"/></svg>`;
      return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    }

    static stil() {
      const K = `details:not([data-pebs-klapp="aus"])`;
      const runter = PebsKlappen.pfeil("M16.59,5.59L18,7L12,13L6,7L7.41,5.59L12,10.17L16.59,5.59M16.59,11.59L18,13L12,19L6,13L7.41,11.59L12,16.17L16.59,11.59Z");
      const hoch = PebsKlappen.pfeil("M7.41,18.41L6,17L12,11L18,17L16.59,18.41L12,13.83L7.41,18.41M7.41,12.41L6,11L12,5L18,11L16.59,12.41L12,7.83L7.41,12.41Z");
      return `
        ${K} > summary { cursor: pointer; list-style: none; position: relative; box-sizing: border-box; padding-right: 30px;
          min-height: 28px; -webkit-tap-highlight-color: transparent; }
        ${K} > summary::-webkit-details-marker { display: none; }
        ${K} > summary::marker { content: ""; }
        ${K} > summary::after { content: ""; position: absolute; right: 4px; top: 50%; width: 22px; height: 22px;
          margin: -11px 0 0; padding: 0; border: 0; transform: none; background: ${runter} center / 22px 22px no-repeat; }
        ${K}[open] > summary::after { background-image: ${hoch}; }
        ${K}[open]::after { content: "Zuklappen"; display: block; box-sizing: content-box; height: 20px; line-height: 20px;
          margin: 8px 0 0; padding: 10px 30px 10px 4px; border-top: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3));
          color: var(--secondary-text-color, #727272); font-size: 13px; font-weight: 400; text-align: left; cursor: pointer;
          background: ${hoch} right 4px center / 22px 22px no-repeat; -webkit-tap-highlight-color: transparent; }
        [data-pebs-kopf] { position: relative; box-sizing: border-box; cursor: pointer; padding-right: 34px !important;
          -webkit-tap-highlight-color: transparent; }
        [data-pebs-kopf][data-pebs-innen] { padding-right: 0 !important; }
        [data-pebs-kopf]::after { content: ""; position: absolute; right: 6px; top: 50%; width: 22px; height: 22px; margin: -11px 0 0;
          padding: 0; border: 0; transform: none; background: #8a8a8a; pointer-events: none;
          -webkit-mask: ${runter} center / 22px 22px no-repeat; mask: ${runter} center / 22px 22px no-repeat; }
        [data-pebs-kopf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
        [data-pebs-kopf][data-pebs-innen]::after { top: 10px; margin: 0; }
        [data-pebs-kopf][data-pebs-wort] { padding-right: 112px !important; }
        [data-pebs-kopf][data-pebs-wort]::before { content: "aufklappen"; position: absolute; right: 31px; top: 50%; height: 20px;
          margin: -10px 0 0; line-height: 20px; font-size: 12px; font-weight: 600; color: var(--primary-color, #03a9f4);
          white-space: nowrap; pointer-events: none; }
        [data-pebs-kopf="auf"][data-pebs-wort]::before { content: "zuklappen"; }
        [data-pebs-kopf][data-pebs-wort]::after { background: var(--primary-color, #03a9f4); }
        [data-pebs-auf]::after { content: ""; display: inline-block; flex: none; width: 16px; height: 16px; margin: 0 -2px 0 4px; padding: 0;
          border: 0; vertical-align: -3px; background: currentColor; -webkit-mask: ${runter} center / 16px 16px no-repeat;
          mask: ${runter} center / 16px 16px no-repeat; }
        [data-pebs-auf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
        :is(.kpi, .kachel)[data-pebs-auf] { position: relative; }
        :is(.kpi, .kachel)[data-pebs-auf]::after { position: absolute; top: 7px; right: 8px; margin: 0; background: #8a8a8a; }
        .pebs-klapp-fuss { display: block; box-sizing: border-box; width: 100%; margin: 8px 0 2px; padding: 8px 34px 8px 10px;
          min-height: 36px; line-height: 20px; border: 0; border-radius: 8px; font-size: 13px; font-weight: 600; text-align: left;
          color: var(--secondary-text-color, #727272); cursor: pointer; user-select: none; -webkit-user-select: none;
          background: ${hoch} right 6px center / 22px 22px no-repeat rgba(127, 127, 127, 0.14);
          -webkit-tap-highlight-color: transparent; }
        @media (max-width: 480px) {
          [data-pebs-kopf][data-pebs-wort] { padding-right: 34px !important; }
          [data-pebs-kopf][data-pebs-wort]::before { display: none; }
        }
      `;
    }
  }
  PebsKlappen.gebunden = new WeakMap();
  // ------------------------------------------------------------------ Ende „Auf- und Zuklappen“

  // ------------------------------------------------------------------ Fragezeichen und Zahnrad (gleich in allen peBs-Karten)
  // Über der Karte steht rechts außen eine schmale Zeile mit zwei Zeichen: Fragezeichen = Erklärungen (grün umrandet),
  // Zahnrad = Einstellungen (blau umrandet). Nur die Zeichen öffnen (nicht die Zeile, kein Pfeil nach unten); der Bereich
  // geht direkt darunter auf und schiebt die Karte nach unten. Oben und unten hat er je eine Zeile in der Rahmenfarbe mit
  // Pfeil nach oben, die auf ganzer Breite schließt. Die Erklärungen sind nach Abschnitten gegliedert (Balken über die
  // ganze Breite): „Zu den Einstellungen“ (nur solange sie offen sind), „Zum Reiter …“ (nur der gerade offene), „Allgemein“.
  // Muster: peBs FRITZ!Box-Infos 1.14.0 (Wünsche des Nutzers vom 30.12.2026); Stand des Bausteins: 30.12.2026.
  //
  // Einbinden (Karten, die alles neu zeichnen – shadowRoot.innerHTML = …):
  //   direkt nach dem Zeichnen, vor dem Anbinden der Klicks:
  //     PebsLeiste.zeichnen(this, { hilfe: () => [[titel, html], …], einst: () => html, geaendert: bool, neu: () => this._render() });
  //   hilfe  – Abschnitte der Erklärungen; leere fallen weg. Fehlt hilfe, gibt es kein Fragezeichen.
  //   einst  – eigene Einstellungen der Karte als HTML (wird in den blauen Bereich gesetzt). Fehlt einst, zeigt die Karte
  //            das Zahnrad nur, wenn „peBs Menü-Zahlen“ Schalter für sie hat (es fragt dann pebsEinstellungenPlatz() ab).
  //   einstHilfe – Erklärung zu den Einstellungen (HTML), steht bei offenen Einstellungen als erster Abschnitt.
  //   geaendert – oranger Punkt am Zahnrad (nicht gespeicherte Änderungen).
  //   schonen – true: Erklärungen und Einstellungen nur bei Änderung neu setzen, die Einstellungen nie, während darin
  //            getippt wird (für Karten, die nur Teile neu zeichnen und ihre Klicks an der Wurzel abfangen).
  //   neu    – zeichnet die Karte neu, wenn ein Bereich auf- oder zugeht. Fehlt neu (Karten, die ihr Gerüst nur einmal bauen),
  //            zeichnet nur der Baustein seine Zeile und Bereiche neu.
  //   In der Karte außerdem: pebsEinstellungenPlatz() { return PebsLeiste.platz(this); }
  // Der Baustein hält seine Zeile und die beiden Bereiche in einem eigenen Knoten und setzt ihn nach jedem Zeichnen wieder
  // an den Anfang – so überleben die Schalter von „peBs Menü-Zahlen“ das Neuzeichnen. Offen/zu merkt er sich selbst:
  // PebsLeiste.offen(karte, "einst" | "hilfe") und PebsLeiste.oeffnen(karte, name, auf = true, zeichnen = true).
  class PebsLeiste {
    static stand(karte) {
      return (karte._pl ||= { hilfe: false, einst: false, mz: 0, knoten: null, opt: {}, gebunden: false });
    }

    static offen(karte, name) { return !!PebsLeiste.stand(karte)[name === "hilfe" ? "hilfe" : "einst"]; }

    static oeffnen(karte, name, auf = true, zeichnen = true) {
      const p = PebsLeiste.stand(karte), n = name === "hilfe" ? "hilfe" : "einst";
      if (p[n] === !!auf) return;
      p[n] = !!auf;
      if (!zeichnen) return;
      if (typeof p.opt.neu === "function") p.opt.neu(); else PebsLeiste.zeichnen(karte, p.opt); // ohne „neu“ zeichnet nur der Baustein neu
    }

    // Für „peBs Menü-Zahlen“ (ab 2.14.0): Platz für seine Schalter, solange die Einstellungen offen sind
    static platz(karte) {
      const p = PebsLeiste.stand(karte), neu = !PebsLeiste.mzDa(p);
      p.mz = Date.now();
      if (neu && p.knoten) PebsLeiste.leiste(karte); // jetzt ist bekannt, dass es Schalter gibt: Zahnrad zeigen
      return p.einst && p.knoten ? p.knoten.querySelector("#pl-mz") : null;
    }

    static mzDa(p) { return Date.now() - p.mz < 20000; }

    static esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

    static bauen(karte) {
      const p = PebsLeiste.stand(karte);
      if (p.knoten) return p.knoten;
      const k = p.knoten = document.createElement("div");
      k.id = "pl";
      const zu = (name, icon, text) => `<div id="pl-${name}" class="pl pl-${name}" hidden><button type="button" class="pl-zu" data-pl="${name}-zu" title="${text} schließen"><ha-icon icon="${icon}"></ha-icon><span>${text}</span><i class="pl-version"></i><b>▴</b></button><div id="pl-${name}-inhalt" class="pl-inhalt"></div>${name === "einst" ? `<div id="pl-mz" class="pl-inhalt pl-mz"></div>` : ""}<button type="button" class="pl-zu unten" data-pl="${name}-zu" data-unten="1" title="${text} schließen"><b>▴</b>${text} schließen</button></div>`;
      k.innerHTML = `<style>${PebsLeiste.stil()}</style><div id="pl-leiste"></div>${zu("hilfe", "mdi:help-circle-outline", "Erklärungen")}${zu("einst", "mdi:cog-outline", "Einstellungen")}`;
      return k;
    }

    static binden(karte) {
      const p = PebsLeiste.stand(karte), w = karte.shadowRoot;
      if (p.gebunden || !w || typeof w.addEventListener !== "function") return;
      p.gebunden = true;
      w.addEventListener("click", (ev) => {
        const el = (ev.composedPath?.() || []).find((x) => x?.dataset?.pl);
        if (!el || !p.knoten?.contains(el)) return;
        ev.stopPropagation();
        const a = el.dataset.pl;
        if (a === "hilfe") PebsLeiste.oeffnen(karte, "hilfe", !p.hilfe);
        else if (a === "einst") PebsLeiste.oeffnen(karte, "einst", !p.einst);
        else if (a === "hilfe-zu" || a === "einst-zu") {
          PebsLeiste.oeffnen(karte, a.startsWith("hilfe") ? "hilfe" : "einst", false);
          // unten geschlossen: die Zeile mit den Zeichen wieder ins Bild holen (nur so weit wie nötig)
          if (el.dataset.unten) {
            const z = p.knoten.querySelector("#pl-leiste");
            if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) PebsPosition.zeigen(z);
          }
        }
      }, true);
    }

    static leiste(karte) {
      const p = PebsLeiste.stand(karte), o = p.opt, ziel = p.knoten.querySelector("#pl-leiste");
      const mitHilfe = typeof o.hilfe === "function", mitEinst = typeof o.einst === "function" || PebsLeiste.mzDa(p);
      if (!mitEinst && p.einst) p.einst = false;
      const html = !mitHilfe && !mitEinst ? "" : `<div class="pl-leiste">${mitHilfe ? `<button type="button" class="pl-knopf pl-k-hilfe${p.hilfe ? " an" : ""}" data-pl="hilfe" aria-expanded="${p.hilfe}" aria-label="Erklärungen" title="Erklärungen zu dem, was gerade offen ist"><ha-icon icon="mdi:help-circle-outline"></ha-icon></button>` : ""}${mitEinst ? `<button type="button" class="pl-knopf pl-k-einst${p.einst ? " an" : ""}" data-pl="einst" aria-expanded="${p.einst}" aria-label="Einstellungen" title="Einstellungen${o.geaendert ? " – nicht gespeicherte Änderungen" : ""}"><ha-icon icon="mdi:cog-outline"></ha-icon>${o.geaendert ? `<span class="pl-punkt">•</span>` : ""}</button>` : ""}</div>`;
      if (p.leisteHtml !== html) { ziel.innerHTML = html; p.leisteHtml = html; }
    }

    static zeichnen(karte, opt = {}) {
      const w = karte.shadowRoot;
      if (!w || typeof document === "undefined" || typeof w.insertBefore !== "function") return; // Tests ohne echtes DOM: ohne Zeile
      const p = PebsLeiste.stand(karte);
      p.opt = opt;
      const k = PebsLeiste.bauen(karte);
      PebsLeiste.binden(karte);
      if (w.firstChild !== k) w.insertBefore(k, w.firstChild);
      // Versionsnummer der Karte rechts in der Kopfzeile beider Bereiche (opt.version), statt unten in den Erklärungen
      k.querySelectorAll(".pl-version").forEach((v) => { const nr = opt.version || karte.pebsVersion; const s = nr ? `Version ${nr}` : ""; if (v.textContent !== s) v.textContent = s; });
      PebsLeiste.leiste(karte);
      const teil = (titel, html) => (html ? `<div class="pl-teil"><div class="pl-titel">${titel}</div>${html}</div>` : "");
      const hilfe = k.querySelector("#pl-hilfe"), einst = k.querySelector("#pl-einst");
      // zuerst die Einstellungen: Ihre Erklärung („Zu den Einstellungen“) kann dabei erst entstehen
      einst.hidden = !p.einst;
      const eigen = p.einst && typeof opt.einst === "function" ? opt.einst() || "" : "";
      const ziel = k.querySelector("#pl-einst-inhalt");
      // schonen: Bereich nur bei Änderung neu setzen und nie, während darin getippt wird (Karten, die nur Teile neu zeichnen)
      const aktiv = w.activeElement, tippt = opt.schonen && aktiv && ziel.contains(aktiv) && /^(INPUT|TEXTAREA|SELECT)$/.test(aktiv.tagName);
      if (!(opt.schonen && (tippt || p.einstHtml === eigen))) { ziel.innerHTML = eigen; p.einstHtml = eigen; }
      ziel.hidden = !eigen;
      const hilfeAuf = p.hilfe && typeof opt.hilfe === "function";
      hilfe.hidden = !hilfeAuf;
      const hilfeHtml = hilfeAuf
        ? (p.einst && opt.einstHilfe ? teil("Zu den Einstellungen", typeof opt.einstHilfe === "function" ? opt.einstHilfe() : opt.einstHilfe) : "")
          + (opt.hilfe() || []).filter(Boolean).map(([t, h]) => teil(t, h)).join("")
        : "";
      // schonen: Aufgeklapptes bleibt offen, solange sich der Text nicht ändert
      if (!(opt.schonen && p.hilfeHtml === hilfeHtml)) { k.querySelector("#pl-hilfe-inhalt").innerHTML = hilfeHtml; p.hilfeHtml = hilfeHtml; }
    }

    static stil() {
      const grund = "var(--card-background-color, var(--ha-card-background, #fff))";
      return `
        #pl { display: block; color: var(--primary-text-color); font-size: 14px; }
        .pl-leiste { display: flex; justify-content: flex-end; align-items: center; gap: 2px; min-height: 32px; padding: 0 8px; }
        .pl-knopf { position: relative; flex: none; display: flex; align-items: center; justify-content: center; width: 40px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--secondary-text-color); cursor: pointer; --mdc-icon-size: 20px; }
        .pl-knopf:hover, .pl-knopf:focus-visible { color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 10%, transparent); outline: none; }
        .pl-knopf.pl-k-einst.an { color: #1976d2; } .pl-knopf.pl-k-hilfe.an { color: var(--success-color, #43a047); }
        .pl-punkt { position: absolute; top: -2px; right: 4px; font-size: 20px; line-height: 1; color: var(--accent-color, #ff9800); }
        .pl { --pl-farbe: #1976d2; --pl-grund: color-mix(in srgb, var(--primary-text-color) 7%, ${grund}); --pl-kopf: color-mix(in srgb, var(--primary-text-color) 28%, ${grund});
          margin: 0 8px 8px; border: 2px solid var(--pl-farbe); border-radius: 12px; overflow: hidden; background: var(--pl-grund); color: var(--primary-text-color); }
        .pl[hidden], .pl-inhalt[hidden] { display: none; }
        .pl-hilfe { --pl-farbe: var(--success-color, #43a047); --pl-grund: color-mix(in srgb, var(--success-color, #43a047) 9%, ${grund}); --pl-kopf: color-mix(in srgb, var(--success-color, #43a047) 46%, ${grund}); }
        .pl-zu { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; margin: 0; padding: 2px 12px; border: 0; border-radius: 0; background: var(--pl-farbe); font: inherit; font-size: 13px; font-weight: 600; color: #fff; cursor: pointer; text-align: left; --mdc-icon-size: 16px; }
        .pl-zu span { flex: 1; min-width: 0; } .pl-zu .pl-version { flex: none; font-style: normal; font-weight: 400; font-size: 12px; opacity: .9; } .pl-zu b { flex: none; font-size: 13px; padding: 0 6px; }
        .pl-zu.unten { justify-content: center; font-weight: 500; } .pl-zu.unten b { padding: 0 6px 0 0; }
        .pl-inhalt { padding: 6px 12px 8px; } .pl-mz:empty { display: none; } .pl-inhalt:not([hidden]) + .pl-mz { border-top: 1px solid var(--divider-color); }
        .pl-titel { margin: 10px -12px 4px; padding: 6px 12px; background: var(--pl-kopf); font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--primary-text-color); }
        .pl-hilfe .pl-inhalt { padding-top: 0; } .pl-hilfe .pl-teil:first-child > .pl-titel { margin-top: 0; }
        .pl-einst #pl-einst-inhalt h3, .pl-einst #pl-einst-inhalt h4 { margin: 14px -12px 8px; padding: 6px 12px; background: var(--pl-kopf); font-size: 13.5px; font-weight: 700; display: flex; align-items: center; gap: 6px; }
        .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: -6px; }
        /* Einstellungen, die die Karte bisher als eigenen Kasten (.einst) in sich zeigte: ohne dessen Rahmen */
        #pl .pl-einst .einst { border: 0; border-radius: 0; padding: 0; margin: 0; background: none; }
        /* Einstellungen, die die Karte bisher als Fenster (.dialog) zeigte: hier ohne Kasten, Schatten und feste Breite */
        #pl .pl-einst .dialog { position: static; width: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; overflow: visible; transform: none; animation: none; }
        /* … oder als Kasten in der Kopfzeile (.panel.settings mit eigener Überschrift .p-title) */
        #pl .pl-einst .panel { max-width: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; }
        #pl .pl-einst .panel > .p-title:first-child { display: none; }
        /* Erklärungen als Zeilen – gleich, wie die Karte ihre zugeklappten Erklärungen baut (details.pebs-hilfe, .hilfe, .erkl …) */
        #pl .pl-hilfe details { margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; }
        #pl .pl-hilfe details + details { border-top: 1px solid color-mix(in srgb, var(--pl-farbe) 18%, transparent); }
        #pl .pl-hilfe details > summary { display: flex; align-items: center; gap: 6px; margin: 0; padding: 8px 0; font-size: 14px; font-weight: 400; color: var(--primary-text-color); cursor: pointer; list-style: none; }
        #pl .pl-hilfe details > summary::-webkit-details-marker { display: none; }
        #pl .pl-hilfe details > summary ha-icon { --mdc-icon-size: 18px; flex: none; color: var(--secondary-text-color); transform: none; }
        #pl .pl-hilfe details > summary .pebs-hilfe-pfeil, #pl .pl-hilfe details > summary .pfeil, #pl .pl-hilfe details > summary ha-icon[icon^="mdi:chevron"] { display: none; }
        #pl .pl-hilfe details > :not(summary) { font-size: 13.5px; line-height: 1.45; color: var(--primary-text-color); }
        #pl .pl-hilfe details ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
        #pl .pl-hilfe details p { margin: 6px 0 0; }
        /* Aufklappbare Zeilen hinterlegt: zugeklappt grau, aufgeklappt oben und unten in der Farbe des Bereichs (hellgrün bzw. hellblau) */
        .pl { --pl-zeile: color-mix(in srgb, var(--primary-text-color) 9%, var(--pl-grund)); --pl-zeile-offen: color-mix(in srgb, var(--pl-farbe) 26%, var(--pl-grund)); }
        #pl .pl details > summary { background-color: var(--pl-zeile); }
        #pl .pl details[open] > summary, #pl .pl details[open]::after { background-color: var(--pl-zeile-offen); }
        #pl .pl details[open]::after { border-top: 0; color: var(--primary-text-color); }
        #pl .pl-hilfe details > summary { margin: 0 -12px; padding: 4px 42px 4px 12px; min-height: 0; }
        #pl .pl-hilfe details > summary::after { right: 12px; }
        #pl .pl-hilfe details[open]::after { margin: 10px -12px 0; padding: 2px 42px 2px 12px; background-position: right 12px center; }
        #pl .pl-einst details[open]::after { padding-top: 2px; padding-bottom: 2px; }
        /* Keine feinen Trennlinien zwischen den Abschnitten der Einstellungen: Die Überschriften-Balken trennen schon */
        #pl .pl-einst #pl-einst-inhalt section { border-top: 0; border-bottom: 0; margin: 0; padding: 0; }
        /* Kein Leerraum vor den Überschriften-Balken: oben direkt unter der Kopfzeile, dazwischen nur 6 px Luft zum Inhalt davor */
        #pl .pl-einst .pl-inhalt { padding-top: 0; }
        #pl .pl-einst #pl-einst-inhalt h3, #pl .pl-einst #pl-einst-inhalt h4 { margin-top: 6px; }
        #pl .pl-einst #pl-einst-inhalt > :first-child > h3:first-child, #pl .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, #pl .pl-einst #pl-einst-inhalt > h3:first-child, #pl .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: 0; }
        #pl .pl-einst #pl-einst-inhalt section > :last-child { margin-bottom: 0; }
        #pl .pl-einst #pl-einst-inhalt hr { display: none; }
        #pl .pl-hilfe details > :not(summary) { margin-top: 8px; }
        @media print { #pl { display: none; } }
      `;
    }
  }
  // ------------------------------------------------------------------ Ende „Fragezeichen und Zahnrad“

  class GeraeteKarte extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      PebsPosition.anbinden(this.shadowRoot);
      PebsKlappen.anbinden(this.shadowRoot); // Doppelpfeil und „Zuklappen“ an jeder aufklappbaren Zeile
      this._mk = new PebsMarkieren(this.shadowRoot, { tips: ".tip" });
      PebsLeeren.anbinden(this.shadowRoot);
      PebsZoom.anbinden(this.shadowRoot, { // Dateien mit zwei Fingern größer und kleiner ziehen
        wahl: ".ansicht .seiten",
        stand: (el) => this._ansichtZu(el)?.zoom || 1,
        ende: (el, z) => this._zoomVonHand(el, z),
      });
      PebsAuswahl.anbinden(this.shadowRoot, 'select[data-m="zustand"], select[data-f="zustand"], input[data-f="bereich"], input[data-m="bereich"], input[data-f="standort"], input[data-m="standort"], input[data-f="hersteller"], input[data-m="hersteller"]'); // helles Feld mit Liste
      PebsAktualisieren.anbinden(this.shadowRoot);
      this._reiter = "geraete"; // geraete | vorschlaege | archiv
      this._suche = "";
      this._nur = ""; // "" | garantie | bald | unvollstaendig | defekt
      this._offen = new Set();
      this._zu = new Set(); // zugeklappte Bereiche
      this._form = null; // { id, werte, weitere }
      this._suchen = new Map(); // Dokumentsuche je Gerät
      this._ansichten = new Map(); // offene Dokumente: <id>:<pid>
      this._frage = null;
      this._zuAuf = null; // offene Auswahl „Gehört zu …“: { key, text }
      this._gf = null; // offenes Formular einer Gruppe: { id, bei, key, name, text, ids, oben, nummern }
      this._gvAuf = false;
      this._eben = ""; // zuletzt gespeichertes Gerät (Marke „✓ gespeichert“)
      this._mehr = null; // Mehrfachauswahl: { ids, werte: { bereich, kategorie, zustand }, kat }
      this._zuWahl = new Map(); // gewähltes Gerät je Vorschlag
      this._vMehr = 30;
      this.shadowRoot.addEventListener("click", (e) => this._klick(e));
      this.shadowRoot.addEventListener("change", (e) => this._aenderung(e));
      this.shadowRoot.addEventListener("input", (e) => this._aenderung(e));
      this.shadowRoot.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && e.target.dataset?.ds !== undefined) { e.preventDefault(); this._a_suchen(e.target.dataset.ds); }
        if (this._kf?.kat && e.target.dataset?.katSuche !== undefined) {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this._kf.kat = null; this._darstellen(); }
          if (e.key === "Enter") { // genauer Name, einziger Treffer oder – ohne Treffer – neu anlegen
            e.preventDefault();
            const t = this._katTreffer();
            const wert = t.gleich || (t.liste.length === 1 ? t.liste[0] : t.liste.length ? "" : t.neu);
            if (wert) this._a_katWahl("", "", { dataset: { wert } });
          }
        }
        if (this._zuAuf && e.target.dataset?.zuSuche !== undefined) {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this._zuAuf = null; this._darstellen(); }
          if (e.key === "Enter") { // genau ein Treffer: übernehmen
            e.preventDefault();
            const t = this._zuTreffer((this._d.geraete || []).filter((x) => !x.archiviert));
            if (t.length === 1) this._a_zuWahl(t[0].id, "", { dataset: { key: this._zuAuf.key } });
          }
        }
      });
    }

    get _sp() {
      if (!this.__sp) this.__sp = new PebsSpeichern(this.shadowRoot);
      return this.__sp;
    }

    setConfig(c) {
      this._c = { titel: "Geräteverwaltung", ...(c || {}) };
      this._darstellen();
    }

    static getStubConfig() { return {}; }
    getCardSize() { return 12; }
    getGridOptions() { return { columns: "full", rows: "auto", min_columns: 6 }; }

    // ab 2.13.0: orange Zahl der Fragen an Claude je Gerät bzw. Bereich – Schlüssel wie bei PebsWeitergeben.knoepfe
    _cz(...ids) {
      return PebsWeitergeben.claudeZahl(this, PebsWeitergeben.claudeAnzahl(this, HERKUNFT, ...ids));
    }

    set hass(h) {
      const erst = !this._hass;
      this._hass = h;
      if (erst) { this._laden(); this._abonnieren(); }
      if (PebsWeitergeben.claudeNeu(this, h) && !erst && this._d) this._darstellen();
    }

    connectedCallback() {
      if (!this._ortHoerer) this._ortHoerer = () => setTimeout(() => this._sprungLesen(), 0);
      window.addEventListener("location-changed", this._ortHoerer);
      window.addEventListener("popstate", this._ortHoerer);
      this._sprungLesen();
      if (this._hass && !this._abo) this._abonnieren();
    }

    disconnectedCallback() {
      if (this._ortHoerer) {
        window.removeEventListener("location-changed", this._ortHoerer);
        window.removeEventListener("popstate", this._ortHoerer);
      }
      if (this._abo) {
        this._abo.then((weg) => weg && weg()).catch(() => {});
        this._abo = null;
      }
    }

    _abonnieren() {
      if (this._abo || !this._hass?.connection?.subscribeMessage || !this.isConnected) return;
      this._abo = this._hass.connection.subscribeMessage(() => this._neu(), { type: `${DOMAIN}/abonnieren` });
      this._abo.catch(() => { this._abo = null; });
    }

    _neu() {
      clearTimeout(this._neuTimer);
      this._neuTimer = setTimeout(() => this._laden(true), 800);
    }

    async _dienst(dienst, daten = {}) {
      const r = await this._hass.callWS({ type: "call_service", domain: DOMAIN, service: dienst, service_data: daten, return_response: true });
      return r && r.response;
    }

    async _laden(hintergrund = false) {
      if (!this._hass) return;
      if (!this._hass.services?.[DOMAIN]?.daten) {
        this._fehler = "Die Integration „peBs Geräteverwaltung“ ist nicht eingerichtet (Einstellungen › Geräte & Dienste).";
        this._darstellen();
        return;
      }
      try {
        this._d = await this._dienst("daten");
        this._fehler = null;
      } catch (e) {
        const text = String(e?.message || e?.code || e);
        this._fehler = /unauthori/i.test(text) ? "Die Geräteverwaltung ist nur für Administratoren freigegeben." : `Daten nicht lesbar: ${text}`;
      }
      this._sprungLesen(false);
      if (hintergrund && this._beschaeftigt()) { this._nachholen(true); return; }
      this._darstellen();
    }

    _nachholen(start = false) {
      if (start) this._wartet = true;
      clearTimeout(this._nachholTimer);
      if (!this._wartet) return;
      if (this._beschaeftigt()) {
        this._nachholTimer = setTimeout(() => this._nachholen(), 2000);
        return;
      }
      this._wartet = false;
      this._darstellen();
    }

    _auswahl() {
      const s = this.shadowRoot.getSelection ? this.shadowRoot.getSelection() : document.getSelection();
      if (!s || s.type !== "Range" || !String(s).trim()) return null;
      const n = s.anchorNode;
      return !n || this.shadowRoot.contains(n) || n === this ? s : null;
    }

    _beschaeftigt() {
      const aktiv = this.shadowRoot.activeElement;
      return !!(this._auswahl() || this._mk.belegt() || (aktiv && ["INPUT", "SELECT", "TEXTAREA"].includes(aktiv.tagName)));
    }

    _meldung(text, fehler = false) {
      const el = this.shadowRoot.querySelector(".meldung");
      if (!el) return;
      el.textContent = text;
      el.style.display = text ? "block" : "none";
      el.style.color = fehler ? ROT : "";
      clearTimeout(this._meldungTimer);
      if (text) this._meldungTimer = setTimeout(() => { el.style.display = "none"; }, fehler ? 9000 : 5000);
    }

    // Sprung aus anderen Karten: ?pebs_geraet=<Kennung>
    _sprungLesen(zeichnen = true) {
      const p = new URLSearchParams(location.search);
      const wert = (p.get(PARAM) || "").trim().slice(0, 24);
      const schluessel = wert ? location.pathname + location.search : "";
      if (!schluessel || schluessel === this._sprungZuletzt || !this._d) return;
      if (wert === "neu") {
        this._sprungZuletzt = schluessel;
        this._mehr = null;
        this._form = this._formVon(null);
        this._scrollZu = "form";
        this._scrollOben = true;
        if (zeichnen) this._darstellen();
        return;
      }
      const x = this._geraet(wert);
      if (!x) return;
      this._sprungZuletzt = schluessel;
      this._mehr = null;
      this._offen.add(x.id);
      const gr = this._gruppe(x.gruppe);
      if (gr) this._offen.add(gr.id);
      this._bereichAuf((gr ? gr.bereich : x.bereich) || "Ohne Bereich");
      this._reiter = x.archiviert ? "archiv" : "geraete";
      this._suche = "";
      this._nur = "";
      if (p.get(`${PARAM}_form`)) this._form = this._formVon(x);
      this._scrollZu = `e:${x.id}`;
      this._scrollOben = true;
      if (zeichnen) this._darstellen();
    }

    // ------------------------------------------------------------------ Ereignisse
    _klick(e) {
      const a = e.target.closest("[data-aktion]");
      if (!a || a.tagName === "A" || a.matches("input, select, label")) return;
      if (!a.matches("button") && (e.detail > 1 || this._auswahl())) return;
      const [art, wert, extra] = a.dataset.aktion.split("|");
      e.stopPropagation();
      this[`_a_${art}`]?.(wert, extra, a);
    }

    _aenderung(e) {
      const el = e.target;
      if (this._musterAuf && el.dataset.muster !== undefined) { this._musterAuf.text = el.value; this._musterZeigen(); return; }
      if (this._form && el.dataset.f) {
        const name = el.dataset.f === "name";
        if (!name || el.value !== this._titelFeld()) this._form.werte[el.dataset.f] = el.value;
        else if (e.type === "input") this._form.werte.name = el.value;
        if (name && e.type === "input") this._form.auto = !el.value.trim(); // selbst getippt: eigener Name; geleert: wieder automatisch
        if (e.type === "input") this._preisRechnen(el.dataset.f);
        this._titelZeigen(!name || e.type === "change"); // beim Tippen im Namen nicht dazwischenfunken
        const b = this.shadowRoot.querySelector("[data-berechnet]");
        if (b) b.textContent = this._endeText(this._form.werte);
        const s = this.shadowRoot.querySelector("[data-stueck]");
        if (s) s.textContent = this._stueckText(this._form.werte);
        return;
      }
      if (this._form && el.dataset.auto !== undefined) {
        if (e.type !== "change") return;
        if (!el.checked && !this._form.werte.name.trim()) this._form.werte.name = this._titelVorgabe(); // als Anfang zum Weiterschreiben
        this._form.auto = el.checked;
        this._titelZeigen();
        return;
      }
      if (this._mehr && el.dataset.m) { this._mehr.werte[el.dataset.m] = el.value; return; }
      if (this._form && el.dataset.w) {
        const [i, k] = el.dataset.w.split("|");
        this._form.weitere[Number(i)][k] = el.value;
        return;
      }
      if (el.dataset.ds !== undefined) { const s = this._suchen.get(el.dataset.ds); if (s) s.text = el.value; return; }
      if (this._gf && el.dataset.gf !== undefined) {
        if (e.type !== "change") return;
        if (el.checked) this._gf.ids.add(el.dataset.gf); else this._gf.ids.delete(el.dataset.gf);
        const zahl = this.shadowRoot.querySelector("[data-gf-zahl]");
        if (zahl) zahl.textContent = `${this._gf.ids.size} ausgewählt`;
        return;
      }
      if (this._gf && el.dataset.gfName !== undefined) { this._gf.name = el.value; return; }
      if (this._gf && el.dataset.gfSuche !== undefined) {
        this._gf.text = el.value;
        const liste = this.shadowRoot.querySelector("[data-gf-liste]");
        if (e.type === "input" && liste) { liste.innerHTML = this._gruppeWahlHtml(); liste.scrollTop = 0; }
        return;
      }
      if (el.dataset.katSuche !== undefined) {
        const liste = el.closest(".suche-box")?.querySelector(".zu-liste");
        if (e.type !== "input" || !this._kf?.kat || !liste) return;
        this._kf.kat.text = el.value;
        liste.innerHTML = this._katTrefferHtml();
        liste.scrollTop = 0;
        return;
      }
      if (el.dataset.zuSuche !== undefined) { // nur die Treffer neu zeichnen, das Feld bleibt stehen
        const v = (this._d?.vorschlaege || []).find((y) => y.key === this._zuAuf?.key);
        const liste = el.closest(".suche-box")?.querySelector(".zu-liste");
        if (e.type !== "input" || !v || !liste) return;
        this._zuAuf.text = el.value;
        liste.innerHTML = this._zuTrefferHtml(v, this._d.geraete.filter((x) => !x.archiviert));
        liste.scrollTop = 0;
        return;
      }
      if (el.dataset.suche !== undefined && e.type === "input") {
        this._suche = el.value;
        clearTimeout(this._sucheTimer);
        this._sucheTimer = setTimeout(() => this._ergebnisZeigen(), 250);
        return;
      }
      if (e.type !== "change") return;
      if (el.dataset.dokart) {
        const [id, pid] = el.dataset.dokart.split("|");
        this._dienst("dokument", { id, paperless_id: Number(pid), aktion: "art", art: el.value }).then((r) => { if (r?.ok === false) this._meldung(r.fehler, true); return this._laden(); }).catch((err) => this._meldung(String(err?.message || err), true));
      }
    }

    // Anzahl × Einzelpreis = Gesamtpreis – das jeweils andere Feld rechnet beim Tippen mit
    _preisRechnen(feld) {
      const w = this._form.werte;
      if (!["menge", "einzelpreis", "kaufpreis"].includes(feld)) return;
      const n = String(w.menge || "").trim() ? zahlLesen(w.menge) : 1;
      const ziel = feld === "kaufpreis" ? "einzelpreis" : "kaufpreis";
      const von = zahlLesen(w[feld === "kaufpreis" ? "kaufpreis" : "einzelpreis"]);
      if (!Number.isInteger(n) || n < 1 || Number.isNaN(von) || (von === null && feld === "menge")) return;
      w[ziel] = von === null ? "" : zahlF(feld === "kaufpreis" ? von / n : von * n).replace(/\./g, "");
      const el = this.shadowRoot.querySelector(`[data-f="${ziel}"]`);
      if (el) el.value = w[ziel];
    }

    // ------------------------------------------------------------------ Daten
    _gruppe(id) { return (id && (this._d?.gruppen || []).find((g) => g.id === id)) || null; }

    _geraet(id) { return (this._d?.geraete || []).find((x) => x.id === id || x.gid === id) || null; }

    _passt(texte, suche = this._suche) {
      const woerter = suche.toLowerCase().split(/\s+/).filter(Boolean);
      const t = texte.filter(Boolean).join(" ").toLowerCase();
      return woerter.every((w) => t.includes(w));
    }

    _liste(archiv) {
      return (this._d.geraete || []).filter((x) => !!x.archiviert === archiv)
        .filter((x) => !this._nur || archiv || (this._nur === "garantie" ? ["aktiv", "bald"].includes(x.garantie.stand) : this._nur === "bald" ? x.garantie.stand === "bald" : this._nur === "defekt" ? x.zustand === "defekt" || x.zustand === "reparatur" : x.fehlt.length))
        .filter((x) => this._passt([x.name, x.anzeige, this._gruppe(x.gruppe)?.name, x.hersteller, x.modell, x.artikelnummer, x.seriennummer, x.bereich, x.kategorie, x.standort, x.haendler, x.bestellnummer, x.ip, x.mac, x.netzname, x.notiz, x.person, x.eigene_nr, x.zweck, x.name_import, ...x.weitere.map((w) => `${w.name} ${w.wert}`), ...x.dokumente.map((d) => d.titel)]));
    }

    // ------------------------------------------------------------------ Darstellen
    // ab 2.20.0: Die Einstellungen stehen im blauen Bereich hinter dem Zahnrad über der Karte (Baustein PebsLeiste) –
    // this._einst liest und setzt, ob er offen ist.
    get _einst() { return PebsLeiste.offen(this, "einst"); }
    set _einst(auf) { PebsLeiste.oeffnen(this, "einst", !!auf, false); }
    pebsEinstellungenPlatz() { return PebsLeiste.platz(this); }
    get pebsVersion() { return VERSION; } // steht rechts in der Kopfzeile des grünen und des blauen Bereichs

    _darstellen() {
      if (this._mk.halten(() => this._darstellen())) return;
      const root = this.shadowRoot;
      if (!this._c) return;
      if (!this._d) {
        root.innerHTML = `<style>${STIL}</style><ha-card><div class="lade ${this._fehler ? "fehlertext" : ""}">${esc(this._fehler || "Geräteverwaltung wird geladen …")}</div></ha-card>`;
        return;
      }
      const aktiv = root.activeElement;
      const fokus = aktiv?.dataset?.fokus ? { key: aktiv.dataset.fokus, a: aktiv.selectionStart, b: aktiv.selectionEnd } : null;
      const st = this._d.stand || {};
      let inhalt = "";
      try { this._plTeile = []; /* ab 2.20.0: Erklärungen sammeln, sie stehen hinter dem Fragezeichen */ inhalt = this._inhaltHtml(); } catch (e) { inhalt = `<div class="fehlertext">Darstellung fehlgeschlagen: ${esc(e.message)}</div>`; }
      root.innerHTML = `<style>${STIL}</style><ha-card class="${this._mehr ? "wahl" : ""}">
        <div class="kopf"><ha-icon icon="mdi:devices"></ha-icon><div class="t">${esc(this._c.titel)}<div class="stand">${esc([`${this._d.zaehler.geraete || 0} Geräte`, st.zeit ? pebsStand(st.zeit) : "wird nach dem Start gelesen"].join(" · "))}</div></div>
          <button class="rund ${this._form && !this._form.id ? "an" : ""}" data-aktion="neu" title="Neues Gerät" aria-label="Neues Gerät"><ha-icon icon="mdi:plus"></ha-icon></button>
          <button class="rund" data-aktion="aktualisieren" data-pebs-ak="" data-pebs-ak-text="Wird gelesen …|Gelesen|Nicht gelesen" title="Neu laden" aria-label="Aktualisieren"><ha-icon icon="mdi:refresh"></ha-icon></button>
        </div>
        <div class="meldung" style="display:none"></div><div class="inhalt">${inhalt}</div><div class="tip"></div></ha-card>`;
      // ab 2.20.0: Fragezeichen (Erklärungen) und Zahnrad (Einstellungen) über der Karte
      const plHilfe = this._plTeile || [];
      this._plTeile = null;
      PebsLeiste.zeichnen(this, {
        hilfe: () => [["Zu dieser Karte", plHilfe.filter(([k]) => k !== "allgemein").map((x) => x[1]).join("")], ["Allgemein", this._hilfeAllgemein()]],
        einst: this._d.admin ? () => { this._plTeile = []; try { const html = this._einstHtml(); this._plEinstHilfe = this._plTeile.map((x) => x[1]).join(""); return html; } finally { this._plTeile = null; } } : undefined,
        einstHilfe: () => this._plEinstHilfe || "",
        neu: () => this._darstellen(),
      });
      if (fokus) {
        const el = root.querySelector(`[data-fokus="${CSS.escape(fokus.key)}"]`);
        if (el) {
          this._fokusSetzen(el, fokus.a, fokus.b);
        }
      }
      this._ansichtenEinsetzen();
      this._leisteSetzen();
      if (this._scrollZu) {
        const ziel = root.querySelector(`[data-anker="${CSS.escape(this._scrollZu)}"]`);
        const oben = !!this._scrollOben;
        this._scrollZu = "";
        this._scrollOben = false;
        requestAnimationFrame(() => PebsPosition.zeigen(ziel, { oben, ganz: true }));
      }
    }

    _leisteSetzen() {
      const leiste = this.shadowRoot.querySelector(".mehr-leiste");
      if (leiste) leiste.style.top = `${PebsPosition.rollbar(this) === document.scrollingElement ? Math.round(PebsPosition.kopf(this)) : 0}px`;
    }

    // Feld auswählen. Direkt nach dem Neuzeichnen zeigt die neue ha-card ihren Inhalt noch nicht (Lit zeichnet erst im
    // nächsten Schritt), focus() bliebe dann ohne Wirkung – deshalb danach noch einmal.
    _fokusSetzen(el, a = null, b = a) {
      if (!el) return;
      const setzen = () => {
        el.focus({ preventScroll: true });
        if (this.shadowRoot.activeElement !== el) return false;
        try { if (a !== null && a !== undefined) el.setSelectionRange(a, b); } catch (_e) { /* nicht jedes Feld */ }
        return true;
      };
      if (setzen()) return;
      Promise.resolve(this.shadowRoot.querySelector("ha-card")?.updateComplete).then(() => {
        if (el.isConnected && !this.shadowRoot.activeElement) setzen();
      });
    }

    // Beim Tippen in der Suche nur die Treffer neu zeichnen: Das Suchfeld bleibt stehen, Cursor und Tastatur bleiben da
    _ergebnisZeigen() {
      if (this._mk.halten(() => this._ergebnisZeigen())) return;
      const ziel = this.shadowRoot.querySelector("[data-ergebnis]");
      if (!ziel || !this._d) { this._darstellen(); return; }
      try { ziel.innerHTML = this._ergebnisHtml(); } catch (e) { ziel.innerHTML = `<div class="fehlertext">Darstellung fehlgeschlagen: ${esc(e.message)}</div>`; }
      this._ansichtenEinsetzen();
      this._leisteSetzen();
    }

    _ergebnisHtml() {
      return this._reiter === "vorschlaege" ? this._vorschlaegeHtml() : this._mehrHtml() + this._listeHtml(this._reiter === "archiv");
    }

    _inhaltHtml() {
      const z = this._d.zaehler || {};
      const teile = [this._hilfeAllgemein()];
      for (const f of this._d.stand?.fehler || []) teile.push(`<div class="hinweis fehler"><ha-icon icon="mdi:alert-outline"></ha-icon><div>${esc(f)}</div></div>`);
      if (this._form && !this._form.id) teile.push(this._formHtml());
      const kpi = (key, name, wert, klasse = "") => `<button class="kpi ${klasse}" data-aktion="nur|${key}" style="border:${this._nur === key && key ? "2px solid var(--primary-color)" : "2px solid transparent"};font:inherit;color:inherit;text-align:left;cursor:pointer"><div class="l">${name}</div><div class="w">${wert}</div></button>`;
      teile.push(`<div class="kpis">${kpi("", "Geräte", z.geraete || 0)}${kpi("garantie", "Garantie läuft", z.garantie || 0, "gruen")}${z.bald ? kpi("bald", "Garantie läuft bald ab", z.bald, "orange") : ""}${kpi("unvollstaendig", "Angaben fehlen", z.unvollstaendig || 0, z.unvollstaendig ? "orange" : "")}${z.defekt ? kpi("defekt", "Defekt / Reparatur", z.defekt, "orange") : ""}<div class="kpi" style="border:2px solid transparent"><div class="l">Kaufwert</div><div class="w">${esc(eur(z.wert || 0, 0))}</div></div></div>`);
      const reiter = [["geraete", "Geräte", z.geraete || 0], ...(this._d.admin ? [["vorschlaege", "Vorschläge", z.vorschlaege || 0]] : []), ["archiv", "Ausgemustert", z.archiv || 0]];
      teile.push(`<div class="leiste"><div class="chips">${reiter.map(([k, n, a]) => `<button class="${this._reiter === k ? "an" : ""}" data-aktion="reiter|${k}">${n} <span class="zahl">${a}</span></button>`).join("")}${this._reiter === "vorschlaege" ? "" : `<button class="${this._mehr ? "an" : ""}" data-aktion="mehr" aria-pressed="${!!this._mehr}" title="Bereich, Kategorie oder Zustand für mehrere Geräte auf einmal ändern"><ha-icon icon="mdi:checkbox-multiple-marked-outline" style="--mdc-icon-size:16px"></ha-icon>Mehrere ändern</button>`}</div>
        <div class="such"><input type="search" data-suche data-fokus="suche" value="${esc(this._suche)}" placeholder="Suchen: Name, Hersteller, Seriennummer, IP …" aria-label="Suchen"></div></div>`);
      teile.push(`<div data-ergebnis>${this._ergebnisHtml()}</div>`);
      return teile.join("");
    }

    _listeHtml(archiv) {
      const liste = this._liste(archiv);
      if (!liste.length) {
        if (this._suche || this._nur) return `<div class="leer">Nichts gefunden.</div>`;
        if (archiv) return `<div class="leer">Noch kein Gerät ausgemustert.</div>`;
        return `<div class="leer">Noch kein Gerät eingetragen. Mit <b>+</b> oben legst du eins an${this._d.zaehler.vorschlaege ? " – oder du übernimmst welche unter „Vorschläge“" : ""}.</div>`;
      }
      // je Bereich: einzelne Geräte und Gruppen (eine Gruppe steht im Bereich, aus dem die meisten Teile sind)
      const bereiche = new Map();
      const gruppen = new Map();
      for (const x of liste) {
        const g = this._gruppe(x.gruppe);
        if (g && gruppen.has(g.id)) { gruppen.get(g.id).teile.push(x); continue; }
        const e = g ? { name: g.name, g, teile: [x] } : { name: x.anzeige, x };
        if (g) gruppen.set(g.id, e);
        const b = (g ? g.bereich : x.bereich) || "Ohne Bereich";
        if (!bereiche.has(b)) bereiche.set(b, []);
        bereiche.get(b).push(e);
      }
      const ohne = (b) => (b === "Ohne Bereich" ? 0 : 1);
      const klappen = this._suche ? "" : `<div class="klappen"><button class="k mini" data-aktion="alleBereiche|auf" data-namen="${esc(JSON.stringify([...bereiche.keys()]))}"><ha-icon icon="mdi:unfold-more-horizontal"></ha-icon>Alle ausklappen</button><button class="k mini" data-aktion="alleBereiche|zu" data-namen="${esc(JSON.stringify([...bereiche.keys()]))}"><ha-icon icon="mdi:unfold-less-horizontal"></ha-icon>Alle einklappen</button></div>`;
      return (archiv || this._mehr ? "" : this._zusammenHtml()) + klappen + [...bereiche].sort(([a], [b]) => ohne(b) - ohne(a) || a.localeCompare(b, "de")).map(([b, l]) => {
        const zu = this._zu.has(b) && !this._suche;
        l.sort((p, q) => azVergleich(p.name, q.name));
        const geraeteVon = (ll) => ll.flatMap((e) => (e.g ? e.teile : [e.x]));
        // Zwischenebene: je Gerätekategorie (eine Gruppe steht bei der Kategorie, die die meisten ihrer Artikel haben)
        const kats = new Map();
        for (const e of l) {
          const k = this._katVon(e) || "Ohne Kategorie";
          if (!kats.has(k)) kats.set(k, []);
          kats.get(k).push(e);
        }
        const letzte = (k) => (k === "Ohne Kategorie" ? 1 : 0);
        const innen = () => [...kats].sort(([p], [q]) => letzte(p) - letzte(q) || azVergleich(p, q)).map(([k, ll]) => {
          const key = `k:${b}|${k}`;
          const zuK = this._zu.has(key) && !this._suche;
          return `<div class="kat-ebene"><h4 class="katkopf" data-aktion="bereich|${esc(key)}" data-anker="${esc(key)}"${PebsKlappen.kopf(!zuK)}><ha-icon icon="mdi:shape-outline"></ha-icon><span>${esc(k)}</span><span class="klein">${ll.length}</span>${this._cz(geraeteVon(ll).map((x) => `geraet:${x.id}`))}${this._mehr ? this._wahlKnopf(geraeteVon(ll)) : this._klappKnopf(ll.map((e) => (e.g || e.x).id), zuK, key, "in dieser Gerätekategorie")}</h4>${zuK ? "" : `<div class="kat-inhalt">${ll.map((e) => (e.g ? this._paketHtml(e.g, e.teile, archiv) : this._geraetHtml(e.x))).join("")}${PebsKlappen.fuss(`data-aktion="bereich|${esc(key)}"`, `„${esc(k)}“ zuklappen`)}</div>`}</div>`;
        }).join("");
        return `<h3 class="bereich" data-aktion="bereich|${esc(b)}" data-anker="b:${esc(b)}"${PebsKlappen.kopf(!zu)}><ha-icon icon="${iconVon(b)}"></ha-icon><span>${esc(b)}</span><span class="klein">${l.length}</span>${this._cz(l.flatMap((e) => (e.g ? e.teile : [e.x])).map((x) => `geraet:${x.id}`))}${this._mehr ? this._wahlKnopf(l.flatMap((e) => (e.g ? e.teile : [e.x]))) : this._klappKnopf(l.map((e) => (e.g || e.x).id), zu, b)}</h3>${zu ? "" : `${innen()}${PebsKlappen.fuss(`data-aktion="bereich|${esc(b)}"`, `„${esc(b)}“ zuklappen`)}`}`;
      }).join("");
    }

    // Gerätekategorie eines Eintrags der Liste; bei einer Gruppe die häufigste ihrer Artikel
    _katVon(e) {
      if (!e.g) return e.x.kategorie || "";
      const n = new Map();
      for (const x of e.teile) if (x.kategorie) n.set(x.kategorie, (n.get(x.kategorie) || 0) + 1);
      return [...n].sort((p, q) => q[1] - p[1] || azVergleich(p[0], q[0]))[0]?.[0] || "";
    }

    // Alles auf- oder zuklappen, was direkt in einem Bereich (bzw. in einer Gruppe) steht
    _klappKnopf(ids, zu, bereich, wo = "in diesem Bereich") {
      const alleAuf = !zu && ids.every((id) => this._offen.has(id));
      const text = alleAuf ? `Alle Geräte ${wo} einklappen` : `Alle Geräte ${wo} ausklappen`;
      return `<button class="klapp" data-aktion="alleDrin|${alleAuf ? "zu" : "auf"}" data-ids="${esc(ids.join(" "))}" data-bereich="${esc(bereich)}" title="${text}" aria-label="${text}"><ha-icon icon="mdi:unfold-${alleAuf ? "less" : "more"}-horizontal"></ha-icon></button>`;
    }

    // ------------------------------------------------------------------ Mehrfachauswahl
    _wahlKnopf(teile) {
      const alle = teile.every((x) => this._mehr.ids.has(x.id));
      return `<button class="k mini" data-aktion="wahl" data-ids="${esc(teile.map((x) => x.id).join(" "))}">${alle ? "Keine" : "Alle"}</button>`;
    }

    _mehrHtml() {
      const m = this._mehr;
      if (!m) return "";
      const sichtbar = this._liste(this._reiter === "archiv");
      const da = new Set(sichtbar.map((x) => x.id));
      const n = m.ids.size;
      const verdeckt = [...m.ids].filter((id) => !da.has(id)).length;
      const zustaende = { "": "nicht ändern", ...this._d.zustaende, ausgemustert: "nicht mehr in Verwendung (ausgemustert)" };
      const gewaehlt = [...m.ids].map((id) => this._geraet(id)).filter(Boolean);
      const inGruppe = gewaehlt.filter((x) => this._gruppe(x.gruppe)).length;
      const werteVon = (k) => [...new Set((this._d.geraete || []).map((y) => y[k]).filter(Boolean))];
      const feld = (k, name, attr = "") => `<label><span>${name}</span><input data-m="${k}" data-fokus="m:${k}" value="${esc(m.werte[k])}" ${attr.includes("type=\"date\"") ? "" : 'placeholder="nicht ändern"'} ${attr}></label>`;
      const liste = (l, id) => `<datalist id="${id}">${az(l).map((v) => `<option value="${esc(v)}">`).join("")}</datalist>`;
      return `<div data-anker="mehr"></div><div class="mehr-leiste"><b>${n} ausgewählt${verdeckt ? ` <span class="klein">(${verdeckt} davon gerade nicht in der Liste)</span>` : ""}</b>
          ${sichtbar.length ? this._wahlKnopf(sichtbar).replace(/>(Alle|Keine)</, (_t, w) => `>${w === "Alle" ? "Alle in der Liste" : "Keins in der Liste"}<`) : ""}
          ${n ? `<button class="k mini" data-aktion="wahlLeeren">Auswahl leeren</button><button class="k mini haupt" data-aktion="mehrHin"><ha-icon icon="mdi:pencil-outline"></ha-icon>Ändern</button>` : ""}<button class="k mini" data-aktion="mehr"><ha-icon icon="mdi:close"></ha-icon>Fertig</button></div>
        <div class="form"><h4><ha-icon icon="mdi:checkbox-multiple-marked-outline"></ha-icon>Für alle ausgewählten Geräte setzen</h4><div class="klein" style="margin:-2px 0 6px">Nur ausgefüllte Felder werden geändert – alles andere bleibt bei jedem Gerät, wie es ist.</div>
          <div class="feld"><label><span>Bereich</span><input data-m="bereich" data-fokus="m:bereich" maxlength="60" value="${esc(m.werte.bereich)}" placeholder="nicht ändern" list="pebs-gv-m-bereiche"></label>${this._katHtml()}
          <label><span>Zustand</span><select data-m="zustand">${azPaare(zustaende).map(([k, t]) => `<option value="${k}"${m.werte.zustand === k ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
          <label><span>Standort</span><input data-m="standort" data-fokus="m:standort" maxlength="80" value="${esc(m.werte.standort)}" placeholder="nicht ändern" list="pebs-gv-m-standorte"></label>
          ${feld("hersteller", "Hersteller", `maxlength="80" list="pebs-gv-m-hersteller"`)}${feld("modell", "Modell", `maxlength="120"`)}${feld("artikelnummer", "Artikelnummer", `maxlength="80"`)}
          <label><span>Für</span><input data-m="person" data-fokus="m:person" maxlength="60" value="${esc(m.werte.person)}" placeholder="nicht ändern" list="pebs-gv-m-personen"></label>
          ${feld("zweck", "Einsatzzweck", `maxlength="80" list="pebs-gv-m-zwecke"`)}${feld("inbetrieb", "In Betrieb seit", `type="date"`)}
          <label><span>Name / Überschrift</span><select data-m="titel_auto">${[["", "nicht ändern"], ["ja", "automatisch erzeugen (nach dem Aufbau der Überschrift)"], ["nein", "eigener Name"]].map(([k, t]) => `<option value="${k}"${m.werte.titel_auto === k ? " selected" : ""}>${t}</option>`).join("")}</select></label></div>
          <h4 style="margin-top:12px"><ha-icon icon="mdi:cart-outline"></ha-icon>Kauf und Garantie</h4>
          <div class="feld">${feld("haendler", "Lieferant / Händler", `maxlength="100" list="pebs-gv-m-haendler"`)}${feld("bestellnummer", "Bestellnummer", `maxlength="80"`)}${feld("kaufdatum", "Kaufdatum", `type="date"`)}
          ${feld("garantie_monate", "Garantiedauer (Monate)", `inputmode="numeric"`)}
          <label><span>Art der Garantie</span><select data-m="garantie_art">${azPaare({ "": "nicht ändern", ...this._d.garantie_arten }).map(([k, t]) => `<option value="${k}"${m.werte.garantie_art === k ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
          ${feld("garantie_start", "Garantiestart", `type="date"`)}${feld("handbuch_url", "Link zum Handbuch", `type="url" inputmode="url"`)}${feld("firmware", "Softwareversion", `maxlength="60"`)}</div>
          <h4 style="margin-top:12px"><ha-icon icon="mdi:package-variant-closed"></ha-icon>Gruppe</h4>
          <div class="feld"><label class="breit"><span>Gruppe (vorhandene wählen oder neuen Namen tippen)</span><input data-m="gruppe" data-fokus="m:gruppe" maxlength="160" value="${esc(m.werte.gruppe)}" placeholder="nicht ändern" list="pebs-gv-m-gruppen"></label></div>
          ${liste(werteVon("hersteller"), "pebs-gv-m-hersteller")}${liste(werteVon("haendler"), "pebs-gv-m-haendler")}${liste(this._d.bereiche, "pebs-gv-m-bereiche")}${liste(this._d.standorte, "pebs-gv-m-standorte")}${liste(this._d.personen, "pebs-gv-m-personen")}${liste(this._d.zwecke, "pebs-gv-m-zwecke")}${liste((this._d.gruppen || []).map((g) => g.name), "pebs-gv-m-gruppen")}
          <div class="knoepfe"><button class="k haupt" data-aktion="mehrSpeichern" ${n ? "" : "disabled"}><ha-icon icon="mdi:content-save-outline"></ha-icon>${n ? `Auf ${n} ${n === 1 ? "Gerät" : "Geräte"} anwenden` : "Erst Geräte antippen"}</button>
            ${inGruppe ? `<button class="k" data-aktion="mehrAktion|heraus" title="Die Geräte bleiben und stehen wieder einzeln in der Liste"><ha-icon icon="mdi:link-variant-off"></ha-icon>${inGruppe} aus Gruppe nehmen</button>` : ""}
            ${n ? `<button class="k rot" data-aktion="frage|mehrLoeschen"><ha-icon icon="mdi:delete-outline"></ha-icon>${n} löschen …</button>` : ""}</div>
          ${n && this._frage === "mehrLoeschen" ? `<div class="frage"><b>${n} ${n === 1 ? "Gerät" : "Geräte"} löschen?</b><div class="klein">Alle Angaben dieser Geräte sind danach weg, auch in der Garantieliste. Dokumente bleiben in Paperless. Für Geräte, die du nicht mehr hast, gibt es den Zustand „nicht mehr in Verwendung“.</div><ol class="klein" style="margin:6px 0;padding-left:22px">${gewaehlt.map((x) => `<li>${esc(anzahlVor(x))}${esc(x.anzeige)}${x.teil_text ? ` (${esc(x.teil_text)})` : ""}${x.bereich ? ` · ${esc(x.bereich)}` : ""}${this._gruppe(x.gruppe) ? ` · Gruppe „${esc(this._gruppe(x.gruppe).name)}“` : ""}${ok(x.kaufpreis) ? ` · ${esc(eur(x.kaufpreis))}` : ""}</li>`).join("")}</ol><div class="knoepfe"><button class="k rot-voll" data-aktion="mehrAktion|loeschen">${n} ${n === 1 ? "Gerät" : "Geräte"} löschen</button><button class="k" data-aktion="frage|">Abbrechen</button></div></div>` : ""}</div>`;
    }

    // ------------------------------------------------------------------ Gruppen: mehrere Geräte als ein Teil
    _paketHtml(g, treffer, archiv) {
      const auf = this._offen.has(g.id);
      const alle = g.ids.map((id) => this._geraet(id)).filter((x) => x && !!x.archiviert === archiv);
      const sucht = !!(this._suche || (this._nur && !archiv));
      const zeigen = this._mehr ? treffer : auf ? alle : sucht && treffer.length < alle.length ? treffer : []; // Suche: gefundene Teile gleich zeigen
      const eins = (l) => [...new Set(l.filter(Boolean))];
      const haendler = eins(alle.map((x) => x.haendler));
      const tage = eins(alle.map((x) => x.kaufdatum)).sort();
      const preise = alle.filter((x) => ok(x.kaufpreis));
      const stueck = alle.reduce((n, x) => n + (x.stueck || 1), 0);
      const enden = eins(alle.filter((x) => ["aktiv", "bald"].includes(x.garantie.stand)).map((x) => x.garantie.ende)).sort();
      const bald = alle.some((x) => x.garantie.stand === "bald");
      const kaputt = alle.filter((x) => !x.archiviert && ["defekt", "reparatur"].includes(x.zustand)).length;
      const unter = [haendler.length > 2 ? `${haendler.length} Händler` : haendler.join(", "), tage.length ? `${datum(tage[0])}${tage.length > 1 ? ` – ${datum(tage[tage.length - 1])}` : ""}` : ""].filter(Boolean).join(" · ");
      const marken = [`<span class="marke blau">${alle.length} Artikel${stueck > alle.length ? ` · ${stueck} Stück` : ""}</span>`,
        enden.length ? `<span class="marke ${bald ? "orange" : "gruen"}">Garantie ${enden.length > 1 ? "endet" : "bis"} ${esc(datum(enden[0]))}${enden.length > 1 ? ` bis ${esc(datum(enden[enden.length - 1]))}` : ""}</span>` : "",
        kaputt ? `<span class="marke rot">${kaputt} defekt / in Reparatur</span>` : "", alle.some((x) => x.fall) ? `<span class="marke blau">Garantiefall</span>` : ""].join(" ");
      const bearbeiten = this._gf?.id === g.id;
      const gew = this._mehr ? treffer.filter((x) => this._mehr.ids.has(x.id)).length : 0;
      return `<div class="eintrag paket ${auf ? "auf" : ""} ${kaputt ? "s-defekt" : ""}" data-anker="e:${esc(g.id)}">
        <div class="zeile" ${this._mehr ? `data-aktion="wahl" data-ids="${esc(treffer.map((x) => x.id).join(" "))}" role="checkbox" aria-checked="${gew === treffer.length ? "true" : gew ? "mixed" : "false"}"` : `data-aktion="auf|${esc(g.id)}"${PebsKlappen.kopf(auf)}`}><ha-icon class="st" icon="${this._mehr ? `mdi:${gew === treffer.length ? "checkbox-marked" : gew ? "minus-box" : "checkbox-blank-outline"}` : "mdi:package-variant-closed"}" style="color:var(--primary-color)"></ha-icon>
          <div class="mitte"><div class="titel">${esc(g.name)}</div>${unter ? `<div class="unter">${esc(unter)}</div>` : ""}<div>${marken}</div></div>
          <div class="rechts"><span class="preis">${preise.length ? esc(eur(preise.reduce((n, x) => n + x.kaufpreis, 0))) : ""}</span></div></div>
        ${auf && !this._mehr && zeigen.length > 1 ? `<div class="klappen" style="margin:0 12px 6px"><button class="k mini" data-aktion="alleDrin|auf" data-ids="${esc(zeigen.map((x) => x.id).join(" "))}"><ha-icon icon="mdi:unfold-more-horizontal"></ha-icon>Artikel ausklappen</button><button class="k mini" data-aktion="alleDrin|zu" data-ids="${esc(zeigen.map((x) => x.id).join(" "))}"><ha-icon icon="mdi:unfold-less-horizontal"></ha-icon>Artikel einklappen</button></div>` : ""}
        ${zeigen.length ? `<div class="teile">${zeigen.map((x) => this._geraetHtml(x)).join("")}${zeigen.length < alle.length ? `<div class="klein">${alle.length - zeigen.length} weitere Artikel der Gruppe passen nicht zur Suche.</div>` : ""}</div>` : ""}
        ${auf && !this._mehr ? `<div class="details">${bearbeiten ? this._gruppeFormHtml() : `<div class="knoepfe"><button class="k haupt" data-aktion="grBearbeiten|${esc(g.id)}"><ha-icon icon="mdi:pencil-outline"></ha-icon>Gruppe bearbeiten</button><button class="k" data-aktion="mehrGruppe|${esc(g.id)}" title="Bereich, Gerätekategorie, Standort, Hersteller, Modell … für alle Artikel dieser Gruppe auf einmal setzen"><ha-icon icon="mdi:checkbox-multiple-marked-outline"></ha-icon>Alle Artikel ändern</button><button class="k" data-aktion="grFrage|${esc(g.id)}"><ha-icon icon="mdi:link-variant-off"></ha-icon>Auflösen</button></div>`}
          ${this._frage === g.id ? `<div class="frage"><b>Gruppe „${esc(g.name)}“ auflösen?</b><div class="klein">Alle Artikel bleiben mit ihren Angaben erhalten und stehen wieder einzeln in der Liste.</div><div class="knoepfe"><button class="k haupt" data-aktion="grAufloesen|${esc(g.id)}">Auflösen</button><button class="k" data-aktion="frage|">Abbrechen</button></div></div>` : ""}</div>${PebsKlappen.fuss(`data-aktion="auf|${esc(g.id)}"`)}` : ""}</div>`;
    }

    // Hinweis: Bestellungen mit mehreren Artikeln, die noch einzeln stehen
    /* ab 2.22.0: Fragen stehen im peBs Assistenten („Persönlicher Assistent“) unter „Zu entscheiden“ – hier bleibt der
       Hinweis mit Sprung direkt zum Eintrag. Ohne Assistent (oder älter als 1.114) bleibt die Bedienung in der Karte. */
    _imBerater() {
      const pa = window.pebsAssistent;
      return !!(this._d?.admin && pa?.oeffnen && pa.da?.(this._hass) && this._hass?.services?.[DOMAIN]?.assistent_entscheiden);
    }

    async _a_berater(gruppe, eintrag) {
      const ok = await window.pebsAssistent?.oeffnen?.(this._hass, { ansicht: "entscheiden", ziel: DOMAIN, gruppe, ...(eintrag ? { eintrag } : {}),
        zurueck: location.pathname + location.search, zurueckText: "Zurück zur Geräteverwaltung", herkunft: HERKUNFT });
      if (!ok) this._meldung("Der peBs Assistent ist gerade nicht erreichbar.", true);
    }

    _zusammenHtml() {
      const v = this._d.gruppen_vorschlaege || [];
      if (!v.length || this._suche || this._nur) return "";
      if (this._imBerater()) {
        return `<div class="hinweis" data-anker="zusammen"><ha-icon icon="mdi:package-variant-closed-plus"></ha-icon><div><div class="t zeile-knopf" data-aktion="grVorschlaege"${PebsKlappen.kopf(this._gvAuf)} role="button">${v.length === 1 ? "Eine Bestellung" : `${v.length} Bestellungen`} mit mehreren Artikeln – als Gruppe zeigen?</div>
        ${this._gvAuf ? v.map((y) => `<div class="treffer" data-anker="gv:${esc(y.key)}"><div class="klein">${esc([y.haendler, y.kaufdatum && datum(y.kaufdatum), y.bestellnummer].filter(Boolean).join(" · "))}</div>
          ${y.ids.map((id) => this._geraet(id)).filter(Boolean).map((x) => `<div>• ${esc(anzahlVor(x) + x.anzeige)}</div>`).join("")}
          <div class="knoepfe"><button class="k mini haupt" data-aktion="berater|gruppen|${esc(y.key)}"><ha-icon icon="mdi:account-tie-voice-outline"></ha-icon>Im Berater entscheiden</button></div></div>`).join("") + PebsKlappen.fuss('data-aktion="grVorschlaege"')
          : `<div class="knoepfe"><button class="k mini haupt" data-aktion="berater|gruppen|${v.length === 1 ? esc(v[0].key) : ""}"><ha-icon icon="mdi:account-tie-voice-outline"></ha-icon>Im Berater entscheiden</button></div>`}</div></div>`;
      }
      return `<div class="hinweis" data-anker="zusammen"><ha-icon icon="mdi:package-variant-closed-plus"></ha-icon><div><div class="t zeile-knopf" data-aktion="grVorschlaege"${PebsKlappen.kopf(this._gvAuf)} role="button">${v.length === 1 ? "Eine Bestellung" : `${v.length} Bestellungen`} mit mehreren Artikeln – als Gruppe zeigen?</div>
        ${this._gvAuf ? v.map((y) => { const g = this._gruppe(y.gruppe); return `<div class="treffer" data-anker="gv:${esc(y.key)}"><div class="klein">${esc([y.haendler, y.kaufdatum && datum(y.kaufdatum), y.bestellnummer].filter(Boolean).join(" · "))}</div>
          ${y.ids.map((id) => this._geraet(id)).filter(Boolean).map((x) => `<div>• ${esc(anzahlVor(x) + x.anzeige)}${g && x.gruppe ? ` <span class="klein">(schon in „${esc(g.name)}“)</span>` : ""}</div>`).join("")}
          ${this._gf?.key === y.key ? this._gruppeFormHtml() : `<div class="knoepfe">${g ? `<button class="k mini haupt" data-aktion="grVorDazu|${esc(y.key)}"><ha-icon icon="mdi:plus"></ha-icon>Zu „${esc(g.name)}“ dazu</button>` : `<button class="k mini haupt" data-aktion="grVor|${esc(y.key)}"><ha-icon icon="mdi:package-variant-closed"></ha-icon>Zusammenfassen</button>`}<button class="k mini" data-aktion="grNicht|${esc(y.key)}">Einzeln lassen</button></div>`}</div>`; }).join("") + PebsKlappen.fuss('data-aktion="grVorschlaege"') : ""}</div></div>`;
    }

    // Name und Teile einer Gruppe: alle Geräte zum Anhaken, mit Suche
    _gruppeFormHtml() {
      const f = this._gf;
      const andere = !f.id && f.bei ? this._d.gruppen || [] : [];
      return `<div class="form" data-anker="gf"><h4><ha-icon icon="mdi:package-variant-closed"></ha-icon>${f.id ? "Gruppe bearbeiten" : "Neue Gruppe"}</h4>
        ${andere.length ? `<div class="klein">In eine vorhandene Gruppe:</div><div class="knoepfe" style="margin-bottom:10px">${andere.map((g) => `<button class="k mini" data-aktion="grDazu|${esc(g.id)}|${esc(f.bei)}"><ha-icon icon="mdi:plus"></ha-icon>${esc(g.name)}</button>`).join("")}</div><div class="klein">Oder eine neue Gruppe:</div>` : ""}
        <div class="feld"><label class="breit"><span>Name der Gruppe *</span><input data-gf-name data-fokus="gf:name" value="${esc(f.name)}" maxlength="160" placeholder="z. B. Kleiderschrank"></label></div>
        <div class="such"><input type="search" data-gf-suche data-fokus="gf:suche" value="${esc(f.text)}" placeholder="Gerät suchen …" aria-label="Gerät suchen" autocomplete="off"></div>
        <div class="zu-liste" data-gf-liste>${this._gruppeWahlHtml()}</div>
        <div class="klein" data-gf-zahl style="margin-top:6px">${f.ids.size} ausgewählt</div>
        <div class="knoepfe"><button class="k haupt" data-aktion="grSpeichern"><ha-icon icon="mdi:content-save-outline"></ha-icon>Speichern</button><button class="k" data-aktion="grWeg"><ha-icon icon="mdi:close"></ha-icon>Abbrechen</button></div></div>`;
    }

    _gruppeWahlHtml() {
      const f = this._gf;
      const rang = (x) => (f.oben.has(x.id) ? 0 : f.nummern.has(x.bestellnummer) ? 1 : 2);
      return (this._d.geraete || []).filter((x) => (!x.archiviert || f.ids.has(x.id)) && this._passt([x.name, x.anzeige, x.hersteller, x.modell, x.bereich, x.kategorie, x.standort, x.haendler, x.bestellnummer, x.seriennummer, x.eigene_nr, x.zweck, x.name_import], f.text))
        .sort((a, b) => rang(a) - rang(b)).map((x) => { const g = this._gruppe(x.gruppe); return `<label class="gf-teil"><input type="checkbox" data-gf="${esc(x.id)}" ${f.ids.has(x.id) ? "checked" : ""}><span><b>${esc(anzahlVor(x) + x.anzeige)}</b><span class="klein">${esc([x.haendler, x.kaufdatum && datum(x.kaufdatum), x.bereich, x.standort, g && g.id !== f.id ? `jetzt in „${g.name}“` : ""].filter(Boolean).join(" · "))}</span></span></label>`; }).join("") || `<div class="klein" style="padding:8px">Kein Gerät gefunden.</div>`;
    }

    _geraetHtml(x) {
      const auf = this._offen.has(x.id) && !this._mehr;
      const gew = !!this._mehr?.ids.has(x.id);
      const hm = [x.hersteller, x.modell].filter(Boolean).join(" ");
      const fehltIn = (w) => (w && !x.anzeige.toLowerCase().includes(w.toLowerCase()) ? w : "");
      const unter = [hm && !x.anzeige.toLowerCase().includes(hm.toLowerCase()) ? hm : "", fehltIn(x.eigene_nr), fehltIn(x.zweck), x.standort, x.haendler, packungText(x), x.teil_text, x.seriennummer ? `SN ${x.seriennummer}` : "", x.ip].filter(Boolean).join(" · ");
      const g = x.garantie;
      const marken = [this._eben === x.id ? `<span class="marke gruen">✓ gespeichert</span>` : "", x.archiviert ? `<span class="marke">ausgemustert</span>` : x.zustand !== "betrieb" ? `<span class="marke ${x.zustand === "reserve" ? "blau" : "rot"}">${esc(x.zustand_text)}</span>` : "",
        ["aktiv", "bald"].includes(g.stand) ? `<span class="marke ${g.stand === "bald" ? "orange" : "gruen"}">Garantie bis ${esc(datum(g.ende))}</span>` : g.stand === "abgelaufen" ? `<span class="marke">Garantie abgelaufen</span>` : "",
        x.fall ? `<span class="marke blau">Garantiefall</span>` : ""].join(" ");
      return `<div class="eintrag ${auf ? "auf" : ""} ${gew ? "gewaehlt" : ""} ${x.zustand === "defekt" ? "s-defekt" : ""}" data-anker="e:${esc(x.id)}" data-id="${esc(x.id)}">
        <div class="zeile" ${this._mehr ? `data-aktion="wahl" data-ids="${esc(x.id)}" role="checkbox" aria-checked="${gew}"` : `data-aktion="auf|${esc(x.id)}"${PebsKlappen.kopf(auf)}`}><ha-icon class="st" icon="${this._mehr ? `mdi:checkbox-${gew ? "marked" : "blank-outline"}` : iconVon(x.bereich)}" style="color:var(--primary-color)"></ha-icon>
          <div class="mitte"><div class="titel">${x.stueck > 1 ? `<span class="anz">${esc(anzahlVor(x))}</span>` : ""}${esc(x.anzeige)}${this._cz(`geraet:${x.id}`)}</div>${unter ? `<div class="unter">${esc(unter)}</div>` : ""}<div>${marken}</div></div>
          <div class="rechts"><span class="preis">${ok(x.kaufpreis) ? esc(eur(x.kaufpreis)) : ""}</span></div></div>
        ${auf ? `${this._detailsHtml(x)}${this._mehr ? "" : PebsKlappen.fuss(`data-aktion="auf|${esc(x.id)}"`)}` : ""}</div>`;
    }

    _detailsHtml(x) {
      if (this._form?.id === x.id) return `<div class="details">${this._formHtml()}</div>`;
      const admin = this._d.admin;
      const kopier = (w) => `<button class="kopier" data-aktion="kopieren|${esc(encodeURIComponent(w))}" title="Kopieren" aria-label="Kopieren"><ha-icon icon="mdi:content-copy"></ha-icon></button>`;
      const z = (name, wert, o = {}) => (wert ? `<div class="${o.breit ? "breit" : ""}"><span>${esc(name)}</span><span>${o.html || esc(wert)}${o.zusatz ? ` <span class="klein">${esc(o.zusatz)}</span>` : ""}${o.kopier ? kopier(wert) : ""}</span></div>` : "");
      const gruppe = (titel, icon, zeilen) => { const t = zeilen.join(""); return t ? `<div class="gruppe"><h4><ha-icon icon="${icon}"></ha-icon>${titel}</h4>${t.startsWith("<div") ? `<div class="werte">${t}</div>` : t}</div>` : ""; };
      const link = (u, text, icon) => (webOk(u) ? `<a class="link" href="${esc(u)}" target="_blank" rel="noopener noreferrer"><ha-icon icon="${icon}"></ha-icon>${text}</a>` : "");
      const g = x.garantie;
      const links = [link(x.handbuch_url, "Handbuch", "mdi:book-open-page-variant-outline"), link(x.web_url, "Bedienoberfläche", "mdi:open-in-new"), x.in_ha && admin ? `<button class="k mini" data-aktion="ha|${esc(x.ha_id)}"><ha-icon icon="mdi:home-assistant"></ha-icon>In Home Assistant</button>` : ""].filter(Boolean).join("");
      const text = PebsWeitergeben.text([x.hersteller, x.modell].filter(Boolean).join(" "), x.seriennummer ? `Seriennummer: ${x.seriennummer}` : "", x.artikelnummer ? `Artikelnummer: ${x.artikelnummer}` : "", x.eigene_nr ? `Eigene Nummer: ${x.eigene_nr}` : "", x.zweck ? `Einsatzzweck: ${x.zweck}` : "", x.bereich ? `Bereich: ${x.bereich}` : "", x.kategorie ? `Gerätekategorie: ${x.kategorie}` : "",
        x.packung > 1 ? `Anzahl: ${this._packungen(x)}${ok(x.kaufpreis) ? ` (${eur(x.kaufpreis / x.menge)} je Packung, ${eur(x.kaufpreis / x.stueck)} je Stück)` : ""}` : x.menge > 1 ? `Anzahl: ${x.menge}${ok(x.kaufpreis) ? ` (je ${eur(x.kaufpreis / x.menge)})` : ""}` : "", x.kaufdatum ? `Gekauft am ${datum(x.kaufdatum)}${x.haendler ? ` bei ${x.haendler}` : ""}${ok(x.kaufpreis) ? ` für ${eur(x.kaufpreis)}` : ""}` : "", g.ende ? `Garantie bis ${datum(g.ende)}` : "", x.fall ? `Garantiefall: ${x.fall.notiz}` : "", x.handbuch_url ? `Handbuch: ${x.handbuch_url}` : "", ...x.weitere.map((w) => `${w.name}: ${w.wert}`), x.notiz);
      const wgId = `geraet:${x.id}`;
      return `<div class="details">
        ${links ? `<div class="knoepfe" style="gap:12px;margin:2px 0 6px">${links}</div>` : ""}
        ${gruppe("Gerät", "mdi:devices", [x.anzeige !== x.name && x.name !== x.name_import ? z(x.titel_auto ? "Eigener Name" : "Originaltitel", x.name, { breit: true }) : "", z("Name beim Import", x.name_import, { breit: true }), z("Eigene Nummer", x.eigene_nr, { kopier: true }), z("Einsatzzweck", x.zweck), z("Hersteller", x.hersteller), z("Modell", x.modell, { kopier: true }), z("Seriennummer", x.seriennummer, { kopier: true }), z("Artikelnummer", x.artikelnummer, { kopier: true }), z("Bereich", x.bereich), z("Gerätekategorie", x.kategorie), z("Standort", x.standort), z("Für", x.person), z("Zustand", x.zustand_text), z("In Betrieb seit", x.inbetrieb && datum(x.inbetrieb)), z("Notiz", x.notiz, { breit: true })])}
        ${gruppe("Kauf", "mdi:cart-outline", [z("Anzahl", x.packung > 1 ? this._packungen(x) : x.menge > 1 || ok(x.kaufpreis) || x.kaufdatum ? String(x.menge || 1) : ""), x.menge > 1 && ok(x.kaufpreis) ? z("Einzelpreis", `${eur(x.kaufpreis / x.menge)}${x.packung > 1 ? " je Packung" : ""}`) : "", x.packung > 1 && ok(x.kaufpreis) ? z("Stückpreis", eur(x.kaufpreis / x.stueck)) : "", z(x.menge > 1 ? "Gesamtpreis" : "Kaufpreis", ok(x.kaufpreis) ? eur(x.kaufpreis) : ""), z("Kaufdatum", x.kaufdatum && datum(x.kaufdatum)), z("Lieferant", x.haendler), z("Bestellnummer", x.bestellnummer, { kopier: true }), z("Aus aufgeteilter Packung", x.teil_text)])}
        ${gruppe("Garantie", "mdi:shield-check-outline", g.in_liste ? [z("Garantieende", g.ende ? datum(g.ende) : "fehlt – Dauer oder Ende eintragen", { zusatz: g.ende ? (x.garantie_bis ? "(eingetragen)" : "(berechnet)") : "" }), z("Restzeit", g.rest_text), z("Garantiedauer", g.dauer_text), z("Garantiestart", x.garantie_start && datum(x.garantie_start)), z("Art", g.ende ? g.art_text : ""), z("Garantiefall", x.fall ? [x.fall.datum ? `am ${datum(x.fall.datum)}` : "", x.fall.notiz].filter(Boolean).join(": ") : "", { breit: true })] : [])}
        ${gruppe("Netzwerk & Software", "mdi:lan", [z("IP-Adresse", x.ip, { kopier: true }), z("Netzwerkname", x.netzname), z("MAC-Adresse", x.mac, { kopier: true }), z("Softwareversion", x.firmware || x.firmware_ha, { zusatz: x.firmware && x.firmware_ha && x.firmware !== x.firmware_ha ? `(in Home Assistant: ${x.firmware_ha})` : "" })])}
        ${gruppe("Weitere Angaben", "mdi:format-list-bulleted", x.weitere.map((w) => z(w.name, w.wert)))}
        ${this._dokumenteHtml(x)}
        ${x.fehlt.length && !x.archiviert ? `<div class="klein">Fehlt noch: ${esc(x.fehlt.join(", "))}</div>` : ""}
        <div class="knoepfe"><button class="k haupt" data-aktion="bearbeiten|${esc(x.id)}"><ha-icon icon="mdi:pencil-outline"></ha-icon>Bearbeiten</button>
          ${x.archiviert ? `<button class="k" data-aktion="geraet|${esc(x.id)}|zurueckholen"><ha-icon icon="mdi:archive-arrow-up-outline"></ha-icon>Zurückholen</button>` : `<button class="k" data-aktion="geraet|${esc(x.id)}|archivieren" title="Verkauft, verschenkt oder entsorgt"><ha-icon icon="mdi:archive-outline"></ha-icon>Ausmustern</button>`}
          ${this._gruppe(x.gruppe) ? `<button class="k" data-aktion="grHeraus|${esc(x.id)}" title="Das Gerät bleibt und steht wieder einzeln in der Liste"><ha-icon icon="mdi:link-variant-off"></ha-icon>Aus Gruppe nehmen</button>` : x.archiviert ? "" : `<button class="k" data-aktion="grNeu|${esc(x.id)}" title="Mit anderen Geräten als ein Teil zeigen"><ha-icon icon="mdi:package-variant-closed-plus"></ha-icon>Zu Gruppe …</button>`}
          ${x.stueck > 1 && !x.archiviert ? `<button class="k" data-aktion="frage|teil:${esc(x.id)}" title="Aus den ${x.stueck} Stück werden ${x.stueck} einzelne Geräte in einer Gruppe"><ha-icon icon="mdi:call-split"></ha-icon>Aufteilen</button>` : ""}
          ${x.teil_text ? `<button class="k" data-aktion="frage|zus:${esc(x.id)}" title="Macht das Aufteilen rückgängig: Alle Teile werden wieder ein Eintrag"><ha-icon icon="mdi:call-merge"></ha-icon>Wieder zusammenfassen</button>` : ""}
          <button class="k rot" data-aktion="frage|${esc(x.id)}"><ha-icon icon="mdi:delete-outline"></ha-icon>Löschen</button></div>
        ${this._frage === `teil:${x.id}` ? `<div class="frage" style="border-color:var(--primary-color)"><b>In ${x.stueck} einzelne Geräte aufteilen?</b><div class="klein">Aus diesem Eintrag werden ${x.stueck} einzelne Geräte${this._gruppe(x.gruppe) ? ` in der Gruppe „${esc(this._gruppe(x.gruppe).name)}“` : ` in einer neuen Gruppe „${esc(x.anzeige)}“`}. Jedes bekommt alle Angaben und Dokumente von hier${ok(x.kaufpreis) ? ` und seinen Anteil am Preis (${esc(eur(x.kaufpreis / x.stueck))})` : ""}; Seriennummer, Netzwerkdaten und Garantiefall bleiben bei Teil 1. Danach kannst du jedem Teil eigene Angaben geben (Standort, Seriennummer, Zustand …). Zurück geht es an jedem Teil mit „Wieder zusammenfassen“.</div><div class="knoepfe"><button class="k haupt" data-aktion="geraet|${esc(x.id)}|aufteilen"><ha-icon icon="mdi:call-split"></ha-icon>Aufteilen</button><button class="k" data-aktion="frage|">Abbrechen</button></div></div>` : ""}
        ${this._frage === `zus:${x.id}` ? `<div class="frage"><b>Alle Teile wieder zu einem Eintrag zusammenfassen?</b><div class="klein">Alle noch vorhandenen Teile dieser Packung werden wieder <b>ein</b> Eintrag mit Anzahl und Gesamtpreis. Es bleiben die Angaben von Teil 1; Dokumente der anderen Teile kommen dazu, ihre Seriennummern stehen danach in der Notiz. Was du an den anderen Teilen sonst eingetragen hast (eigener Name, Standort, Zustand, Netzwerkdaten …), geht verloren.</div><div class="knoepfe"><button class="k haupt" data-aktion="geraet|${esc(x.id)}|zusammenfassen"><ha-icon icon="mdi:call-merge"></ha-icon>Zusammenfassen</button><button class="k" data-aktion="frage|">Abbrechen</button></div></div>` : ""}
        ${this._gf && !this._gf.id && this._gf.bei === x.id ? this._gruppeFormHtml() : ""}
        ${this._frage === x.id ? `<div class="frage"><b>„${esc(x.anzeige)}“ löschen?</b><div class="klein">Alle Angaben hier sind danach weg. Dokumente bleiben in Paperless. Für Geräte, die du nicht mehr hast, gibt es „Ausmustern“.</div><div class="knoepfe"><button class="k rot-voll" data-aktion="geraet|${esc(x.id)}|loeschen">Löschen</button><button class="k" data-aktion="frage|">Abbrechen</button></div></div>` : ""}
        ${PebsWeitergeben.knoepfe(this, { id: wgId, titel: `Gerät: ${x.anzeige}`, text, quelle: HERKUNFT, tags: ["Geräte"], aufgabe: x.anzeige, fragen: true }, { kompakt: true })}
        ${PebsVerbund.html(this, { herkunft: DOMAIN, id: x.id, schluessel: PebsWeitergeben.schluessel({ quelle: HERKUNFT, id: wgId }), bezuege: this._bezuege(x) })}
      </div>`;
    }

    // „2 Packungen à 3 = 6 Stück“
    _packungen(x) { return `${x.menge} ${x.menge > 1 ? "Packungen" : "Packung"} à ${x.packung} = ${x.stueck} Stück`; }

    // Überschrift automatisch: Das Namensfeld zeigt die Überschrift nach dem Aufbau des Nutzers (Einstellung titel_muster,
    // Standard „Kategorie Hersteller Modell“) und folgt jeder Änderung. Der eigene Name
    // (werte.name) bleibt unberührt im Hintergrund. Wer ins Feld tippt, schaltet auf den eigenen Namen um.
    _titelFelder() { return this._d.titel_felder || TITEL_FELDER; }
    _titelMuster() { return this._d.einstellungen?.titel_muster || this._d.titel_standard || TITEL_STANDARD; }
    _titelVorgabe() { return pebsTitel(this._form.werte, this._titelMuster(), this._titelFelder()); }

    _titelFeld() { return (this._form.auto && this._titelVorgabe()) || this._form.werte.name; }

    _titelText() {
      const f = this._form;
      const zahl = (t) => { const n = String(t || "").trim() ? zahlLesen(t) : 1; return Number.isInteger(n) && n > 0 ? n : 1; };
      const n = zahl(f.werte.menge) * zahl(f.werte.packung);
      const titel = this._titelFeld().trim();
      const eigen = f.werte.name.trim();
      return [titel ? `In der Liste: ${n > 1 ? `${n}${NB}×${NB}` : ""}${titel}` : "Entsteht automatisch nach dem Aufbau der Überschrift",
        f.auto && eigen && eigen !== titel ? `eigener Name bleibt gespeichert: ${eigen}` : ""].filter(Boolean).join(" · ");
    }

    _titelZeigen(feld = true) {
      const wurzel = this.shadowRoot;
      const el = wurzel.querySelector('[data-f="name"]');
      if (feld && el && el.value !== this._titelFeld()) el.value = this._titelFeld();
      const s = wurzel.querySelector("[data-titel]");
      if (s) s.textContent = this._titelText();
      const h = wurzel.querySelector("[data-auto]");
      if (h) h.checked = this._form.auto;
    }

    // Unter dem Feld „Stück je Packung“ beim Tippen: Stückzahl und Stückpreis
    _stueckText(w) {
      const n = String(w.menge || "").trim() ? zahlLesen(w.menge) : 1;
      const p = zahlLesen(w.packung);
      if (!Number.isInteger(n) || n < 1 || !Number.isInteger(p) || p < 2) return "";
      const preis = zahlLesen(w.kaufpreis);
      return `= ${n * p} Stück${ok(preis) ? `, ${eur(preis / (n * p))} je Stück` : ""}`;
    }

    _bezuege(x) {
      const nr = String(x.bestellnummer || "").replace(/\s+/g, "").toUpperCase();
      return [...x.dokumente.map((d) => `paperless:${d.paperless_id}`), ...x.doks.map((d) => `dokument:${d}`), ...(nr.replace(/[^A-Z0-9]/g, "").length >= 5 ? [`bestellnr:${nr}`] : [])];
    }

    _dokumenteHtml(x) {
      const admin = this._d.admin;
      const zeilen = x.dokumente.map((d) => {
        const key = `${x.id}:${d.paperless_id}`;
        const offen = this._ansichten.has(key);
        return `<div class="beleg"><div class="bt"><ha-icon icon="${DOK_ICON[d.art] || "mdi:file-document-outline"}"></ha-icon><b>${esc(d.titel || `Dokument ${d.paperless_id}`)}</b><span class="klein">${esc([this._d.dok_arten[d.art], d.datum ? datum(d.datum) : ""].filter(Boolean).join(" · "))}</span></div>
          <div class="knoepfe treffer" style="border:0;padding:0"><button class="k mini ${offen ? "" : "haupt"}" data-aktion="dokZeigen|${esc(x.id)}|${d.paperless_id}"><ha-icon icon="${offen ? "mdi:chevron-up" : "mdi:eye-outline"}"></ha-icon>${offen ? "Ausblenden" : "Anzeigen"}</button><button class="k mini" data-aktion="belegOeffnen|${d.paperless_id}"><ha-icon icon="mdi:open-in-new"></ha-icon>Öffnen</button>
            ${admin ? `<select data-dokart="${esc(x.id)}|${d.paperless_id}" aria-label="Art des Dokuments">${azPaare(this._d.dok_arten).map(([k, n]) => `<option value="${k}"${d.art === k ? " selected" : ""}>${esc(n)}</option>`).join("")}</select><button class="k mini rot" data-aktion="dokWeg|${esc(x.id)}|${d.paperless_id}" title="Vom Gerät lösen – das Dokument bleibt in Paperless"><ha-icon icon="mdi:link-variant-off"></ha-icon>Lösen</button>` : ""}</div>
          <div class="ansicht-platz" data-platz="${esc(key)}"></div></div>`;
      }).join("");
      const s = this._suchen.get(x.id);
      let suche = "";
      if (s) {
        const da = new Set(x.dokumente.map((d) => d.paperless_id));
        suche = `<div class="suche-box" data-anker="s:${esc(x.id)}"><div class="such"><input type="search" data-ds="${esc(x.id)}" data-fokus="ds:${esc(x.id)}" value="${esc(s.text || "")}" placeholder="Suchtext (leer = passend zum Gerät)" aria-label="Suchtext"><button class="k" data-aktion="suchen|${esc(x.id)}"><ha-icon icon="mdi:magnify"></ha-icon>Suchen</button><button class="k" data-aktion="sucheZu|${esc(x.id)}"><ha-icon icon="mdi:close"></ha-icon>Schließen</button></div>
          ${s.laedt ? `<div class="klein">sucht in Paperless …</div>` : s.fehler ? `<div class="fehlertext">${esc(s.fehler)}</div>` : (s.treffer || []).map((t) => `<div class="treffer"><div class="tt"><b>${esc(t.titel)}</b><span class="klein">${esc([t.datum ? datum(t.datum) : "", t.korrespondent, t.typ].filter(Boolean).join(" · "))}</span></div><div class="knoepfe">${da.has(t.paperless_id) ? `<span class="marke gruen">zugeordnet</span>` : `<button class="k mini haupt" data-aktion="zuordnen|${esc(x.id)}|${t.paperless_id}"><ha-icon icon="mdi:paperclip-plus"></ha-icon>Zuordnen</button>`}<button class="k mini" data-aktion="belegOeffnen|${t.paperless_id}"${pebsAnsehen({ pfad: `${BELEG_URL}/${Number(t.paperless_id)}`, titel: t.titel || "Dokument" })}><ha-icon icon="mdi:eye-outline"></ha-icon>Ansehen</button></div></div>`).join("") || `<div class="klein">Nichts Passendes in Paperless gefunden.</div>`}</div>`;
      }
      const hoch = admin && x.garantie.in_liste && this._d.garantieliste && this._hass.services?.pebs_garantieablaufliste?.beleg && window.pebsAssistent?.da?.(this._hass);
      const knopf = admin && this._d.paperless && !s ? `<div class="knoepfe"><button class="k" data-aktion="sucheAuf|${esc(x.id)}"><ha-icon icon="mdi:file-search-outline"></ha-icon>Dokument suchen</button>${hoch ? `<button class="k" data-aktion="hochladen|${esc(x.id)}"><ha-icon icon="mdi:file-upload-outline"></ha-icon>Rechnung hochladen</button>` : ""}</div>` : "";
      return zeilen || suche || knopf ? `<div class="gruppe"><h4><ha-icon icon="mdi:paperclip"></ha-icon>Dokumente</h4>${zeilen}${knopf}${suche}</div>` : "";
    }

    // ------------------------------------------------------------------ Vorschläge
    _vorschlaegeHtml() {
      const alle = (this._d.vorschlaege || []).filter((v) => this._passt([v.werte.name, v.werte.hersteller, v.werte.modell, v.werte.seriennummer, v.werte.ip, v.werte.mac, v.werte.standort, v.integration]));
      const liste = alle;
      const geraete = (this._d.geraete || []).filter((x) => !x.archiviert);
      const zeigen = liste.slice(0, this._vMehr);
      return `<div class="klein" style="margin:6px 0">Geräte, die Home Assistant kennt und die noch nicht in der Liste stehen. Steht eins schon da, tippe auf „Verknüpfen“, sonst auf „Übernehmen“.</div>
        ${zeigen.map((v) => { const w = v.werte; return `<div class="beleg" data-anker="v:${esc(v.key)}"><div class="bt"><ha-icon icon="${iconVon(w.bereich)}"></ha-icon><b>${esc(w.name)}</b></div>
          <div class="klein">${esc([[w.hersteller, w.modell].filter(Boolean).join(" "), w.seriennummer ? `SN ${w.seriennummer}` : "", w.standort, w.ip, v.integration].filter(Boolean).join(" · "))}</div>
          <div class="knoepfe treffer" style="border:0;padding:0"><button class="k mini haupt" data-aktion="vorschlag|uebernehmen" data-key="${esc(v.key)}"><ha-icon icon="mdi:plus"></ha-icon>Übernehmen</button><button class="k mini" data-aktion="vorschlag|verwerfen" data-key="${esc(v.key)}"><ha-icon icon="mdi:eye-off-outline"></ha-icon>Ausblenden</button>
          ${geraete.length ? this._zuKnopfHtml(v) : ""}</div>${geraete.length && this._zuAuf?.key === v.key ? this._zuListeHtml(v, geraete) : ""}${v.gleich ? `<div class="klein" style="color:${ORANGE}">${v.sicher ? "Gleiche Seriennummer wie" : "Ähnlich wie"} „${esc(this._geraet(v.gleich)?.name || "")}“</div>` : ""}</div>`; }).join("") || `<div class="leer">${this._suche ? "Nichts gefunden." : "Keine Vorschläge."}</div>`}
        ${liste.length > zeigen.length ? `<div class="knoepfe"><button class="k" data-aktion="vMehr" data-pebs-weiter><ha-icon icon="mdi:chevron-down"></ha-icon>Weitere ${Math.min(30, liste.length - zeigen.length)} von ${liste.length - zeigen.length} zeigen</button></div>` : ""}
        ${this._d.verworfen ? `<div class="knoepfe"><button class="k mini" data-aktion="vorschlag|wieder"><ha-icon icon="mdi:restore"></ha-icon>${this._d.verworfen} ausgeblendete wieder zeigen</button></div>` : ""}`;
    }

    // „Gehört zu …“: Knopf mit dem gewählten Gerät, darunter bei Bedarf Suchfeld und Trefferliste
    _zuGewaehlt(v) { return this._geraet(this._zuWahl.has(v.key) ? this._zuWahl.get(v.key) : v.gleich); }

    _zuKnopfHtml(v) {
      const x = this._zuGewaehlt(v);
      const auf = this._zuAuf?.key === v.key;
      return `<button class="k mini zu-knopf" data-aktion="zuAuf" data-key="${esc(v.key)}" aria-expanded="${auf}" title="Mit vorhandenem Gerät verknüpfen"><span>${x ? esc(x.anzeige) : "Gehört zu …"}</span><ha-icon icon="${auf ? "mdi:chevron-up" : "mdi:chevron-down"}"></ha-icon></button><button class="k mini" data-aktion="vorschlag|verknuepfen" data-key="${esc(v.key)}"><ha-icon icon="mdi:link-variant"></ha-icon>Verknüpfen</button>`;
    }

    _zuListeHtml(v, geraete) {
      return `<div class="suche-box"><div class="such"><input type="search" data-zu-suche data-fokus="zu:${esc(v.key)}" value="${esc(this._zuAuf.text)}" placeholder="Gerät suchen: Name, Hersteller, Modell, Standort …" aria-label="Gerät suchen" autocomplete="off"></div><div class="zu-liste">${this._zuTrefferHtml(v, geraete)}</div></div>`;
    }

    _zuTreffer(geraete) {
      return geraete.filter((x) => this._passt([x.name, x.anzeige, x.hersteller, x.modell, x.artikelnummer, x.seriennummer, x.bereich, x.kategorie, x.standort, x.ip, x.person, x.eigene_nr, x.zweck, x.name_import], this._zuAuf.text)).sort((a, b) => azVergleich(a.anzeige, b.anzeige));
    }

    _zuTrefferHtml(v, geraete) {
      const wahl = this._zuGewaehlt(v)?.id;
      return this._zuTreffer(geraete).map((x) => `<button class="zu-treffer ${x.id === wahl ? "an" : ""}" data-aktion="zuWahl|${esc(x.id)}" data-key="${esc(v.key)}"><b>${esc(x.anzeige)}</b><span class="klein">${esc([[x.hersteller, x.modell].filter(Boolean).join(" "), x.bereich, x.standort].filter(Boolean).join(" · "))}</span></button>`).join("") || `<div class="klein" style="padding:8px">Kein Gerät gefunden.</div>`;
    }

    // ------------------------------------------------------------------ Formular
    _formVon(x) {
      if (this._musterAuf?.ort === "form") this._musterAuf = null; // neues Formular: Aufbau-Feld zu
      const werte = { zustand: x?.zustand || "betrieb", notiz: x?.notiz || "", garantie_art: x?.garantie_art || "garantie" };
      for (const [, , felder] of FORM) for (const [f] of felder) werte[f] = x ? (f === "kaufpreis" || f === "einzelpreis" ? (ok(x.kaufpreis) ? zahlF(x.kaufpreis / (f === "einzelpreis" ? x.menge || 1 : 1)).replace(/\./g, "") : "") : f === "fall_datum" ? x.fall?.datum || "" : f === "fall_notiz" ? x.fall?.notiz || "" : String(x[f] || "")) : "";
      return { id: x?.id || "", auto: x ? !!x.titel_auto : true, werte, weitere: (x?.weitere || []).map((w) => ({ ...w })) };
    }

    _formHtml() {
      const f = this._form;
      const x = f.id ? this._geraet(f.id) : null;
      const alle = this._d.geraete || [];
      const werteVon = (k) => [...new Set(alle.map((y) => y[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de"));
      const listen = { bereiche: this._d.bereiche, standorte: this._d.standorte, zwecke: this._d.zwecke || werteVon("zweck"), personen: this._d.personen, hersteller: werteVon("hersteller"), haendler: werteVon("haendler") };
      // IP-Adressen aus der FRITZ!Box als Auswahl beim Tippen (Adresse mit Gerätenamen) – nichts wird geprüft
      const netz = [...(this._d.netz || [])].sort((a, b) => azVergleich(a.name, b.name)).map((n) => `<option value="${esc(n.ip)}" label="${esc(n.name)}">`).join("");
      const wahl = (k, werte) => `<select data-f="${k}">${azPaare(werte).map(([a, n]) => `<option value="${a}"${f.werte[k] === a ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
      const unten = { name: `<small data-titel>${esc(this._titelText())}</small>`, packung: `<small data-stueck>${esc(this._stueckText(f.werte))}</small>`, garantie_bis: `<small data-berechnet>${esc(this._endeText(f.werte))}</small>`, ip: netz ? "<small>Adressen aus der FRITZ!Box erscheinen als Auswahl</small>" : "" };
      return `<div class="form" data-form data-anker="form"><h4><ha-icon icon="${f.id ? "mdi:pencil-outline" : "mdi:plus"}"></ha-icon>${f.id ? "Gerät bearbeiten" : "Neues Gerät"}</h4>
        ${FORM.map(([titel, icon, felder]) => `<h4 style="margin-top:12px"><ha-icon icon="${icon}"></ha-icon>${titel}</h4><div class="feld">${felder.map(([k, n, attr = "", liste]) => k === "kategorie" ? this._katHtml() : `<label class="${["name", "name_import", "handbuch_url", "web_url", "fall_notiz"].includes(k) ? "breit" : ""}"><span>${n}</span><input data-f="${k}" data-fokus="f:${k}" value="${esc(k === "name" ? this._titelFeld() : f.werte[k] ?? "")}" ${attr} ${liste ? `list="pebs-gv-${liste}"` : ""}>${unten[k] || ""}</label>${k === "name" ? `<label class="haken breit"><input type="checkbox" data-auto ${f.auto ? "checked" : ""}> Überschrift automatisch aktualisieren</label>${this._musterZeile("form")}` : ""}`).join("")}${titel === "Gerät" ? `<label><span>Zustand</span>${wahl("zustand", this._d.zustaende)}</label>` : titel === "Garantie" ? `<label><span>Art</span>${wahl("garantie_art", this._d.garantie_arten)}</label>` : ""}</div>`).join("")}
        <h4 style="margin-top:12px"><ha-icon icon="mdi:format-list-bulleted"></ha-icon>Weitere Angaben</h4>
        ${f.weitere.map((w, i) => `<div class="paar"><input data-w="${i}|name" data-fokus="w:${i}n" value="${esc(w.name)}" placeholder="z. B. Nennleistung" aria-label="Bezeichnung"><input data-w="${i}|wert" data-fokus="w:${i}w" value="${esc(w.wert)}" placeholder="Wert" aria-label="Wert"></div>`).join("")}
        <div class="knoepfe"><button class="k mini" data-aktion="weitere"><ha-icon icon="mdi:plus"></ha-icon>Angabe hinzufügen</button></div>
        <div class="feld"><label class="breit"><span>Notiz (keine Passwörter)</span><textarea data-f="notiz" data-fokus="f:notiz" maxlength="3000">${esc(f.werte.notiz)}</textarea></label></div>
        ${Object.entries(listen).map(([k, w]) => `<datalist id="pebs-gv-${k}">${az(w).map((v) => `<option value="${esc(v)}">`).join("")}</datalist>`).join("")}<datalist id="pebs-gv-netz">${netz}</datalist>
        <div class="knoepfe"><button class="k haupt" data-aktion="formSpeichern"><ha-icon icon="mdi:content-save-outline"></ha-icon>Speichern</button><button class="k" data-aktion="formWeg"><ha-icon icon="mdi:close"></ha-icon>Abbrechen</button></div></div>`;
    }

    // ---- Aufbau der Überschrift (ab 2.19.0): zentral gespeichert (Einstellung titel_muster), zu öffnen unter dem Haken im
    // Formular und in den Einstellungen. Variablen kommen per Tipp an die Schreibmarke, darunter steht die Vorschau.
    _musterZeile(ort) {
      const auf = this._musterAuf?.ort === ort;
      const knopf = this._d.admin && this._d.titel_felder ? `<button type="button" class="k mini" data-aktion="musterAuf|${ort}" aria-expanded="${auf}"><ha-icon icon="mdi:${auf ? "chevron-up" : "tune-variant"}"></ha-icon>${auf ? "Aufbau zuklappen" : "Aufbau ändern …"}</button>` : "";
      return `<div class="muster-zeile breit" data-anker="muster-${ort}"><span>Aufbau der Überschrift: <code>${esc(this._titelMuster())}</code></span>${knopf}</div>${auf ? this._musterHtml() : ""}`;
    }

    _musterWerte() { // woran die Vorschau gezeigt wird: das Gerät im Formular, sonst das erste mit dem Haken
      if (this._form) return { werte: this._form.werte, wer: "dieses Gerät" };
      const alle = (this._d.geraete || []).filter((x) => !x.archiviert);
      const x = alle.find((y) => y.titel_auto && y.eigene_nr) || alle.find((y) => y.titel_auto) || alle[0];
      return x ? { werte: x, wer: `„${x.anzeige}“` } : { werte: {}, wer: "" };
    }

    _musterVorschau() {
      const s = this._musterAuf;
      const fehler = titelFehler(s.text, this._titelFelder());
      if (fehler) return { text: fehler, fehler: true };
      const { werte, wer } = this._musterWerte();
      const titel = pebsTitel(werte, s.text.trim() || this._d.titel_standard || TITEL_STANDARD, this._titelFelder());
      return { text: titel ? `Vorschau${wer ? ` für ${wer}` : ""}: ${titel}` : "Vorschau: leer – bei diesem Gerät ist keine der eingesetzten Angaben gefüllt. Dann bleibt sein gespeicherter Name stehen.", fehler: false };
    }

    _musterHtml() {
      const s = this._musterAuf;
      const v = this._musterVorschau();
      const n = (this._d.geraete || []).filter((x) => x.titel_auto).length;
      const hk = this._hilfeK("muster", "So funktioniert der Aufbau", [
          "<b>Variablen:</b> Jede Variable steht in geschweiften Klammern, z. B. <code>{Gerätekategorie}</code>. Ein Tipp auf einen der Knöpfe setzt sie an die Schreibmarke. In der Überschrift steht dann an dieser Stelle der Wert des Geräts.",
          "<b>Beispiel:</b> <code>{Gerätekategorie} {Hersteller} {Modell} - {Eigene Nummer} {Einsatzzweck}</code> ergibt „Steckdose Meross mss310 - S12 Aquarium Heizstab“.",
          "<b>Leere Angaben:</b> Ist bei einem Gerät eine Angabe leer, fällt sie weg – ohne doppelte Leerzeichen und ohne übrig gebliebenen Strich am Anfang, am Ende oder doppelt in der Mitte. Eigener Text (z. B. „Nr.“) bleibt immer stehen.",
          "<b>Hersteller nicht doppelt:</b> Beginnt das Modell schon mit dem Hersteller, wird der Hersteller nicht noch einmal davor geschrieben.",
          "<b>Ein Aufbau für alle:</b> Er wird zentral gespeichert. Nach „Aufbau speichern“ heißen sofort alle Geräte mit dem Haken danach; Geräte ohne Haken behalten ihren eigenen Namen. Den Haken für viele auf einmal setzt du unter „Mehrere ändern“ › „Überschrift“.",
          "<b>Wo:</b> hier unter dem Haken beim Bearbeiten eines Geräts und unter „Einstellungen“ – beides ist derselbe Aufbau. Ändern können ihn nur Administratoren.",
        ]);
      return `<div class="muster breit"><div class="hk-kopf"><b>Aufbau der Überschrift</b>${hk.knopf}</div>${hk.text}
        <div class="klein">Gilt für alle Geräte mit dem Haken „Überschrift automatisch aktualisieren“ – zurzeit ${n}. Tippe die Variablen in der gewünschten Reihenfolge an; dazwischen kannst du Leerzeichen, Striche oder eigenen Text schreiben.</div>
        <input data-muster data-fokus="muster" maxlength="300" value="${esc(s.text)}" placeholder="${esc(this._d.titel_standard || TITEL_STANDARD)}" aria-label="Aufbau der Überschrift" autocomplete="off" autocapitalize="off" spellcheck="false">
        <div class="knoepfe">${Object.values(this._titelFelder()).sort(azVergleich).map((name) => `<button type="button" class="k mini" data-aktion="musterVar" data-wert="${esc(name)}"><ha-icon icon="mdi:plus"></ha-icon>${esc(name)}</button>`).join("")}</div>
        <div class="vorschau ${v.fehler ? "fehler" : ""}" data-muster-vorschau>${esc(v.text)}</div>
        <div class="knoepfe"><button type="button" class="k haupt" data-aktion="musterSpeichern"><ha-icon icon="mdi:content-save-outline"></ha-icon>Aufbau speichern</button><button type="button" class="k" data-aktion="musterStandard"><ha-icon icon="mdi:restore"></ha-icon>Standard einsetzen</button><button type="button" class="k" data-aktion="musterZu"><ha-icon icon="mdi:close"></ha-icon>Schließen</button></div></div>`;
    }

    _a_musterAuf(ort) {
      this._musterAuf = this._musterAuf?.ort === ort ? null : { ort, text: this._titelMuster() };
      if (this._musterAuf) this._scrollZu = `muster-${ort}`;
      this._darstellen();
    }

    _a_musterZu() { this._musterAuf = null; this._darstellen(); }

    _musterSetzen(text, marke = text.length) { // Feld und Vorschau ohne Neuzeichnen, die Schreibmarke bleibt im Feld
      this._musterAuf.text = text;
      const el = this.shadowRoot.querySelector("[data-muster]");
      if (el) { el.value = text; el.focus({ preventScroll: true }); try { el.setSelectionRange(marke, marke); } catch (_e) { /* nicht jedes Feld kann das */ } }
      this._musterZeigen();
    }

    _musterZeigen() {
      const v = this._musterVorschau();
      const el = this.shadowRoot.querySelector("[data-muster-vorschau]");
      if (el) { el.textContent = v.text; el.classList.toggle("fehler", v.fehler); }
    }

    _a_musterVar(_w, _x, knopf) {
      const s = this._musterAuf;
      if (!s) return;
      const el = this.shadowRoot.querySelector("[data-muster]");
      const a = Math.min(el?.selectionStart ?? s.text.length, s.text.length);
      const b = Math.min(el?.selectionEnd ?? a, s.text.length);
      const davor = s.text.slice(0, a);
      const danach = s.text.slice(b);
      const neu = `${davor && !/\s$/.test(davor) ? " " : ""}{${knopf.dataset.wert}}${danach && !/^\s/.test(danach) ? " " : ""}`;
      this._musterSetzen((davor + neu + danach).slice(0, 300), Math.min(davor.length + neu.length, 300));
    }

    _a_musterStandard() { if (this._musterAuf) this._musterSetzen(this._d.titel_standard || TITEL_STANDARD); }

    async _a_musterSpeichern(_w, _x, knopf) {
      const s = this._musterAuf;
      if (!s) return null;
      const fehler = titelFehler(s.text, this._titelFelder());
      if (fehler) return this._sp.speichern(knopf, async () => `Aufbau der Überschrift: ${fehler}`);
      return this._speichern(knopf, "einstellungen", { titel_muster: s.text.trim() }, () => { this._musterAuf = null; });
    }

    // Gerätekategorie: Knopf, darunter Suchfeld mit Trefferliste; was es noch nicht gibt, lässt sich neu anlegen
    get _kf() { return this._form || this._mehr; }

    _katHtml() {
      const f = this._kf;
      const auf = !!f.kat;
      const w = f.werte.kategorie;
      return `<div class="kat" data-anker="kat"><span>Gerätekategorie</span><button type="button" class="kat-knopf" data-aktion="katAuf" data-fokus="f:kategorie" aria-expanded="${auf}" aria-label="Gerätekategorie${w ? `: ${esc(w)}` : ""}"><span class="${w ? "" : "leer-wert"}">${esc(w || (this._mehr ? "nicht ändern" : "Auswählen …"))}</span><ha-icon icon="mdi:chevron-${auf ? "up" : "down"}"></ha-icon></button>
        ${auf ? `<div class="suche-box"><div class="such"><input type="search" data-kat-suche data-fokus="kat" maxlength="60" value="${esc(f.kat.text)}" placeholder="Suchen oder neu …" aria-label="Kategorie suchen oder neu eingeben" autocomplete="off"></div><div class="zu-liste">${this._katTrefferHtml()}</div></div>` : ""}</div>`;
    }

    _katTreffer() {
      const eigene = this._kf.werte.kategorie;
      const alle = [...(this._d.kategorien || [])];
      if (eigene && !alle.includes(eigene)) alle.push(eigene); // gerade neu angelegt, noch nicht gespeichert
      alle.sort(azVergleich);
      const text = this._kf.kat.text.trim().replace(/\s+/g, " ");
      const gleich = alle.find((k) => k.toLowerCase() === text.toLowerCase());
      return { liste: alle.filter((k) => this._passt([k], text)), neu: text && !gleich ? text : "", gleich };
    }

    _katTrefferHtml() {
      const { liste, neu } = this._katTreffer();
      const w = this._kf.werte.kategorie;
      const zeile = (wert, inhalt, an = false) => `<button type="button" class="zu-treffer ${an ? "an" : ""}" data-aktion="katWahl" data-wert="${esc(wert)}">${inhalt}</button>`;
      return liste.map((k) => zeile(k, esc(k), k === w)).join("")
        + (neu ? zeile(neu, `<b>„${esc(neu)}“ neu anlegen</b>`) : "")
        + (w && !this._kf.kat.text.trim() ? zeile("", `<span class="klein">${this._mehr ? "Nicht ändern" : "Keine Kategorie"}</span>`) : "");
    }

    // Garantieende wie in der Integration (§ 188 BGB): derselbe Tag im Zielmonat, sonst dessen letzter Tag
    _endeText(w) {
      if (w.garantie_bis) return "von Hand eingetragen";
      const beginn = w.garantie_start || w.kaufdatum;
      const m = zahlLesen(w.garantie_monate);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(beginn || "") || !Number.isInteger(m) || m < 1) return "berechnet aus Kaufdatum und Dauer";
      const [j, mo, t] = beginn.split("-").map(Number);
      const ziel = j * 12 + mo - 1 + m;
      const jahr = Math.floor(ziel / 12);
      const monat = (ziel % 12) + 1;
      const tag = Math.min(t, new Date(jahr, monat, 0).getDate());
      return `berechnet: ${String(tag).padStart(2, "0")}.${String(monat).padStart(2, "0")}.${jahr}`;
    }

    // ------------------------------------------------------------------ Einstellungen und Hilfe
    _einstHtml() {
      const e = this._d.einstellungen;
      const q = this._d.quellen;
      const h = (k, t) => `<label class="haken"><input type="checkbox" data-e="${k}" ${e[k] ? "checked" : ""}> ${t}</label>`;
      return `<div class="einst" data-anker="einst"><h4><ha-icon icon="mdi:tune-variant"></ha-icon>Allgemein</h4>${h("aus_ha", "Vorschläge aus Home Assistant")}${h("nur_admins", "Nur Administratoren sehen die Geräte")}
        ${this._musterZeile("einst")}
        <div class="knoepfe"><button class="k haupt" data-aktion="einstSpeichern"><ha-icon icon="mdi:content-save-outline"></ha-icon>Speichern</button></div>
        <div class="klein" style="margin-top:8px">Gelesen: ${q.ha} Geräte in Home Assistant · ${q.fritz} Adressen aus der FRITZ!Box · Garantieliste ${this._d.garantieliste ? "wird von hier gefüllt" : "nicht verbunden"} · Paperless ${this._d.paperless ? "eingerichtet" : "nicht eingerichtet"} · Version ${VERSION}</div>
        ${this._hilfe("einst", "Was bedeuten die Einstellungen?", ["<b>Vorschläge:</b> Haken weg, wenn keine Geräte aus Home Assistant vorgeschlagen werden sollen. Schon übernommene bleiben.", "<b>Aufbau der Überschrift (neu in 2.19):</b> So setzt sich die Überschrift aller Geräte mit dem Haken „Überschrift automatisch aktualisieren“ zusammen. „Aufbau ändern …“ öffnet das Feld mit den Variablen und der Vorschau; gespeichert wird er mit „Aufbau speichern“ dort, nicht mit dem Knopf „Speichern“ der Einstellungen.", "<b>Nur Administratoren:</b> Andere Benutzer sehen die Geräte dann nicht. Vorschläge, die Suche in Paperless und diese Einstellungen sehen immer nur Administratoren."])}</div>`;
    }

    _hilfeAllgemein() {
      return this._hilfe("allgemein", "Wichtig zu wissen", [
        "<b>Dokument neu laden (neu in 2.26):</b> Lädt ein Dokument, steht „Neu laden“ daneben: Das lädt nur dieses eine neu – alles andere bleibt offen und an seiner Stelle. Ist es schon zu sehen, macht das der Knopf ⟳ in der Leiste darüber. Kommt 20 Sekunden lang nichts an, bricht die Karte den hängenden Abruf ab und versucht es von selbst noch einmal (dann 40, zuletzt 90 Sekunden) und schreibt dazu, woran es hing: „Anmelden“ (Home Assistant), „Abholen“ (Paperless bzw. die Verbindung) oder „Öffnen“ (das PDF auf diesem Gerät).",
        "<b>Mit zwei Fingern zoomen (neu in 2.25):</b> Jede Datei, die du hier ansiehst (PDF, Foto, Kassenzettel), lässt sich mit zwei Fingern größer und kleiner ziehen; die Stelle zwischen den Fingern bleibt stehen, mit einem Finger schiebst du den Ausschnitt. Ein PDF wird nach dem Loslassen scharf nachgezeichnet, die Lupen-Knöpfe und die Prozentzahl gehen mit. Am Rechner: Strg + Mausrad. Gezoomt wird nur die Datei in ihrem Rahmen, nicht die ganze Seite.",
        "<b>Groß ansehen und drucken (neu in 2.27):</b> Über jeder Datei, die du hier ansiehst, steht jetzt „Drucken“. Es öffnet sie groß mit den Druckangaben. Dort gibt es Plus und Minus, zwei Finger zum Zoomen und „Drucken“: Das schickt es direkt an den Drucker zu Hause (Schwarzweiß voreingestellt; Farbe, Seiten und Exemplare wählst du vorher), gespeichert wird nichts. Das Kreuz oder die Zurück-Taste schließt die Ansicht, du bist wieder an derselben Stelle. Neu in 2.28.1: Auch „Ansehen“ an einem Treffer der Suche „Dokument suchen“ öffnet so – bisher in einem neuen Fenster. Braucht den peBs Assistenten (ab 1.122).",
        "<b>Entscheiden im Persönlichen Assistenten (neu in 2.22):</b> Die Frage „Bestellung mit mehreren Artikeln – als Gruppe zeigen?“ beantwortest du jetzt im peBs Assistenten unter „Zu tun“ › „Zu entscheiden“ („Geräte: als Gruppe zeigen?“): <b>Zusammenfassen …</b> fragt nach dem Namen, <b>Zu „…“ dazu</b> nimmt die Artikel in die vorhandene Gruppe, <b>Einzeln lassen</b> fragt nicht wieder. Hier steht am Hinweis der Knopf <b>Im Berater entscheiden</b> – er springt direkt zu genau dieser Bestellung. Dort stehen auch die „Geräte aus Dokumenten“, bei denen etwas zu klären ist. <b>Hier bleiben:</b> Gruppe bearbeiten, Geräte aufteilen oder zusammenführen, Korrigieren – das sind Korrekturen, keine Fragen. Ohne den Assistenten (oder mit einer Fassung vor 1.114) bleibt alles wie bisher in dieser Karte.",
        "<b>Sprung in den Berater – und genau dorthin zurück (neu mit peBs Assistent 1.126):</b> „Im Berater entscheiden“ landet genau bei der betroffenen Bestellung. Sie ist umrandet und steht oben im Bild. „Zurück zur Geräteverwaltung“ und die Zurück-Geste führen wieder an dieselbe Stelle – mit allem, was dort aufgeklappt, gefiltert oder gesucht war. Ist der Eintrag im Berater inzwischen erledigt oder zurückgestellt, geht es hier beim nächsten weiter. Gemerkt wird das nur auf diesem Gerät. Nach „Rechnung hochladen“ geht es zurück zum Gerät.",
        "<b>Kleines Fragezeichen am Abschnitt (neu in 2.21):</b> Die Erklärung zu einem einzelnen Abschnitt steht jetzt direkt dort – hinter dem kleinen grünen <b>Fragezeichen</b> rechts in seiner Überschrift (bei „Aufbau der Überschrift“). Tippen öffnet sie grün umrandet direkt darunter, ein zweiter Tipp oder „Zuklappen“ schließt sie. Das große Fragezeichen über der Karte erklärt weiter die Karte als Ganzes.",
        "<b>Fragezeichen und Zahnrad (neu in 2.20):</b> Alle Erklärungen stehen jetzt hinter dem <b>Fragezeichen</b> rechts über der Karte – immer nur die zu dem, was gerade offen ist, und darunter „Allgemein“. Das <b>Zahnrad</b> daneben öffnet die Einstellungen; dort stehen auch die Schalter „Im Menü mitzählen“. Nur die beiden Zeichen öffnen. Der Bereich geht direkt darunter auf (Erklärungen grün, Einstellungen blau umrandet) und lässt sich oben und unten über die Zeile mit dem Pfeil schließen.",
        "<b>Auf- und Zuklappen (neu in 2.20):</b> Jede aufklappbare Zeile zeigt rechts einen Doppelpfeil und reagiert auf ganzer Breite. Ist sie offen, steht an ihrem Ende die Zeile „Zuklappen“; ein Tipp auf die offene Überschrift schließt sie ebenfalls. Neu in 2.20.1: Aufklappbare Zeilen sind hinterlegt (zugeklappt grau, offen hellgrün bzw. in den Einstellungen hellblau) und schmaler, in den Einstellungen gibt es keine Trennlinien und Leerräume mehr vor den Überschriften, und die Versionsnummer steht rechts in der Kopfzeile neben dem Pfeil. Neu in 2.28: Bereiche, Gerätekategorien, Gruppen und Geräte haben rechts den Doppelpfeil und am Ende die Zeile „Zuklappen“.",
        "<b>Claude antworten:</b> Hast du Claude über „Claude fragen“ zu einem Eintrag gefragt, steht unter der letzten Antwort <b>Antworten</b>. Das Feld öffnet sich genau dort; deine Antwort geht als weitere Frage zum selben Eintrag, und Claude sieht dazu seine Antwort davor.",
        "<b>Fragen an Claude als orange Zahl (neu in 2.13):</b> Hast du über „Claude fragen“ etwas gefragt, steht eine orange Zahl mit Sprechblase am Gerät und an seinem Bereich – genauso links im Menü und oben am Tab. Sie zählt vom Absenden, bis du die Antwort gesehen hast (Gerät aufklappen). Grau ist sie, wenn „Fragen an Claude“ im Balken über der Karte nicht mitzählt.",
        "<b>Zuletzt aktualisiert (neu in 2.12):</b> Beim ⟳ steht immer mit Datum und Uhrzeit, wann die Daten zuletzt geholt wurden. Drückst du darauf, dreht es sich, bis es fertig ist – danach steht dort die neue Zeit.",
        "<b>Was hier steht:</b> jedes Gerät mit Hersteller, Modell, Serien- und Artikelnummer, Bereich, Gerätekategorie, Standort, Kaufdaten, Garantie, Handbuch, Netzwerkdaten und Dokumenten – gruppiert nach Bereich. Ein Tipp auf die Überschrift klappt den Bereich zu.",
        "<b>Gibt es das Gerät schon? (neu in 2.11):</b> Nennt ein Dokument ein Gerät, das hier sicher schon steht (gleiche Seriennummer), hängt die Geräteverwaltung das Dokument nur an – es entsteht kein zweites. Ist es nicht sicher, fragt der peBs Assistent unter „Zu entscheiden“ „Ist das doppelt?“ und zeigt das neue und das vorhandene Gerät mit ihren Dokumenten direkt darunter; was abweicht, ist orange.",
        "<b>Angaben am Gerät (neu in 2.2):</b> Aufgeklappt steht jede Angabe in einem eigenen Kästchen – oben klein, was es ist, direkt darunter kräftig der Wert. Der farbige Strich links trennt die Angaben voneinander.",
        "<b>Neues Gerät:</b> mit <b>+</b> oben. Pflicht ist nur der Name. Was in kein Feld passt (Nennleistung, Netzeinstellung …), kommt unter „Weitere Angaben“.",
        "<b>Bereich und Gerätekategorie (neu in 2.4):</b> „Bereich“ (früher „Verwendungsbereich“) sagt, wofür das Gerät ist, die „Gerätekategorie“, was es ist – z. B. Steckdose, Kontaktsensor oder Poolartikel. Beim Bearbeiten öffnet ein Tipp auf die Kategorie eine Liste mit Suchfeld. Fehlt etwas, tippe den neuen Namen ein und wähle „… neu anlegen“ – nach dem Speichern steht er bei allen Geräten zur Auswahl, solange mindestens ein Gerät ihn hat. Bei neuen Geräten aus Vorschlägen und Dokumenten wird die Kategorie vorausgefüllt, wenn sie am Namen oder Modell zu erkennen ist. Die Suche oben findet auch Kategorien.",
        "<b>Liste nach Bereich und Gerätekategorie (neu in 2.17):</b> Oben steht der Bereich (blau), darunter eingerückt die Gerätekategorien mit grüner Überschrift – z. B. unter „Smart Home“ Kontaktsensor, Steckdose, Heizkörperthermostat – und darin die Geräte und Gruppen. Alles ist von A bis Z sortiert, „Ohne Kategorie“ steht am Ende. Ein Tipp auf die grüne Überschrift klappt die Kategorie zu, der Doppelpfeil daran klappt alle Geräte darin auf oder zu; die Zahl zeigt, wie viele Einträge darin stehen. Eine Gruppe steht bei der Kategorie, die die meisten ihrer Artikel haben. Bei „Mehrere ändern“ wählt „Alle“ an der grünen Überschrift die ganze Kategorie.",
        "<b>Alles auf- und zuklappen (neu in 2.7):</b> „Alle ausklappen“ und „Alle einklappen“ über der Liste gelten für die Bereiche. Das Doppelpfeil-Zeichen an der Überschrift eines Bereichs klappt alle Geräte und Gruppen darin auf oder zu, „Artikel ausklappen“ und „Artikel einklappen“ in einer geöffneten Gruppe deren Artikel.",
        "<b>Liste durcharbeiten (neu in 2.7):</b> Nach dem Speichern klappt das Gerät zu und bekommt die Marke „✓ gespeichert“. Die Liste bleibt stehen, das nächste Gerät steht gleich darunter – auch wenn das gespeicherte durch einen neuen Bereich an eine andere Stelle gewandert ist. Nur ein neu angelegtes Gerät wird noch angesprungen.",
        "<b>Eigene Nummer und Einsatzzweck (neu in 2.19):</b> Zwei neue Felder am Gerät. <b>Eigene Nummer</b> ist deine eigene Nummerierung, z. B. „S12“ für Steckdose Nummer 12 – so, wie du sie mit dem Edding auf das Gerät schreibst. <b>Einsatzzweck</b> sagt, wofür du es gerade benutzt, z. B. „Aquarium Heizstab“; änderst du ihn später, ändert sich bei „Überschrift automatisch“ auch die Überschrift. Beim Tippen erscheinen die schon benutzten Einsatzzwecke als Auswahl (A bis Z). Beide stehen aufgeklappt unter „Gerät“, die Suche oben findet sie, und fehlen sie in der Überschrift, stehen sie klein in der Zeile darunter. Den Einsatzzweck kannst du unter „Mehrere ändern“ für viele auf einmal setzen. Beim Aufteilen einer Packung bleibt die eigene Nummer bei Teil 1.",
        "<b>Aufbau der Überschrift selbst festlegen (neu in 2.19):</b> Wie sich die automatische Überschrift zusammensetzt, bestimmst du selbst. Unter dem Haken „Überschrift automatisch aktualisieren“ (und unter „Einstellungen“) steht der aktuelle Aufbau, daneben <b>Aufbau ändern …</b>. Dort tippst du die Variablen in der gewünschten Reihenfolge an – Bereich, Gerätekategorie, Standort, Hersteller, Modell, Eigene Nummer, Einsatzzweck, Seriennummer, Artikelnummer, Für, Name beim Import – und schreibst dazwischen Leerzeichen, Striche oder eigenen Text. Die Vorschau darunter zeigt sofort, wie das Gerät dann heißt. „Aufbau speichern“ gilt zentral: Alle Geräte mit dem Haken heißen sofort danach. Leere Angaben fallen sauber weg. Ohne eigenen Aufbau bleibt es bei Gerätekategorie, Hersteller, Modell.",
        "<b>Name beim Import (neu in 2.19):</b> Beim Bearbeiten steht unter dem Namen immer das Feld „Name beim Import“ – der Name, mit dem das Gerät aus Home Assistant, einem Dokument oder der Garantieliste hereinkam. Es ist grau, lässt sich nicht überschreiben und ändert sich nie von selbst, egal wie du das Gerät nennst. Aufgeklappt steht er unter „Gerät“, und du kannst ihn als Variable in den Aufbau der Überschrift setzen. Bei von Hand angelegten Geräten ist das Feld leer. Für Geräte von vor 2.19 wurde er einmalig nachgetragen: bei Geräten aus Home Assistant der Name von dort, bei den anderen der gespeicherte Name – hattest du so ein Gerät vorher schon von Hand umbenannt, steht dort dieser Name.",
        "<b>Überschrift automatisch (neu in 2.9):</b> Mit dem Haken „Überschrift automatisch aktualisieren“ unter dem Namen heißt das Gerät immer nach dem Aufbau der Überschrift (ohne eigenen Aufbau: Gerätekategorie, Hersteller und Modell, z. B. „Steckdose Meross mss210p“) – auch wenn du diese Angaben später änderst. Die Anzahl steht davor („4 × …“). Bei neuen Geräten von Hand ist der Haken an; tippst du selbst einen Namen, geht er aus, leerst du das Feld, geht er wieder an. Bei Geräten, die es schon gab oder die aus Vorschlägen und Dokumenten kommen, ist er aus. Für viele auf einmal: „Mehrere ändern“ › „Überschrift“. Dein eigener Name bleibt immer gespeichert: Haken weg, und er steht wieder da.",
        "<b>Packungen mit mehreren Stück (neu in 2.6):</b> „Anzahl“ ist die Zahl der gekauften Packungen – wie auf Bestellung und Rechnung. „Stück je Packung“ sagt, wie viele darin sind. Bei 2 × 3er-Pack steht in der Liste „6 × …“ und klein darunter „2 × 3er-Pack“; unter „Kauf“ kommt der Stückpreis dazu, der Gesamtpreis bleibt gleich. Angaben wie „3er-Pack“, „3er Set“, „3 Stück“ oder „Pack of 3“ im Namen werden bei neuen Geräten erkannt, bei den vorhandenen einmalig beim Update. Was du selbst einträgst, geht vor. Der Originaltitel bleibt gespeichert und steht aufgeklappt unter „Gerät“.",
        "<b>Auswahl als helles Feld mit Liste (neu in 2.23):</b> Zustand, Bereich, Standort und Hersteller sind beim Bearbeiten (auch bei mehreren Geräten) ein helles Feld mit dem jetzigen Wert und einem Pfeil – wie „Gerätekategorie“ in der Geräteverwaltung. Antippen klappt direkt darunter die Liste auf, der jetzige Wert ist blau hinterlegt; bei langen Listen grenzt oben ein Suchfeld ein (die Tastatur geht erst auf, wenn du hineintippst). Eine Zeile antippen übernimmt den Wert, noch einmal aufs Feld tippen klappt ohne Änderung zu. Wo Neues erlaubt ist, steht im Suchfeld „Suchen oder neu …“: Text eintippen, dann unten „… neu anlegen“ antippen. Bei Bereich, Standort und Hersteller leert die erste Zeile das Feld.",
        "<b>Auswahllisten von A bis Z (neu in 2.16):</b> Alle Auswahllisten sind alphabetisch sortiert – Bereich, Gerätekategorie, Zustand, Standort, Für, Hersteller, Lieferant, Gruppe, Art der Garantie, Art des Dokuments, die Adressen aus der FRITZ!Box (nach Gerätename) und die Geräte bei „Gehört zu …“. Umlaute stehen bei ihrem Grundbuchstaben (Ä bei A), Groß- und Kleinschreibung spielt keine Rolle. „nicht ändern“ bleibt immer ganz oben.",
        "<b>Viele Felder für mehrere Geräte oder eine ganze Gruppe (neu in 2.18):</b> Unter „Mehrere ändern“ stehen jetzt fast alle Felder des Formulars: Bereich, Gerätekategorie, Zustand, Standort, Hersteller, Modell, Artikelnummer, Für, In Betrieb seit – dazu Lieferant, Bestellnummer, Kaufdatum, Garantiedauer, Art der Garantie, Garantiestart, Link zum Handbuch und Softwareversion. Nur ausgefüllte Felder werden geändert. <b>Name automatisch:</b> „Name / Überschrift“ auf „automatisch erzeugen“ – dann heißen alle ausgewählten Geräte nach Gerätekategorie, Hersteller und Modell, am besten zusammen mit diesen Feldern in einem Schritt. <b>Ganze Gruppe:</b> In einer geöffneten Gruppe wählt „Alle Artikel ändern“ alle ihre Artikel aus und springt zu den Feldern. Nicht für mehrere gibt es, was zu einem einzelnen Stück gehört: Name von Hand, Seriennummer, Preis, Anzahl, IP- und MAC-Adresse, Garantiefall, Notiz. Stimmt eine Eingabe nicht (z. B. Garantiedauer keine Zahl), wird bei keinem Gerät etwas geändert.",
        "<b>Mehrfachauswahl: Gruppe, Standort, Für, Löschen (neu in 2.15):</b> Unter „Mehrere ändern“ gibt es zusätzlich die Felder <b>Standort</b>, <b>Für</b> und <b>Gruppe</b>. Bei „Gruppe“ wählst du eine vorhandene aus der Liste – dann kommen alle ausgewählten Geräte dazu – oder tippst einen neuen Namen: Dann wird aus der Auswahl eine neue Gruppe (mindestens zwei Geräte). Neben „Anwenden“ stehen <b>aus Gruppe nehmen</b> (die Geräte bleiben und stehen wieder einzeln) und <b>löschen …</b>. Vor dem Löschen zeigt eine Rückfrage <b>alle</b> betroffenen Geräte mit Bereich, Gruppe und Preis; erst „Geräte löschen“ darunter löscht. Gelöschtes ist auch aus der Garantieliste weg, Dokumente bleiben in Paperless.",
        "<b>Mehrere Geräte auf einmal ändern (neu in 2.5):</b> „Mehrere ändern“ neben den Reitern zeigt Kästchen vor den Geräten. Antippen wählt aus, „Alle“ an der Überschrift nimmt den ganzen Bereich, „Alle in der Liste“ alles, was gerade zu sehen ist – am schnellsten zuerst suchen, dann alle auswählen. Oben Bereich, Gerätekategorie und/oder Zustand wählen und „Anwenden“; was auf „nicht ändern“ steht, bleibt. „Nicht mehr in Verwendung“ verschiebt nach „Ausgemustert“; dort ausgewählt und auf „in Betrieb“ gesetzt, kommen die Geräte zurück. „Fertig“ beendet die Auswahl.",
        "<b>Aus einem Dokument:</b> Im peBs Assistenten steht unter jedem ausgewerteten Dokument „Als Gerät übernehmen“. Seriennummer, Modell, Kaufpreis usw. kommen aus den Eckdaten, das Dokument hängt gleich am Gerät. Gibt es das Gerät schon (gleiche Seriennummer), werden nur leere Felder ergänzt.",
        "<b>Kauf und Garantie (neu in 2.0):</b> Kaufdatum, Kaufpreis, Lieferant, Garantiedauer, Garantieende und Garantiefall trägst du hier am Gerät ein. Die <b>Garantieliste entsteht daraus von selbst</b> – jedes Gerät mit Kaufdatum oder Garantieangabe steht dort. Das Garantieende wird aus Kaufdatum (oder Garantiestart) und Dauer berechnet; steht auf der Garantiekarte ein festes Datum, trag es direkt ein.",
        "<b>Anzahl und Einzelpreis (neu in 2.3):</b> Anzahl, Einzelpreis und Gesamtpreis sind eigene Felder. Beim Bearbeiten rechnet das jeweils andere Feld mit. Ab 2 Stück steht die Anzahl vor dem Namen („2 × …“).",
        "<b>Packung aufteilen (neu in 2.14):</b> Steht ein Eintrag für mehrere Stück (z. B. „3 × …“ aus einem 3er-Pack oder Anzahl 4), gibt es aufgeklappt den Knopf <b>Aufteilen</b>. Nach einer Rückfrage werden daraus so viele einzelne Geräte, die zusammen in einer Gruppe stehen – war der Eintrag schon in einer Gruppe, bleiben sie dort. Jedes Teil bekommt alle Angaben und Dokumente und seinen Anteil am Preis (auf den Cent genau verteilt); Seriennummer, Netzwerkdaten und Garantiefall bleiben bei Teil 1. In der Zeile steht klein „Teil 1 von 3“. Danach gibst du jedem Teil eigene Angaben, z. B. Standort oder Seriennummer. In der Garantieliste steht dann jedes Teil einzeln. <b>Zurück:</b> „Wieder zusammenfassen“ an einem der Teile macht wieder einen Eintrag daraus – es bleiben die Angaben von Teil 1, Dokumente der anderen kommen dazu, ihre Seriennummern in die Notiz.",
        "<b>Gruppen (neu in 2.3):</b> Käufe aus mehreren Artikeln stehen als <b>ein</b> Teil in der Liste, mit Gesamtpreis und Garantie. Ein Tipp öffnet die Artikel; jeder behält seine eigenen Angaben. <b>Zusammenfügen:</b> am Gerät „Zu Gruppe …“ oder oben beim Hinweis „Bestellungen mit mehreren Artikeln“. <b>Ändern:</b> „Gruppe bearbeiten“ – Name ändern, Artikel an- und abhaken. <b>Trennen:</b> „Aus Gruppe nehmen“ am einzelnen Artikel oder „Auflösen“ für die ganze Gruppe; gelöscht wird dabei nichts. Kommt später ein Artikel mit derselben Bestellnummer dazu, landet er von selbst in der Gruppe. In den Zählern oben zählt eine Gruppe als ein Gerät.",
        "<b>Rechnung:</b> Dokumente mit der Art „Rechnung / Kassenzettel“ oder „Garantiekarte“ sind auch in der Garantieliste der Beleg. „Rechnung hochladen“ springt in den peBs Assistenten; sobald das Dokument in Paperless ist, kommt es von selbst ans Gerät.",
        "<b>IP-Adresse:</b> ein freies Feld. Beim Tippen erscheinen die Adressen aus der FRITZ!Box als Auswahl, und bei bekannter MAC-Adresse wird ein leeres Feld beim Speichern einmal gefüllt. Danach ändert sich nichts mehr von selbst: keine Prüfung, keine Abfragen.",
        "<b>Geräte aus Dokumenten (neu in 2.10):</b> Nennt eine Rechnung, ein Handbuch oder ein Typenschild im peBs Assistenten ein Gerät, prüft die Geräteverwaltung zuerst, ob es schon in der Liste steht. Gleiche Seriennummer: Das Dokument wird angehängt, nur leere Felder werden ergänzt. Eindeutig neu: Das Gerät wird automatisch angelegt. Ähnlich oder unsicher: Du wirst im Assistenten unter „Zu entscheiden“ gefragt, ob es dasselbe ist. Zurücknehmen („War kein Gerät“) oder ein anderes Gerät wählen kannst du im Assistenten im Dokument unter „Verarbeitet und weitergeleitet an“ – auch das ist rückgängig zu machen.",
        "<b>Vorschläge:</b> Geräte aus Home Assistant. „Übernehmen“ legt das Gerät an, „Gehört zu …“ mit „Verknüpfen“ ergänzt ein vorhandenes (nur leere Felder). <b>Neu in 2.1:</b> „Gehört zu …“ öffnet ein Suchfeld – tippe einen Teil von Name, Hersteller, Modell, Bereich oder Standort und wähle das Gerät aus der Liste. „Ausblenden“ nimmt den Vorschlag weg. Nichts kommt ohne dein Zutun in die Liste.",
        "<b>Handbuch:</b> als Link eintragen oder das PDF aus Paperless unter „Dokument suchen“ zuordnen und als „Handbuch“ markieren.",
        "<b>Angaben fehlen:</b> Die Kachel oben zeigt Geräte ohne Seriennummer, Kaufdatum, Rechnung, Garantie oder Handbuch. Ein Tipp filtert die Liste, ein Tipp auf „Geräte“ zeigt wieder alle.",
        "<b>Ausmustern:</b> für verkaufte, verschenkte oder entsorgte Geräte – sie zählen nicht mehr mit, bleiben aber nachschlagbar.",
        "<b>Keine Passwörter:</b> Zugangsdaten gehören in deinen Passwortmanager, nicht hierher.",
        "<b>Markieren und kopieren:</b> Texte und Zahlen lange antippen (Handy, Tablet) oder mit der Maus ziehen bzw. doppelt klicken – dann wie gewohnt kopieren. Solange etwas markiert ist, zeichnet sich die Karte nicht neu, damit die Markierung bleibt; danach holt sie es nach.",
        "<b>Ansicht bleibt stehen:</b> Was du antippst, bleibt an seiner Stelle auf dem Bildschirm – auch wenn die Karte neu zeichnet oder kurz lädt. Aufgeklapptes rollt nur so weit ins Bild, dass sein Anfang zu sehen ist.",
        "<b>Volle Breite:</b> Die Karte nutzt immer die ganze Breite des Fensters – am Handy, am Tablet und am Rechner.",
        "<b>✕ zum Leeren:</b> Steht in einem Such- oder Eingabefeld etwas, zeigt es rechts ein ✕ – in Suchfeldern immer, in den anderen Feldern, während du darin schreibst (am Rechner auch beim Darüberfahren). Ein Tipp darauf leert das Feld; ein Suchfeld leert sich, ohne dass die Tastatur aufgeht. Strg+Z holt den Text gleich danach zurück. Datum und Uhrzeit haben kein ✕.",
      ]);
    }

    /* Kleines Fragezeichen am Abschnitt (ab 2.21.0, Wunsch des Nutzers vom 31.12.2026, gleich in allen peBs-Karten mit
       Abschnitts-Erklärungen): Die Erklärung eines einzelnen Abschnitts steht nicht oben hinter dem großen Fragezeichen,
       sondern hinter einem kleinen grünen Fragezeichen rechts in der Überschrift des Abschnitts. Liefert { knopf, text }:
       knopf gehört in die Überschrift, text direkt darunter. Tippen öffnet und schließt ohne Neuzeichnen; was offen ist,
       bleibt beim Neuzeichnen offen (_hkOffen). */
    _hilfeK(key, titel, punkte, nachsatz = "") {
      const liste = (punkte || []).filter(Boolean);
      if (!liste.length && !nachsatz) return { knopf: "", text: "" };
      if (!this._hkOffen) {
        this._hkOffen = new Set();
        (this.shadowRoot || this).addEventListener("click", (ev) => {
          const b = ev.target && ev.target.closest ? ev.target.closest("[data-hk]") : null;
          if (!b) return;
          ev.preventDefault();
          ev.stopPropagation();
          const k = b.dataset.hk, auf = !this._hkOffen.has(k), wurzel = this.shadowRoot || this;
          if (auf) this._hkOffen.add(k); else this._hkOffen.delete(k);
          wurzel.querySelectorAll(".hk-knopf").forEach((x) => {
            if (x.dataset.hk !== k) return;
            x.classList.toggle("an", auf);
            x.setAttribute("aria-expanded", String(auf));
            const i = x.querySelector("ha-icon");
            if (i) i.setAttribute("icon", auf ? "mdi:help-circle" : "mdi:help-circle-outline");
          });
          wurzel.querySelectorAll(".hk-text").forEach((x) => { if (x.dataset.hkText === k) x.hidden = !auf; });
        }, true);
      }
      const auf = this._hkOffen.has(String(key));
      const k = String(key).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      const knopf = `<button type="button" class="hk-knopf${auf ? " an" : ""}" data-hk="${k}" aria-expanded="${auf}" aria-label="Erklärung: ${titel}" title="Erklärung: ${titel}"><ha-icon icon="${auf ? "mdi:help-circle" : "mdi:help-circle-outline"}"></ha-icon></button>`;
      const text = `<div class="hk-text" data-hk-text="${k}"${auf ? "" : " hidden"}><div class="hk-inhalt"><ul>${liste.map((p) => `<li>${p}</li>`).join("")}</ul>${nachsatz ? `<p>${nachsatz}</p>` : ""}</div><button type="button" class="hk-zu" data-hk="${k}"><ha-icon icon="mdi:chevron-up"></ha-icon>Zuklappen</button></div>`;
      return { knopf, text };
    }

    _hilfe(key, titel, punkte, nachsatz = "") {
      if (!this._hilfeOffen) {
        this._hilfeOffen = new Set();
        const wurzel = this.shadowRoot || this;
        wurzel.addEventListener("toggle", (ev) => {
          const el = ev.target;
          if (el?.dataset?.hilfe) { if (el.open) this._hilfeOffen.add(el.dataset.hilfe); else this._hilfeOffen.delete(el.dataset.hilfe); }
        }, true);
      }
      const html = `<details class="pebs-hilfe" data-hilfe="${key}"${this._hilfeOffen.has(key) ? " open" : ""}><summary><ha-icon icon="mdi:help-circle-outline"></ha-icon><span>${titel}</span><ha-icon class="pebs-hilfe-pfeil" icon="mdi:chevron-down"></ha-icon></summary><div class="pebs-hilfe-text"><ul>${punkte.filter(Boolean).map((p) => `<li>${p}</li>`).join("")}</ul>${nachsatz ? `<p>${nachsatz}</p>` : ""}</div></details>`;
      if (this._plTeile) { this._plTeile.push([String(key), html]); return ""; } // ab 2.20.0: hinter das Fragezeichen
      return html;
    }

    // ------------------------------------------------------------------ Dokumente ansehen (pdf.js bzw. Bild)
    _ansichtenEinsetzen() {
      for (const [key, v] of this._ansichten) {
        const platz = this.shadowRoot.querySelector(`[data-platz="${CSS.escape(key)}"]`);
        if (!platz) continue;
        if (v.el.parentNode !== platz) platz.appendChild(v.el);
        if (!v.geladen) {
          v.geladen = true;
          this._ansichtLaden(v);
        } else if (v.pdf && Math.abs(this._ansichtBreite(platz) - v.breite) > 30) {
          this._pdfZeichnen(v); // Breite hat sich geändert (Handy gedreht, Karte breiter)
        }
      }
    }

    _ansichtBreite(platz) {
      return Math.max(240, Math.floor(platz?.clientWidth || this.shadowRoot.querySelector(".inhalt")?.clientWidth || 600));
    }

    _ansichtAuf(id, pid, offen = null) {
      const key = `${id}:${pid}`;
      const jetzt = this._ansichten.has(key);
      const auf = offen === null ? !jetzt : offen;
      if (!auf) {
        const v = this._ansichten.get(key);
        if (v) {
          this._ansichtLeeren(v);
          v.el.remove();
        }
        this._ansichten.delete(key);
        return false;
      }
      if (!jetzt) {
        const el = document.createElement("div");
        el.className = "ansicht";
        el.addEventListener("click", (ev) => {
          const k = ev.target.closest("[data-ansicht]");
          if (k) { ev.stopPropagation(); this._ansichtAktion(key, k.dataset.ansicht); }
        });
        this._ansichten.set(key, { key, pid: Number(pid), el, zoom: 1, bis: 3, aufgaben: [], geladen: false });
      }
      return true;
    }

    _ansichtLeeren(v) {
      PebsLaden.stopp(v); // ein noch laufender Abruf hielte sonst eine Verbindung besetzt
      for (const t of v.aufgaben || []) { try { t.cancel(); } catch (_e) { /* egal */ } }
      try { v.pdf?.destroy?.(); } catch (_e) { /* egal */ }
      if (v.bild) URL.revokeObjectURL(v.bild);
      Object.assign(v, { aufgaben: [], pdf: null, bild: "", fehler: "", lauf: (v.lauf || 0) + 1 });
    }

    // Ab 2.26 über den Baustein PebsLaden: mit Zeitgrenze, neuem Versuch von selbst und „Neu laden“ nur für dieses Dokument
    async _ansichtLaden(v) {
      const neu = `<button class="k mini" data-ansicht="neu" title="Nur dieses Dokument neu laden"><ha-icon icon="mdi:refresh"></ha-icon>Neu laden</button>`;
      await PebsLaden.los(v, async (l) => {
        const { typ, daten } = await PebsLaden.holen(l, this._hass, `${BELEG_URL}/${v.pid}`);
        const istPdf = typ === "application/pdf" || (daten[0] === 0x25 && daten[1] === 0x50 && daten[2] === 0x44 && daten[3] === 0x46);
        if (/^image\/(png|jpe?g|gif|webp|bmp)$/.test(typ)) {
          l.fertig();
          v.bild = URL.createObjectURL(new Blob([daten], { type: typ }));
          v.el.innerHTML = `${this._ansichtLeiste(v)}<div class="seiten passt"><img src="${v.bild}" alt="Dokument"></div>`;
          this._bildZoom(v);
          return;
        }
        if (!istPdf) throw new Error("Diese Datei lässt sich hier nicht anzeigen – bitte „Öffnen“.");
        v.pdf = await PebsLaden.pdf(l, PDFJS_BASIS, PDFJS_STAND, daten);
        l.fertig();
        v.seiten = v.pdf.numPages;
        await this._pdfZeichnen(v);
      }, (err) => {
        const pw = err?.name === "PasswordException";
        v.fehler = pw ? "Das PDF ist mit einem Passwort geschützt – im eigenen Fenster fragt der Browser danach." : (err?.message || String(err));
        v.el.innerHTML = `<div class="hinweis fehler"><ha-icon icon="mdi:alert-outline"></ha-icon><div>Dokument lässt sich hier nicht zeigen: ${esc(v.fehler)}<div class="knoepfe">${pw ? "" : neu}<button class="k mini" data-ansicht="oeffnen"><ha-icon icon="mdi:open-in-new"></ha-icon>In eigenem Fenster öffnen</button><button class="k mini" data-ansicht="zu"><ha-icon icon="mdi:close"></ha-icon>Schließen</button></div></div></div>`;
      }, `${neu}<button class="k mini" data-ansicht="zu" title="Schließen"><ha-icon icon="mdi:close"></ha-icon></button>`);
    }

    /* Titel für den Druckauftrag: das Dokument selbst bzw. ein Treffer der Suche */
    _ansichtTitel(v) {
      const [id, pid] = v.key.split(":");
      const gleich = (d) => String(d.paperless_id) === pid;
      return (this._geraet(id)?.dokumente || []).find(gleich)?.titel || (this._suchen?.get?.(id)?.treffer || []).find(gleich)?.titel || `Dokument ${pid}`;
    }

    _ansichtLeiste(v) {
      return `<div class="knoepfe">
        <button class="k mini" data-ansicht="kleiner" title="Kleiner" ${v.zoom <= ZOOM[0] ? "disabled" : ""}><ha-icon icon="mdi:magnify-minus-outline"></ha-icon></button>
        <span class="klein">${Math.round(v.zoom * 100)} %</span>
        <button class="k mini" data-ansicht="groesser" title="Größer" ${v.zoom >= ZOOM[ZOOM.length - 1] ? "disabled" : ""}><ha-icon icon="mdi:magnify-plus-outline"></ha-icon></button>
        ${v.pdf && v.seiten > 1 ? `<span class="klein">${Math.min(v.bis, v.seiten)} von ${v.seiten} Seiten</span>` : ""}
        ${pebsAnsehenDa() ? `<button class="k mini"${pebsAnsehen({ pfad: `${BELEG_URL}/${v.pid}`, titel: this._ansichtTitel(v), drucken: true })} title="Auf dem Drucker zu Hause ausdrucken"><ha-icon icon="mdi:printer-outline"></ha-icon>Drucken</button>` : ""}
        <button class="k mini" data-ansicht="oeffnen" title="In eigenem Fenster öffnen"><ha-icon icon="mdi:open-in-new"></ha-icon>Öffnen</button>
        <button class="k mini" data-ansicht="neu" title="Nur dieses Dokument neu laden"><ha-icon icon="mdi:refresh"></ha-icon></button>
        <button class="k mini" data-ansicht="zu" title="Schließen"><ha-icon icon="mdi:close"></ha-icon></button>
      </div>`;
    }

    // Seiten auf Canvas zeichnen: so breit wie der Platz (mal Zoom), scharf für die Pixeldichte des Geräts
    async _pdfZeichnen(v) {
      if (!v.pdf) return;
      for (const t of v.aufgaben) { try { t.cancel(); } catch (_e) { /* egal */ } }
      v.aufgaben = [];
      const lauf = (v.lauf || 0) + 1;
      v.lauf = lauf;
      v.breite = this._ansichtBreite(v.el.parentNode);
      const bis = Math.min(v.bis, v.seiten);
      // Höhe halten, bis die Seiten wieder da sind – sonst rutscht die Ansicht beim Nachladen weg
      const hoehe = v.el.offsetHeight;
      if (hoehe) v.el.style.minHeight = `${hoehe}px`;
      const fertig = () => { if (v.lauf === lauf && v.el) v.el.style.minHeight = ""; };
      v.el.innerHTML = `${this._ansichtLeiste(v)}<div class="seiten ${v.zoom <= 1 ? "passt" : ""}"></div>${v.seiten > bis ? `<div class="knoepfe"><button class="k mini" data-ansicht="mehr" data-pebs-weiter><ha-icon icon="mdi:chevron-down"></ha-icon>Weitere Seiten (${v.seiten - bis})</button></div>` : ""}`;
      const seiten = v.el.querySelector(".seiten");
      // so breit wie der Platz, auf großen Bildschirmen höchstens 640 px (ein Kassenzettel wäre sonst riesig)
      const innen = Math.max(200, Math.min(640, (seiten.clientWidth || v.breite) - 16));
      for (let nr = 1; nr <= bis; nr++) {
        if (v.lauf !== lauf || !v.pdf) { fertig(); return; }
        try {
          const seite = await v.pdf.getPage(nr);
          const v1 = seite.getViewport({ scale: 1 });
          const css = innen * v.zoom;
          const viewport = seite.getViewport({ scale: PebsZoom.skala(v1, css, bis) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = `${Math.floor(css)}px`;
          seiten.appendChild(canvas);
          const aufgabe = seite.render({ canvas, viewport });
          v.aufgaben.push(aufgabe);
          await aufgabe.promise;
        } catch (err) {
          if (err?.name === "RenderingCancelledException") { fertig(); return; }
          seiten.insertAdjacentHTML("beforeend", `<div class="klein fehlertext">Seite ${nr} lässt sich nicht zeichnen: ${esc(err?.message || err)}</div>`);
        }
      }
      fertig();
    }

    // 100 % = so breit wie der Platz, auf großen Bildschirmen höchstens 640 px; jeder Zoom rechnet von dort aus
    _bildZoom(v) {
      const img = v.el.querySelector("img");
      if (!img) return;
      img.parentNode.classList.toggle("passt", v.zoom <= 1);
      img.style.maxWidth = "none";
      img.style.height = "auto";
      img.style.width = `calc(min(100%, 640px) * ${v.zoom})`;
    }

    _ansichtZu(el) {
      for (const v of this._ansichten.values()) if (v.el?.contains(el)) return v;
      return null;
    }

    // nach dem Zoomen mit zwei Fingern (Baustein PebsZoom): Zoom übernehmen, ein PDF scharf nachzeichnen
    _zoomVonHand(el, z) {
      const v = this._ansichtZu(el);
      if (!v) return;
      v.zoom = z;
      const leiste = v.el.querySelector(".knoepfe");
      if (leiste) leiste.outerHTML = this._ansichtLeiste(v);
      if (!v.pdf) { const x = el.scrollLeft, y = el.scrollTop; this._bildZoom(v); el.scrollLeft = x; el.scrollTop = y; return; }
      if (el.querySelectorAll("canvas").length < Math.min(v.bis, v.seiten)) { this._pdfZeichnen(v); return; } // war noch beim Zeichnen
      el.classList.toggle("passt", z <= 1);
      for (const t of v.aufgaben) { try { t.cancel(); } catch (_e) { /* egal */ } }
      v.aufgaben = [];
      v.el.style.minHeight = "";
      const lauf = v.lauf = (v.lauf || 0) + 1;
      PebsZoom.scharf(v.pdf, el, () => v.lauf === lauf && !!v.pdf, v.aufgaben);
    }

    async _ansichtAktion(key, aktion) {
      const v = this._ansichten.get(key);
      if (!v) return;
      if (aktion === "oeffnen") { this._a_belegOeffnen(v.pid); return; }
      if (aktion === "neu") { this._ansichtLeeren(v); this._ansichtLaden(v); return; } // Zoom und Seitenzahl bleiben
      if (aktion === "zu") {
        const [id, pid] = key.split(":");
        this._ansichtAuf(id, pid, false);
        this._darstellen();
        return;
      }
      if (aktion === "mehr") { v.bis = v.seiten; this._pdfZeichnen(v); return; }
      if (aktion === "kleiner" || aktion === "groesser") {
        // nach dem Zoomen mit zwei Fingern steht der Zoom auch zwischen den Stufen – die Knöpfe nehmen die nächste
        const neu = aktion === "groesser" ? ZOOM.find((z) => z > v.zoom + 0.01) : [...ZOOM].reverse().find((z) => z < v.zoom - 0.01);
        if (!neu) return;
        v.zoom = neu;
        if (v.pdf) this._pdfZeichnen(v);
        else {
          const leiste = v.el.querySelector(".knoepfe");
          if (leiste) leiste.outerHTML = this._ansichtLeiste(v);
          this._bildZoom(v);
        }
      }
    }

    // ------------------------------------------------------------------ Aktionen (data-aktion="name|wert|extra")
    async _a_aktualisieren(_w, _x, knopf) {
      return PebsAktualisieren.anbinden(this.shadowRoot).aktualisieren(knopf, async () => {
        try {
          const r = await this._dienst("aktualisieren");
          await this._laden();
          return r?.ok === false ? r.fehler || "nicht gelesen" : true;
        } catch (e) { return String(e.message || e); }
      }, { laeuft: "Wird gelesen …", ok: "Gelesen", fehler: "Nicht gelesen" });
    }

    _a_nur(k) { this._nur = this._nur === k ? "" : k; this._reiter = "geraete"; this._darstellen(); }
    _a_reiter(k) { this._reiter = k; if (k === "vorschlaege") this._mehr = null; this._darstellen(); }
    _a_bereich(b) { if (this._zu.has(b)) this._zu.delete(b); else this._zu.add(b); this._darstellen(); }
    _a_vMehr() { this._vMehr += 30; this._darstellen(); }
    _a_frage(id) { this._frage = id || null; this._darstellen(); }
    _a_formWeg() { this._form = null; this._darstellen(); }
    _a_weitere() { this._form?.weitere.push({ name: "", wert: "" }); this._darstellen(); }

    _zuklappen(id) {
      this._offen.delete(id);
      if (this._form?.id === id) this._form = null;
      if (this._gf && (this._gf.id === id || this._gf.bei === id)) this._gf = null;
      this._suchen.delete(id);
      for (const k of [...this._ansichten.keys()]) if (k.startsWith(`${id}:`)) this._ansichtAuf(...k.split(":"), false);
    }

    _a_alleBereiche(was, _x, el) {
      for (const b of JSON.parse(el.dataset.namen || "[]")) { if (was === "zu") this._zu.add(b); else this._zu.delete(b); }
      this._darstellen();
    }

    // Bereich (oder eine Gerätekategorie darin, Schlüssel „k:Bereich|Kategorie“) aufklappen; beim Bereich auch seine Kategorien
    _bereichAuf(b) {
      this._zu.delete(b);
      if (!b.startsWith("k:")) for (const k of [...this._zu]) if (k.startsWith(`k:${b}|`)) this._zu.delete(k);
    }

    _a_alleDrin(was, _x, el) {
      const formId = this._form?.id;
      for (const id of (el.dataset.ids || "").split(" ").filter(Boolean)) {
        if (was === "auf") this._offen.add(id);
        else if (id !== formId) this._zuklappen(id); // was gerade bearbeitet wird, bleibt offen
      }
      if (el.dataset.bereich !== undefined) this._bereichAuf(el.dataset.bereich);
      this._darstellen();
    }

    // Nach dem Speichern bleibt die Liste stehen, auch wenn das Gerät in einen anderen Bereich wandert: Was danach kommt,
    // rückt an diese Stelle – mit einer Zeile Platz darüber für das eben gespeicherte Gerät, falls es dort bleibt.
    _stelleHalten(id) {
      const wurzel = this.shadowRoot;
      const p = PebsPosition.gebunden.get(wurzel);
      const el = wurzel.querySelector(`[data-anker="${CSS.escape(`e:${id}`)}"]`);
      if (!p || !el) return;
      const alle = [...wurzel.querySelectorAll('[data-anker^="e:"], [data-anker^="b:"]')].filter((n) => n !== el && !el.contains(n));
      const danach = alle.filter((n) => el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
      const davor = alle.filter((n) => el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING).reverse();
      const kopf = PebsPosition.kopf(this) + 8;
      const oben = Math.max(kopf, Math.min(el.getBoundingClientRect().top, kopf + (window.innerHeight - kopf) * 0.4));
      const zeile = (el.querySelector(".zeile")?.getBoundingClientRect().height || 60) + 10;
      const merk = (n, top) => ({ sel: `[data-anker="${CSS.escape(n.dataset.anker)}"]`, nr: 0, top });
      const jetzt = Date.now();
      p.loslassen(false);
      p.halt = { kette: [...danach.slice(0, 8).map((n) => merk(n, oben + zeile)), ...davor.slice(0, 8).map((n) => merk(n, oben))],
        seit: jetzt, ende: jetzt + PebsPosition.FENSTER, max: jetzt + PebsPosition.MAX, hoehe: this.getBoundingClientRect().height || 0 };
      p.wecker();
    }

    _a_auf(id) {
      if (this._offen.has(id)) this._zuklappen(id);
      else { this._offen.add(id); this._scrollZu = `e:${id}`; }
      this._darstellen();
    }

    // ---- Mehrfachauswahl
    _mehrNeu(ids = []) { return { ids: new Set(ids), werte: { bereich: "", kategorie: "", standort: "", person: "", zustand: "", titel_auto: "", gruppe: "", zweck: "", hersteller: "", modell: "", artikelnummer: "", inbetrieb: "", haendler: "", bestellnummer: "", kaufdatum: "", garantie_monate: "", garantie_art: "", garantie_start: "", handbuch_url: "", firmware: "" }, kat: null }; }

    _a_mehr() {
      this._mehr = this._mehr ? null : this._mehrNeu();
      this._form = null;
      this._gf = null;
      this._frage = null;
      this._darstellen();
    }

    _a_wahl(_w, _x, el) {
      if (!this._mehr) return;
      const ids = (el.dataset.ids || "").split(" ").filter(Boolean);
      const alle = ids.every((id) => this._mehr.ids.has(id));
      for (const id of ids) { if (alle) this._mehr.ids.delete(id); else this._mehr.ids.add(id); }
      this._darstellen();
    }

    _a_mehrGruppe(gid) { // „Alle Artikel ändern“ an einer Gruppe: Mehrfachauswahl mit ihren Artikeln, Formular gleich im Blick
      const g = this._gruppe(gid);
      if (!g) return;
      const archiv = this._reiter === "archiv";
      this._mehr = this._mehrNeu(g.ids.filter((id) => { const x = this._geraet(id); return x && !!x.archiviert === archiv; }));
      this._form = null; this._gf = null; this._frage = null;
      this._a_mehrHin();
    }

    _a_wahlLeeren() { this._mehr?.ids.clear(); this._darstellen(); }
    _a_mehrHin() { this._scrollZu = "mehr"; this._scrollOben = true; this._darstellen(); }

    async _a_mehrSpeichern(_w, _x, knopf) {
      const m = this._mehr;
      if (!m?.ids.size) return null;
      const daten = { ids: [...m.ids] };
      for (const [k, w] of Object.entries(m.werte)) if (w.trim()) daten[k] = w.trim();
      return this._speichern(knopf, "mehrere", daten, () => { this._mehr = this._mehrNeu(); }); // gleich bereit für die nächsten
    }

    async _a_mehrAktion(aktion, _x, knopf) { // heraus = aus ihren Gruppen nehmen, loeschen (nach der Rückfrage mit der ganzen Liste)
      const m = this._mehr;
      if (!m?.ids.size) return null;
      return this._speichern(knopf, "mehrere", { ids: [...m.ids], aktion }, () => { this._frage = null; this._mehr = this._mehrNeu(); });
    }

    // ---- Gruppen
    _gruppeForm({ id = "", bei = "", key = "", name = "", ids = [] }) {
      const teile = ids.map((i) => this._geraet(i)).filter(Boolean);
      this._frage = null;
      this._gf = { id, bei, key, name, text: "", ids: new Set(ids), oben: new Set(ids), nummern: new Set(teile.map((x) => x.bestellnummer).filter(Boolean)) };
      this._scrollZu = "gf";
      this._darstellen();
    }

    _a_grNeu(id) { this._gruppeForm({ bei: id, ids: [id] }); }
    _a_grBearbeiten(id) { const g = this._gruppe(id); if (g) this._gruppeForm({ id, name: g.name, ids: g.ids }); }
    _a_grWeg() { this._gf = null; this._darstellen(); }
    _a_grFrage(id) { this._gf = null; this._a_frage(id); }
    _a_grVorschlaege() { this._gvAuf = !this._gvAuf; this._darstellen(); }

    _a_grVor(key) {
      const v = (this._d.gruppen_vorschlaege || []).find((y) => y.key === key);
      if (!v) return;
      const teuer = v.ids.map((id) => this._geraet(id)).filter(Boolean).sort((a, b) => (b.kaufpreis || 0) - (a.kaufpreis || 0))[0];
      this._gruppeForm({ key, name: teuer?.name || "", ids: v.ids }); // Name des teuersten Artikels als Anfang
    }

    async _a_grVorDazu(key, _x, knopf) {
      const v = (this._d.gruppen_vorschlaege || []).find((y) => y.key === key);
      return v && this._speichern(knopf, "gruppe", { aktion: "dazu", id: v.gruppe, ids: v.ids.filter((id) => this._geraet(id)?.gruppe !== v.gruppe) });
    }

    async _a_grNicht(key, _x, knopf) { return this._speichern(knopf, "gruppe", { aktion: "nicht", key }); }
    async _a_grHeraus(id, _x, knopf) { return this._speichern(knopf, "gruppe", { aktion: "heraus", ids: [id] }); }

    async _a_grDazu(gid, id, knopf) {
      return this._speichern(knopf, "gruppe", { aktion: "dazu", id: gid, ids: [id] }, () => { this._gf = null; this._offen.add(gid); this._scrollZu = `e:${gid}`; });
    }

    async _a_grAufloesen(id, _x, knopf) {
      return this._speichern(knopf, "gruppe", { aktion: "aufloesen", id }, () => { this._frage = null; this._offen.delete(id); });
    }

    async _a_grSpeichern(_w, _x, knopf) {
      const f = this._gf;
      if (!f) return null;
      const daten = { aktion: "speichern", name: f.name.trim(), ids: [...f.ids] };
      if (f.id) daten.id = f.id;
      return this._speichern(knopf, "gruppe", daten, (r) => { this._gf = null; this._offen.add(r.id); this._scrollZu = `e:${r.id}`; });
    }

    _a_neu() {
      this._mehr = null;
      this._form = this._form && !this._form.id ? null : this._formVon(null);
      if (this._form) this._scrollZu = "form";
      this._darstellen();
    }

    _a_bearbeiten(id) {
      const x = this._geraet(id);
      if (!x) return;
      this._form = this._formVon(x);
      this._scrollZu = `e:${id}`;
      this._darstellen();
    }

    async _a_formSpeichern(_w, _x, knopf) {
      const f = this._form;
      if (!f) return null;
      const preis = zahlLesen(f.werte.kaufpreis);
      if (Number.isNaN(preis) || Number.isNaN(zahlLesen(f.werte.einzelpreis))) return this._sp.speichern(knopf, async () => "Preis: bitte einen Betrag eintragen (z. B. 129,99).");
      const daten = { ...f.werte, name: f.werte.name.trim() || (f.auto ? this._titelVorgabe() : ""), titel_auto: f.auto, kaufpreis: preis === null ? "" : preis, weitere: f.weitere };
      delete daten.einzelpreis; // gespeichert wird der Gesamtpreis
      if (f.id) daten.id = f.id;
      return this._speichern(knopf, "geraet", daten, (r) => {
        this._eben = r?.id || "";
        if (f.id) { this._stelleHalten(f.id); this._zuklappen(f.id); } // stehen bleiben, das nächste Gerät folgt
        else if (r?.id) { this._offen.add(r.id); this._scrollZu = `e:${r.id}`; }
        this._form = null;
        if (!f.id) { this._reiter = "geraete"; this._nur = ""; this._suche = ""; }
      });
    }

    async _a_geraet(id, aktion, knopf) {
      this._frage = null;
      return this._speichern(knopf, "geraet", { id, aktion }, (r) => {
        if (aktion === "loeschen") this._offen.delete(id);
        if (aktion === "aufteilen") { this._offen.delete(id); if (r?.gruppe) this._offen.add(r.gruppe); } // Gruppe offen: die Teile sind gleich zu sehen
        if (aktion === "zusammenfassen") (this._d?.geraete || []).filter((x) => x.teil_aus && x.teil_aus === this._geraet(id)?.teil_aus).forEach((x) => this._offen.delete(x.id));
      });
    }

    async _a_hochladen(id) {
      const x = this._geraet(id);
      if (!x) return;
      const beleg = (aktion) => this._hass.callWS({ type: "call_service", domain: "pebs_garantieablaufliste", service: "beleg", service_data: { id: x.gid, aktion }, return_response: true });
      let gut = false;
      try {
        const r = (await beleg("erwarten"))?.response;
        if (r?.ok === false) throw new Error(r.fehler);
        gut = await window.pebsAssistent?.oeffnen?.(this._hass, { ansicht: "hochladen", titel: `Rechnung für „${x.name}“ hochladen`,
          zurueck: `${location.pathname}?${PARAM}=${encodeURIComponent(id)}`, zurueckText: "Zurück zur Geräteverwaltung", herkunft: `Geräteverwaltung › ${x.name}`.slice(0, 120) });
        if (!gut) await beleg("nicht_erwarten");
      } catch (e) {
        this._meldung(`Hochladen nicht möglich: ${e?.message || e}`, true);
        return;
      }
      if (!gut) this._meldung("peBs Assistent nicht erreichbar.", true);
    }

    _a_ha(id) { this._gehe(`/config/devices/device/${encodeURIComponent(id)}`); }

    _gehe(pfad) {
      history.pushState(null, "", pfad);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }

    async _a_kopieren(wert) {
      const gut = await PebsWeitergeben.kopieren(decodeURIComponent(wert));
      this._meldung(gut ? "Kopiert." : "Kopieren ging nicht.", !gut);
    }

    _a_katAuf() {
      if (!this._kf) return;
      this._kf.kat = this._kf.kat ? null : { text: "" };
      if (this._kf.kat) { this._scrollZu = "kat"; this._scrollOben = true; } // nach oben, damit die Treffer über der Tastatur stehen
      this._darstellen();
      if (this._kf.kat) this._fokusSetzen(this.shadowRoot.querySelector("[data-kat-suche]"));
    }

    _a_katWahl(_w, _x, knopf) {
      if (!this._kf) return;
      this._kf.werte.kategorie = knopf.dataset.wert;
      this._kf.kat = null;
      this._darstellen();
    }

    _a_zuAuf(_w, _x, knopf) {
      const key = knopf.dataset.key;
      const auf = this._zuAuf?.key !== key;
      this._zuAuf = auf ? { key, text: "" } : null;
      if (auf) { this._scrollZu = `v:${key}`; this._scrollOben = true; } // nach oben, damit die Treffer über der Tastatur stehen
      this._darstellen();
      if (auf) this._fokusSetzen(this.shadowRoot.querySelector("[data-zu-suche]"));
    }

    _a_zuWahl(id, _x, knopf) {
      this._zuWahl.set(knopf.dataset.key, id);
      this._zuAuf = null;
      this._darstellen();
    }

    async _a_vorschlag(aktion, _x, knopf) {
      const key = knopf.dataset.key || "";
      const daten = { aktion: aktion === "verknuepfen" ? "uebernehmen" : aktion, key };
      if (aktion === "verknuepfen") {
        const v = (this._d.vorschlaege || []).find((y) => y.key === key);
        daten.zu = (v && this._zuGewaehlt(v)?.id) || "";
        if (!daten.zu) return this._sp.speichern(knopf, async () => "Bitte zuerst bei „Gehört zu …“ das Gerät auswählen.");
      }
      return this._speichern(knopf, "vorschlag", daten);
    }

    _a_dokZeigen(id, pid) { this._ansichtAuf(id, pid); this._darstellen(); }

    async _a_dokWeg(id, pid, knopf) {
      this._ansichtAuf(id, pid, false);
      return this._speichern(knopf, "dokument", { id, aktion: "weg", paperless_id: Number(pid) });
    }

    async _a_zuordnen(id, pid, knopf) {
      const t = (this._suchen.get(id)?.treffer || []).find((x) => x.paperless_id === Number(pid)) || {};
      return this._speichern(knopf, "dokument", { id, aktion: "dazu", paperless_id: Number(pid), titel: t.titel || "", datum: t.datum || "", typ: t.typ || "", korrespondent: t.korrespondent || "", art: t.art || "" });
    }

    _a_sucheAuf(id) { this._suchen.set(id, { text: "" }); this._scrollZu = `s:${id}`; this._a_suchen(id); }
    _a_sucheZu(id) { this._suchen.delete(id); this._darstellen(); }

    async _a_suchen(id) {
      const s = this._suchen.get(id);
      if (!s) return;
      Object.assign(s, { laedt: true, fehler: "" });
      this._darstellen();
      try {
        const r = await this._dienst("dokumente_suchen", { id, text: (s.text || "").trim() });
        if (!r?.ok) throw new Error(r?.fehler || "Suche nicht möglich.");
        s.treffer = r.treffer;
      } catch (e) { s.fehler = String(e?.message || e); }
      s.laedt = false;
      this._darstellen();
    }

    _a_einst() { this._einst = !this._einst; if (this._einst) this._scrollZu = "einst"; this._darstellen(); }

    async _a_einstSpeichern(_w, _x, knopf) {
      const daten = {};
      for (const el of this.shadowRoot.querySelectorAll(".einst [data-e]")) daten[el.dataset.e] = el.checked;
      return this._speichern(knopf, "einstellungen", daten);
    }

    async _a_belegOeffnen(pid) {
      const fenster = window.open("", "_blank");
      try {
        const s = await this._hass.callWS({ type: "auth/sign_path", path: `${BELEG_URL}/${Number(pid)}`, expires: 3600 });
        if (fenster) {
          fenster.opener = null;
          fenster.location.href = s.path;
        } else window.open(s.path, "_blank", "noopener");
      } catch (e) {
        fenster?.close();
        this._meldung(`Öffnen nicht möglich: ${e?.message || e}`, true);
      }
    }

    async _speichern(knopf, dienst, daten, danach) {
      return this._sp.speichern(knopf, async () => {
        let r;
        try {
          r = await this._dienst(dienst, daten);
        } catch (e) {
          return String(e.message || e);
        }
        if (r && r.ok === false) return r.fehler || "Nicht gespeichert.";
        if (danach) danach(r);
        if (r?.text && r.text !== "Gespeichert.") this._meldung(r.text);
        await this._laden();
        return true;
      });
    }
  }

  customElements.define(TAG, GeraeteKarte);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: TAG, name: "peBs Geräteverwaltung", description: "Alle Geräte im Haus: Hersteller, Modell, Seriennummer, Bereich, Kaufdaten, Handbuch, Netzwerk und Dokumente", preview: false });
  console.info(`%c peBs Geräteverwaltung ${VERSION} `, "background:#257de0;color:#fff;border-radius:3px");
})();
