"""Física del saque: mismos casos de referencia que la web (tests/data/serve_sim_vectors.json) y propiedades básicas."""

import json
from pathlib import Path

import pytest

from serve_sim import knuckle_noise, mulberry32, sim_config, simulate_serve

VECTORS = json.loads((Path(__file__).parent / "data" / "serve_sim_vectors.json").read_text())


@pytest.mark.parametrize("case", VECTORS, ids=[c["name"] for c in VECTORS])
def test_same_flight_as_web(case):
    mine = simulate_serve(case["shot"], case["wind"], case["seed"], {"on": True, **case["cfg"]})
    ref = case["result"]
    # Cada muestra (tiempo, u, s, h) igual que en la web, con 1 cm / 2 ms de margen por el redondeo.
    assert abs(len(mine["k"]) - len(ref["k"])) <= 1
    for a, b in zip(mine["k"], ref["k"]):
        assert abs(a[0] - b[0]) <= 2
        assert all(abs(x - y) <= 1 for x, y in zip(a[1:], b[1:]))
    assert abs(mine["land"]["x"] - ref["land"]["x"]) < 0.002
    assert abs(mine["land"]["depth"] - ref["land"]["depth"]) < 0.002
    assert mine["net"] == ref["net"]
    assert abs(mine["ms"] - ref["ms"]) <= 3


def test_seed_generator_matches_web():
    # Los primeros números de la semilla 12345 (comprobado con la web: src/app/serveSim.test.js).
    rand = mulberry32(12345)
    assert [round(rand(), 6) for _ in range(3)] == [0.979728, 0.306752, 0.484205]


def test_same_seed_same_flight_and_other_seed_other_flutter():
    shot = {"aim": 0.5, "power": 0.7, "curve": 0, "kind": "float", "vel": 0.5}
    a = simulate_serve(shot, {"x": 0, "d": 0}, 5, {"on": True})
    assert a == simulate_serve(shot, {"x": 0, "d": 0}, 5, {"on": True})
    assert a["k"] != simulate_serve(shot, {"x": 0, "d": 0}, 6, {"on": True})["k"]


def test_pull_moves_landing_towards_the_drawn_spot():
    shot = {"aim": 0.5, "power": 0.7, "curve": 1, "kind": "power", "vel": 0.5}
    errors = [abs(simulate_serve(shot, {"x": 0, "d": 0}, 1, {"on": True, "pull": pull})["land"]["x"] - 0.5) for pull in (0, 0.3, 0.6, 1)]
    assert errors == sorted(errors, reverse=True)
    assert errors[-1] < 0.01


def test_config_is_clamped():
    cfg = sim_config({"arcade": 99, "pull": 7, "timeScale": 0.01, "depth": "x"})
    assert cfg["arcade"] == 3 and cfg["pull"] == 1 and cfg["timeScale"] == 0.8 and cfg["depth"] == "length"
    assert sim_config({"pull": 0})["pull"] == 0
    assert sim_config()["on"] is False


def test_knuckle_noise_is_bounded_and_deterministic():
    noise = knuckle_noise(77)
    values = [noise(t / 100) for t in range(200)]
    assert values == [knuckle_noise(77)(t / 100) for t in range(200)]
    assert all(abs(x) <= 1.0001 for pair in values for x in pair)
