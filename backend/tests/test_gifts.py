import pytest

from test_auth import client_for, db  # noqa: F401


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


def gift(client, user_id, pack="estrellas"):
    return client.post("/api/shop/gifts", json={"user_id": user_id, "pack": pack})


def shop_items(client):
    return {item["id"]: item for item in client.get("/api/shop").json()["items"]}


def test_el_administrador_principal_regala_y_la_persona_lo_reclama_gratis(main_admin):
    ana, ana_id = approve(main_admin, "token-ana")
    # Antes del regalo no hay nada que reclamar.
    assert not any(item["gift"] for item in shop_items(ana).values())
    response = gift(main_admin, ana_id)
    assert response.status_code == 200, response.text
    assert response.json()["gifted"] == 6 and response.json()["already_owned"] == 0

    items = shop_items(ana)
    stars = [item for item in items.values() if item["gift"]]
    assert {item["id"] for item in stars} == {
        "colocacion:estrellas", "shirt:estrellas", "head:diadema-estrellas", "back:mochila-estrella", "face:pegatina-estrella", "neck:collar-estrella",
    }
    # No se le da directamente: aún no es suyo.
    assert not any(item["owned"] for item in stars)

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


def test_por_ahora_todos_los_administradores_pueden_regalar_y_cambiar_nombres(main_admin):
    # Modo temporal (sin GIFTS_ONLY_MAIN_ADMIN): cualquier administrador, sea o no el principal.
    dreah, dreah_id = approve(main_admin, "token-ana", role="admin")
    luis, luis_id = approve(main_admin, "token-luis")
    assert dreah.get("/api/auth/me").json()["can_manage"] is True
    assert dreah.get("/api/auth/me").json()["main_admin"] is False
    assert gift(dreah, luis_id).status_code == 200
    assert dreah.patch(f"/api/users/{luis_id}", json={"name": "Luis Nuevo"}).status_code == 200
    # Un jugador sigue sin poder.
    assert gift(luis, luis_id).status_code == 403
    assert luis.get("/api/auth/me").json()["can_manage"] is False


def test_solo_el_administrador_principal_puede_regalar(main_admin, monkeypatch):
    monkeypatch.setenv("GIFTS_ONLY_MAIN_ADMIN", "1")
    # Una administradora hecha desde la app (no está en ADMIN_EMAILS) no puede regalar, ni a sí misma ni a otros.
    dreah, dreah_id = approve(main_admin, "token-ana", role="admin")
    luis, luis_id = approve(main_admin, "token-luis")
    assert gift(dreah, dreah_id).status_code == 403
    assert gift(dreah, luis_id).status_code == 403
    assert gift(luis, luis_id).status_code == 403
    assert not any(item["gift"] for item in shop_items(dreah).values())
    # Y no hay regalo si no ha iniciado sesión.
    assert gift(client_for(), luis_id).status_code == 401


def test_el_regalo_no_repite_lo_que_ya_tiene_y_valida_el_paquete(main_admin):
    ana, ana_id = approve(main_admin, "token-ana")
    gift(main_admin, ana_id)
    ana.post("/api/shop/claim", json={"item_id": "head:diadema-estrellas"})
    again = gift(main_admin, ana_id).json()
    assert again["gifted"] == 5 and again["already_owned"] == 1
    assert gift(main_admin, ana_id, pack="inventado").status_code == 422
    assert gift(main_admin, "no-existe").status_code == 404


def test_solo_el_principal_cambia_nombres_y_se_actualiza_la_ficha(main_admin, monkeypatch):
    monkeypatch.setenv("GIFTS_ONLY_MAIN_ADMIN", "1")
    dreah, dreah_id = approve(main_admin, "token-ana", role="admin")
    luis, luis_id = approve(main_admin, "token-luis")
    # El principal renombra: cambia en la cuenta y en la ficha de la plantilla.
    renamed = main_admin.patch(f"/api/users/{luis_id}", json={"name": "  Luis Renombrado "})
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Luis Renombrado"
    players = main_admin.get("/api/players?team_id=femenino").json()
    assert "Luis Renombrado" in [player["name"] for player in players]
    # Otra administradora no puede (ni cambiarse el suyo por esta vía), y el nombre vacío no vale.
    assert dreah.patch(f"/api/users/{luis_id}", json={"name": "Otro"}).status_code == 403
    assert dreah.patch(f"/api/users/{dreah_id}", json={"name": "Dreah"}).status_code == 403
    assert main_admin.patch(f"/api/users/{luis_id}", json={"name": " "}).status_code == 422
    # Quien es el principal lo sabe la app: solo él lo ve como tal.
    assert main_admin.get("/api/auth/me").json()["main_admin"] is True
    assert main_admin.get("/api/auth/me").json()["can_manage"] is True
    assert dreah.get("/api/auth/me").json()["main_admin"] is False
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
