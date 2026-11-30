import sys
from pathlib import Path

# Permite lanzar las pruebas desde cualquier carpeta del proyecto.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


import pytest  # noqa: E402

import teams  # noqa: E402


@pytest.fixture(autouse=True)
def example_club(monkeypatch):
    """Las pruebas usan el club de ejemplo (sénior masculino y femenino, dos escuelas y playa) como el de serie.
    El de serie de verdad (un equipo neutro) se prueba aparte con teams.NEUTRAL."""
    monkeypatch.setattr(teams, "NEUTRAL", teams.DEFAULT_STRUCTURE, raising=False)
    monkeypatch.setattr(teams, "DEFAULT_STRUCTURE", teams.EXAMPLE_STRUCTURE)
    token = teams._current.set(teams.EXAMPLE_STRUCTURE)
    yield
    teams._current.reset(token)
