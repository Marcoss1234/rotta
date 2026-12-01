"""Duelo con la física nueva del saque: se guarda el vuelo, se reproduce igual y los duelos de siempre no cambian."""

import asyncio

import duels
import serve_sim
from test_auth import client_for, db  # noqa: F401
from test_duels import CALM, admin, member, mine, more_accounts, reset_indexes, turn  # noqa: F401

SHOTS = [
    {"aim": 0.5, "power": 0.7, "curve": 0.0, "kind": "power", "vel": 0.5},
    {"aim": 0.3, "power": 0.8, "curve": 0.6, "kind": "power", "vel": 0.8, "top": 0.4},
    {"aim": 0.7, "power": 0.75, "curve": -0.4, "kind": "float", "vel": 0.3},
    {"aim": 0.5, "power": 0.6, "curve": 0.0, "kind": "float", "vel": 0.5},
    {"aim": 0.4, "power": 0.9, "curve": 1.0, "kind": "power", "vel": 0.9},
]
NOTHING = [None] * 5


def two_players(admin):  # noqa: F811
    a, a_id = member(admin, "token-ana")
    b, b_id = member(admin, "token-luis")
    return a, a_id, b, b_id


def test_default_is_the_old_flight(admin, monkeypatch):  # noqa: F811
    monkeypatch.delenv("DUEL_SIM", raising=False)
    a, a_id, b, b_id = two_players(admin)
    created = a.post("/api/duelos", json={"rival_id": b_id}).json()
    assert created["sim"] is None
    assert a.get("/api/duelos").json()["rules"]["sim"]["on"] is False
    assert turn(a, created["id"], serves=[{"aim": 0.5, "power": 0.7}] * 5).status_code == 200
    incoming = next(item for item in b.get("/api/duelos").json()["duels"] if item["id"] == created["id"])["incoming"]
    assert all(shot["sim"] is None for shot in incoming)


def test_client_can_ask_for_the_new_physics_and_the_duel_keeps_it(admin, monkeypatch):  # noqa: F811
    monkeypatch.delenv("DUEL_SIM", raising=False)
    a, a_id, b, b_id = two_players(admin)
    created = a.post("/api/duelos", json={"rival_id": b_id, "sim": {"on": True, "pull": 0.3, "arcade": 2, "depth": "speed"}}).json()
    assert created["sim"] == {"on": True, "arcade": 2.0, "pull": 0.3, "depth": "speed", "timeScale": 1.35}
    # El rival ve los mismos ajustes en su lista cuando le toca (después de los saques de quien reta).
    turn(a, created["id"], serves=SHOTS)
    assert mine(b, created["id"])["sim"] == created["sim"]


def test_client_switch_can_be_disabled_by_environment(admin, monkeypatch):  # noqa: F811
    monkeypatch.setenv("DUEL_SIM_CLIENT", "off")
    a, a_id, b, b_id = two_players(admin)
    created = a.post("/api/duelos", json={"rival_id": b_id, "sim": {"on": True}}).json()
    assert created["sim"] is None


def test_environment_can_turn_it_on_and_tune_it(admin, monkeypatch):  # noqa: F811
    monkeypatch.setenv("DUEL_SIM", "on")
    monkeypatch.setenv("DUEL_SIM_PULL", "0.8")
    monkeypatch.setenv("DUEL_SIM_ARCADE", "9")  # se limita a 3
    a, a_id, b, b_id = two_players(admin)
    created = a.post("/api/duelos", json={"rival_id": b_id}).json()
    assert created["sim"]["on"] is True and created["sim"]["pull"] == 0.8 and created["sim"]["arcade"] == 3.0
    # Y quien reta puede apagarlo para su duelo.
    other = a.post("/api/duelos", json={"rival_id": member(admin, "token-eva")[1], "sim": {"on": False}}).json()
    assert other["sim"] is None


def test_serves_are_stored_with_their_full_flight_and_replayed_unchanged(admin, monkeypatch, db):  # noqa: F811
    monkeypatch.delenv("DUEL_SIM", raising=False)
    monkeypatch.setattr(duels, "new_winds", lambda rng=None: [{"x": 0.02 * i, "d": -0.01 * i, "fx": 0.5, "fd": -0.5, "sd": 1000 + i} for i in range(5)])
    a, a_id, b, b_id = two_players(admin)
    created = a.post("/api/duelos", json={"rival_id": b_id, "sim": {"on": True}}).json()
    assert turn(a, created["id"], serves=SHOTS).status_code == 200

    # El servidor guardó el vuelo de cada saque, con su semilla y el aterrizaje.
    stored = asyncio.run(db.duels.find_one({"id": created["id"]}))["serves"][a_id]
    for i, shot in enumerate(stored):
        again = serve_sim.simulate_serve(SHOTS[i], {"x": 0.02 * i, "d": -0.01 * i}, 1000 + i, created["sim"])
        assert shot["sim"] == again
        assert shot["sim"]["seed"] == 1000 + i
        assert (shot["x"], shot["depth"]) == (again["land"]["x"], again["land"]["depth"])

    # Quien recibe ve el vuelo guardado: siempre igual, no depende de cuándo lo mire.
    first = mine(b, created["id"])["incoming"]
    second = mine(b, created["id"])["incoming"]
    assert first == second
    assert [shot["sim"] for shot in first] == [shot["sim"] for shot in stored]
    # Y el turno de recibir no empieza solo: sigue pendiente hasta que juegue.
    assert mine(b, created["id"])["todo"] == "receive+serve"


def test_reception_uses_the_stored_flight_time(admin, monkeypatch, db):  # noqa: F811
    monkeypatch.delenv("DUEL_SIM", raising=False)
    a, a_id, b, b_id = two_players(admin)
    created = a.post("/api/duelos", json={"rival_id": b_id, "sim": {"on": True, "pull": 1}}).json()
    turn(a, created["id"], serves=[SHOTS[0]] * 5)
    shot = mine(b, created["id"])["incoming"][0]
    ms = shot["sim"]["ms"]
    # Justo en el sitio donde cae, a tiempo (dentro del vuelo guardado + margen): se recibe; pasado ese tiempo, no.
    on_time = {"x": shot["x"], "depth": shot["depth"], "time": ms + duels.TIME_GRACE_MS}
    late = {**on_time, "time": ms + duels.TIME_GRACE_MS + 1}
    assert duels.is_received(shot, on_time, 0) is True
    assert duels.is_received(shot, late, 0) is False
    # Con el vuelo de siempre, el tiempo es el de flight_ms.
    old = {"x": 0.5, "depth": 0.5, "kind": "power"}
    assert duels.is_received({**old}, {"x": 0.5, "depth": 0.5, "time": duels.flight_ms(0) + duels.TIME_GRACE_MS}, 0) is True


def test_old_duels_without_sim_still_play(admin, monkeypatch, db):  # noqa: F811
    """Un duelo guardado antes de la fase B (sin `sim` ni `sd`) se juega y se resuelve como siempre."""
    monkeypatch.delenv("DUEL_SIM", raising=False)
    a, a_id, b, b_id = two_players(admin)
    created = a.post("/api/duelos", json={"rival_id": b_id}).json()
    asyncio.run(db.duels.update_one({"id": created["id"]}, {"$unset": {"sim": ""}}))
    assert turn(a, created["id"], serves=[{"aim": 0.5, "power": 0.7}] * 5).status_code == 200
    assert turn(b, created["id"], receptions=NOTHING, serves=[{"aim": 0.5, "power": 0.7}] * 5).status_code == 200
    assert turn(a, created["id"], receptions=NOTHING).status_code == 200
    assert mine(a, created["id"])["status"] == "finished"


def test_a_full_duel_with_the_new_physics(admin, monkeypatch):  # noqa: F811
    monkeypatch.delenv("DUEL_SIM", raising=False)
    a, a_id, b, b_id = two_players(admin)
    created = a.post("/api/duelos", json={"rival_id": b_id, "sim": {"on": True}}).json()
    assert turn(a, created["id"], serves=SHOTS).status_code == 200
    assert turn(b, created["id"], receptions=NOTHING, serves=SHOTS).status_code == 200
    assert turn(a, created["id"], receptions=NOTHING).status_code == 200
    result = mine(a, created["id"])
    assert result["status"] == "finished" and result["result"] in ("won", "lost", "tie")
