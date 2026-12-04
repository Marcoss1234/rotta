"""Duelo de saques en directo: retar, rechazar y partidas enteras por el directo (WebSocket)."""

import pytest
from fastapi.testclient import TestClient

import auth
import duels
import honors
import test_auth
from server import app
from test_auth import client_for, db  # noqa: F401

# Saques (en el suelo, vistos desde quien saca): uno que cae dentro, al fondo izquierdo; uno a la red y uno fuera.
DEEP = [{"x": 0.545, "y": 0.955}, {"x": 0.3, "y": 0.1}]
NET = [{"x": 0.545, "y": 0.955}, {"x": 0.5, "y": 0.6}]
OUT = [{"x": 0.545, "y": 0.955}, {"x": 0.99, "y": 0.2}]
# Dónde ve caer DEEP quien recibe (en espejo) y un sitio lejos de ahí.
ON_DEEP = {"x": 0.7, "y": 0.9}  # justo debajo: recepción perfecta
NEAR_DEEP = {"x": 0.74, "y": 0.9}  # a 0,4 m: los pies (0,35 m) caben dentro del círculo (0,85 m)  # dentro del rectángulo, pero no en el centro
FAR_FROM_DEEP = {"x": 0.2, "y": 0.6}


@pytest.fixture(autouse=True)
def quick(monkeypatch):
    monkeypatch.setattr(duels, "_indexes_ready", False)
    monkeypatch.setattr(honors, "_indexes_ready", False, raising=False)
    monkeypatch.setattr(duels, "START_SECONDS", 0.01)
    monkeypatch.setattr(duels, "READY_SECONDS", 5)
    extra = {f"token-{name}": {"sub": f"g-{name}", "email": f"{name}@gmail.com", "email_verified": True, "name": name.capitalize()} for name in ("eva", "rosa")}
    monkeypatch.setattr(test_auth, "GOOGLE_ACCOUNTS", {**test_auth.GOOGLE_ACCOUNTS, **extra})
    duels._reset_rooms()
    yield
    duels._reset_rooms()


@pytest.fixture
def admin(db):  # noqa: F811
    return client_for("token-admin")


def member(admin, token, team="femenino", role="jugador"):
    client = client_for(token)
    me = client.get("/api/auth/me").json()["id"]
    response = admin.patch(f"/api/users/{me}", json={"status": "approved", "role": role, "team_id": team})
    assert response.status_code == 200, response.text
    return client, me


def just(line):
    """La velocidad del dedo que se manda (con la línea en vivo ya no cambia dónde cae, solo lo rápido que va)."""
    return 0.6


def cookie_of(client):
    return {"cookie": f"{auth.session_cookie()}={client.cookies.get(auth.session_cookie())}"}


def next_of(socket, kind):
    """El siguiente mensaje de un tipo (los demás se saltan)."""
    for _ in range(50):
        message = socket.receive_json()
        if message["type"] == kind:
            return message
    raise AssertionError(f"no llega «{kind}»")


def test_retar_lista_y_rechazar(admin):
    ana, ana_id = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    created = ana.post("/api/duelos", json={"rival_id": luis_id})
    assert created.status_code == 201, created.text
    duel = created.json()
    assert duel["status"] == "waiting" and duel["opponent"]["id"] == luis_id
    # Retar otra vez al mismo devuelve el mismo duelo (no se abren dos).
    assert ana.post("/api/duelos", json={"rival_id": luis_id}).json()["id"] == duel["id"]
    listed = luis.get("/api/duelos").json()
    assert [item["id"] for item in listed["invites"]] == [duel["id"]]
    assert listed["rules"]["points_to_win"] == duels.POINTS_TO_WIN
    assert any(rival["id"] == ana_id for rival in listed["rivals"])
    assert ana.get("/api/duelos").json()["outgoing"][0]["id"] == duel["id"]
    declined = luis.post(f"/api/duelos/{duel['id']}/rechazar")
    assert declined.status_code == 200 and declined.json()["status"] == "declined"
    assert luis.post(f"/api/duelos/{duel['id']}/rechazar").status_code == 409
    assert ana.post("/api/duelos", json={"rival_id": ana_id}).status_code == 422


def test_familia_no_juega(admin):
    ana, _ = member(admin, "token-ana", role="familia")
    _, luis_id = member(admin, "token-luis")
    assert ana.post("/api/duelos", json={"rival_id": luis_id}).status_code == 403


def test_cuenta_del_saque():
    assert duels.verdict_at({"x": 0.5, "y": 0.6}) == "net"
    assert duels.verdict_at({"x": 0.5, "y": 0.3}) == "in"
    assert duels.verdict_at({"x": 0.02, "y": 0.3}) == "out"
    assert duels.verdict_at({"x": 0.5, "y": 0.01}) == "out"
    # Recibir: dentro del círculo (1,1 m) y con el clic a tiempo. Perfecta solo con el clic perfecto.
    deep = {"x": 0.3, "y": 0.1}
    assert duels.judge(deep, ON_DEEP, timing="perfect") == "perfect"
    assert duels.judge(deep, ON_DEEP, timing="good") == "received"
    assert duels.judge(deep, NEAR_DEEP, timing="good") == "received"  # a 0,4 m: entero dentro
    assert duels.judge(deep, {"x": 0.755, "y": 0.9}, timing="perfect") == "perfect"  # a 0,55 m: asoman un poco, pero entra en el margen
    assert duels.judge(deep, {"x": 0.775, "y": 0.9}, timing="perfect") == "ace"  # a 0,75 m: ya fuera del margen
    # Con el círculo más pequeño posible sigue habiendo sitio (antes los pies casi no cabían).
    assert duels.receive_reach(duels.MIN_SCALE * duels.CIRCLE_MIN) > 0.3
    assert duels.judge(deep, {"x": 0.8, "y": 0.9}, timing="perfect") == "ace"  # a 1 m: fuera del círculo
    for timing in ("early", "late", None):
        assert duels.judge(deep, ON_DEEP, timing=timing) == "ace"  # encima, pero sin clic a tiempo: se le va
    assert duels.judge(deep, FAR_FROM_DEEP, timing="perfect") == "ace"  # fuera del círculo
    assert duels.judge(deep, None, timing="perfect") == "ace"
    # Al límite (a menos de 1 m de una línea) y en llamas, el círculo encoge: a 1 m ya no se llega.
    assert not duels.is_edge(deep)
    assert duels.is_edge({"x": 0.1, "y": 0.3}) and duels.is_edge({"x": 0.5, "y": 0.05}) and not duels.is_edge({"x": 0.01, "y": 0.3})
    assert duels.receive_scale({"x": 0.1, "y": 0.3}, fire=True) == duels.MIN_SCALE
    assert duels.judge(deep, {"x": 0.755, "y": 0.9}, timing="good") == "received"
    assert duels.judge(deep, {"x": 0.755, "y": 0.9}, fire=True, timing="good") == "ace"  # en llamas, a 0,55 m ya no
    assert duels.clean_line([{"x": 0.5, "y": 0.9}]) is None
    assert duels.clean_line([{"x": 0.5, "y": 0.9}, {"x": "a", "y": 0.1}]) is None
    assert duels.clean_line([{"x": 0.5, "y": 0.9}] * (duels.MAX_LINE_POINTS + 1)) is None


def play_point(server_socket, receiver_socket, n, line, reception=None, already_point=False, timing="perfect"):
    """Un punto entero: el que saca manda la línea, el otro la recibe (o no) y llega el resultado a los dos."""
    if not already_point:
        assert next_of(server_socket, "point")["n"] == n
    assert next_of(receiver_socket, "point")["n"] == n
    server_socket.send_json({"type": "serve", "n": n, "points": line, "speed": just(line)})
    serve = next_of(receiver_socket, "serve")
    assert serve["points"][-1] == line[-1]
    # El árbitro dice a los dos dónde cae y si es dentro o fuera (así nadie lo ve distinto).
    assert serve["land"] == line[-1] and serve["verdict"] == duels.verdict_at(line[-1])
    if reception is not None:
        receiver_socket.send_json({"type": "pos", "n": n, **reception})
        assert next_of(server_socket, "pos")["x"] == reception["x"]
        receiver_socket.send_json({"type": "reception", "n": n, "timing": timing, **reception})
    result = next_of(server_socket, "result")
    assert next_of(receiver_socket, "result") == result
    server_socket.send_json({"type": "ready", "n": n})
    receiver_socket.send_json({"type": "ready", "n": n})
    return result


def test_partido_en_directo(admin):
    ana, ana_id = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    url = f"/api/duelos/{duel['id']}/directo"
    with TestClient(app) as live:
        with live.websocket_connect(url, headers=cookie_of(ana)) as a, live.websocket_connect(url, headers=cookie_of(luis)) as b:
            hello = next_of(a, "hello")
            assert hello["opponent"]["id"] == luis_id and hello["challenged_by_me"]
            next_of(a, "start")
            next_of(b, "start")
            sockets = {ana_id: a, luis_id: b}
            # Punto 1: saca Ana (quien reta) y Luis no llega: ace.
            result = play_point(a, b, 1, DEEP, FAR_FROM_DEEP)
            assert result["outcome"] == "ace" and result["winner_id"] == ana_id and result["fire"] == []
            # Punto 2: saca Luis a la red: punto para Ana.
            result = play_point(b, a, 2, NET)
            assert result["outcome"] == "net" and result["winner_id"] == ana_id
            # Punto 3: saca Ana y Luis la recibe perfecta: su siguiente saque va en llamas.
            result = play_point(a, b, 3, DEEP, ON_DEEP)
            assert result["outcome"] == "perfect" and result["winner_id"] == luis_id and result["fire"] == [luis_id]
            # Punto 4: Luis saca (en llamas) fuera.
            assert next_of(b, "point")["fire"] is True
            result = play_point(b, a, 4, OUT, already_point=True)
            assert result["outcome"] == "out" and result["score"] == {ana_id: 3, luis_id: 1}
            # Dos aces más de Ana... y Luis sigue sacando por medio: el 5 y el 7 los saca Ana.
            play_point(a, b, 5, DEEP, FAR_FROM_DEEP)
            result = play_point(b, a, 6, DEEP, NEAR_DEEP, timing="good")  # Ana recibe la de Luis: 5-1
            assert result["outcome"] == "received"
            end = next_of(a, "end")
            assert end["winner_id"] == ana_id and end["score"] == {ana_id: 5, luis_id: 1}
            assert end["coins"][ana_id] == duels.WIN_COINS
            assert next_of(b, "end")["winner_id"] == ana_id
            assert end["stats"][ana_id]["aces"] == 2 and end["stats"][luis_id]["perfect"] == 1
            assert sockets
    finished = ana.get("/api/duelos").json()["recent"][0]
    assert finished["status"] == "finished" and finished["result"] == "won" and finished["my_points"] == 5
    assert luis.get("/api/duelos").json()["recent"][0]["result"] == "lost"
    assert ana.get("/api/coins").json()["balance"] >= duels.WIN_COINS


def test_solo_saca_a_quien_le_toca_y_lo_raro_no_cuenta(admin):
    ana, _ = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    url = f"/api/duelos/{duel['id']}/directo"
    with TestClient(app) as live:
        with live.websocket_connect(url, headers=cookie_of(ana)) as a, live.websocket_connect(url, headers=cookie_of(luis)) as b:
            next_of(a, "point")
            next_of(b, "point")
            b.send_json({"type": "serve", "n": 1, "points": DEEP, "speed": just(DEEP)})  # no le toca
            a.send_json({"type": "serve", "n": 1, "points": [{"x": 0.5}], "speed": 0.5})  # mal hecho
            assert next_of(a, "error")
            a.send_json({"type": "serve", "n": 1, "points": DEEP, "speed": just(DEEP)})
            serve = next_of(b, "serve")
            assert serve["by"] != luis_id


def test_sin_sesion_o_de_otros_no_entra(admin):
    ana, _ = member(admin, "token-ana")
    _, luis_id = member(admin, "token-luis")
    eva, _ = member(admin, "token-eva")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    url = f"/api/duelos/{duel['id']}/directo"
    with TestClient(app) as live:
        for headers in ({}, cookie_of(eva)):
            with pytest.raises(Exception):
                with live.websocket_connect(url, headers=headers) as socket:
                    socket.receive_json()
        with pytest.raises(Exception):
            with live.websocket_connect(url, headers={**cookie_of(ana), "origin": "https://otra-web.com"}) as socket:
                socket.receive_json()


def test_si_se_va_gana_el_otro(admin, monkeypatch):
    monkeypatch.setattr(duels, "AWAY_SECONDS", 0.05)
    ana, ana_id = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    url = f"/api/duelos/{duel['id']}/directo"
    with TestClient(app) as live:
        with live.websocket_connect(url, headers=cookie_of(ana)) as a:
            with live.websocket_connect(url, headers=cookie_of(luis)) as b:
                next_of(b, "point")
            next_of(a, "away")
            end = next_of(a, "end")
            assert end["winner_id"] == ana_id and end["reason"] == "left"


def test_dos_aces_seguidos_en_llamas(admin):
    ana, ana_id = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    url = f"/api/duelos/{duel['id']}/directo"
    with TestClient(app) as live:
        with live.websocket_connect(url, headers=cookie_of(ana)) as a, live.websocket_connect(url, headers=cookie_of(luis)) as b:
            play_point(a, b, 1, DEEP, FAR_FROM_DEEP)  # ace de Ana
            play_point(b, a, 2, NET)
            result = play_point(a, b, 3, DEEP, FAR_FROM_DEEP)  # segundo ace seguido
            assert result["fire"] == [ana_id]
            play_point(b, a, 4, NET)
            point = next_of(a, "point")
            assert point["fire"] is True and point["match_point"] is True  # 4-0: punto de partido
            a.send_json({"type": "serve", "n": 5, "points": DEEP, "speed": just(DEEP)})
            assert next_of(b, "serve")["fire"] is True


def test_lineas_con_trampa():
    """Las reglas de la línea (como serveLine.js): las líneas hechas a mano que no las cumplen cuentan como fuera."""
    start = {"x": 0.545, "y": 0.955}
    straight = [start] + [{"x": 0.5, "y": round(0.93 - 0.032 * i, 4)} for i in range(24)]
    assert duels.line_is_fair(DEEP) and duels.line_is_fair(straight)
    # Un flick al final: recto y de golpe hacia la banda.
    assert not duels.line_is_fair(straight + [{"x": 0.65, "y": 0.17}, {"x": 0.8, "y": 0.16}])
    # No sale del balón, va hacia atrás o pasa del tope.
    assert not duels.line_is_fair([{"x": 0.2, "y": 0.9}, {"x": 0.3, "y": 0.1}])
    assert not duels.line_is_fair([start, {"x": 0.5, "y": 0.5}, {"x": 0.5, "y": 0.7}])
    assert not duels.line_is_fair([start, {"x": 0.5, "y": -0.3}])
    # Casi de lado (fuera del cono hacia la red).
    sideways = [start] + [{"x": round(0.56 + 0.03 * i, 4), "y": round(0.94 - 0.004 * i, 4)} for i in range(12)]
    assert not duels.line_is_fair(sideways)


def test_saque_con_trampa_es_fuera(admin):
    ana, ana_id = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    url = f"/api/duelos/{duel['id']}/directo"
    with TestClient(app) as live:
        with live.websocket_connect(url, headers=cookie_of(ana)) as a, live.websocket_connect(url, headers=cookie_of(luis)) as b:
            next_of(a, "point")
            a.send_json({"type": "serve", "n": 1, "points": [{"x": 0.2, "y": 0.9}, {"x": 0.3, "y": 0.1}], "speed": 0.5})
            result = next_of(b, "result")
            assert result["outcome"] == "out" and result["winner_id"] == luis_id


def test_circulo_segun_el_saque():
    """El círculo del que recibe: recta y rápida, pequeño; con mucho efecto o despacio, grande (como circleSize en la web)."""
    assert duels.circle_size(0, 200) == duels.CIRCLE_MIN
    assert duels.circle_size(duels.MAX_TURN, 250) > duels.circle_size(0, 200) + 0.5
    assert duels.circle_size(0, 1500) < duels.circle_size(duels.MAX_TURN, 250)
    assert duels.circle_size(duels.MAX_TURN, 9000) == duels.CIRCLE_MAX
    # A 0,7 m del bote: con el círculo pequeño se va; con el grande, se recibe.
    deep, spot = {"x": 0.3, "y": 0.1}, {"x": 0.77, "y": 0.9}
    assert duels.judge(deep, spot, timing="good", size=duels.CIRCLE_MIN) == "ace"
    assert duels.judge(deep, spot, timing="good", size=1.5) == "received"
    start = {"x": 0.545, "y": 0.955}
    straight = [start] + [{"x": 0.5, "y": round(0.93 - 0.032 * i, 4)} for i in range(24)]
    assert abs(duels.line_turn(straight)) < 0.05


def test_el_servidor_manda_el_circulo(admin):
    ana, _ = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    url = f"/api/duelos/{duel['id']}/directo"
    with TestClient(app) as live:
        with live.websocket_connect(url, headers=cookie_of(ana)) as a, live.websocket_connect(url, headers=cookie_of(luis)) as b:
            next_of(a, "point")
            a.send_json({"type": "serve", "n": 1, "points": DEEP, "speed": 0.9, "ms": 200})
            assert next_of(b, "serve")["size"] == duels.CIRCLE_MIN
