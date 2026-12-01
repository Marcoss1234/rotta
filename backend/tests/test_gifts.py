import asyncio

import pytest

from test_auth import client_for, db  # noqa: F401

STARS = ["colocacion:estrellas", "shirt:estrellas", "head:diadema-estrellas", "back:mochila-estrella", "face:pegatina-estrella", "neck:collar-estrella"]


@pytest.fixture
def main_admin(db):  # noqa: F811
    # token-admin es el administrador principal: su correo está en ADMIN_EMAILS.
    return client_for("token-admin")


def approve(main_admin, token, role="jugador", team="femenino"):
    client = client_for(token)
    me = client.get("/api/auth/me").json()["id"]
    response = main_admin.patch(f"/api/users/{me}", json={"status": "approved", "role": role, "team_id": team})
    assert response.status_code == 200, response.text
    return client, me


def leave_gifts(db, user_id, items=STARS):  # noqa: F811
    # Los regalos ya concedidos quedan guardados en la cuenta (ya no hay forma de regalar desde la app).
    asyncio.run(db.users.update_one({"id": user_id}, {"$set": {"gift_items": list(items)}}))


def shop_items(client):
    return {item["id"]: item for item in client.get("/api/shop").json()["items"]}


def test_ya_no_se_puede_regalar_desde_la_app(main_admin):
    ana, ana_id = approve(main_admin, "token-ana")
    assert main_admin.post("/api/shop/gifts", json={"user_id": ana_id, "pack": "estrellas"}).status_code in (404, 405)
    assert not any(item["gift"] for item in shop_items(ana).values())


def test_lo_ya_regalado_se_reclama_gratis_en_la_tienda(main_admin, db):  # noqa: F811
    ana, ana_id = approve(main_admin, "token-ana")
    leave_gifts(db, ana_id)
    items = shop_items(ana)
    assert {item["id"] for item in items.values() if item["gift"]} == set(STARS)
    # No se le ha dado directamente: aún no es suyo.
    assert not any(items[item_id]["owned"] for item_id in STARS)

    balance = ana.get("/api/shop").json()["balance"]
    claimed = ana.post("/api/shop/claim", json={"item_id": "shirt:estrellas"})
    assert claimed.status_code == 200, claimed.text
    assert claimed.json()["item"]["owned"] is True
    # Gratis: el saldo no cambia, y ya es suyo y deja de ser regalo.
    assert claimed.json()["balance"] == balance == ana.get("/api/shop").json()["balance"]
    after = shop_items(ana)["shirt:estrellas"]
    assert after["owned"] is True and after["gift"] is False
    # Reclamar dos veces no se puede.
    assert ana.post("/api/shop/claim", json={"item_id": "shirt:estrellas"}).status_code == 409


def test_no_se_puede_reclamar_lo_que_no_es_un_regalo(main_admin):
    ana, _ = approve(main_admin, "token-ana")
    assert ana.post("/api/shop/claim", json={"item_id": "shirt:oro"}).status_code == 404
    assert ana.post("/api/shop/claim", json={"item_id": "no-existe"}).status_code == 404
    # Tampoco se puede comprar saltándose el precio: sin regalo y sin coins, no hay camiseta.
    assert ana.post("/api/shop/buy", json={"item_id": "shirt:estrellas"}).status_code == 422


def test_el_regalo_es_de_cada_persona(main_admin, db):  # noqa: F811
    ana, ana_id = approve(main_admin, "token-ana")
    luis, _ = approve(main_admin, "token-luis")
    leave_gifts(db, ana_id)
    assert luis.post("/api/shop/claim", json={"item_id": "shirt:estrellas"}).status_code == 404
    assert not any(item["gift"] for item in shop_items(luis).values())


def test_por_ahora_todos_los_administradores_cambian_nombres(main_admin):
    # Modo temporal (sin GIFTS_ONLY_MAIN_ADMIN): cualquier administrador, sea o no el principal.
    dreah, _ = approve(main_admin, "token-ana", role="admin")
    luis, luis_id = approve(main_admin, "token-luis")
    assert dreah.get("/api/auth/me").json()["can_manage"] is True
    assert dreah.get("/api/auth/me").json()["main_admin"] is False
    assert dreah.patch(f"/api/users/{luis_id}", json={"name": "Luis Nuevo"}).status_code == 200
    # Un jugador sigue sin poder, ni siquiera cambiando el suyo por esta vía.
    assert luis.patch(f"/api/users/{luis_id}", json={"name": "Otro"}).status_code == 403
    assert luis.get("/api/auth/me").json()["can_manage"] is False


def test_solo_el_principal_cambia_nombres_si_se_cierra(main_admin, monkeypatch):
    monkeypatch.setenv("GIFTS_ONLY_MAIN_ADMIN", "1")
    dreah, dreah_id = approve(main_admin, "token-ana", role="admin")
    luis, luis_id = approve(main_admin, "token-luis")
    # El principal renombra: cambia en la cuenta y en la ficha de la plantilla.
    renamed = main_admin.patch(f"/api/users/{luis_id}", json={"name": "  Luis Renombrado "})
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Luis Renombrado"
    players = main_admin.get("/api/players?team_id=femenino").json()
    assert "Luis Renombrado" in [player["name"] for player in players]
    # Otra administradora no puede, y el nombre vacío no vale.
    assert dreah.patch(f"/api/users/{luis_id}", json={"name": "Otro"}).status_code == 403
    assert dreah.patch(f"/api/users/{dreah_id}", json={"name": "Dreah"}).status_code == 403
    assert main_admin.patch(f"/api/users/{luis_id}", json={"name": " "}).status_code == 422
    assert main_admin.get("/api/auth/me").json()["can_manage"] is True
    assert dreah.get("/api/auth/me").json()["can_manage"] is False


def test_el_principal_tambien_puede_serlo_por_usuario(monkeypatch):
    import auth

    # Quien entra con usuario y contraseña (sin correo) es principal si su usuario está en MAIN_ADMIN_USERNAMES.
    monkeypatch.setenv("ADMIN_EMAILS", "otro@club.es")
    monkeypatch.setenv("MAIN_ADMIN_USERNAMES", "Marcos, jefe")
    assert auth.is_main_admin({"role": "admin", "username": "marcos"})
    assert auth.is_main_admin({"role": "admin", "username": "JEFE"})
    assert not auth.is_main_admin({"role": "admin", "username": "dreah"})
    # Ser el usuario no basta: tiene que seguir siendo administrador.
    assert not auth.is_main_admin({"role": "jugador", "username": "marcos"})
    assert auth.is_main_admin({"role": "admin", "email": "OTRO@club.es"})


def test_otro_administrador_no_puede_quedarse_con_la_cuenta_del_principal(main_admin, monkeypatch):
    import asyncio

    dreah, _ = approve(main_admin, "token-ana", role="admin")
    boss_id = main_admin.get("/api/auth/me").json()["id"]
    # Aunque el principal entre con usuario y contraseña, otro administrador no puede crearle una contraseña temporal.
    asyncio.run(_set_password(boss_id, "marcos"))
    monkeypatch.setenv("MAIN_ADMIN_USERNAMES", "marcos")
    assert dreah.post(f"/api/users/{boss_id}/temporary-password").status_code == 403
    # Ni quitarle el acceso, ni cambiarle el nombre.
    assert dreah.patch(f"/api/users/{boss_id}", json={"status": "rejected"}).status_code == 409
    assert dreah.patch(f"/api/users/{boss_id}", json={"name": "Otro"}).status_code == 403


def test_un_administrador_normal_no_restablece_la_contrasena_de_otro_administrador(main_admin, db):  # noqa: F811
    import asyncio

    dreah, _ = approve(main_admin, "token-ana", role="admin")
    _, other_id = approve(main_admin, "token-luis", role="admin")
    asyncio.run(_set_password_by_id(db, other_id, "otra"))
    # Entre dos administradores normales, no.
    assert dreah.post(f"/api/users/{other_id}/temporary-password").status_code == 403
    # El principal sí puede.
    assert main_admin.post(f"/api/users/{other_id}/temporary-password").status_code == 200


async def _set_password(user_id, username):  # pragma: no cover - ayuda de prueba
    from database import get_db
    from password_auth import _hash_password
    from server import app

    database = app.dependency_overrides[get_db]()
    await database.users.update_one({"id": user_id}, {"$set": {"username": username, "password_hash": _hash_password("una-clave-larga-1")}})


async def _set_password_by_id(db, user_id, username):  # pragma: no cover - ayuda de prueba
    from password_auth import _hash_password

    await db.users.update_one({"id": user_id}, {"$set": {"username": username, "password_hash": _hash_password("una-clave-larga-1")}})
