"""Administrador que también entrena (auditoría de roles, 05-12-2026): sale como entrenador en la pizarra y en su perfil."""
import asyncio

from test_auth import db  # noqa: F401
from test_boards import admin, member  # noqa: F401


def set_coached(db, user_id, team_ids):
    # Un bucle propio, cerrado al terminar: asyncio.run() dejaría la hebra sin bucle actual y otras pruebas que lo piden
    # (test_announcements usa asyncio.get_event_loop()) fallarían según el orden en que se ejecuten.
    loop = asyncio.new_event_loop()
    try:
        loop.run_until_complete(db.users.update_one({"id": user_id}, {"$set": {"coached_team_ids": team_ids}}))
    finally:
        loop.close()


def coach_names(client):
    return sorted(item["name"] for item in client.get("/api/coaches").json())


def test_el_admin_que_entrena_sale_como_entrenador_en_la_pizarra(admin):
    member(admin, "token-ana", role="admin", team=None, coached_team_ids=["masculino"])
    listed = admin.get("/api/coaches").json()
    assert [item["name"] for item in listed] == ["Ana"]
    assert listed[0]["id"].startswith("coach-") and listed[0]["team_id"] == "entrenadores"
    assert listed[0]["coach"] is True and listed[0]["position"] == "Entrenador"


def test_el_admin_sin_equipos_no_sale_como_entrenador(admin):
    member(admin, "token-ana", role="admin", team=None, coached_team_ids=[])
    assert coach_names(admin) == []  # ni el administrador principal, que no entrena nada


def test_los_entrenadores_siguen_saliendo_y_sin_duplicados(admin):
    member(admin, "token-ana", role="entrenador", team="masculino", coached_team_ids=[])
    member(admin, "token-luis", role="admin", team="femenino", also_plays=True, coached_team_ids=["femenino", "masculino"])
    assert coach_names(admin) == ["Ana", "Luis"]


def test_quien_no_es_personal_no_sale_aunque_tenga_equipos_guardados(admin, db):  # noqa: F811
    player = member(admin, "token-ana", role="jugador", team="masculino")
    user_id = player.get("/api/auth/me").json()["id"]
    set_coached(db, user_id, ["masculino"])
    assert coach_names(admin) == []


def test_el_perfil_del_admin_que_entrena_muestra_sus_equipos(admin):
    boss = member(admin, "token-ana", role="admin", team=None, coached_team_ids=["masculino", "femenino"])
    coach = member(admin, "token-luis", role="entrenador", team="masculino", coached_team_ids=["masculino", "femenino"])
    boss_names = boss.get("/api/profile").json()["coached_team_names"]
    assert len(boss_names) == 2 and all(boss_names)
    assert sorted(boss_names) == sorted(coach.get("/api/profile").json()["coached_team_names"])


def test_el_perfil_del_admin_sin_equipos_y_del_jugador_no_enseña_equipos_entrenados(admin, db):  # noqa: F811
    boss = member(admin, "token-ana", role="admin", team=None, coached_team_ids=[])
    player = member(admin, "token-luis", role="jugador", team="masculino")
    user_id = player.get("/api/auth/me").json()["id"]
    set_coached(db, user_id, ["masculino"])
    assert boss.get("/api/profile").json()["coached_team_names"] == []
    assert player.get("/api/profile").json()["coached_team_names"] == []
