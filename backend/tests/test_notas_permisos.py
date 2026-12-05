"""Permisos de las notas del ranking desde la API (decisión D24: solo el jugador y los entrenadores de su equipo).

Cubre dos fallos de la auditoría administrador-entrenador (05-12-2026):
- la copia de seguridad descargable llevaba TODAS las notas y comentarios a cualquier administrador;
- los permisos de notas salían de `coached_team_ids` sin mirar el rol: un jugador o una familia con equipos entrenados
  (puestos por la API) podía puntuar."""
import asyncio
import json

import pytest

from test_auth import db  # noqa: F401
from test_ranking import ALL_EIGHT, add_player, admin, groups_rated, history_status, member, publish, rate, rate_ok  # noqa: F401


def backup(client):
    response = client.get("/api/admin/backup")
    assert response.status_code == 200, response.text
    return response.text, json.loads(response.text)


def test_el_admin_que_no_entrena_no_se_lleva_las_notas_en_la_copia(admin):
    rate_ok(admin, add_player(admin, "Lola"), ALL_EIGHT, comment="Privado-X")
    other = member(admin, "token-ana", role="admin", team=None, coached=[])
    text, data = backup(other)
    assert "Privado-X" not in text
    assert data["collections"]["ratings"] == []
    assert data["counts"]["ratings"] == 0


def test_el_admin_que_entrena_solo_se_lleva_las_notas_de_sus_equipos(admin):
    rate_ok(admin, add_player(admin, "Lola", team="masculino"), ALL_EIGHT, comment="Del-masculino")
    rate_ok(admin, add_player(admin, "Marta", team="femenino"), ALL_EIGHT, group="femenino", comment="Del-femenino")
    coach = member(admin, "token-ana", role="admin", team=None, coached=["femenino"])
    text, data = backup(coach)
    assert "Del-femenino" in text and "Del-masculino" not in text
    assert [item["comment"] for item in data["collections"]["ratings"]] == ["Del-femenino"]


def test_la_copia_de_quien_entrena_todo_sigue_completa(admin):
    rate_ok(admin, add_player(admin, "Lola", team="masculino"), ALL_EIGHT, comment="Del-masculino")
    rate_ok(admin, add_player(admin, "Marta", team="femenino"), ALL_EIGHT, group="femenino", comment="Del-femenino")
    _, data = backup(admin)
    assert data["counts"]["ratings"] == 2


def test_el_resto_de_la_copia_no_cambia_para_el_admin_que_no_entrena(admin):
    admin.post("/api/chat/channels/general/messages", json={"text": "Hola"})
    add_player(admin, "Lola")
    other = member(admin, "token-ana", role="admin", team=None, coached=[])
    full = backup(admin)[1]["collections"]
    partial = backup(other)[1]["collections"]
    assert set(full) == set(partial)
    for name in full:
        if name != "ratings":
            assert len(full[name]) == len(partial[name]), name
    assert partial["chat_messages"] and partial["players"]


def stale_staff_rights(db, client, teams):  # noqa: F811
    """Simula datos que ya existían o puestos sin pasar por la pantalla: equipos entrenados en una cuenta que no es de personal."""
    user_id = client.get("/api/auth/me").json()["id"]
    asyncio.run(db.users.update_one({"id": user_id}, {"$set": {"coached_team_ids": teams}}))


@pytest.mark.parametrize("role", ["jugador", "familia"])
def test_quien_no_es_personal_no_puntua_aunque_tenga_equipos_entrenados(admin, db, role):  # noqa: F811
    player = add_player(admin, "Lola")
    rate_ok(admin, player, ALL_EIGHT, comment="Privado")
    outsider = member(admin, "token-ana", role=role, team="masculino")
    stale_staff_rights(db, outsider, ["masculino", "femenino"])
    assert groups_rated(outsider) == set()
    assert rate(outsider, add_player(admin, "Otra"), ALL_EIGHT).status_code == 403
    assert publish(outsider).status_code == 403
    assert outsider.get("/api/ranking/sheet?group_id=masculino&week=2026-11-30").status_code in (403, 422)
    assert outsider.put("/api/ranking/ratings", json={"group_id": "masculino", "week": "2026-11-30", "player_id": player, "position": "Receptor", "scores": ALL_EIGHT, "comment": ""}).status_code in (403, 422)
    assert history_status(outsider, player) == 403


def test_un_jugador_con_equipos_entrenados_no_ve_las_notas_de_otros(admin, db):  # noqa: F811
    player = add_player(admin, "Lola")
    rate_ok(admin, player, ALL_EIGHT, comment="Privado")
    outsider = member(admin, "token-ana", role="jugador", team="femenino")
    stale_staff_rights(db, outsider, ["masculino"])
    assert history_status(outsider, player) == 403
    entries = outsider.get("/api/ranking?group_id=masculino").json().get("entries", [])
    assert all(not entry.get("detail") for entry in entries)


def test_la_pantalla_de_notas_no_ofrece_grupos_a_quien_no_es_personal(admin, db):  # noqa: F811
    outsider = member(admin, "token-ana", role="jugador", team="masculino")
    stale_staff_rights(db, outsider, ["masculino"])
    groups = outsider.get("/api/ranking/groups").json()
    assert all(group["can_rate"] is False for group in groups)


def test_el_servidor_no_guarda_equipos_entrenados_a_quien_no_es_personal(admin, db):  # noqa: F811
    outsider = member(admin, "token-ana", role="jugador", team="masculino")
    user_id = outsider.get("/api/auth/me").json()["id"]
    response = admin.patch(f"/api/users/{user_id}", json={"coached_team_ids": ["femenino"]})
    assert response.status_code == 200
    assert response.json()["coached_team_ids"] == []
    assert asyncio.run(db.users.find_one({"id": user_id}))["coached_team_ids"] == []


def test_bajar_a_alguien_de_entrenador_le_quita_sus_equipos(admin, db):  # noqa: F811
    coach = member(admin, "token-ana", role="entrenador", team="masculino", coached=["femenino"])
    user_id = coach.get("/api/auth/me").json()["id"]
    assert groups_rated(coach) == {"masculino", "femenino"}
    response = admin.patch(f"/api/users/{user_id}", json={"status": "approved", "role": "jugador", "team_id": "masculino"})
    assert response.status_code == 200
    assert response.json()["coached_team_ids"] == []
    assert groups_rated(coach) == set()


def test_el_entrenador_y_el_admin_que_entrena_conservan_sus_permisos(admin):
    coach = member(admin, "token-ana", role="entrenador", team="masculino", coached=["femenino"])
    assert groups_rated(coach) == {"masculino", "femenino"}
    boss = member(admin, "token-luis", role="admin", team=None, coached=["escuela-lm"])
    assert groups_rated(boss) == {"escuela"}
