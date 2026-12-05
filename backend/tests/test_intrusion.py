"""Prueba de intrusión automática: recorre TODAS las rutas de la API como distintos atacantes y exige que respondan lo que toca.

Si alguien añade una ruta nueva y se olvida de protegerla, esta prueba lo avisa (nada de rutas que se quedan abiertas por error).
"""
import re

import pytest
from api_routes import route_methods
from server import app
from test_auth import client_for, db  # noqa: F401

# Rutas públicas a propósito (entrar, crear cuenta, datos públicos del club, política de privacidad, la web).
PUBLIC = {
    ("GET", "/api/auth/config"), ("POST", "/api/auth/google"), ("POST", "/api/auth/logout"),
    ("POST", "/api/auth/register"), ("POST", "/api/auth/login"),
    ("GET", "/api/club/structure"), ("GET", "/api/club/identity"), ("GET", "/api/club/manifest.webmanifest"),
    ("GET", "/api/club/crest"), ("GET", "/api/club/theme"), ("GET", "/api/privacy"),
    # El alta de un club con código de invitación (lleva sus propios límites y no usa la base de ningún club).
    ("POST", "/api/clubs/register"),
    # La comprobación de salud de Render (no devuelve datos).
    ("GET", "/api/"),
}
# Rutas que una cuenta aún sin aprobar SÍ necesita (ver quién es, aceptar los permisos, cambiar la contraseña…).
FOR_PENDING = {
    ("GET", "/api/auth/me"), ("POST", "/api/auth/password/setup"), ("POST", "/api/auth/password"),
    ("PUT", "/api/profile/consent"), ("PUT", "/api/auth/requested-team"), ("DELETE", "/api/profile"),
}
STAFF_ONLY = {"require_admin", "require_staff", "require_access_reviewer", "require_match_manager", "require_people_manager", "require_main_admin"}


def routes():
    yield from route_methods(app)


def url_of(path):
    # Rellena los parámetros con un identificador cualquiera.
    return re.sub(r"\{[^}]+\}", "x", path)


def call(client, method, path):
    return client.request(method, url_of(path), json={})


def status_of(client, method, path):
    response = call(client, method, path)
    return response.status_code


def test_hay_rutas_y_las_publicas_son_las_esperadas(db):  # noqa: F811
    found = {(method, path) for method, path, _ in routes()}
    assert len(found) > 90
    # Las rutas públicas listadas existen de verdad (si se renombra una, esta lista se actualiza a propósito).
    assert PUBLIC <= found, PUBLIC - found


def test_sin_sesion_ninguna_ruta_privada_responde(db):  # noqa: F811
    client = client_for()
    open_routes = []
    for method, path, _ in routes():
        if (method, path) in PUBLIC:
            continue
        if status_of(client, method, path) != 401:
            open_routes.append((method, path))
    assert open_routes == [], f"Rutas abiertas sin iniciar sesión: {open_routes}"


@pytest.mark.parametrize("status", ["pending", "rejected"])
def test_una_cuenta_sin_acceso_no_puede_nada(db, status):  # noqa: F811
    admin = client_for("token-admin")
    attacker = client_for("token-ana")
    me = attacker.get("/api/auth/me").json()["id"]
    if status == "rejected":
        assert admin.patch(f"/api/users/{me}", json={"status": "rejected"}).status_code == 200
    leaks = []
    for method, path, _ in routes():
        if (method, path) in PUBLIC or (method, path) in FOR_PENDING:
            continue
        code = status_of(attacker, method, path)
        if code not in (401, 403):
            leaks.append((method, path, code))
    assert leaks == [], f"Una cuenta {status} recibe respuesta en: {leaks}"


def test_un_jugador_no_puede_usar_las_funciones_de_staff_ni_de_administrador(db):  # noqa: F811
    admin = client_for("token-admin")
    player = client_for("token-ana")
    me = player.get("/api/auth/me").json()["id"]
    assert admin.patch(f"/api/users/{me}", json={"status": "approved", "role": "jugador", "team_id": "femenino"}).status_code == 200
    failures = []
    checked = 0
    for method, path, names in routes():
        if names & STAFF_ONLY:
            checked += 1
            code = status_of(player, method, path)
            if code != 403:
                failures.append((method, path, code))
    assert checked > 15
    assert failures == [], f"Un jugador normal puede usar funciones de staff en: {failures}"


def test_una_familia_no_puede_hacer_lo_de_un_jugador(db):  # noqa: F811
    admin = client_for("token-admin")
    family = client_for("token-ana")
    me = family.get("/api/auth/me").json()["id"]
    assert admin.patch(f"/api/users/{me}", json={"status": "approved", "role": "familia", "team_id": "femenino"}).status_code == 200
    # Una familia no responde a entrenos ni escribe en el equipo, ni toca la pizarra ni el directo.
    for method, path in [("PUT", "/api/attendance"), ("POST", "/api/boards"), ("POST", "/api/live/match/x"), ("PUT", "/api/schedules/femenino"),
                         ("POST", "/api/announcements"), ("POST", "/api/ranking/ratings")]:
        code = status_of(family, method, path)
        assert code in (403, 404, 405, 422), (method, path, code)
        assert code != 200
