from datetime import timedelta

import pytest

import limits
from test_announcements import EXTRA_ACCOUNTS  # noqa: F401  (cuentas extra de prueba)
from test_auth import client_for, db  # noqa: F401
from test_characters import LOOK


@pytest.fixture(autouse=True)
def fresh_limits(monkeypatch):
    monkeypatch.setattr(limits, "_indexed", set())


@pytest.fixture
def admin(db):  # noqa: F811
    return client_for("token-admin")


def approved(admin, token, team="femenino", role="jugador"):
    client = client_for(token)
    me = client.get("/api/auth/me").json()["id"]
    assert admin.patch(f"/api/users/{me}", json={"status": "approved", "role": role, "team_id": team}).status_code == 200
    return client


def test_limite_general_de_acciones_por_sesion(admin, monkeypatch):
    monkeypatch.setattr(limits, "WRITES_PER_MINUTE", 5)
    ana = approved(admin, "token-ana")
    luis = approved(admin, "token-luis", team="masculino")
    codes = [ana.put("/api/profile/character", json=LOOK).status_code for _ in range(8)]
    assert codes[:5] == [200] * 5 and set(codes[5:]) == {429}
    # Leer no cuenta, y otra persona no se ve afectada.
    assert ana.get("/api/auth/me").status_code == 200
    assert luis.put("/api/profile/character", json=LOOK).status_code == 200
    # El indicador de «está escribiendo» tampoco cuenta (se manda cada pocos segundos).
    assert ana.post("/api/chat/channels/general/typing").status_code != 429


def test_el_chat_no_se_puede_inundar(admin):
    ana = approved(admin, "token-ana")
    codes = [ana.post("/api/chat/channels/general/messages", json={"text": f"hola {i}"}).status_code for i in range(45)]
    assert codes[:40] == [201] * 40
    assert set(codes[40:]) == {429}


def test_las_fotos_pesan_y_hay_pocas_por_hora(admin):
    ana = approved(admin, "token-ana")
    jpeg = b"\xff\xd8\xff" + b"0" * 100
    codes = [ana.post("/api/chat/channels/general/images?width=10&height=10", content=jpeg).status_code for _ in range(22)]
    assert codes[:20] == [201] * 20
    assert set(codes[20:]) == {429}


def test_una_peticion_enorme_se_corta_antes_de_leerla(admin):
    ana = approved(admin, "token-ana")
    big = b"\xff\xd8\xff" + b"0" * (3 * 1024 * 1024)
    response = ana.post("/api/chat/channels/general/images?width=10&height=10", content=big)
    assert response.status_code == 413
    assert "demasiado grande" in response.json()["detail"]
    # Una petición normal, en cambio, pasa.
    assert ana.post("/api/chat/channels/general/messages", json={"text": "hola"}).status_code == 201


def test_las_subidas_de_escudo_y_foto_tienen_su_limite(admin):
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 50
    codes = [admin.put("/api/club/crest", content=png).status_code for _ in range(12)]
    assert 429 in codes[10:]


def test_el_limite_caduca(admin):
    import asyncio

    from database import get_db
    from server import app

    database = app.dependency_overrides[get_db]()

    async def scenario():
        window = timedelta(milliseconds=150)
        first = await limits.allow(database, "k", 1, window)
        second = await limits.allow(database, "k", 1, window)
        # Pasada la ventana, vuelve a empezar de cero.
        await asyncio.sleep(0.3)
        third = await limits.allow(database, "k", 1, window)
        return first, second, third

    assert asyncio.run(scenario()) == (True, False, True)
