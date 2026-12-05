"""Por dónde va el asistente de alta: se guarda para seguir si se interrumpe, solo para administradores."""
import asyncio

from fastapi.testclient import TestClient

from server import app
from test_club_signup import body, mongo, new_invite, post  # noqa: F401


def created(mongo):  # noqa: F811
    _, code = new_invite(mongo)
    client, response = post(body(code))
    assert response.status_code == 201
    slug = response.json()["club"]["slug"]
    return client, {"X-Club": slug}, slug


def test_el_club_nuevo_empieza_en_el_paso_3(mongo):  # noqa: F811
    client, headers, _ = created(mongo)
    assert client.get("/api/club/onboarding", headers=headers).json() == {"step": 3, "done": False, "invite_shared": False, "checklist_closed": False}


def test_se_guarda_el_avance_y_no_se_retrocede(mongo):  # noqa: F811
    client, headers, _ = created(mongo)
    assert client.put("/api/club/onboarding", json={"step": 4}, headers=headers).json() == {"step": 4, "done": False, "invite_shared": False, "checklist_closed": False}
    assert client.put("/api/club/onboarding", json={"step": 3}, headers=headers).json() == {"step": 4, "done": False, "invite_shared": False, "checklist_closed": False}
    assert client.put("/api/club/onboarding", json={"step": 4, "done": True}, headers=headers).json() == {"step": 4, "done": True, "invite_shared": False, "checklist_closed": False}
    # Terminado no se reabre.
    assert client.put("/api/club/onboarding", json={"step": 3, "done": False, "invite_shared": False, "checklist_closed": False}, headers=headers).json()["done"] is True
    assert client.get("/api/club/onboarding", headers=headers).json()["done"] is True


def test_datos_no_validos(mongo):  # noqa: F811
    client, headers, _ = created(mongo)
    for data in ({"step": 2}, {"step": 5}, {"step": 3, "extra": 1}):
        assert client.put("/api/club/onboarding", json=data, headers=headers).status_code == 422


def test_la_lista_de_inicio_guarda_enlaces_compartidos_y_cierre_sin_tocar_el_asistente(mongo):  # noqa: F811
    client, headers, _ = created(mongo)
    # Se puede mandar solo lo de la lista (sin paso).
    state = client.put("/api/club/onboarding", json={"invite_shared": True}, headers=headers).json()
    assert state == {"step": 3, "done": False, "invite_shared": True, "checklist_closed": False}
    state = client.put("/api/club/onboarding", json={"step": 4, "done": True}, headers=headers).json()
    assert state["done"] and state["invite_shared"] and not state["checklist_closed"]
    state = client.put("/api/club/onboarding", json={"checklist_closed": True}, headers=headers).json()
    assert state == {"step": 4, "done": True, "invite_shared": True, "checklist_closed": True}
    # Nada se deshace.
    state = client.put("/api/club/onboarding", json={"step": 3}, headers=headers).json()
    assert state["invite_shared"] and state["checklist_closed"] and state["done"]


def test_un_club_que_ya_existia_no_tiene_asistente(mongo):  # noqa: F811
    # El club «tnt» del fixture se creó sin pasar por el alta: se trata como terminado y no se le puede activar.
    from password_auth import _hash_password

    asyncio.run(
        mongo["club_tnt"].users.insert_one(
            {"id": "a1", "google_sub": "local:a1", "username": "marcos", "password_hash": _hash_password("Clave-segura-9-x"),
             "name": "Marcos", "role": "admin", "status": "approved", "email": None}
        )
    )
    temporary = "Clave-segura-9-x"
    client = TestClient(app, base_url="http://testserver")
    headers = {"X-Club": "tnt"}
    assert client.post("/api/auth/login", json={"username": "marcos", "password": temporary}, headers=headers).status_code == 200
    assert client.get("/api/club/onboarding", headers=headers).json()["done"] is True
    assert client.put("/api/club/onboarding", json={"step": 3}, headers=headers).json()["done"] is True
    settings = asyncio.run(mongo["club_tnt"].club_settings.find_one({"id": "club"}))
    assert "onboarding" not in settings


def test_solo_administradores_y_con_sesion(mongo):  # noqa: F811
    _, headers, slug = created(mongo)
    anonymous = TestClient(app, base_url="http://testserver")
    assert anonymous.get("/api/club/onboarding", headers=headers).status_code == 401
    assert anonymous.put("/api/club/onboarding", json={"step": 4}, headers=headers).status_code == 401
    # Un jugador del club tampoco.
    async def add_player():
        from password_auth import _hash_password

        await mongo[f"club_{slug.replace('-', '_')}"].users.insert_one(
            {"id": "p1", "google_sub": "local:p1", "username": "jugador1", "password_hash": _hash_password("Clave-segura-9-x"),
             "name": "Jugador", "role": "player", "status": "approved", "email": None}
        )

    asyncio.run(add_player())
    player = TestClient(app, base_url="http://testserver")
    assert player.post("/api/auth/login", json={"username": "jugador1", "password": "Clave-segura-9-x"}, headers=headers).status_code == 200
    assert player.get("/api/club/onboarding", headers=headers).status_code == 403
    assert player.put("/api/club/onboarding", json={"step": 4}, headers=headers).status_code == 403
