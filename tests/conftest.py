"""Gemeinsame Hilfen – alle Geräte, Nummern und Namen sind frei erfunden (das Repo ist öffentlich)."""

from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import ha_attrappe  # noqa: E402

ha_attrappe.installieren()

PAKET = Path(__file__).resolve().parents[1] / "custom_components" / "pebs_geraeteverwaltung"
HEUTE = date(2026, 12, 17)
ZEIT = "2026-12-17T10:00:00+01:00"


@pytest.fixture
def hass() -> ha_attrappe.FakeHass:
    ha_attrappe._SIGNALE.clear()
    return ha_attrappe.FakeHass()
