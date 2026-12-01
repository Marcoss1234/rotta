from datetime import timedelta

import pytest

import duels
import honors
import test_auth
from test_auth import client_for, db  # noqa: F401

CALM = [{"x": 0, "d": 0}] * duels.SERVES
REAL_WINDS = duels.new_winds


@pytest.fixture(autouse=True)
def more_accounts(monkeypatch):
    """Más cuentas de prueba que las tres de siempre (para retar a varios)."""
    extra = {f"token-{name}": {"sub": f"g-{name}", "email": f"{name}@gmail.com", "email_verified": True, "name": name.capitalize()} for name in ("eva", "rosa", "r0", "r1", "r2", "r3")}
    monkeypatch.setattr(test_auth, "GOOGLE_ACCOUNTS", {**test_auth.GOOGLE_ACCOUNTS, **extra})


@pytest.fixture(autouse=True)
def reset_indexes(monkeypatch):
    monkeypatch.setattr(duels, "_indexes_ready", False)
    monkeypatch.setattr(honors, "_indexes_ready", False, raising=False)
    # Sin viento: así se sabe dónde cae cada saque.
    monkeypatch.setattr(duels, "new_winds", lambda rng=None: [dict(wind) for wind in CALM])


@pytest.fixture
def admin(db):  # noqa: F811
    return client_for("token-admin")


def member(admin, token, team="femenino", role="jugador"):
    client = client_for(token)
    me = client.get("/api/auth/me").json()["id"]
    response = admin.patch(f"/api/users/{me}", json={"status": "approved", "role": role, "team_id": team})
    assert response.status_code == 200, response.text
    return client, me


# Saques que caen en una zona concreta (sin viento): aim y power para x y depth.
def aimed(x, depth):
    return {"aim": round((x + 0.15) / 1.3, 4), "power": round((depth + 0.2) / 1.45, 4)}


CORNER = aimed(0.1, 0.9)  # esquina del fondo: 3
MIDDLE = aimed(0.5, 0.5)  # centro del medio: 1
NET = {"aim": 0.5, "power": 0.05}  # se queda en la red: 0


def hit(x, depth, time=500):
    """Una recepción: dónde tocó y cuánto tardó."""
    return {"x": x, "depth": depth, "time": time}


# Dónde caen (sin viento) los saques de arriba, para recibirlos justo ahí.
ON_CORNER = hit(0.1, 0.9)
ON_MIDDLE = hit(0.5, 0.5)
NOTHING = [None] * 5


def turn(client, duel_id, **play):
    response = client.post(f"/api/duelos/{duel_id}/jugar", json=play)
    return response


def mine(client, duel_id):
    return next(item for item in client.get("/api/duelos").json()["duels"] if item["id"] == duel_id)


def test_puntos_de_cada_zona():
    assert duels.points_at(0.1, 0.9) == 3 and duels.points_at(0.9, 0.95) == 3
    assert duels.points_at(0.5, 0.9) == 2 and duels.points_at(0.1, 0.5) == 2
    assert duels.points_at(0.5, 0.5) == 1 and duels.points_at(0.5, 0.1) == 1
    assert duels.points_at(0.5, -0.01) == 0  # red
    assert duels.points_at(0.5, 1.01) == 0 and duels.points_at(-0.01, 0.5) == 0 and duels.points_at(1.01, 0.5) == 0  # fuera


def test_el_viento_mueve_el_balon_igual_para_los_dos():
    windy = [{"x": 0.08, "d": -0.06}] * duels.SERVES
    calm_shots, _ = duels.score_serves([CORNER] * 5, CALM)
    windy_shots, _ = duels.score_serves([CORNER] * 5, windy)
    assert windy_shots[0]["x"] == pytest.approx(calm_shots[0]["x"] + 0.08, abs=1e-3)
    assert windy_shots[0]["depth"] == pytest.approx(calm_shots[0]["depth"] - 0.06, abs=1e-3)
    winds = REAL_WINDS()
    assert len(winds) == duels.SERVES
    assert all(abs(wind["x"]) <= duels.WIND_SIDE and abs(wind["d"]) <= duels.WIND_DEPTH for wind in winds)


def test_recibir_solo_dentro_del_rectangulo_y_a_tiempo():
    shot = {"x": 0.5, "depth": 0.5, "points": 1}
    w, d = duels.RECEIVE_HALF_WIDTH, duels.RECEIVE_HALF_DEPTH
    assert duels.is_received(shot, hit(0.5, 0.5), 0)
    # Es un rectángulo (más ancho que largo), no un círculo: cabe más de lado que de largo.
    assert duels.is_received(shot, hit(0.5 + w - 0.005, 0.5 + d - 0.005), 0)
    assert duels.is_received(shot, hit(0.5 - w + 0.005, 0.5 - d + 0.005), 0)
    assert not duels.is_received(shot, hit(0.5 + w + 0.01, 0.5), 0)
    assert not duels.is_received(shot, hit(0.5, 0.5 + d + 0.01), 0)
    assert duels.is_received(shot, hit(0.5 + d + 0.01, 0.5), 0)  # a lo ancho aún entra donde a lo largo ya no
    assert not duels.is_received(shot, None, 0)
    # A tiempo: cada saque va más rápido, con una pequeña tolerancia.
    assert duels.flight_ms(1) < duels.flight_ms(0)
    assert duels.is_received(shot, hit(0.5, 0.5, duels.flight_ms(0)), 0)
    assert not duels.is_received(shot, hit(0.5, 0.5, duels.flight_ms(4) + duels.TIME_GRACE_MS + 1), 4)


def test_que_pasa_con_cada_saque():
    inside = {"x": 0.1, "depth": 0.9, "points": 3}
    assert duels.judge(inside, hit(0.1, 0.9), 0) == "received"
    assert duels.judge(inside, None, 0) == "ace"
    # Red o fuera: punto para quien recibe aunque no toque nada.
    assert duels.judge({"x": 0.5, "depth": -0.1, "points": 0}, None, 0) == "fault"
    assert duels.judge({"x": 1.1, "depth": 0.5, "points": 0}, hit(1, 0.5), 0) == "fault"


def test_duelo_completo_en_tres_turnos(admin):
    ana, ana_id = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis", "masculino")
    created = ana.post("/api/duelos", json={"rival_id": luis_id})
    assert created.status_code == 201, created.text
    duel = created.json()
    assert duel["status"] == "pending" and duel["challenged_by_me"] is True and duel["opponent"]["name"] == "Luis"
    assert duel["turn"] == 1 and duel["my_turn"] and duel["todo"] == "serve" and duel["incoming"] is None
    assert len(duel["winds"]) == duels.SERVES
    # El retado no ve el reto hasta que Ana haya sacado.
    assert luis.get("/api/duelos").json()["duels"] == []
    assert turn(luis, duel["id"], serves=[CORNER] * 5).status_code == 409

    # Turno 1: Ana saca 5 esquinas. Aún no se sabe nada del resultado.
    first = turn(ana, duel["id"], serves=[CORNER] * 5)
    assert first.status_code == 200, first.text
    assert first.json()["turn"] == 2 and first.json()["my_turn"] is False and first.json()["mine"] is None
    assert turn(ana, duel["id"], serves=[CORNER] * 5).status_code == 409  # ya no le toca

    # Turno 2: a Luis le toca recibir los 5 de Ana (los ve venir) y sacar los suyos.
    seen = mine(luis, duel["id"])
    assert seen["my_turn"] and seen["todo"] == "receive+serve"
    assert [(shot["x"], shot["depth"], shot["points"]) for shot in seen["incoming"]] == [(0.1, 0.9, 3)] * 5
    # Cada turno pide justo lo suyo.
    assert turn(luis, duel["id"], serves=[MIDDLE] * 5).status_code == 422
    assert turn(luis, duel["id"], receptions=NOTHING).status_code == 422
    second = turn(luis, duel["id"], receptions=[ON_CORNER, ON_CORNER, None, None, None], serves=[MIDDLE, MIDDLE, NET, NET, NET])
    assert second.status_code == 200, second.text
    assert second.json()["turn"] == 3 and second.json()["my_turn"] is False

    # Turno 3: Ana recibe lo de Luis (ve tres saques que no entran y dos al centro).
    third_view = mine(ana, duel["id"])
    assert third_view["todo"] == "receive" and [shot["points"] for shot in third_view["incoming"]] == [1, 1, 0, 0, 0]
    assert turn(ana, duel["id"], receptions=NOTHING, serves=[CORNER] * 5).status_code == 422
    done = turn(ana, duel["id"], receptions=NOTHING)
    assert done.status_code == 200, done.text
    result = done.json()
    # Ana: 3 aces de esquina (9) + 3 saques de Luis que no entran (3) = 12. Luis: 2 recepciones (4) + 2 aces de 1 punto (2) = 6.
    assert result["status"] == "finished" and result["result"] == "won"
    assert result["mine"]["score"] == 12 and result["theirs"]["score"] == 6
    assert (result["mine"]["aces"], result["mine"]["received"], result["mine"]["faults_forced"]) == (3, 0, 3)
    assert (result["theirs"]["aces"], result["theirs"]["received"], result["theirs"]["faults_forced"]) == (2, 2, 0)
    assert [shot["outcome"] for shot in result["mine"]["shots"]] == ["received", "received", "ace", "ace", "ace"]
    luis_view = mine(luis, duel["id"])
    assert luis_view["result"] == "lost" and luis_view["mine"]["score"] == 6 and luis_view["coins"] == duels.PLAY_COINS
    assert mine(ana, duel["id"])["coins"] == duels.WIN_COINS + duels.PLAY_COINS
    assert ana.get("/api/coins").json()["balance"] == duels.WIN_COINS + duels.PLAY_COINS
    assert luis.get("/api/coins").json()["balance"] == duels.PLAY_COINS
    # Terminado: no se juega más.
    assert turn(ana, duel["id"], receptions=NOTHING).status_code == 409


def test_recibir_todo_da_la_victoria(admin):
    ana, _ = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    turn(ana, duel["id"], serves=[CORNER] * 5)
    turn(luis, duel["id"], receptions=[ON_CORNER] * 5, serves=[MIDDLE] * 5)
    result = turn(ana, duel["id"], receptions=[ON_MIDDLE] * 5).json()
    # Los dos lo reciben todo: 5 recepciones de 2 puntos cada uno.
    assert result["result"] == "tie" and result["mine"]["score"] == result["theirs"]["score"] == 10
    assert result["coins"] == duels.PLAY_COINS


def test_una_recepcion_lejos_o_tarde_no_cuenta(admin):
    ana, _ = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    turn(ana, duel["id"], serves=[CORNER] * 5)
    far, late = hit(0.4, 0.9), hit(0.1, 0.9, 5000)
    turn(luis, duel["id"], receptions=[far, late, ON_CORNER, ON_CORNER, ON_CORNER], serves=[MIDDLE] * 5)
    result = turn(ana, duel["id"], receptions=NOTHING).json()
    assert [shot["outcome"] for shot in result["mine"]["shots"]] == ["ace", "ace", "received", "received", "received"]
    assert result["mine"]["score"] == 6 and result["theirs"]["score"] == 6 + 5


def test_dos_retos_al_dia_y_uno_abierto_por_pareja(admin, monkeypatch):
    monkeypatch.setattr(duels, "CHALLENGES_PER_DAY", 2)  # el límite real; en pruebas va sin límite (999)
    ana, _ = member(admin, "token-ana")
    rivals = [member(admin, f"token-r{index}")[1] for index in range(4)]
    assert ana.post("/api/duelos", json={"rival_id": rivals[0]}).status_code == 201
    # Con esa persona ya hay uno sin terminar.
    assert ana.post("/api/duelos", json={"rival_id": rivals[0]}).status_code == 409
    assert ana.post("/api/duelos", json={"rival_id": rivals[1]}).status_code == 201
    assert ana.post("/api/duelos", json={"rival_id": rivals[2]}).status_code == 429
    assert ana.get("/api/duelos").json()["challenges_left"] == 0


def test_tope_de_coins_al_dia(admin, monkeypatch):
    monkeypatch.setattr(duels, "DAILY_COINS", 4)
    ana, _ = member(admin, "token-ana")
    for index in range(2):
        rival, rival_id = member(admin, f"token-r{index}")
        duel = ana.post("/api/duelos", json={"rival_id": rival_id}).json()
        turn(ana, duel["id"], serves=[CORNER] * 5)
        turn(rival, duel["id"], receptions=NOTHING, serves=[NET] * 5)
        turn(ana, duel["id"], receptions=NOTHING)
    # Dos victorias darían 6; el tope del día es 4.
    assert ana.get("/api/coins").json()["balance"] == 4
    assert ana.get("/api/duelos").json()["coins_today"] == 4


def test_quien_puede_jugar_y_retar(admin):
    ana, ana_id = member(admin, "token-ana")
    family, family_id = member(admin, "token-rosa", role="familia")
    assert family.get("/api/duelos").status_code == 403
    assert ana.post("/api/duelos", json={"rival_id": family_id}).status_code == 404
    assert ana.post("/api/duelos", json={"rival_id": ana_id}).status_code == 422
    # Las familias no salen para retar.
    assert family_id not in [person["id"] for person in ana.get("/api/duelos").json()["rivals"]]
    # Un tercero no ve ni juega un duelo ajeno.
    luis, luis_id = member(admin, "token-luis")
    other, _ = member(admin, "token-eva")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    assert turn(other, duel["id"], serves=[CORNER] * 5).status_code == 404
    # Saques fuera de rango o en número distinto de 5: no valen. Tampoco recepciones con tiempos imposibles.
    assert turn(ana, duel["id"], serves=[{"aim": 2, "power": 0.5}] * 5).status_code == 422
    assert turn(ana, duel["id"], serves=[CORNER] * 4).status_code == 422
    assert turn(ana, duel["id"], receptions=[hit(0.5, 0.5, -1)] * 5).status_code == 422


def test_rechazar_y_caducar(admin, monkeypatch):
    ana, _ = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    turn(ana, duel["id"], serves=[CORNER] * 5)
    # Quien reta no puede rechazar su propio reto; el retado sí (mientras no haya jugado).
    assert ana.post(f"/api/duelos/{duel['id']}/rechazar").status_code == 422
    declined = luis.post(f"/api/duelos/{duel['id']}/rechazar")
    assert declined.status_code == 200 and declined.json()["status"] == "declined"
    assert turn(luis, duel["id"], receptions=NOTHING, serves=[CORNER] * 5).status_code == 409

    # Caduca: quien sacó se lleva solo el coin de jugar, y nadie gana.
    eva, eva_id = member(admin, "token-eva")
    duel = ana.post("/api/duelos", json={"rival_id": eva_id}).json()
    turn(ana, duel["id"], serves=[CORNER] * 5)
    real_now = duels._now
    monkeypatch.setattr(duels, "_now", lambda: real_now() + timedelta(hours=duels.ANSWER_HOURS + 1))
    view = mine(ana, duel["id"])
    assert view["status"] == "expired" and view["result"] is None and view["coins"] == duels.PLAY_COINS
    assert turn(eva, duel["id"], receptions=NOTHING, serves=[CORNER] * 5).status_code == 409
    # El plazo corre desde el turno anterior: si no hizo nada, el retado ni lo vio y no cobra nada.
    assert mine(eva, duel["id"])["coins"] == 0


def test_efecto_y_flotante_cambian_donde_cae_y_lo_dificil_que_es_recibirlo():
    wind = {"x": 0, "d": 0, "fx": 1, "fd": -1}
    straight = duels.landing(0.5, 0.7, wind)
    assert duels.landing(0.5, 0.7, wind, curve=1) == (pytest.approx(straight[0] + duels.CURVE_SIDE, abs=1e-3), straight[1])
    assert duels.landing(0.5, 0.7, wind, curve=-1)[0] == pytest.approx(straight[0] - duels.CURVE_SIDE, abs=1e-3)
    # El flotante tiembla con el sorteo del duelo (igual para los dos); el potente no.
    floating = duels.landing(0.5, 0.7, wind, kind="float")
    assert floating[0] == pytest.approx(straight[0] + duels.FLOAT_WOBBLE_SIDE, abs=1e-3)
    assert floating[1] == pytest.approx(straight[1] - duels.FLOAT_WOBBLE_DEPTH, abs=1e-3)
    # Sin sorteo guardado (duelos de antes) no tiembla.
    assert duels.landing(0.5, 0.7, {"x": 0, "d": 0}, kind="float") == straight
    # El flotante llega más despacio, el potente antes; y a un flotante hay que acercarse más.
    assert duels.flight_ms(0, "power") == duels.flight_ms(0) < duels.flight_ms(0, "float")
    spot = {"x": 0.5, "depth": 0.5, "points": 1}
    near = hit(0.5 + duels.RECEIVE_HALF_WIDTH - 0.01, 0.5)
    assert duels.is_received(spot, near, 0) and not duels.is_received({**spot, "kind": "float"}, near, 0)
    # No llega a las esquinas del fondo: como mucho 2 puntos.
    shots, _ = duels.score_serves([{**CORNER, "kind": "float"}, CORNER], CALM)
    assert [shot["points"] for shot in shots] == [duels.FLOAT_MAX_POINTS, 3]


def test_los_saques_nuevos_se_validan_y_llegan_al_que_recibe(admin):
    ana, _ = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    assert turn(ana, duel["id"], serves=[{**CORNER, "curve": 2}] * 5).status_code == 422
    assert turn(ana, duel["id"], serves=[{**CORNER, "kind": "topspin"}] * 5).status_code == 422
    served = turn(ana, duel["id"], serves=[{**MIDDLE, "curve": 0.5, "kind": "float"}, *[CORNER] * 4])
    assert served.status_code == 200, served.text
    incoming = mine(luis, duel["id"])["incoming"]
    assert (incoming[0]["kind"], incoming[0]["curve"]) == ("float", 0.5) and (incoming[1]["kind"], incoming[1]["curve"]) == ("power", 0.0)
    # Los duelos y saques de antes (sin curva ni tipo) siguen valiendo.
    assert turn(luis, duel["id"], receptions=NOTHING, serves=[MIDDLE] * 5).status_code == 200


def test_el_trazo_del_dedo_se_guarda_y_le_llega_al_que_recibe(admin):
    ana, _ = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    path = [0, 0.4, 0.8, 1, 0.8, 0.4, 0.1, 0]
    # El trazo son hasta 8 números de -1 a 1; si no, no vale.
    assert turn(ana, duel["id"], serves=[{**CORNER, "path": [0, 2]}] * 5).status_code == 422
    assert turn(ana, duel["id"], serves=[{**CORNER, "path": [0.1] * 9}] * 5).status_code == 422
    served = turn(ana, duel["id"], serves=[{**CORNER, "curve": 0.6, "path": path}, *[CORNER] * 4])
    assert served.status_code == 200, served.text
    incoming = mine(luis, duel["id"])["incoming"]
    assert incoming[0]["path"] == path and incoming[1]["path"] is None


def test_en_pruebas_no_hay_limite_de_retos_al_dia(admin):
    ana, _ = member(admin, "token-ana")
    rivals = [member(admin, f"token-r{index}")[1] for index in range(4)]
    assert duels.CHALLENGES_PER_DAY >= 50
    for rival in rivals:
        assert ana.post("/api/duelos", json={"rival_id": rival}).status_code == 201
    assert ana.get("/api/duelos").json()["challenges_left"] > 50
