"""Ablauf mit Attrappen von Home Assistant: Quellen, Rechte, Dienste."""

import asyncio
import types

import ha_attrappe
import pytest
from test_logik import DOK

import custom_components.pebs_geraeteverwaltung as paket
from custom_components.pebs_geraeteverwaltung import sensor
from custom_components.pebs_geraeteverwaltung.const import DOMAIN


def _geraet(kid, eintrag, **mehr):
    basis = dict.fromkeys(("manufacturer", "model", "model_id", "serial_number", "sw_version", "configuration_url",
                           "area_id", "name_by_user", "entry_type", "disabled_by"))
    return types.SimpleNamespace(**{**basis, "id": kid, "name": kid, "connections": set(), "config_entries": {eintrag},
                                    **mehr})


async def _einrichten(hass):
    hass.auth.benutzer = {"admin": types.SimpleNamespace(is_admin=True), "gast": types.SimpleNamespace(is_admin=False)}
    for domain in ("muster", "sun", "fritz"):
        e = ha_attrappe.ConfigEntry(hass, entry_id=domain)
        e.domain = domain
        hass.config_entries.eintraege[domain] = [e]
    hass.config_entries.eintraege["fritz"][0].runtime_data = types.SimpleNamespace(devices={
        "00:11:22:33:44:55": types.SimpleNamespace(ip_address="192.0.2.5", hostname="dose", is_connected=True)})
    hass.data["geraete"] = {g.id: g for g in (
        _geraet("dose", "muster", manufacturer="Muster", model="MD 1", connections={("mac", "00:11:22:33:44:55")}),
        _geraet("dienst", "muster", manufacturer="Muster", entry_type="service"),
        _geraet("sonne", "sun", manufacturer="Muster"), _geraet("leer", "muster"),
        _geraet("aus", "muster", manufacturer="Muster", disabled_by="user"),
        _geraet("netz", "fritz", manufacturer="FRITZ!", model="FRITZ!Box Tracked device"),
        _geraet("nas (Volume 1)", "muster", manufacturer="Muster"))}
    await paket.async_setup(hass, {})
    entry = ha_attrappe.ConfigEntry(hass)
    entry.domain = DOMAIN
    hass.config_entries.eintraege[DOMAIN] = [entry]
    assert await paket.async_setup_entry(hass, entry)
    return entry


async def _dienst(hass, name, daten=None, benutzer="admin"):
    return await hass.services.async_call(DOMAIN, name, daten or {}, return_response=True, benutzer=benutzer)


def test_ablauf(hass):
    async def los():
        entry = await _einrichten(hass)
        assert (await _dienst(hass, "aktualisieren"))["ok"]
        d = await _dienst(hass, "daten")
        assert [v["key"] for v in d["vorschlaege"]] == ["ha:dose"] and d["vorschlaege"][0]["werte"]["ip"] == "192.0.2.5"
        r = await _dienst(hass, "aus_dokument", DOK)
        assert r["ok"] and r["parameter"] == "pebs_geraet"
        gast = await _dienst(hass, "daten", benutzer="gast")
        assert gast["vorschlaege"] == [] and gast["netz"] == [] and d["netz"] == [{"ip": "192.0.2.5", "name": "dose"}]
        n = await _dienst(hass, "geraet", {"name": "Dose", "mac": "00-11-22-33-44-55"})
        assert hass.speicher[DOMAIN]["geraete"][n["id"]]["ip"] == "192.0.2.5"  # leer: einmal aus der FRITZ!Box
        await _dienst(hass, "geraet", {"id": n["id"], "ip": "192.0.2.200"})
        await _dienst(hass, "aktualisieren")
        assert hass.speicher[DOMAIN]["geraete"][n["id"]]["ip"] == "192.0.2.200"
        assert not (await _dienst(hass, "vorschlag", {"key": "ha:dose", "aktion": "uebernehmen"}, "gast"))["ok"]
        kern = entry.runtime_data
        assert kern.beleg_erlaubt(41, False) and not kern.beleg_erlaubt(42, False)
        assert sensor.GeraeteSensor(entry).native_value == 2
        assert hass.speicher[DOMAIN]["geraete"]
        await _dienst(hass, "einstellungen", {"nur_admins": True})
        with pytest.raises(ha_attrappe.Unauthorized):
            await _dienst(hass, "daten", benutzer="gast")
        assert not kern.beleg_erlaubt(41, False)

    asyncio.run(los())


def test_kaputte_quelle_laesst_die_liste_stehen(hass):
    async def los():
        await _einrichten(hass)
        await _dienst(hass, "geraet", {"name": "Pumpe"})
        hass.data["geraete"] = None
        r = await _dienst(hass, "aktualisieren")
        assert not r["ok"] and (await _dienst(hass, "daten"))["zaehler"]["geraete"] == 1

    asyncio.run(los())
