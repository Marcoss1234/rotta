"""Duelos y borrado de cuenta: quien se va deja de salir en `duel_matches`, y el rival conserva su historial y sus estadísticas."""

import asyncio
import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

import duels
import test_duels
from server import app
from test_auth import client_for, db  # noqa: F401
from test_duels import admin, cookie_of, member, next_of, quick  # noqa: F401

NOW = datetime.now(timezone.utc)
DELETE = {"confirm": "BORRAR"}
OLD_LABEL = "Ganas el duelo de saques contra {}"


def run(coro):
    # Un bucle propio, cerrado al terminar: asyncio.run() deja la hebra sin bucle actual y rompe otras pruebas (test_announcements).
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


def finished(match_id, challenger, rival, winner, score, stats=True):
    loser = rival if winner == challenger else challenger
    return {
        "id": match_id, "players": [challenger, rival], "challenger_id": challenger, "created_at": NOW,
        "expires_at": NOW + timedelta(minutes=5), "status": "finished", "score": dict(score), "winner_id": winner, "reason": "points",
        "coins": {winner: 3, loser: 0}, "finished_at": NOW,
        "stats": {challenger: {"aces": 1, "perfect": 0, "edge": 2}, rival: {"aces": 3, "perfect": 1, "edge": 0}} if stats else {},
    }


def coin(user_id, match_id, label):
    return {"id": str(uuid.uuid4()), "user_id": user_id, "amount": 3, "kind": "duel", "label": label, "ref": f"duel:{match_id}:{user_id}", "created_at": NOW}


def duel_docs(db):
    return {doc["id"]: doc for doc in run(db.duel_matches.find({}).to_list(None))}


def mentions(db, user_id):
    """¿Sale el id en algún duelo? (en cualquier campo o clave)"""
    return user_id in json.dumps(run(db.duel_matches.find({}, {"_id": 0}).to_list(None)), default=str)


class Socket:
    """Un móvil de mentira para una sala creada a mano."""

    def __init__(self):
        self.sent, self.closed = [], False

    async def send_json(self, message):
        self.sent.append(message)

    async def close(self, code=1000):
        self.closed = True


def world(admin, db):
    """Ana (la que se va), Luis (el rival que se queda) y Eva (ajena), con duelos de todas las clases."""
    ana, ana_id = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis", team="masculino")
    eva, eva_id = member(admin, "token-eva")
    waiting = ana.post("/api/duelos", json={"rival_id": luis_id}).json()["id"]  # esperando: lo retó Ana
    docs = [
        finished("fin-luis-gana", ana_id, luis_id, luis_id, {ana_id: 3, luis_id: 5}),
        finished("fin-ana-gana", luis_id, ana_id, ana_id, {luis_id: 2, ana_id: 5}),
        finished("fin-cpu", ana_id, duels.CPU_ID, ana_id, {ana_id: 5, duels.CPU_ID: 1}),
        finished("fin-ajeno", luis_id, eva_id, eva_id, {luis_id: 1, eva_id: 5}),
        {**finished("jugando", luis_id, ana_id, luis_id, {luis_id: 2, ana_id: 1}), "status": "playing", "winner_id": None, "reason": None, "coins": None, "finished_at": None},
    ]
    for doc in docs:
        run(db.duel_matches.insert_one(doc))
    run(db.coin_entries.insert_many([
        coin(luis_id, "fin-luis-gana", OLD_LABEL.format("Ana")),
        coin(ana_id, "fin-ana-gana", OLD_LABEL.format("Luis")),
        coin(eva_id, "fin-ajeno", OLD_LABEL.format("Luis")),  # de otro duelo: no se toca
        {"id": "otro", "user_id": luis_id, "amount": 5, "kind": "help", "label": "Ayudar a Ana", "ref": "help:x", "created_at": NOW},  # no es de duelos
    ]))
    # La sala en memoria del duelo que se está jugando, con Luis conectado.
    room = {}

    async def open_room():
        match = await db.duel_matches.find_one({"id": "jugando"})
        room["it"] = duels.Room(db, match, {})
        room["it"].phase = "between"
        room["it"].sockets[luis_id] = room["socket"] = Socket()
        duels.ROOMS[room["it"].key] = room["it"]

    run(open_room())
    return {"ana": ana, "ana_id": ana_id, "luis": luis, "luis_id": luis_id, "eva": eva, "eva_id": eva_id, "waiting": waiting, "room": room}


# ---------- El marcador ----------


def test_el_marcador_no_se_confunde_con_nadie(admin, db):  # noqa: F811
    assert duels.DELETED_ID != duels.CPU_ID
    with pytest.raises(ValueError):
        uuid.UUID(duels.DELETED_ID)  # los usuarios de verdad tienen un uuid
    ana, _ = member(admin, "token-ana")
    # Nadie puede retar al marcador ni tiene ficha con ese id.
    assert ana.post("/api/duelos", json={"rival_id": duels.DELETED_ID}).status_code == 404
    assert run(db.users.find_one({"id": duels.DELETED_ID})) is None


def test_el_duelo_con_marcador_sale_como_alguien_que_ya_no_esta(admin, db):  # noqa: F811
    w = world(admin, db)
    assert w["ana"].request("DELETE", "/api/profile", json=DELETE).status_code == 204
    view = {item["id"]: item for item in w["luis"].get("/api/duelos").json()["recent"]}["fin-luis-gana"]
    assert view["opponent"] == {"id": duels.DELETED_ID, "name": "Alguien que ya no está"}


# ---------- Lo que se conserva y lo que se quita ----------


def test_el_rival_conserva_historial_y_estadisticas(admin, db):  # noqa: F811
    w = world(admin, db)
    luis_id, ana_id = w["luis_id"], w["ana_id"]
    before = w["luis"].get("/api/duelos").json()
    keep = {item["id"]: (item["my_points"], item["their_points"], item["result"], item["coins"]) for item in before["recent"] if item["id"].startswith("fin-")}
    stats_before = duel_docs(db)["fin-luis-gana"]["stats"][luis_id]

    assert w["ana"].request("DELETE", "/api/profile", json=DELETE).status_code == 204

    docs = duel_docs(db)
    assert not mentions(db, ana_id)  # su id no sale en ningún duelo
    assert sorted(docs) == sorted(["fin-ajeno", "fin-ana-gana", "fin-luis-gana", "jugando", w["waiting"]])  # el de la CPU se borró
    mine = docs["fin-luis-gana"]
    assert mine["players"] == [duels.DELETED_ID, luis_id] and mine["challenger_id"] == duels.DELETED_ID
    assert mine["winner_id"] == luis_id and mine["stats"][luis_id] == stats_before  # lo de Luis, igual
    assert mine["score"] == {duels.DELETED_ID: 3, luis_id: 5} and mine["coins"] == {luis_id: 3, duels.DELETED_ID: 0}
    assert docs["fin-ana-gana"]["winner_id"] == duels.DELETED_ID and docs["fin-ana-gana"]["coins"][duels.DELETED_ID] == 3
    after = w["luis"].get("/api/duelos").json()
    assert {item["id"]: (item["my_points"], item["their_points"], item["result"], item["coins"]) for item in after["recent"] if item["id"].startswith("fin-")} == keep
    # Lo ajeno no cambia.
    assert docs["fin-ajeno"] == run(db.duel_matches.find_one({"id": "fin-ajeno"}))
    assert docs["fin-ajeno"]["players"] == [luis_id, w["eva_id"]]


def test_duelos_abiertos_se_cancelan_y_su_sala_no_sigue(admin, db):  # noqa: F811
    w = world(admin, db)
    room, socket = w["room"]["it"], w["room"]["socket"]
    assert w["ana"].request("DELETE", "/api/profile", json=DELETE).status_code == 204
    docs = duel_docs(db)
    assert docs[w["waiting"]]["status"] == "cancelled" and docs["jugando"]["status"] == "abandoned"
    assert docs["jugando"].get("winner_id") is None  # sin ganador
    assert all(docs[key]["finished_at"] for key in (w["waiting"], "jugando"))
    # La sala está cerrada, fuera de memoria, avisó al rival y ya no atiende nada.
    assert room.closed and room.phase == "over" and duels._room_key(db, "jugando") not in duels.ROOMS
    assert {"type": "cancelled"} in socket.sent and socket.closed
    score = dict(room.score)
    run(room.handle(w["luis_id"], {"type": "ready"}))
    assert room.score == score
    # Y Luis ya no ve esos duelos como abiertos.
    lists = w["luis"].get("/api/duelos").json()
    assert not lists["invites"] and not lists["outgoing"] and not lists["playing"]


def test_un_reloj_pendiente_de_una_sala_cerrada_no_hace_nada(db):  # noqa: F811
    async def scenario():
        called = []
        room = duels.Room(db, {"id": "x", "players": ["a", "b"], "expires_at": NOW + timedelta(minutes=5)}, {})
        room.closed = True

        async def action():
            called.append(1)

        room._after(0.01, action)
        await asyncio.sleep(0.05)
        return called

    assert run(scenario()) == []


def test_con_la_partida_en_directo_el_rival_recibe_el_cierre(admin, db):  # noqa: F811
    ana, ana_id = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis", team="masculino")
    match_id = ana.post("/api/duelos", json={"rival_id": luis_id}).json()["id"]
    url = f"/api/duelos/{match_id}/directo"
    with TestClient(app) as live:
        with live.websocket_connect(url, headers=cookie_of(ana)) as a, live.websocket_connect(url, headers=cookie_of(luis)) as b:
            next_of(a, "hello")
            next_of(b, "hello")
            assert next_of(b, "start")  # los dos dentro: empieza (se está jugando)
            assert ana.request("DELETE", "/api/profile", json=DELETE).status_code == 204
            assert next_of(b, "cancelled")
    doc = duel_docs(db)[match_id]
    assert doc["status"] == "abandoned" and doc.get("winner_id") is None and not mentions(db, ana_id)
    assert run(db.coin_entries.count_documents({"user_id": luis_id})) == 0  # no cobra nada por un duelo cancelado
    assert duels._room_key(db, match_id) not in duels.ROOMS
    # El rival que queda no puede volver a entrar a esa partida.
    with TestClient(app) as live:
        with pytest.raises(Exception):
            with live.websocket_connect(url, headers=cookie_of(luis)) as again:
                again.receive_json()


# ---------- Coins ----------


def test_textos_de_coins_sin_nombres(admin, db):  # noqa: F811
    w = world(admin, db)
    assert w["ana"].request("DELETE", "/api/profile", json=DELETE).status_code == 204
    labels = {entry["id"]: entry["label"] for entry in run(db.coin_entries.find({}).to_list(None))}
    luis_entries = run(db.coin_entries.find({"user_id": w["luis_id"]}).to_list(None))
    by_ref = {entry["ref"]: entry["label"] for entry in luis_entries}
    assert by_ref["duel:fin-luis-gana:" + w["luis_id"]] == duels.GENERIC_WIN_LABEL  # llevaba «contra Ana»
    assert by_ref["help:x"] == "Ayudar a Ana"  # no es de duelos: no se toca
    eva = run(db.coin_entries.find({"user_id": w["eva_id"]}).to_list(None))
    assert [entry["label"] for entry in eva] == [OLD_LABEL.format("Luis")]  # de un duelo en el que Ana no estaba: no se toca
    assert not [entry for entry in run(db.coin_entries.find({"user_id": w["ana_id"]}).to_list(None))]  # los suyos, borrados


def test_los_coins_nuevos_no_llevan_el_nombre_del_rival(admin, db):  # noqa: F811
    ana, ana_id = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis", team="masculino")
    run(db.duel_matches.insert_one({"id": "m", "players": [ana_id, luis_id], "challenger_id": ana_id, "created_at": NOW, "expires_at": NOW + timedelta(minutes=5), "status": "playing", "score": {ana_id: 0, luis_id: 0}}))

    async def play():
        match = await db.duel_matches.find_one({"id": "m"})
        room = duels.Room(db, match, {ana_id: {"id": ana_id, "name": "Ana"}, luis_id: {"id": luis_id, "name": "Luis"}})
        await room.finish(luis_id, "points")

    run(play())
    entries = run(db.coin_entries.find({"kind": "duel"}).to_list(None))
    assert [entry["label"] for entry in entries] == [duels.GENERIC_WIN_LABEL]
    assert "Ana" not in entries[0]["label"] and entries[0]["ref"] == f"duel:m:{luis_id}"


# ---------- Se borra el otro después (o antes) ----------


@pytest.mark.parametrize("first", ["ana", "luis"])
def test_se_borran_los_dos_participantes(admin, db, first):  # noqa: F811
    w = world(admin, db)
    second = "luis" if first == "ana" else "ana"
    assert w[first].request("DELETE", "/api/profile", json=DELETE).status_code == 204
    assert w[second].request("DELETE", "/api/profile", json=DELETE).status_code == 204
    docs = duel_docs(db)
    # Los de los dos (y el de la CPU) desaparecen; queda solo el de Luis con Eva, a nombre de Eva.
    assert list(docs) == ["fin-ajeno"]
    assert not mentions(db, w["ana_id"]) and not mentions(db, w["luis_id"])
    ajeno = docs["fin-ajeno"]
    assert ajeno["players"] == [duels.DELETED_ID, w["eva_id"]] and ajeno["winner_id"] == w["eva_id"]
    assert ajeno["stats"][w["eva_id"]] == {"aces": 3, "perfect": 1, "edge": 0}  # las de Eva, intactas
    view = w["eva"].get("/api/duelos").json()["recent"]
    assert [(item["opponent"]["name"], item["result"], item["my_points"], item["their_points"]) for item in view] == [("Alguien que ya no está", "won", 5, 1)]


def test_contra_la_cpu_se_borra_el_duelo(admin, db):  # noqa: F811
    ana, ana_id = member(admin, "token-ana")
    run(db.duel_matches.insert_one(finished("cpu-1", ana_id, duels.CPU_ID, ana_id, {ana_id: 5, duels.CPU_ID: 2})))
    assert ana.request("DELETE", "/api/profile", json=DELETE).status_code == 204
    assert duel_docs(db) == {}


def test_repetir_no_cambia_nada(admin, db):  # noqa: F811
    w = world(admin, db)
    run(duels.anonymize_user_duels(db, w["ana_id"]))
    first = duel_docs(db)
    run(duels.anonymize_user_duels(db, w["ana_id"]))
    assert duel_docs(db) == first


# ---------- Fallos a medias: se puede repetir hasta completarlo ----------

OPS = {"on": False, "n": 0, "fail_at": None}


def install(monkeypatch):
    cls = type(test_duels.test_auth.AsyncMongoMockClient()["x"].boards)
    for method in ("find", "find_one", "insert_one", "update_one", "update_many", "delete_one", "delete_many"):
        original = getattr(cls, method)

        def make(original):
            def wrapped(self, *args, **kwargs):
                if OPS["on"]:
                    OPS["n"] += 1
                    if OPS["fail_at"] == OPS["n"]:
                        raise RuntimeError("fallo simulado")
                return original(self, *args, **kwargs)

            return wrapped

        monkeypatch.setattr(cls, method, make(original))


def snapshot(db):
    return (duel_docs(db), sorted((entry["ref"], entry["label"]) for entry in run(db.coin_entries.find({}).to_list(None))))


def test_cuantas_operaciones_hace_el_borrado(admin, db, monkeypatch):  # noqa: F811
    w = world(admin, db)
    install(monkeypatch)
    OPS.update(on=True, n=0, fail_at=None)
    assert w["ana"].request("DELETE", "/api/profile", json=DELETE).status_code == 204
    OPS["on"] = False
    assert OPS["n"] < FAIL_POINTS, f"hay {OPS['n']} operaciones: sube FAIL_POINTS"


FAIL_POINTS = 45


@pytest.mark.parametrize("k", range(1, FAIL_POINTS + 1))
def test_si_falla_cualquier_operacion_se_puede_repetir(admin, db, monkeypatch, k):  # noqa: F811
    w = world(admin, db)
    install(monkeypatch)
    OPS.update(on=True, n=0, fail_at=k)
    try:
        status = w["ana"].request("DELETE", "/api/profile", json=DELETE).status_code
    except RuntimeError:
        status = "fallo"
    OPS["on"] = False
    if status == "fallo":
        # Si falla a medias, la cuenta sigue y se puede volver a entrar para repetirlo.
        assert run(db.users.find_one({"id": w["ana_id"]})) is not None
        again = client_for("token-ana")
        assert again.request("DELETE", "/api/profile", json=DELETE).status_code == 204
    assert run(db.users.find_one({"id": w["ana_id"]})) is None
    docs = duel_docs(db)
    assert not mentions(db, w["ana_id"])
    assert sorted(docs) == sorted(["fin-ajeno", "fin-ana-gana", "fin-luis-gana", "jugando", w["waiting"]])
    assert docs[w["waiting"]]["status"] == "cancelled" and docs["jugando"]["status"] == "abandoned"
    assert docs["fin-luis-gana"]["stats"][w["luis_id"]] == {"aces": 3, "perfect": 1, "edge": 0}
    assert docs["fin-ajeno"]["players"] == [w["luis_id"], w["eva_id"]]
    luis_labels = {entry["ref"]: entry["label"] for entry in run(db.coin_entries.find({"user_id": w["luis_id"]}).to_list(None))}
    assert luis_labels["duel:fin-luis-gana:" + w["luis_id"]] == duels.GENERIC_WIN_LABEL and luis_labels["help:x"] == "Ayudar a Ana"
    assert run(db.coin_entries.find_one({"user_id": w["eva_id"]}))["label"] == OLD_LABEL.format("Luis")
    assert duels._room_key(db, "jugando") not in duels.ROOMS
