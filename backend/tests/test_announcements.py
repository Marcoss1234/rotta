from datetime import timedelta

import pytest

import announcements
import test_auth
from test_auth import client_for, db  # noqa: F401
from test_characters import LOOK

# Cuentas de prueba que faltan en test_auth: entrenadores y otra jugadora.
EXTRA_ACCOUNTS = {
    "token-coach": {"sub": "g-coach", "email": "coach@gmail.com", "email_verified": True, "name": "Carla Entrenadora"},
    "token-other": {"sub": "g-other", "email": "other@gmail.com", "email_verified": True, "name": "Otto Entrenador"},
    "token-bea": {"sub": "g-bea", "email": "bea@gmail.com", "email_verified": True, "name": "Bea"},
}


@pytest.fixture(autouse=True)
def reset_indexes(monkeypatch):
    for token, account in EXTRA_ACCOUNTS.items():
        monkeypatch.setitem(test_auth.GOOGLE_ACCOUNTS, token, account)


@pytest.fixture
def admin(db):  # noqa: F811
    return client_for("token-admin")


def member(admin, token, team, role="jugador", coached=None):
    client = client_for(token)
    me = client.get("/api/auth/me").json()["id"]
    changes = {"status": "approved", "role": role, "team_id": team}
    if coached is not None:
        changes["coached_team_ids"] = coached
    response = admin.patch(f"/api/users/{me}", json=changes)
    assert response.status_code == 200, response.text
    return client


def send(client, team="femenino", text="Mañana traed el uniforme blanco"):
    return client.post("/api/announcements", json={"team_id": team, "text": text})


def test_el_entrenador_escribe_a_su_equipo_y_le_sale_a_las_jugadoras(admin):
    coach = member(admin, "token-coach", "femenino", role="entrenador", coached=["femenino"])
    ana = member(admin, "token-ana", "femenino")
    sent = send(coach)
    assert sent.status_code == 201, sent.text
    assert sent.json()["text"] == "Mañana traed el uniforme blanco" and sent.json()["team_name"]
    pending = ana.get("/api/announcements/pending").json()
    assert [item["id"] for item in pending] == [sent.json()["id"]]
    assert pending[0]["author"]["name"] and pending[0]["author"]["id"]


def test_sale_con_el_personaje_del_entrenador(admin):
    coach = member(admin, "token-coach", "femenino", role="entrenador", coached=["femenino"])
    ana = member(admin, "token-ana", "femenino")
    assert coach.put("/api/profile/character", json=LOOK).status_code == 200
    send(coach)
    author = ana.get("/api/announcements/pending").json()[0]["author"]
    assert author["character"]["hair"] == "coleta"


def test_no_le_sale_a_otros_equipos_ni_a_quien_lo_escribe(admin):
    coach = member(admin, "token-coach", "femenino", role="entrenador", coached=["femenino"])
    luis = member(admin, "token-luis", "masculino")
    send(coach)
    assert luis.get("/api/announcements/pending").json() == []
    assert coach.get("/api/announcements/pending").json() == []


def test_cada_uno_lo_cierra_por_su_cuenta(admin):
    coach = member(admin, "token-coach", "femenino", role="entrenador", coached=["femenino"])
    ana = member(admin, "token-ana", "femenino")
    bea = member(admin, "token-bea", "femenino")
    message_id = send(coach).json()["id"]
    assert ana.post(f"/api/announcements/{message_id}/dismiss").status_code == 204
    assert ana.get("/api/announcements/pending").json() == []
    # A Bea le sigue saliendo, y cerrarlo dos veces no pasa nada.
    assert len(bea.get("/api/announcements/pending").json()) == 1
    assert ana.post(f"/api/announcements/{message_id}/dismiss").status_code == 204


def test_quien_no_es_entrenador_no_puede_escribir(admin):
    ana = member(admin, "token-ana", "femenino")
    assert send(ana).status_code == 403


def test_el_entrenador_solo_escribe_a_sus_equipos_y_el_administrador_a_todos(admin):
    coach = member(admin, "token-coach", "femenino", role="entrenador", coached=["femenino"])
    assert send(coach, team="masculino").status_code == 403
    assert send(admin, team="masculino").status_code == 201


def test_el_texto_no_puede_estar_vacio_ni_pasar_de_280(admin):
    coach = member(admin, "token-coach", "femenino", role="entrenador", coached=["femenino"])
    assert send(coach, text="   ").status_code == 422
    assert send(coach, text="").status_code == 422
    assert send(coach, text="a" * 281).status_code == 422
    assert send(coach, text="a" * 280).status_code == 201
    assert send(coach, team="no-existe").status_code == 422


def test_pasada_una_semana_ya_no_sale(admin, db):  # noqa: F811
    import asyncio

    coach = member(admin, "token-coach", "femenino", role="entrenador", coached=["femenino"])
    ana = member(admin, "token-ana", "femenino")
    message_id = send(coach).json()["id"]
    old = announcements._now() - timedelta(days=announcements.VISIBLE_DAYS + 1)
    loop = asyncio.new_event_loop()  # propio: no depende de que otra prueba haya dejado uno actual
    try:
        loop.run_until_complete(db.announcements.update_one({"id": message_id}, {"$set": {"created_at": old}}))
    finally:
        loop.close()
    assert ana.get("/api/announcements/pending").json() == []


def test_salen_del_mas_antiguo_al_mas_nuevo_y_como_mucho_cinco(admin):
    coach = member(admin, "token-coach", "femenino", role="entrenador", coached=["femenino"])
    ana = member(admin, "token-ana", "femenino")
    ids = [send(coach, text=f"Mensaje {number}").json()["id"] for number in range(7)]
    pending = ana.get("/api/announcements/pending").json()
    assert [item["id"] for item in pending] == ids[: announcements.MAX_PENDING]


def test_el_entrenador_ve_lo_enviado_y_lo_puede_retirar(admin):
    coach = member(admin, "token-coach", "femenino", role="entrenador", coached=["femenino"])
    other = member(admin, "token-other", "masculino", role="entrenador", coached=["masculino"])
    ana = member(admin, "token-ana", "femenino")
    message_id = send(coach).json()["id"]
    sent = coach.get("/api/announcements").json()
    assert [item["id"] for item in sent] == [message_id]
    # La lista trae lo mismo que ve el equipo (quién lo escribió, su personaje y el equipo) para poder abrirlo igual.
    assert sent[0]["author"]["name"] == "Carla Entrenadora" and sent[0]["team_name"]
    # Otro entrenador no lo ve en su lista ni lo puede retirar; una jugadora tampoco ve la lista.
    assert other.get("/api/announcements").json() == []
    assert other.delete(f"/api/announcements/{message_id}").status_code == 403
    assert ana.get("/api/announcements").status_code == 403
    assert coach.delete(f"/api/announcements/{message_id}").status_code == 204
    assert ana.get("/api/announcements/pending").json() == []
    assert coach.delete(f"/api/announcements/{message_id}").status_code == 404


def test_sin_sesion_no_se_puede_nada(db):  # noqa: F811
    anonymous = client_for()
    assert anonymous.get("/api/announcements/pending").status_code == 401
    assert send(anonymous).status_code == 401


def test_un_administrador_sin_equipo_tambien_recibe_los_mensajes_de_otros(admin):
    # Fallo que había: a un administrador sin equipo no le llegaba nada, porque solo se miraba su equipo.
    coach = member(admin, "token-coach", "femenino", role="entrenador", coached=["femenino"])
    other_admin = member(admin, "token-bea", None, role="admin")
    message_id = send(coach).json()["id"]
    pending = other_admin.get("/api/announcements/pending").json()
    assert [item["id"] for item in pending] == [message_id]
    # También el administrador de la configuración, si el mensaje no es suyo; y a quien lo escribe, no.
    assert [item["id"] for item in admin.get("/api/announcements/pending").json()] == [message_id]
    assert coach.get("/api/announcements/pending").json() == []
    # Y recibe los de cualquier equipo.
    other = send(coach, team="femenino").json()["id"]
    masculino = send(admin, team="masculino").json()["id"]
    ids = [item["id"] for item in other_admin.get("/api/announcements/pending").json()]
    assert ids == [message_id, other, masculino]


def test_un_entrenador_recibe_los_de_los_equipos_que_entrena_y_no_los_de_otros(admin):
    coach = member(admin, "token-coach", "femenino", role="entrenador", coached=["femenino", "masculino"])
    boss = member(admin, "token-other", "femenino", role="entrenador", coached=["femenino"])
    message_id = send(boss, team="femenino").json()["id"]
    assert [item["id"] for item in coach.get("/api/announcements/pending").json()] == [message_id]
    luis = member(admin, "token-luis", "masculino")
    assert luis.get("/api/announcements/pending").json() == []
