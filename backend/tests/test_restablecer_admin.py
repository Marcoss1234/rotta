import asyncio
import importlib.util
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient

from server import app
from test_auth import db  # noqa: F401

_spec = importlib.util.spec_from_file_location("restablecer_admin", Path(__file__).resolve().parents[2] / "tools" / "restablecer-admin.py")
restablecer = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(restablecer)
_spec2 = importlib.util.spec_from_file_location("crear_admin2", Path(__file__).resolve().parents[2] / "tools" / "crear-admin.py")
crear_admin = importlib.util.module_from_spec(_spec2)
_spec2.loader.exec_module(crear_admin)


def _login(username, password):
    client = TestClient(app, base_url="http://testserver")
    return client, client.post("/api/auth/login", json={"username": username, "password": password})


def test_restablece_a_un_admin_cierra_sesiones_y_exige_cambiar(db):  # noqa: F811
    _, temporary = asyncio.run(crear_admin.create_admin(db, "lucia", "Lucía"))
    session_client, ok = _login("lucia", temporary)
    assert ok.status_code == 200
    assert session_client.get("/api/auth/me").status_code == 200
    central = AsyncMongoMockClient()["central"]
    user, new = asyncio.run(restablecer.reset_admin_password(db, "Lucia", central=central, club_slug="demo"))
    assert new != temporary and new not in str(asyncio.run(db.users.find_one({"username": "lucia"})))
    # La sesión anterior ya no vale; la contraseña vieja tampoco; la nueva sí y pide cambiarla.
    assert session_client.get("/api/auth/me").status_code == 401
    assert _login("lucia", temporary)[1].status_code == 401
    client, response = _login("lucia", new)
    assert response.status_code == 200
    assert client.get("/api/auth/me").json()["must_change_password"] is True
    audit = asyncio.run(central.club_audit.find_one({"kind": "admin_password_reset"}))
    assert audit["username"] == "lucia" and audit["club_slug"] == "demo" and new not in str(audit)


def test_rechaza_cuentas_que_no_son_admin_sin_tocarlas(db):  # noqa: F811
    asyncio.run(
        db.users.insert_one(
            {"id": "u1", "username": "pepe", "name": "Pepe", "role": "player", "status": "approved", "password_hash": "x"}
        )
    )
    before = asyncio.run(db.users.find_one({"username": "pepe"}))
    with pytest.raises(restablecer.AccountError, match="no es de administrador"):
        asyncio.run(restablecer.reset_admin_password(db, "pepe"))
    assert asyncio.run(db.users.find_one({"username": "pepe"})) == before


def test_rechaza_inexistente_pendiente_y_cuentas_de_google(db):  # noqa: F811
    with pytest.raises(restablecer.AccountError, match="No hay ninguna cuenta"):
        asyncio.run(restablecer.reset_admin_password(db, "nadie"))
    asyncio.run(db.users.insert_one({"id": "a", "username": "pend", "role": "admin", "status": "pending", "password_hash": "x"}))
    asyncio.run(db.users.insert_one({"id": "b", "username": "goog", "role": "admin", "status": "approved"}))
    with pytest.raises(restablecer.AccountError, match="no está aprobada"):
        asyncio.run(restablecer.reset_admin_password(db, "pend"))
    with pytest.raises(restablecer.AccountError, match="Google"):
        asyncio.run(restablecer.reset_admin_password(db, "goog"))


def test_solo_cambia_los_campos_de_la_contrasena(db):  # noqa: F811
    asyncio.run(crear_admin.create_admin(db, "lucia", "Lucía"))
    asyncio.run(db.users.update_one({"username": "lucia"}, {"$set": {"contact_email": "l@club.es"}}))
    before = asyncio.run(db.users.find_one({"username": "lucia"}))
    asyncio.run(restablecer.reset_admin_password(db, "lucia"))
    after = asyncio.run(db.users.find_one({"username": "lucia"}))
    changed = {k for k in set(before) | set(after) if before.get(k) != after.get(k)}
    assert changed <= {"password_hash", "must_change_password", "temporary_password_expires_at", "password_reset_by"}
    assert after["role"] == "admin" and after["contact_email"] == "l@club.es"


def test_quita_el_bloqueo_por_intentos_fallidos(db):  # noqa: F811
    _, temporary = asyncio.run(crear_admin.create_admin(db, "lucia", "Lucía"))
    for _ in range(12):
        _login("lucia", "mala-contraseña-1")
    _, new = asyncio.run(restablecer.reset_admin_password(db, "lucia"))
    assert _login("lucia", new)[1].status_code == 200


def test_no_hay_ruta_web_que_la_exponga():
    paths = [getattr(route, "path", "") for route in app.routes]
    assert not [p for p in paths if "restablecer" in p or "reset-admin" in p]


def test_correo_parcial():
    assert restablecer.mask_email("juan.perez@gmail.com") == "j***@gmail.com"
    assert restablecer.mask_email(None) == "sin correo de contacto"
