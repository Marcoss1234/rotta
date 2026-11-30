"""Fase 2 de varios clubs: cada club tiene sus equipos, sus partidos compartidos y sus grupos del ranking."""
import asyncio
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from database import get_db
from server import app
import teams
from teams import ClubStructure, load_club_structure, suggested_name, use_club_structure
from test_auth import client_for, db  # noqa: F401

EXAMPLE = json.loads((Path(__file__).resolve().parents[2] / "tools" / "estructura-ejemplo.json").read_text(encoding="utf-8"))


@pytest.fixture
def club(db):  # noqa: F811
    """Un club con su propia estructura (la de tools/estructura-ejemplo.json), cargada como lo hace get_db."""
    asyncio.run(db.club_settings.insert_one({"id": "club", "structure": EXAMPLE}))

    async def club_db():
        await use_club_structure(db)
        return db

    app.dependency_overrides[get_db] = club_db
    return db


def admin_client():
    return client_for("token-admin")


def test_el_ejemplo_es_una_estructura_valida():
    ClubStructure.model_validate(EXAMPLE)


def test_sin_estructura_guardada_valen_los_equipos_de_serie(db):  # noqa: F811
    response = client_for().get("/api/club/structure")
    assert response.status_code == 200
    assert response.json() == teams.EXAMPLE_STRUCTURE.model_dump()
    assert [team["id"] for team in admin_client().get("/api/teams").json()] == [
        "masculino",
        "femenino",
        "escuela-lm",
        "escuela-mj",
        "playa",
    ]


def test_la_estructura_es_publica_como_los_colores(club):
    response = client_for().get("/api/club/structure")
    assert response.status_code == 200
    data = response.json()
    assert [team["id"] for team in data["teams"]] == ["alevin-a", "alevin-b", "cadete", "senior", "playa"]
    assert data["shared_matches"] == [["alevin-a", "alevin-b"]]
    assert [group["id"] for group in data["groups"]] == ["alevin", "cadete", "senior"]


def test_los_equipos_son_los_del_club(club):
    admin = admin_client()
    assert admin.get("/api/teams").json()[2] == {"id": "cadete", "name": "Cadete Femenino"}
    assert admin.get("/api/players?team_id=cadete").status_code == 200
    # Los equipos de serie ya no existen en este club.
    assert admin.get("/api/players?team_id=masculino").status_code == 422
    assert admin.get("/api/matches?team_id=masculino").status_code == 422


def test_el_chat_tiene_los_canales_del_club(club):
    admin = admin_client()
    channels = [channel["id"] for channel in admin.get("/api/chat/channels").json()]
    assert channels == ["general", "alevin-a", "alevin-b", "cadete", "senior", "playa", "familia"]
    assert admin.get("/api/chat/channels/cadete/messages").status_code == 200
    assert admin.get("/api/chat/channels/masculino/messages").status_code == 422


def test_el_horario_de_serie_es_el_del_club(club):
    schedules = admin_client().get("/api/schedules").json()
    assert set(schedules) == {"alevin-a", "alevin-b", "cadete", "senior", "playa"}
    assert schedules["cadete"]["sessions"] == [
        {"days": [0, 2], "start": "18:15", "end": "19:45"},
        {"days": [4], "start": "17:30", "end": "19:00"},
    ]
    assert schedules["playa"]["sessions"] == [{"days": [5], "start": None, "end": None}]


def test_los_grupos_del_ranking_son_los_del_club(club):
    admin = admin_client()
    # Los grupos salen a quien entrena sus equipos (ser admin no basta para ver las notas).
    me = admin.get("/api/auth/me").json()["id"]
    teams = [team["id"] for team in admin.get("/api/club/structure").json()["teams"]]
    assert admin.patch(f"/api/users/{me}", json={"coached_team_ids": teams}).status_code == 200
    assert [group["id"] for group in admin.get("/api/ranking/groups").json()] == ["alevin", "cadete", "senior"]
    assert admin.get("/api/ranking?group_id=alevin").status_code == 200
    assert admin.get("/api/ranking?group_id=escuela").status_code == 422


def test_una_estructura_guardada_que_no_vale_no_rompe_el_club(db):  # noqa: F811
    asyncio.run(db.club_settings.insert_one({"id": "club", "structure": {"teams": []}}))
    assert asyncio.run(load_club_structure(db)) == teams.DEFAULT_STRUCTURE


@pytest.mark.parametrize(
    "change, message",
    [
        (lambda data: data["teams"].append(dict(data["teams"][0])), "mismo código"),
        (lambda data: data["teams"][0].update(id="general"), "general"),
        (lambda data: data["groups"][0]["teams"].append("inventado"), "no son del club"),
        (lambda data: data["shared_matches"].append(["cadete", "inventado"]), "equipos del club"),
        (lambda data: data["teams"][0].update(id="Con Espacios"), "pattern"),
        (lambda data: data["teams"][0]["schedule"].append({"days": [0], "start": "10:00", "end": "11:00"}), "un horario"),
    ],
)
def test_estructuras_mal_hechas_no_valen(change, message):
    data = json.loads(json.dumps(EXAMPLE))
    change(data)
    with pytest.raises(ValidationError, match=message):
        ClubStructure.model_validate(data)


def test_un_club_sin_configurar_no_tiene_los_equipos_del_tnt():
    neutral = teams.NEUTRAL
    assert [team.name for team in neutral.teams] == ["Primer equipo"] and neutral.groups == []


def test_el_nombre_sale_de_la_categoria_el_sexo_y_la_letra():
    assert suggested_name("cadete", "femenino", "A") == "Cadete Femenino A"
    assert suggested_name("senior", "mixto", beach=True) == "Sénior Mixto Playa"
    assert suggested_name() == "Equipo"


NEW_STRUCTURE = {
    "teams": [
        {"id": "masculino", "name": "Sénior Masculino", "category": "senior", "gender": "masculino", "schedule": [{"days": [1, 3]}]},
        {"id": "femenino", "name": "Sénior Femenino", "category": "senior", "gender": "femenino", "schedule": [{"days": [1, 3]}]},
        {"id": "escuela-lm", "name": "Escuela", "category": "escuela", "schedule": [{"days": [0, 2]}]},
        {"id": "escuela-mj", "name": "Escuela 2", "category": "escuela", "schedule": [{"days": [1, 3]}]},
        {"id": "playa", "name": "Playa", "beach": True, "schedule": [{"days": [5]}]},
        {"id": "cadete-f-a", "name": "Cadete Femenino A", "category": "cadete", "gender": "femenino", "letter": "A", "schedule": [{"days": [0, 2], "start": "17:00", "end": "18:30"}]},
    ],
    "groups": [{"id": "cadete", "name": "Cadete", "teams": ["cadete-f-a"], "ranking_visibility": "podio"}],
}


def test_el_responsable_guarda_los_equipos_del_club(db):  # noqa: F811
    admin = admin_client()
    response = admin.put("/api/club/structure", json=NEW_STRUCTURE)
    assert response.status_code == 200, response.text
    saved = asyncio.run(load_club_structure(db)).model_dump()
    assert saved["teams"][-1]["name"] == "Cadete Femenino A" and saved["teams"][-1]["letter"] == "A"
    assert saved["groups"][0]["ranking_visibility"] == "podio"


def test_no_se_quita_un_equipo_con_gente(db):  # noqa: F811
    admin = admin_client()
    assert admin.post("/api/players", json={"team_id": "playa", "name": "Ana", "position": "Receptor"}).status_code == 201
    without_beach = {**NEW_STRUCTURE, "teams": [team for team in NEW_STRUCTURE["teams"] if team["id"] != "playa"]}
    response = admin.put("/api/club/structure", json=without_beach)
    assert response.status_code == 409 and "Playa" in response.json()["detail"]


def test_solo_el_responsable_cambia_los_equipos(db):  # noqa: F811
    player = client_for("token-ana")
    assert player.put("/api/club/structure", json=NEW_STRUCTURE).status_code == 403


def test_una_estructura_que_no_vale_no_se_guarda(db):  # noqa: F811
    admin = admin_client()
    bad = {**NEW_STRUCTURE, "teams": [{**NEW_STRUCTURE["teams"][0], "letter": "ab"}]}
    assert admin.put("/api/club/structure", json=bad).status_code == 422
