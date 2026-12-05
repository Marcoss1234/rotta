"""Índices club por club: todos los clubs (también los que ya existían) reciben los suyos, sin tocar datos."""
import asyncio

import pytest
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient

import clubs
import database
import indexing
from server import app

GOOD = "Clave-segura-9-x"


@pytest.fixture
def mongo(monkeypatch):
    client = AsyncMongoMockClient()
    monkeypatch.setattr(database, "_client", client)
    monkeypatch.setenv("MONGO_URL", "mongodb://simulado")
    monkeypatch.delenv("DB_NAME", raising=False)
    monkeypatch.delenv("DEFAULT_CLUB", raising=False)
    monkeypatch.setenv("COOKIE_SECURE", "false")
    app.dependency_overrides.clear()
    clubs.forget_cache()
    for slug in ("uno", "dos", "tres"):
        asyncio.run(clubs.create_club(client, slug, f"Club {slug}"))
    yield client
    clubs.forget_cache()


def db_of(mongo, slug):
    return mongo[f"club_{slug}"]


def index_map(db):
    """{colección: {nombre del índice: ¿único?}} de una base."""

    async def read():
        result = {}
        for name in await db.list_collection_names():
            info = await db[name].index_information()
            result[name] = {key: bool(spec.get("unique")) for key, spec in info.items() if key != "_id_"}
        return {name: indexes for name, indexes in result.items() if indexes}

    return asyncio.run(read())


def test_cada_modulo_con_indices_esta_registrado():
    names = {wrapper.key.split(".")[0] for wrapper in indexing.REGISTRY}
    assert {
        "auth", "players", "roster_sync", "announcements", "attendance", "boards", "chat", "duels", "help_requests",
        "honors", "live", "matches", "notifications", "ranking", "user_profile",
    } <= names


def test_todos_los_clubs_reciben_los_mismos_indices(mongo):
    for slug in ("uno", "dos", "tres"):
        assert asyncio.run(indexing.ensure_all(db_of(mongo, slug))) == []
    one, two, three = (index_map(db_of(mongo, slug)) for slug in ("uno", "dos", "tres"))
    assert one == two == three
    # Y no están vacíos: usuarios únicos, sesiones que caducan, un dorsal por equipo...
    assert one["users"]["username_1"] is True and one["users"]["google_sub_1"] is True
    assert "expires_at_1" in one["sessions"] and one["sessions"]["token_hash_1"] is True
    assert any(unique for unique in one["players"].values())
    assert "rate_limits" in one


def test_sin_pasar_por_la_herramienta_cada_club_recibe_los_suyos_al_usarse(mongo):
    # Antes solo los recibía el primer club que se usaba en el proceso: en los demás se podía repetir un usuario.
    statuses = {}
    for slug in ("uno", "dos", "tres"):
        client = TestClient(app, base_url="http://testserver", headers={"X-Club": slug})
        first = client.post("/api/auth/register", json={"name": "Lucía Gil", "username": "lucia", "password": GOOD})
        again = TestClient(app, base_url="http://testserver", headers={"X-Club": slug}).post(
            "/api/auth/register", json={"name": "Otra Lucía", "username": "lucia", "password": GOOD}
        )
        statuses[slug] = (first.status_code, again.status_code)
    assert statuses == {"uno": (201, 409), "dos": (201, 409), "tres": (201, 409)}


def test_repetirlo_no_cambia_nada_ni_toca_los_datos(mongo):
    db = db_of(mongo, "uno")
    asyncio.run(db.users.insert_one({"id": "u1", "google_sub": "g1", "username": "ana", "name": "Ana", "role": "admin"}))
    asyncio.run(db.players.insert_one({"id": "p1", "team_id": "x", "number": 7, "name": "Bea"}))
    asyncio.run(db.chat_messages.insert_one({"id": "m1", "channel": "general", "text": "hola"}))
    before = {
        name: sorted(asyncio.run(db[name].find({}, {"_id": 0}).to_list(100)), key=str)
        for name in ("users", "players", "chat_messages")
    }
    assert asyncio.run(indexing.ensure_all(db)) == []
    first = index_map(db)
    assert asyncio.run(indexing.ensure_all(db)) == []
    assert index_map(db) == first
    after = {
        name: sorted(asyncio.run(db[name].find({}, {"_id": 0}).to_list(100)), key=str)
        for name in ("users", "players", "chat_messages")
    }
    assert after == before


def test_un_club_con_datos_repetidos_no_se_rompe_ni_pierde_nada(mongo):
    db = db_of(mongo, "dos")
    users = [
        {"id": "a", "google_sub": "ga", "username": "ana", "name": "Ana"},
        {"id": "b", "google_sub": "gb", "username": "ana", "name": "Otra Ana"},  # usuario repetido de antes
    ]
    asyncio.run(db.users.insert_many(users))
    failures = asyncio.run(indexing.ensure_all(db))
    # Se cuenta qué no se pudo (solo el tipo de error, sin datos) y sigue todo lo demás.
    assert [key for key, _ in failures] == ["auth._ensure_indexes"]
    assert all("ana" not in str(item).lower() for item in failures)
    assert asyncio.run(db.users.count_documents({})) == 2
    assert "players" in index_map(db)  # los demás índices sí se crearon
    # La app no falla por eso: la función protegida no lanza error.
    import auth

    asyncio.run(auth._ensure_indexes(db))


def test_una_vez_por_base_y_cliente():
    calls = []

    @indexing.once_per_database
    async def prepare(db):
        calls.append(db.name)

    try:
        first, second = AsyncMongoMockClient(), AsyncMongoMockClient()
        for database_ in (first["a"], first["a"], first["b"], second["a"]):
            asyncio.run(prepare(database_))
        # Dos veces la misma base y cliente: una. Otra base: otra. Otro cliente: empieza de cero.
        assert calls == ["a", "b", "a"]
    finally:
        indexing.REGISTRY.remove(prepare)


def _load_tool():
    import importlib.util
    from pathlib import Path

    spec = importlib.util.spec_from_file_location("crear_indices", Path(__file__).resolve().parents[2] / "tools" / "crear-indices.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_herramienta_arregla_todos_los_clubs_existentes_sin_tocar_datos(mongo):
    tool = _load_tool()
    # Clubs «antiguos»: datos ya guardados y ningún índice creado por la app.
    for slug in ("uno", "dos", "tres"):
        asyncio.run(db_of(mongo, slug).users.insert_one({"id": f"u-{slug}", "username": "ana", "name": "Ana", "role": "player"}))
    before = {s: asyncio.run(db_of(mongo, s).users.find({}, {"_id": 0}).to_list(None)) for s in ("uno", "dos", "tres")}
    report = asyncio.run(tool.ensure_indexes_everywhere(mongo))
    assert set(report) == {"uno", "dos", "tres"} and all(v == [] for v in report.values())
    maps = [index_map(db_of(mongo, s)) for s in ("uno", "dos", "tres")]
    assert maps[0] == maps[1] == maps[2] and maps[0]["users"]
    # Repetirla no cambia nada (idempotente) y los datos siguen igual.
    assert asyncio.run(tool.ensure_indexes_everywhere(mongo)) == report
    assert [index_map(db_of(mongo, s)) for s in ("uno", "dos", "tres")] == maps
    assert {s: asyncio.run(db_of(mongo, s).users.find({}, {"_id": 0}).to_list(None)) for s in before} == before


def test_herramienta_un_club_con_datos_repetidos_no_frena_a_los_demas(mongo):
    tool = _load_tool()
    asyncio.run(db_of(mongo, "dos").users.insert_many([
        {"id": "a", "username": "repe", "role": "player"}, {"id": "b", "username": "repe", "role": "player"}]))
    report = asyncio.run(tool.ensure_indexes_everywhere(mongo))
    assert report["uno"] == [] and report["tres"] == []
    assert report["dos"] and all(len(item) == 2 for item in report["dos"])
    assert asyncio.run(db_of(mongo, "dos").users.count_documents({})) == 2  # no se ha borrado nada
    assert index_map(db_of(mongo, "tres"))["users"]


def test_herramienta_un_solo_club(mongo):
    tool = _load_tool()
    assert list(asyncio.run(tool.ensure_indexes_everywhere(mongo, "uno"))) == ["uno"]
    assert not index_map(db_of(mongo, "dos"))
