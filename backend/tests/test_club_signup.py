"""Alta de un club con código de invitación: códigos, seguridad del alta y separación de datos."""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient

import auth
import club_signup
import clubs
import database
import limits
import players
import roster_sync
from server import app

NAME = "C.V. Prueba"


@pytest.fixture
def mongo(monkeypatch):
    client = AsyncMongoMockClient()
    monkeypatch.setattr(database, "_client", client)
    monkeypatch.setenv("MONGO_URL", "mongodb://simulado")
    monkeypatch.delenv("DB_NAME", raising=False)
    monkeypatch.delenv("DEFAULT_CLUB", raising=False)
    monkeypatch.delenv("MAX_CLUBS", raising=False)
    monkeypatch.setenv("ROOT_DOMAIN", "rotta.app")
    monkeypatch.setenv("ADMIN_EMAILS", "admin@club.es")
    monkeypatch.setenv("COOKIE_SECURE", "false")
    monkeypatch.setattr(club_signup, "_indexed", set())
    monkeypatch.setattr(limits, "_indexed", set())
    app.dependency_overrides.clear()
    clubs.forget_cache()
    asyncio.run(clubs.create_club(client, "tnt", "C.V. TNT Almería"))
    yield client
    clubs.forget_cache()


def central(mongo):
    return clubs.central_db(mongo)


def new_invite(mongo, uses=1, days=14, note="David, C.V. Prueba"):
    invite, code = asyncio.run(club_signup.create_invite(central(mongo), note, uses=uses, days=days))
    return invite, code


def body(code, **changes):
    data = {
        "code": code,
        "club_name": NAME,
        "name": "David Pérez",
        "username": "david",
        "password": "Una-clave-larga-2026",
        "email": "david@gmail.com",
        "accepts_terms": True,
    }
    data.update(changes)
    return data


def post(data, raise_exceptions=True):
    client = TestClient(app, base_url="http://testserver", raise_server_exceptions=raise_exceptions)
    return client, client.post("/api/clubs/register", json=data)


def invite_doc(mongo, invite_id):
    return asyncio.run(central(mongo).club_invites.find_one({"id": invite_id}))


def club_list(mongo):
    return [club["slug"] for club in asyncio.run(central(mongo).clubs.find({}).to_list(100))]


# ---------- El alta ----------


def test_con_un_codigo_valido_se_crea_el_club_y_se_entra_como_administrador(mongo):
    invite, code = new_invite(mongo)
    client, response = post(body(code))
    assert response.status_code == 201, response.text
    data = response.json()
    slug = data["club"]["slug"]
    assert data["club"]["name"] == NAME
    assert data["user"]["role"] == "admin" and data["user"]["status"] == "approved"
    assert f"rotta_session_{slug}" in client.cookies
    # La sesión vale en su club.
    me = client.get("/api/auth/me", headers={"X-Club": slug})
    assert me.status_code == 200 and me.json()["role"] == "admin"
    # Y el club tiene su propia base, con el nombre puesto.
    identity = client.get("/api/club/identity", headers={"X-Club": slug}).json()
    assert identity["name"] == NAME


def test_la_direccion_no_se_deduce_del_nombre(mongo):
    _, code = new_invite(mongo)
    _, response = post(body(code, club_name="Voleibol Almería"))
    slug = response.json()["club"]["slug"]
    assert slug.startswith("club-") and "almeria" not in slug and "voleibol" not in slug


def test_con_direccion_propia_opcional(mongo):
    _, code = new_invite(mongo)
    _, response = post(body(code, slug="  Mi-Club  "))
    assert response.status_code == 201
    assert response.json()["club"]["slug"] == "mi-club"


@pytest.mark.parametrize("slug", ["ab", "tnt", "www", "Con Espacios", "-guion", "guion-", "a" * 31, "ñandú", "api"])
def test_direcciones_no_validas_o_reservadas(mongo, slug):
    invite, code = new_invite(mongo)
    _, response = post(body(code, slug=slug))
    assert response.status_code == 422
    assert invite_doc(mongo, invite["id"])["uses_left"] == 1  # no se gasta el código


def test_direccion_ocupada_no_gasta_el_codigo(mongo):
    invite, code = new_invite(mongo)
    _, response = post(body(code, slug="mi-club"))
    assert response.status_code == 201
    other, other_code = new_invite(mongo)
    _, taken = post(body(other_code, slug="mi-club", username="otra"))
    assert taken.status_code == 409
    assert invite_doc(mongo, other["id"])["uses_left"] == 1
    assert club_list(mongo).count("mi-club") == 1


def test_el_correo_se_guarda_aparte_y_sin_verificar(mongo):
    _, code = new_invite(mongo)
    _, response = post(body(code, email="David@Gmail.com"))
    slug = response.json()["club"]["slug"]
    user = asyncio.run(mongo[f"club_{slug.replace('-', '_')}"].users.find_one({"username": "david"}))
    assert user["contact_email"] == "david@gmail.com"
    assert user["contact_email_verified"] is False
    assert user["email"] is None


def test_un_correo_de_administrador_principal_no_da_ese_rol(mongo):
    # ADMIN_EMAILS (admin@club.es) da el rol de administrador principal; un correo sin verificar no puede abrir esa puerta.
    _, code = new_invite(mongo)
    _, response = post(body(code, email="admin@club.es"))
    slug = response.json()["club"]["slug"]
    user = asyncio.run(mongo[f"club_{slug.replace('-', '_')}"].users.find_one({"username": "david"}))
    assert auth.is_main_admin_account(user) is False


def test_datos_no_validos(mongo):
    invite, code = new_invite(mongo)
    for changes in (
        {"email": "esto-no-es-un-correo"},
        {"accepts_terms": False},
        {"club_name": "x"},
        {"username": "soporte"},
        {"password": "corta"},
        {"password": "xx-david-xx-2026"},  # contiene el usuario
        {"role": "admin"},  # campos que no existen: no se admiten
    ):
        _, response = post(body(code, **changes))
        assert response.status_code == 422, changes
    assert invite_doc(mongo, invite["id"])["uses_left"] == 1
    assert club_list(mongo) == ["tnt"]


# ---------- Códigos ----------


def test_el_codigo_no_se_guarda_en_claro_y_se_acepta_de_cualquier_forma(mongo):
    invite, code = new_invite(mongo)
    stored = asyncio.run(central(mongo).club_invites.find_one({"id": invite["id"]}))
    assert code not in str(stored) and code.replace("-", "") not in str(stored)
    assert len(stored["code_hash"]) == 64
    _, response = post(body(code.lower().replace("-", " ")))
    assert response.status_code == 201


def test_un_codigo_de_un_solo_uso_no_crea_dos_clubs(mongo):
    _, code = new_invite(mongo, uses=1)
    assert post(body(code))[1].status_code == 201
    _, second = post(body(code, username="otro"))
    assert second.status_code == 403
    assert len(club_list(mongo)) == 2  # tnt y el nuevo


def test_un_codigo_con_varios_usos(mongo):
    invite, code = new_invite(mongo, uses=2)
    assert post(body(code, username="uno"))[1].status_code == 201
    assert post(body(code, username="dos"))[1].status_code == 201
    assert post(body(code, username="tres"))[1].status_code == 403
    stored = invite_doc(mongo, invite["id"])
    assert stored["uses_left"] == 0 and len(stored["uses"]) == 2


def test_codigo_malo_caducado_gastado_o_revocado_dan_la_misma_respuesta(mongo):
    expired, expired_code = new_invite(mongo)
    asyncio.run(
        central(mongo).club_invites.update_one(
            {"id": expired["id"]}, {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(minutes=1)}}
        )
    )
    revoked, revoked_code = new_invite(mongo)
    assert asyncio.run(club_signup.revoke_invite(central(mongo), revoked["id"])) is True
    _, used_code = new_invite(mongo)
    assert post(body(used_code, username="uno"))[1].status_code == 201
    answers = {
        post(body(code, username="otro"))[1].text
        for code in (expired_code, revoked_code, used_code, "ZZZZ-ZZZZ-ZZZZ-ZZZZ")
    }
    assert len(answers) == 1 and "no es válido" in answers.pop()
    # El motivo queda apuntado (sin guardar lo que se escribió).
    reasons = sorted(
        event["reason"] for event in asyncio.run(central(mongo).club_audit.find({"kind": "code_rejected"}).to_list(50))
    )
    assert reasons == ["caducado", "desconocido", "gastado", "revocado"]
    assert "ZZZZ" not in str(asyncio.run(central(mongo).club_audit.find({}).to_list(50)))


def test_cada_uso_queda_apuntado(mongo):
    invite, code = new_invite(mongo, note="David, C.V. Prueba")
    _, response = post(body(code))
    slug = response.json()["club"]["slug"]
    stored = invite_doc(mongo, invite["id"])
    assert stored["uses"][0]["club_slug"] == slug
    club = asyncio.run(central(mongo).clubs.find_one({"slug": slug}))
    assert club["invite_id"] == invite["id"] and club["owner_username"] == "david"
    assert club["terms_version"] == club_signup.TERMS_VERSION
    created = asyncio.run(central(mongo).club_audit.find_one({"kind": "club_created"}))
    assert created["club_slug"] == slug and created["invite_id"] == invite["id"]


def test_crear_codigos_tiene_limites_y_se_puede_listar_sin_la_huella(mongo):
    for kwargs in ({"uses": 0}, {"uses": 11}, {"days": 0}, {"days": 91}, {"note": " "}):
        args = {"note": "David", "uses": 1, "days": 14, **kwargs}
        with pytest.raises(ValueError):
            asyncio.run(club_signup.create_invite(central(mongo), args["note"], uses=args["uses"], days=args["days"]))
    new_invite(mongo)
    listed = asyncio.run(club_signup.list_invites(central(mongo)))
    assert len(listed) == 1 and "code_hash" not in listed[0] and listed[0]["uses_left"] == 1


# ---------- Seguridad ----------


def test_limite_de_intentos_por_direccion(mongo):
    statuses = [post(body("AAAA-BBBB-CCCC-DDDD"))[1].status_code for _ in range(club_signup.ATTEMPTS_PER_IP + 2)]
    assert statuses[: club_signup.ATTEMPTS_PER_IP] == [403] * club_signup.ATTEMPTS_PER_IP
    assert statuses[-1] == 429
    # Pasado el límite, ni un código bueno entra desde esa dirección.
    _, code = new_invite(mongo)
    assert post(body(code))[1].status_code == 429


def test_tope_de_clubs_no_gasta_el_codigo(mongo, monkeypatch):
    monkeypatch.setenv("MAX_CLUBS", "1")  # ya existe tnt
    invite, code = new_invite(mongo)
    _, response = post(body(code))
    assert response.status_code == 503
    assert invite_doc(mongo, invite["id"])["uses_left"] == 1
    monkeypatch.setenv("MAX_CLUBS", "2")
    assert post(body(code))[1].status_code == 201


def test_si_algo_falla_a_medias_se_devuelve_el_codigo_y_no_queda_club(mongo, monkeypatch):
    async def broken(*args, **kwargs):
        raise RuntimeError("fallo simulado")

    monkeypatch.setattr(club_signup, "start_session", broken)
    invite, code = new_invite(mongo)
    _, response = post(body(code), raise_exceptions=False)
    assert response.status_code == 500
    assert invite_doc(mongo, invite["id"])["uses_left"] == 1
    assert club_list(mongo) == ["tnt"]
    assert invite_doc(mongo, invite["id"])["uses"] == []


def test_el_club_nuevo_no_ve_ni_comparte_nada_con_otro(mongo):
    # Un jugador de tnt con datos.
    tnt = TestClient(app, base_url="http://testserver", headers={"X-Club": "tnt"})
    assert tnt.post("/api/auth/register", json={"name": "Lucía Gil", "username": "lucia", "password": "Clave-segura-9-x"}).status_code == 201
    _, code = new_invite(mongo)
    new, response = post(body(code))
    slug = response.json()["club"]["slug"]
    # La sesión del club nuevo no vale en tnt, y su base no tiene a la gente de tnt.
    stolen = TestClient(app, base_url="http://testserver", headers={"X-Club": "tnt"}, cookies=new.cookies)
    assert stolen.get("/api/auth/me").status_code == 401
    users = asyncio.run(mongo[f"club_{slug.replace('-', '_')}"].users.find({}).to_list(10))
    assert [user["username"] for user in users] == ["david"]


def test_el_club_nuevo_tiene_sus_indices_y_no_admite_usuarios_repetidos(mongo):
    _, code = new_invite(mongo)
    new, response = post(body(code))
    slug = response.json()["club"]["slug"]
    other = TestClient(app, base_url="http://testserver", headers={"X-Club": slug})
    repeated = other.post("/api/auth/register", json={"name": "Otro David", "username": "david", "password": "Otra-clave-larga-1"})
    assert repeated.status_code == 409
    indexes = asyncio.run(mongo[f"club_{slug.replace('-', '_')}"].sessions.index_information())
    assert any("expires_at" in key for key in indexes)  # las sesiones caducan solas
