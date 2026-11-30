import asyncio
from datetime import date, timedelta

import pytest

import ranking
from test_auth import client_for, db  # noqa: F401


@pytest.fixture(autouse=True)
def reset_indexes(monkeypatch):
    monkeypatch.setattr(ranking, "_indexes_ready", False)


COACHED = ["masculino", "femenino", "escuela-lm", "escuela-mj"]


def set_coached(client, teams):
    me = client.get("/api/auth/me").json()["id"]
    response = client.patch(f"/api/users/{me}", json={"coached_team_ids": teams})
    assert response.status_code == 200, response.text


# Para puntuar hay que entrenar el equipo, también siendo administrador.
@pytest.fixture
def admin(db):  # noqa: F811
    client = client_for("token-admin")
    set_coached(client, COACHED)
    return client


def member(admin, token="token-ana", role="jugador", team="masculino", coached=None):
    client = client_for(token)
    me = client.get("/api/auth/me").json()
    body = {"status": "approved", "role": role, "team_id": team}
    if coached is not None:
        body["coached_team_ids"] = coached
    response = admin.patch(f"/api/users/{me['id']}", json=body)
    assert response.status_code == 200, response.text
    return client


def week(offset=0):
    return (ranking._current_monday() - timedelta(weeks=offset)).isoformat()


def add_player(admin, name, position="Receptor", team="masculino"):
    response = admin.post("/api/players", json={"team_id": team, "name": name, "position": position})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def rate(client, player_id, scores, position="Receptor", offset=0, group="masculino", comment=""):
    return client.put(
        "/api/ranking/ratings",
        json={
            "group_id": group,
            "week": week(offset),
            "player_id": player_id,
            "position": position,
            "scores": scores,
            "comment": comment,
        },
    )


def rate_ok(client, *args, **kwargs):
    response = rate(client, *args, **kwargs)
    assert response.status_code == 200, response.text
    return response.json()["rating"]


def publish(client, offset=0, group="masculino"):
    return client.post("/api/ranking/publish", json={"group_id": group, "week": week(offset)})


def publish_ok(client, *args, **kwargs):
    response = publish(client, *args, **kwargs)
    assert response.status_code == 200, response.text


def table(client, group="masculino"):
    response = client.get(f"/api/ranking?group_id={group}")
    assert response.status_code == 200, response.text
    return response.json()


def with_visibility(monkeypatch, value):
    """El club decide qué ven los compañeros del ranking (de serie, «nada»)."""
    original = ranking.groups
    monkeypatch.setattr(ranking, "groups", lambda: {key: {**group, "ranking_visibility": value} for key, group in original().items()})


def history_status(client, player_id, group="masculino"):
    return client.get(f"/api/ranking/players/{player_id}?group_id={group}").status_code


ALL_EIGHT = {skill["id"]: 8 for skill in ranking.SKILLS}


def test_cada_posicion_suma_cien():
    for position, weights in ranking.WEIGHTS.items():
        if position != "Sin definir":
            assert sum(weights.values()) == 100, position


def test_el_colocador_depende_sobre_todo_de_la_colocacion():
    scores = {"saque": 6, "recepcion": 5, "antebrazo": 6, "colocacion": 9, "ataque": 4, "bloqueo": 6}
    assert ranking.overall_of("Colocador", scores) == 75


def test_el_libero_no_arrastra_ceros():
    assert ranking.overall_of("Líbero", {"recepcion": 8.5, "antebrazo": 8, "colocacion": 6}) == 79.2


def test_una_habilidad_sin_nota_reparte_su_peso():
    assert ranking.overall_of("Líbero", {"recepcion": 8, "antebrazo": 8}) == 80


def test_sin_definir_es_la_media():
    assert ranking.overall_of("Sin definir", {"saque": 6, "ataque": 8}) == 70


def test_al_libero_no_se_le_puede_poner_ataque(admin):
    player = add_player(admin, "Lola", "Líbero")
    assert rate(admin, player, {"ataque": 5}, position="Líbero").status_code == 422


@pytest.mark.parametrize("score", [0, 10.5, 7.3])
def test_notas_fuera_de_escala(admin, score):
    assert rate(admin, add_player(admin, "Lola"), {"saque": score}).status_code == 422


def test_comentario_sin_notas_no_vale(admin):
    assert rate(admin, add_player(admin, "Lola"), {}, comment="Bien").status_code == 422


def test_semana_que_no_es_lunes_o_futura(admin):
    player = add_player(admin, "Lola")
    body = {"group_id": "masculino", "player_id": player, "position": "Receptor", "scores": {"saque": 7}}
    martes = (ranking._current_monday() + timedelta(days=1)).isoformat()
    assert admin.put("/api/ranking/ratings", json={**body, "week": martes}).status_code == 422
    assert rate(admin, player, {"saque": 7}, offset=-1).status_code == 422


def test_el_borrador_no_se_ve_hasta_publicar(admin):
    player = add_player(admin, "Lola")
    rate_ok(admin, player, ALL_EIGHT)
    assert table(admin)["entries"] == []
    publish_ok(admin)
    result = table(admin)
    assert result["week"] == week()
    assert [(entry["name"], entry["rank"], entry["overall"]) for entry in result["entries"]] == [("Lola", 1, 80)]


def test_no_se_publica_una_semana_vacia(admin):
    assert publish(admin).status_code == 422


def history(client, player_id, group="masculino"):
    response = client.get(f"/api/ranking/players/{player_id}?group_id={group}")
    assert response.status_code == 200, response.text
    return response.json()["weeks"]


def test_el_jugador_no_ve_las_notas_de_otros(admin, monkeypatch):
    other = add_player(admin, "Lola")
    ana = member(admin)
    rate_ok(admin, other, ALL_EIGHT, comment="Privado")
    publish_ok(admin)
    # De serie no ve ni la fila de otro; con «nota» ve la nota global, pero nunca el detalle ni el comentario.
    assert table(ana)["entries"] == []
    with_visibility(monkeypatch, "nota")
    entry = table(ana)["entries"][0]
    assert entry["overall"] == 80 and entry["detail"] is False
    assert "scores" not in entry and "comment" not in entry
    assert history_status(ana, other) == 403


def test_el_borrador_no_se_ve(admin, db):  # noqa: F811
    ana = member(admin)
    mine = asyncio.run(db.players.find_one({"user_id": ana.get("/api/auth/me").json()["id"]}))["id"]
    rate_ok(admin, mine, ALL_EIGHT)
    assert history(ana, mine) == []


def test_las_notas_solo_las_ven_sus_entrenadores(admin):
    other = add_player(admin, "Lola")
    rate_ok(admin, other, ALL_EIGHT, comment="Privado")
    publish_ok(admin)
    own_coach = member(admin, "token-ana", role="entrenador", team="masculino")
    other_coach = member(admin, "token-luis", role="entrenador", team="femenino")
    assert history(admin, other)[0]["comment"] == "Privado"
    assert history(own_coach, other)[0]["comment"] == "Privado"
    assert history_status(other_coach, other) == 403
    assert table(other_coach)["entries"] == []


def test_el_jugador_ve_su_ficha_publicada(admin, db):  # noqa: F811
    ana = member(admin)
    me = ana.get("/api/auth/me").json()["id"]
    mine = asyncio.run(db.players.find_one({"user_id": me}))["id"]
    rate_ok(admin, mine, ALL_EIGHT, offset=1, comment="Sigue así")
    publish_ok(admin, offset=1)
    rate_ok(admin, mine, ALL_EIGHT, comment="Aún en borrador")
    assert table(ana)["my_player_id"] == mine
    weeks = ana.get(f"/api/ranking/players/{mine}?group_id=masculino").json()["weeks"]
    assert [(item["week"], item["comment"]) for item in weeks] == [(week(1), "Sigue así")]


def test_el_entrenador_solo_puntua_su_equipo(admin):
    player = add_player(admin, "Lola", team="femenino")
    coach = member(admin, role="entrenador", team="masculino")
    assert rate(coach, player, ALL_EIGHT, group="femenino").status_code == 403
    assert coach.get(f"/api/ranking/sheet?group_id=femenino&week={week()}").status_code == 403


def groups_rated(client):
    return {group["id"] for group in client.get("/api/ranking/groups").json() if group["can_rate"]}


def test_raul_pone_notas_al_femenino_y_al_masculino(admin):
    raul = member(admin, role="entrenador", team="masculino", coached=["femenino"])
    assert groups_rated(raul) == {"masculino", "femenino"}
    assert rate(raul, add_player(admin, "Lola"), ALL_EIGHT).status_code == 200
    assert rate(raul, add_player(admin, "Mar", team="femenino"), ALL_EIGHT, group="femenino").status_code == 200
    assert rate(raul, add_player(admin, "Nino", team="escuela-lm"), ALL_EIGHT, group="escuela").status_code == 403


def test_david_solo_pone_notas_a_la_escuela(admin):
    david = member(admin, role="entrenador", team="escuela-lm", coached=["escuela-mj"])
    assert groups_rated(david) == {"escuela"}
    assert rate(david, add_player(admin, "Nino", team="escuela-mj"), ALL_EIGHT, group="escuela").status_code == 200
    assert rate(david, add_player(admin, "Lola"), ALL_EIGHT).status_code == 403
    assert publish(david).status_code == 403


def test_david_siendo_administrador_tampoco_se_sale_de_la_escuela(admin):
    david = member(admin, role="admin", team="escuela-lm", coached=["escuela-lm", "escuela-mj"])
    assert groups_rated(david) == {"escuela"}
    assert rate(david, add_player(admin, "Lola"), ALL_EIGHT).status_code == 403


@pytest.mark.parametrize("team", ["masculino", None])
def test_ser_administrador_no_da_permiso_para_poner_notas(admin, team):
    other = member(admin, role="admin", team=team, coached=[])
    player = add_player(admin, "Lola")
    assert groups_rated(other) == set()
    assert rate(other, player, ALL_EIGHT).status_code == 403
    assert publish(other).status_code == 403
    assert other.get(f"/api/ranking/sheet?group_id=masculino&week={week()}").status_code == 403


def test_el_administrador_que_no_entrena_no_ve_las_notas(admin):
    other = member(admin, role="admin", team="femenino", coached=[])
    player = add_player(admin, "Lola")
    rate_ok(admin, player, ALL_EIGHT, comment="Privado")
    publish_ok(admin)
    assert history_status(other, player) == 403
    assert table(other)["entries"] == []


def test_equipos_que_entrena_cuentan(admin):
    player = add_player(admin, "Lola", team="femenino")
    coach = member(admin, role="entrenador", team="masculino", coached=["femenino"])
    assert rate(coach, player, ALL_EIGHT, group="femenino").status_code == 200
    groups = coach.get("/api/ranking/groups").json()
    assert {group["id"] for group in groups if group["can_rate"]} == {"masculino", "femenino"}


def test_el_jugador_no_pone_notas(admin):
    player = add_player(admin, "Lola")
    ana = member(admin)
    assert rate(ana, player, ALL_EIGHT).status_code == 403
    assert publish(ana).status_code == 403
    assert ana.get(f"/api/ranking/sheet?group_id=masculino&week={week()}").status_code == 403


def test_la_visibilidad_del_grupo_decide_que_ven_los_companeros(admin, monkeypatch):
    names = ["Uno", "Dos", "Tres", "Cuatro"]
    for index, name in enumerate(names):
        rate_ok(admin, add_player(admin, name), {"saque": 9 - index})
    publish_ok(admin)
    nino = member(admin, team="escuela-lm")
    # Con «nada» solo le sale su grupo; los demás no le enseñarían nada.
    assert [group["id"] for group in nino.get("/api/ranking/groups").json()] == ["escuela"]
    assert table(nino)["entries"] == [] and table(nino)["visibility"] == "nada"
    with_visibility(monkeypatch, "podio")
    assert [group["id"] for group in nino.get("/api/ranking/groups").json()] == ["masculino", "femenino", "escuela"]
    seen = table(nino)["entries"]
    assert [entry["name"] for entry in seen] == names[:3]
    assert all(entry["overall"] is None and entry["week_overall"] is None for entry in seen)
    with_visibility(monkeypatch, "puesto")
    seen = table(nino)["entries"]
    assert [entry["rank"] for entry in seen] == [1, 2, 3, 4] and all(entry["overall"] is None for entry in seen)
    with_visibility(monkeypatch, "nota")
    assert [entry["overall"] is not None for entry in table(nino)["entries"]] == [True] * 4


def test_cada_uno_ve_su_puesto_y_su_nota(admin, db):  # noqa: F811
    rate_ok(admin, add_player(admin, "Lola"), {"saque": 9})
    ana = member(admin)
    mine = asyncio.run(db.players.find_one({"user_id": ana.get("/api/auth/me").json()["id"]}))["id"]
    rate_ok(admin, mine, {"saque": 7})
    publish_ok(admin)
    [entry] = table(ana)["entries"]
    assert entry["player_id"] == mine and entry["rank"] == 2 and entry["overall"] == 70 and entry["detail"] is True
    assert history(ana, mine)[0]["overall"] == 70


def test_ver_otro_equipo_no_deja_puntuarlo(admin):
    lola = add_player(admin, "Lola")
    coach = member(admin, role="entrenador", team="femenino")
    groups = {group["id"]: group["can_rate"] for group in coach.get("/api/ranking/groups").json()}
    # De serie («nada») el resto de grupos no le enseñaría nada: solo sale el suyo.
    assert groups == {"femenino": True}
    assert rate(coach, lola, ALL_EIGHT).status_code == 403
    assert publish(coach).status_code == 403


def test_las_familias_no_ven_el_ranking(admin):
    family = member(admin, role="familia")
    assert family.get("/api/ranking?group_id=masculino").status_code == 403
    assert family.get("/api/ranking/groups").json() == []
    assert family.get("/api/ranking/players/cualquiera?group_id=masculino").status_code == 403


def test_playa_no_tiene_ranking(admin):
    surfer = member(admin, team="playa")
    assert "playa" not in [group["id"] for group in surfer.get("/api/ranking/groups").json()]
    assert admin.get("/api/ranking?group_id=playa").status_code == 422


def test_las_dos_escuelas_comparten_ranking(admin, monkeypatch):
    lunes = add_player(admin, "Lunes", team="escuela-lm")
    martes = add_player(admin, "Martes", team="escuela-mj")
    rate_ok(admin, lunes, {"saque": 9}, group="escuela")
    rate_ok(admin, martes, {"saque": 7}, group="escuela")
    publish_ok(admin, group="escuela")
    assert [entry["name"] for entry in table(admin, "escuela")["entries"]] == ["Lunes", "Martes"]
    with_visibility(monkeypatch, "puesto")
    student = member(admin, team="escuela-mj")
    assert [entry["name"] for entry in table(student, "escuela")["entries"]] == ["Lunes", "Martes"]


def test_el_entrenador_de_una_escuela_solo_ve_y_puntua_a_los_suyos(admin):
    lunes = add_player(admin, "Lunes", team="escuela-lm")
    martes = add_player(admin, "Martes", team="escuela-mj")
    rate_ok(admin, lunes, {"saque": 9}, group="escuela")
    rate_ok(admin, martes, {"saque": 7}, group="escuela")
    publish_ok(admin, group="escuela")
    coach = member(admin, "token-luis", role="entrenador", team="escuela-lm")
    assert rate(coach, martes, {"saque": 5}, group="escuela").status_code == 404
    sheet = coach.get(f"/api/ranking/sheet?group_id=escuela&week={week()}").json()
    assert [row["name"] for row in sheet["rows"]] == ["Lunes"]
    assert [entry["name"] for entry in table(coach, "escuela")["entries"]] == ["Lunes"]
    assert history_status(coach, martes, "escuela") == 403


def test_la_posicion_de_la_semana_decide_la_formula(admin):
    sergio = add_player(admin, "Sergio", "Colocador")
    scores = {"colocacion": 9, "ataque": 5}
    assert rate_ok(admin, sergio, scores, position="Colocador")["overall"] == 86.7
    assert rate_ok(admin, sergio, scores, position="Opuesto")["overall"] == 53.6


def test_cambiar_la_ficha_no_cambia_el_pasado(admin):
    sergio = add_player(admin, "Sergio", "Colocador")
    rate_ok(admin, sergio, {"colocacion": 9, "ataque": 5}, position="Colocador")
    publish_ok(admin)
    admin.patch(f"/api/players/{sergio}", json={"position": "Opuesto"})
    entry = table(admin)["entries"][0]
    assert (entry["position"], entry["overall"]) == ("Colocador", 86.7)


def table_month(client, group="masculino"):
    response = client.get(f"/api/ranking?group_id={group}&period=month")
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture
def november(monkeypatch):
    """Lunes 23 de noviembre: las semanas 0 a 3 son de noviembre y la 4 (26 de octubre), del mes anterior."""
    monkeypatch.setattr(ranking, "_current_monday", lambda: date(2026, 11, 23))


def test_la_semana_es_solo_la_nota_de_la_ultima_publicada(admin):
    lola, nora = add_player(admin, "Lola"), add_player(admin, "Nora")
    rate_ok(admin, lola, {"saque": 10}, offset=1)
    rate_ok(admin, nora, {"saque": 5}, offset=1)
    publish_ok(admin, offset=1)
    rate_ok(admin, lola, {"saque": 6})
    rate_ok(admin, nora, {"saque": 8})
    publish_ok(admin)
    # Sin media: Lola venía de un 100, pero esta semana manda el 80 de Nora.
    result = table(admin)
    assert result["period"] == "week"
    assert [(entry["name"], entry["overall"], entry["provisional"]) for entry in result["entries"]] == [("Nora", 80, False), ("Lola", 60, False)]


def test_en_la_semana_solo_salen_los_puntuados_esa_semana(admin):
    lola = add_player(admin, "Lola")
    rate_ok(admin, lola, {"saque": 8}, offset=1)
    publish_ok(admin, offset=1)
    rate_ok(admin, add_player(admin, "Nora"), {"saque": 5})
    publish_ok(admin)
    assert [entry["name"] for entry in table(admin)["entries"]] == ["Nora"]


def test_las_semanas_sin_publicar_no_cuentan(admin):
    lola = add_player(admin, "Lola")
    rate_ok(admin, lola, {"saque": 8}, offset=1)
    publish_ok(admin, offset=1)
    rate_ok(admin, lola, {"saque": 2})
    assert table(admin)["entries"][0]["overall"] == 80


def test_el_mes_es_la_media_de_sus_semanas(admin, november):
    lola = add_player(admin, "Lola")
    rate_ok(admin, lola, {"saque": 1}, offset=4)  # Octubre: no cuenta para noviembre.
    publish_ok(admin, offset=4)
    for offset, score in ((2, 6), (1, 8), (0, 10)):
        rate_ok(admin, lola, {"saque": score}, offset=offset)
        publish_ok(admin, offset=offset)
    result = table_month(admin)
    assert (result["period"], result["month_label"], result["weeks"]) == ("month", "noviembre 2026", 3)
    assert result["entries"][0]["overall"] == 80


def test_en_el_mes_una_sola_semana_cuenta_con_diez_menos(admin, november):
    lola, nora = add_player(admin, "Lola"), add_player(admin, "Nora")
    rate_ok(admin, lola, {"saque": 9}, offset=1)
    rate_ok(admin, nora, {"saque": 7}, offset=1)
    publish_ok(admin, offset=1)
    first = table_month(admin)["entries"]
    assert [(entry["name"], entry["overall"], entry["provisional"]) for entry in first] == [("Lola", 90, False), ("Nora", 70, False)]

    rate_ok(admin, nora, {"saque": 7})
    publish_ok(admin)
    result = table_month(admin)
    # Lola solo tiene 1 de las 2 semanas del mes: sale igual, con 10 puntos menos y la marca de provisional.
    assert [(entry["name"], entry["overall"], entry["provisional"]) for entry in result["entries"]] == [("Lola", 80, True), ("Nora", 70, False)]
    assert result["pending"] == []


def test_en_el_mes_una_sola_semana_no_gana_a_quien_tiene_mas(admin, november):
    lola = add_player(admin, "Lola")
    nora = add_player(admin, "Nora")
    rate_ok(admin, nora, {"saque": 8}, offset=1)
    publish_ok(admin, offset=1)
    rate_ok(admin, nora, {"saque": 8})
    rate_ok(admin, lola, {"saque": 8.5})
    publish_ok(admin)
    # En la semana Lola va primera (85), pero en el mes, con una sola semana, se queda en 75 y Nora (80) va delante.
    assert [entry["name"] for entry in table(admin)["entries"]] == ["Lola", "Nora"]
    assert [entry["name"] for entry in table_month(admin)["entries"]] == ["Nora", "Lola"]


def test_flechas_de_subida_y_bajada(admin):
    lola, nora = add_player(admin, "Lola"), add_player(admin, "Nora")
    for player, score in ((lola, 8), (nora, 6)):
        rate_ok(admin, player, {"saque": score}, offset=1)
    publish_ok(admin, offset=1)
    assert table(admin)["has_previous"] is False
    for player, score in ((lola, 6), (nora, 10)):
        rate_ok(admin, player, {"saque": score})
    publish_ok(admin)
    result = table(admin)
    assert result["has_previous"] is True
    assert [(entry["name"], entry["movement"]) for entry in result["entries"]] == [("Nora", 1), ("Lola", -1)]


def test_el_mes_empieza_de_cero(admin, november):
    lola = add_player(admin, "Lola")
    rate_ok(admin, lola, {"saque": 10}, offset=4)
    publish_ok(admin, offset=4)
    rate_ok(admin, lola, {"saque": 6}, offset=3)
    publish_ok(admin, offset=3)
    result = table_month(admin)
    assert (result["weeks"], result["has_previous"], result["entries"][0]["overall"]) == (1, False, 60)


def test_misma_media_mismo_puesto(admin):
    lola, nora, zoe = add_player(admin, "Lola"), add_player(admin, "Nora"), add_player(admin, "Zoe")
    rate_ok(admin, lola, {"saque": 8})
    rate_ok(admin, nora, {"saque": 8})
    rate_ok(admin, zoe, {"saque": 6})
    publish_ok(admin)
    assert [(entry["name"], entry["rank"]) for entry in table(admin)["entries"]] == [("Lola", 1), ("Nora", 1), ("Zoe", 3)]


def test_corregir_tras_publicar_recalcula(admin):
    lola = add_player(admin, "Lola")
    rate_ok(admin, lola, {"saque": 8})
    publish_ok(admin)
    rate_ok(admin, lola, {"saque": 9})
    assert table(admin)["entries"][0]["overall"] == 90


def test_sin_notas_queda_sin_puntuar(admin):
    lola = add_player(admin, "Lola")
    rate_ok(admin, lola, {"saque": 8})
    assert rate_ok(admin, lola, {}) is None
    row = admin.get(f"/api/ranking/sheet?group_id=masculino&week={week()}").json()["rows"][0]
    assert row["rating"] is None


def test_la_hoja_trae_la_posicion_de_la_ficha_y_los_borradores(admin):
    sergio = add_player(admin, "Sergio", "Colocador")
    rate_ok(admin, sergio, {"colocacion": 9}, position="Opuesto", comment="Hoy de opuesto")
    sheet = admin.get(f"/api/ranking/sheet?group_id=masculino&week={week()}").json()
    assert sheet["published"] is False
    row = sheet["rows"][0]
    assert (row["position"], row["rating"]["position"], row["rating"]["comment"]) == ("Colocador", "Opuesto", "Hoy de opuesto")


def test_jugador_de_otro_equipo_no_se_puntua(admin):
    lola = add_player(admin, "Lola", team="femenino")
    assert rate(admin, lola, ALL_EIGHT).status_code == 404


def test_ser_administrador_no_da_permisos_sobre_las_notas(admin):
    # Ni siquiera el principal (ADMIN_EMAILS): solo puntúa quien entrena el equipo.
    set_coached(admin, [])
    assert groups_rated(admin) == set()
    assert rate(admin, add_player(admin, "Nino", team="escuela-lm"), ALL_EIGHT, group="escuela").status_code == 403


def test_el_admin_da_los_premios_de_una_semana_pasada_que_se_quedo_sin_ellos(admin, db, monkeypatch):  # noqa: F811
    import honors

    monkeypatch.setattr(honors, "_indexes_ready", False)  # Base nueva: que cree sus índices (un premio, una vez).
    ana = member(admin)
    me = ana.get("/api/auth/me").json()["id"]
    mine = asyncio.run(db.players.find_one({"user_id": me}))["id"]
    others = [add_player(admin, name) for name in ("Bea", "Carla", "Dora")]
    for index, player_id in enumerate([mine, *others]):
        rate_ok(admin, player_id, {skill["id"]: 9 - index for skill in ranking.SKILLS}, offset=1)
        rate_ok(admin, player_id, {skill["id"]: 5 + index for skill in ranking.SKILLS})
    publish_ok(admin, offset=1)
    publish_ok(admin)
    # La semana pasada se publicó antes de existir los premios: no tiene ninguno.
    asyncio.run(db.honors.delete_many({"period": week(1)}))
    asyncio.run(db.coin_entries.delete_many({"ref": {"$regex": f":week:{week(1)}:"}}))
    before = ana.get("/api/coins").json()["balance"]
    body = {"group_id": "masculino", "week": week(1)}
    assert ana.post("/api/ranking/award", json=body).status_code == 403
    assert admin.post("/api/ranking/award", json={"group_id": "masculino", "week": week(2)}).status_code == 422
    given = admin.post("/api/ranking/award", json=body)
    assert given.status_code == 200, given.text
    assert [(item["place"], item["player_id"]) for item in given.json()["winners"]] == [(1, mine), (2, others[0]), (3, others[1])]
    assert ana.get("/api/coins").json()["balance"] == before + ranking.WEEK_PRIZES[1]
    # Otra vez no da nada más, y la corona sigue con los de la última semana.
    admin.post("/api/ranking/award", json=body)
    assert ana.get("/api/coins").json()["balance"] == before + ranking.WEEK_PRIZES[1]
    current = admin.get("/api/ranking/honors?group_id=masculino").json()["week"]
    assert [item["player_id"] for item in current] == [others[2], others[1], others[0]]


def test_un_administrador_sin_correo_no_rompe_el_ranking():
    # Las cuentas de usuario y contraseña no tienen correo: antes esto daba un error 500 en /api/ranking/groups.
    admin = {"role": "admin", "email": None, "coached_team_ids": ["femenino"]}
    assert ranking._rated_teams(admin) == {"femenino"}
    assert ranking._rated_teams({"role": "admin", "email": None}) == set()
