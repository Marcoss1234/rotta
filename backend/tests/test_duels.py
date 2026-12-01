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


def test_duelo_completo_resultado_y_coins(admin):
    ana, ana_id = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis", "masculino")
    created = ana.post("/api/duelos", json={"rival_id": luis_id})
    assert created.status_code == 201, created.text
    duel = created.json()
    assert duel["status"] == "pending" and duel["challenged_by_me"] is True and duel["opponent"]["name"] == "Luis"
    assert len(duel["winds"]) == duels.SERVES

    played = ana.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [CORNER] * 5})
    assert played.status_code == 200, played.text
    assert played.json()["mine"]["score"] == 15
    assert [shot["points"] for shot in played.json()["mine"]["shots"]] == [3] * 5
    # El otro aún no ve cuánto ha sacado Ana, solo que ya ha jugado.
    seen = next(item for item in luis.get("/api/duelos").json()["duels"] if item["id"] == duel["id"])
    assert seen["theirs"] == {"played": True} and seen["result"] is None
    # No se juega dos veces.
    assert ana.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [CORNER] * 5}).status_code == 409

    finished = luis.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [MIDDLE, MIDDLE, NET, NET, NET]})
    assert finished.status_code == 200, finished.text
    result = finished.json()
    assert result["status"] == "finished" and result["result"] == "lost" and result["mine"]["score"] == 2
    assert result["theirs"]["score"] == 15 and result["coins"] == duels.PLAY_COINS
    ana_view = next(item for item in ana.get("/api/duelos").json()["duels"] if item["id"] == duel["id"])
    assert ana_view["result"] == "won" and ana_view["coins"] == duels.WIN_COINS + duels.PLAY_COINS
    assert ana.get("/api/coins").json()["balance"] == duels.WIN_COINS + duels.PLAY_COINS
    assert luis.get("/api/coins").json()["balance"] == duels.PLAY_COINS


def test_empate_sin_ganador(admin):
    ana, _ = member(admin, "token-ana")
    _, luis_id = member(admin, "token-luis")
    luis = client_for("token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    ana.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [MIDDLE] * 5})
    result = luis.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [MIDDLE] * 5}).json()
    assert result["result"] == "tie" and result["coins"] == duels.PLAY_COINS


def test_tres_retos_al_dia_y_uno_abierto_por_pareja(admin):
    ana, _ = member(admin, "token-ana")
    rivals = [member(admin, f"token-r{index}")[1] for index in range(4)]
    assert ana.post("/api/duelos", json={"rival_id": rivals[0]}).status_code == 201
    # Con esa persona ya hay uno sin terminar.
    assert ana.post("/api/duelos", json={"rival_id": rivals[0]}).status_code == 409
    assert ana.post("/api/duelos", json={"rival_id": rivals[1]}).status_code == 201
    assert ana.post("/api/duelos", json={"rival_id": rivals[2]}).status_code == 201
    assert ana.post("/api/duelos", json={"rival_id": rivals[3]}).status_code == 429
    assert ana.get("/api/duelos").json()["challenges_left"] == 0


def test_tope_de_coins_al_dia(admin, monkeypatch):
    monkeypatch.setattr(duels, "DAILY_COINS", 8)
    ana, _ = member(admin, "token-ana")
    for index in range(2):
        rival, rival_id = member(admin, f"token-r{index}")
        duel = ana.post("/api/duelos", json={"rival_id": rival_id}).json()
        ana.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [CORNER] * 5})
        rival.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [NET] * 5})
    # Dos victorias darían 12; el tope del día es 8.
    assert ana.get("/api/coins").json()["balance"] == 8
    assert ana.get("/api/duelos").json()["coins_today"] == 8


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
    assert other.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [CORNER] * 5}).status_code == 404
    # Saques fuera de rango o en número distinto de 5: no valen.
    assert ana.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [{"aim": 2, "power": 0.5}] * 5}).status_code == 422
    assert ana.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [CORNER] * 4}).status_code == 422


def test_rechazar_y_caducar(admin, monkeypatch):
    ana, _ = member(admin, "token-ana")
    luis, luis_id = member(admin, "token-luis")
    duel = ana.post("/api/duelos", json={"rival_id": luis_id}).json()
    # Quien reta no puede rechazar su propio reto; el retado sí.
    assert ana.post(f"/api/duelos/{duel['id']}/rechazar").status_code == 422
    declined = luis.post(f"/api/duelos/{duel['id']}/rechazar")
    assert declined.status_code == 200 and declined.json()["status"] == "declined"
    assert ana.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [CORNER] * 5}).status_code == 409

    # Caduca: quien jugó se lleva solo el coin de jugar, y nadie gana.
    eva, eva_id = member(admin, "token-eva")
    duel = ana.post("/api/duelos", json={"rival_id": eva_id}).json()
    ana.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [CORNER] * 5})
    real_now = duels._now
    monkeypatch.setattr(duels, "_now", lambda: real_now() + timedelta(hours=duels.ANSWER_HOURS + 1))
    view = next(item for item in ana.get("/api/duelos").json()["duels"] if item["id"] == duel["id"])
    assert view["status"] == "expired" and view["result"] is None and view["coins"] == duels.PLAY_COINS
    assert eva.post(f"/api/duelos/{duel['id']}/jugar", json={"serves": [CORNER] * 5}).status_code == 409
