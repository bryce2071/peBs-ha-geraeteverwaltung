"""Sensor: Anzahl der Geräte – Attribute mit den Zahlen der Liste."""

from __future__ import annotations

from typing import Any

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN, NAME, SENSOR_ID, SIGNAL_NEU, VERSION


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    async_add_entities([GeraeteSensor(entry)])


class GeraeteSensor(SensorEntity):
    _attr_has_entity_name = True
    _attr_name = None
    _attr_should_poll = False
    _attr_icon = "mdi:devices"
    _attr_native_unit_of_measurement = "Geräte"

    def __init__(self, entry: ConfigEntry) -> None:
        self._entry = entry
        self._attr_unique_id = f"{DOMAIN}_anzahl"
        self.entity_id = SENSOR_ID
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, entry.entry_id)}, name=NAME,
                                            entry_type=DeviceEntryType.SERVICE, sw_version=VERSION,
                                            manufacturer="peBs")

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_NEU, self._neu))

    @callback
    def _neu(self) -> None:
        self.async_write_ha_state()

    @property
    def native_value(self) -> int | None:
        kern = getattr(self._entry, "runtime_data", None)
        return int(kern.zaehler().get("geraete", 0)) if kern else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        kern = getattr(self._entry, "runtime_data", None)
        z = kern.zaehler() if kern else {}
        return {k: z.get(k, 0) for k in ("archiv", "vorschlaege", "garantie", "unvollstaendig", "defekt")}
