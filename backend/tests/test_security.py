from starlette.requests import Request

import limits
from test_auth import client_for, db  # noqa: F401


def request_with(forwarded=None, host="10.0.0.9"):
    headers = [(b"x-forwarded-for", forwarded.encode())] if forwarded else []
    return Request({"type": "http", "headers": headers, "client": (host, 1234), "method": "GET", "path": "/", "query_string": b""})


def test_la_ip_es_la_que_anade_nuestro_proxy_y_no_la_que_inventa_el_cliente(monkeypatch):
    monkeypatch.delenv("TRUSTED_PROXIES", raising=False)
    # El cliente manda «1.1.1.1» por su cuenta; Render añade al final la suya real.
    assert limits.client_ip(request_with("1.1.1.1, 203.0.113.7")) == "203.0.113.7"
    # Cambiar la cabecera en cada intento no cambia la IP que cuenta.
    assert limits.client_ip(request_with("9.9.9.9, 8.8.8.8, 203.0.113.7")) == "203.0.113.7"
    # Sin proxy delante, la conexión directa.
    assert limits.client_ip(request_with(None, host="198.51.100.4")) == "198.51.100.4"
    # Con dos proxies delante, la penúltima.
    monkeypatch.setenv("TRUSTED_PROXIES", "2")
    assert limits.client_ip(request_with("1.1.1.1, 203.0.113.7, 10.1.1.1")) == "203.0.113.7"
    monkeypatch.setenv("TRUSTED_PROXIES", "mal")
    assert limits.client_ip(request_with("1.1.1.1, 203.0.113.7")) == "203.0.113.7"


def test_una_ipv6_se_agrupa_por_su_bloque_para_que_no_valga_cambiar_de_direccion(monkeypatch):
    monkeypatch.delenv("TRUSTED_PROXIES", raising=False)
    first = limits.client_ip(request_with("2001:db8:1:2:aaaa:bbbb:cccc:1"))
    second = limits.client_ip(request_with("2001:db8:1:2:1111:2222:3333:4444"))
    other = limits.client_ip(request_with("2001:db8:1:3::1"))
    assert first == second and first != other


def test_basura_en_la_cabecera_no_rompe_nada(monkeypatch):
    monkeypatch.delenv("TRUSTED_PROXIES", raising=False)
    assert limits.client_ip(request_with("<script>")) == "<script>"
    assert limits.client_ip(request_with("," * 5, host="198.51.100.4")) == "198.51.100.4"
    assert len(limits.client_ip(request_with("x" * 500))) <= 64


def test_cabeceras_de_seguridad_en_todas_las_respuestas(db):  # noqa: F811
    client = client_for()
    for path in ("/api/auth/config", "/api/club/structure", "/"):
        headers = client.get(path).headers
        assert headers["x-content-type-options"] == "nosniff", path
        assert headers["x-frame-options"] == "DENY", path
        assert "frame-ancestors 'none'" in headers["content-security-policy"], path
        assert headers["referrer-policy"], path
        assert "camera=()" in headers["permissions-policy"], path
    # Los datos de la API no se guardan en cachés compartidas.
    assert client.get("/api/auth/config").headers["cache-control"] == "no-store"


def test_hsts_solo_con_https(db, monkeypatch):  # noqa: F811
    monkeypatch.setenv("COOKIE_SECURE", "true")
    assert "strict-transport-security" in client_for().get("/api/auth/config").headers
    monkeypatch.setenv("COOKIE_SECURE", "false")
    assert "strict-transport-security" not in client_for().get("/api/auth/config").headers


def test_entrar_con_google_tiene_limite_por_ip(db):  # noqa: F811
    client = client_for()
    codes = [client.post("/api/auth/google", json={"credential": "token-falso"}).status_code for _ in range(62)]
    assert set(codes[:60]) == {401}
    assert set(codes[60:]) == {429}


def test_la_documentacion_de_la_api_no_es_publica(db):  # noqa: F811
    client = client_for()
    for path in ("/docs", "/redoc", "/openapi.json"):
        response = client.get(path)
        assert response.status_code == 404, path
        assert "openapi" not in response.text.lower(), path
