"""Ensayo con MongoDB REAL (no simulado). Se salta solo si no hay uno: para lanzarlo,
    ROTTA_TEST_MONGO=mongodb://127.0.0.1:27018 python -m pytest tests/test_mongo_real.py
Usa bases con el prefijo `rottatest_` y las borra al terminar."""
import asyncio
import os
import uuid

import httpx
import pytest

URL = os.environ.get("ROTTA_TEST_MONGO")
pytestmark = pytest.mark.skipif(not URL, reason="sin MongoDB real (ROTTA_TEST_MONGO)")

PASSWORD = "Clave-segura-9-x"


def _body(code, n, slug=None):
    body = {"code": code, "club_name": f"Club Real {n}", "name": "Lucía Prueba", "username": f"lucia{n}",
            "password": PASSWORD, "email": f"lucia{n}@clubprueba.es", "accepts_terms": True}
    if slug:
        body["slug"] = slug
    return body


def run(coro_fn):
    async def main():
        from motor.motor_asyncio import AsyncIOMotorClient

        import clubs
        import database

        prefix = f"rottatest_{uuid.uuid4().hex[:8]}"
        client = AsyncIOMotorClient(URL, serverSelectionTimeoutMS=5000)
        old_client, old_central = database._client, os.environ.get("CENTRAL_DB_NAME")
        os.environ["CENTRAL_DB_NAME"] = f"{prefix}_central"
        database._client = client
        os.environ["MONGO_URL"] = URL
        os.environ["COOKIE_SECURE"] = "false"
        for var in ("DB_NAME", "DEFAULT_CLUB"):
            os.environ.pop(var, None)
        clubs.forget_cache()
        try:
            from server import app

            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
                return await coro_fn(client, http, clubs)
        finally:
            for name in await client.list_database_names():
                if name.startswith("club_rottatest") or name.startswith("club_rt"):
                    await client.drop_database(name)
            await client.drop_database(f"{prefix}_central")
            if old_central is None:
                os.environ.pop("CENTRAL_DB_NAME", None)
            else:
                os.environ["CENTRAL_DB_NAME"] = old_central
            database._client = old_client
            clubs.forget_cache()
            client.close()

    return asyncio.run(main())


def test_alta_completa_con_mongo_real():
    async def scenario(client, http, clubs):
        import club_signup

        central = clubs.central_db(client)
        _, code = await club_signup.create_invite(central, note="real", uses=1, days=1)
        slug = f"rt{uuid.uuid4().hex[:8]}"
        response = await http.post("/api/clubs/register", json=_body(code, 1, slug))
        assert response.status_code == 201, response.text
        db = client[f"club_{slug}"]
        user = await db.users.find_one({"username": "lucia1"})
        assert user["role"] == "admin" and user["email"] is None and user["contact_email_verified"] is False
        # Los índices únicos y de caducidad existen de verdad.
        users_idx = await db.users.index_information()
        assert any(v.get("unique") for k, v in users_idx.items() if k != "_id_")
        sessions_idx = await db.sessions.index_information()
        assert any("expireAfterSeconds" in v for v in sessions_idx.values())
        # La unicidad la hace cumplir el servidor real.
        from pymongo.errors import DuplicateKeyError

        with pytest.raises(DuplicateKeyError):
            await db.users.insert_one({**{k: v for k, v in user.items() if k != "_id"}, "id": "otro"})
        # El código gastado ya no sirve.
        again = await http.post("/api/clubs/register", json=_body(code, 2))
        assert again.status_code in (400, 403, 404, 422) and "club_" not in again.text
        await client.drop_database(f"club_{slug}")
        await central.clubs.delete_one({"slug": slug})

    run(scenario)


def test_codigo_de_un_solo_uso_en_paralelo_crea_un_solo_club():
    async def scenario(client, http, clubs):
        import club_signup

        central = clubs.central_db(client)
        _, code = await club_signup.create_invite(central, note="carrera", uses=1, days=1)
        slugs = [f"rt{uuid.uuid4().hex[:8]}" for _ in range(8)]
        results = await asyncio.gather(*[http.post("/api/clubs/register", json=_body(code, i, slugs[i])) for i in range(8)])
        codes = sorted(r.status_code for r in results)
        assert codes.count(201) == 1, codes
        created = [s async for s in central.clubs.find({"slug": {"$in": slugs}})]
        assert len(created) == 1
        for s in slugs:
            await client.drop_database(f"club_{s}")
        await central.clubs.delete_many({"slug": {"$in": slugs}})

    run(scenario)


def test_indices_en_varios_clubs_existentes_y_repetir_no_cambia_nada():
    async def scenario(client, http, clubs):
        import indexing

        names = [f"rt{uuid.uuid4().hex[:8]}" for _ in range(3)]
        for n in names:
            await clubs.create_club(client, n, f"Club {n}")
        # Se simula un club antiguo: se quitan sus índices (salvo _id) y se deja un dato.
        old = client[f"club_{names[0]}"]
        await old.users.insert_one({"id": "x", "username": "vieja", "role": "player"})
        await old.users.drop_indexes()
        await old.sessions.drop_indexes()
        for n in names:
            assert await indexing.ensure_all(client[f"club_{n}"]) == []
        maps = []
        for n in names:
            db = client[f"club_{n}"]
            maps.append({c: sorted((await db[c].index_information()).keys()) for c in await db.list_collection_names()})
        assert maps[0]["users"] == maps[1]["users"] == maps[2]["users"] and len(maps[0]["users"]) > 1
        assert await indexing.ensure_all(old) == []  # repetir no falla ni cambia
        assert await old.users.count_documents({}) == 1
        for n in names:
            await client.drop_database(f"club_{n}")
            await clubs.central_db(client).clubs.delete_one({"slug": n})

    run(scenario)
