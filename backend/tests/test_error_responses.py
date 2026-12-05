"""Las respuestas de error 422 no devuelven lo que envió la persona (contraseñas, códigos, correos...)."""
import json

import pytest
from fastapi.testclient import TestClient

from server import app
from test_club_signup import body, mongo, new_invite  # noqa: F401

SECRET = "Secreto-No-Debe-Volver-77"


def assert_clean(response):
    assert response.status_code == 422, response.text
    text = response.text
    assert SECRET not in text
    data = response.json()
    assert isinstance(data["detail"], list) and data["detail"]
    for error in data["detail"]:
        assert "input" not in error and "ctx" not in error and "url" not in error
        assert {"type", "loc", "msg"} <= set(error)


CASES = [
    # Contraseña demasiado corta, usuario no válido y campos de más.
    ("/api/auth/register", {"name": "Ana", "username": "a b", "password": SECRET[:5], "extra": SECRET}),
    ("/api/auth/login", {"username": 123, "password": SECRET}),
    ("/api/auth/login", {"username": "ana", "password": [SECRET]}),
    ("/api/auth/google", {"credential": [SECRET]}),
    ("/api/clubs/register", {"code": SECRET, "club_name": "x", "name": "Ana", "username": "ana", "password": SECRET, "email": SECRET, "accepts_terms": SECRET}),
]


@pytest.mark.parametrize("path,payload", CASES)
def test_ningun_422_devuelve_lo_enviado(mongo, path, payload):  # noqa: F811
    client = TestClient(app, base_url="http://testserver")
    assert_clean(client.post(path, json=payload, headers={"X-Club": "tnt"}))


def test_json_roto_tampoco_devuelve_el_cuerpo(mongo):  # noqa: F811
    client = TestClient(app, base_url="http://testserver")
    response = client.post(
        "/api/auth/login", content=f'{{"username": "ana", "password": "{SECRET}"'.encode(),
        headers={"X-Club": "tnt", "Content-Type": "application/json"},
    )
    assert_clean(response)


def test_el_alta_con_contrasena_que_contiene_el_usuario_no_la_devuelve(mongo):  # noqa: F811
    _, code = new_invite(mongo)
    client = TestClient(app, base_url="http://testserver")
    data = body(code, username="lucia", password=f"lucia-{SECRET}")
    response = client.post("/api/clubs/register", json=data)
    assert response.status_code == 422
    assert SECRET not in response.text and "lucia-" not in response.text


def test_los_mensajes_utiles_siguen_ahi(mongo):  # noqa: F811
    client = TestClient(app, base_url="http://testserver")
    response = client.post("/api/auth/register", json={"name": "Ana", "username": "ana", "password": "corta"}, headers={"X-Club": "tnt"})
    assert response.status_code == 422
    assert any("password" in error["loc"] for error in response.json()["detail"])
    json.dumps(response.json())
