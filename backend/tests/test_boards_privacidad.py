"""Jugadas privadas de los jugadores (auditoría de boards, 05-12-2026): ni en la copia descargable de un administrador
ni después de borrar la cuenta de su autor. Las jugadas del equipo y las alineaciones no cambian."""
import asyncio
import json
from datetime import datetime

import pytest

from test_auth import client_for, db  # noqa: F401
from test_boards import TOKEN, admin, body, content, create, listing, member  # noqa: F401


def backup(client):
    response = client.get("/api/admin/backup")
    assert response.status_code == 200, response.text
    return json.loads(response.text)


def names(client, key="boards"):
    return sorted(item["name"] for item in backup(client)["collections"][key])


@pytest.fixture
def club(admin):  # noqa: F811
    """Una jugadora con su jugada privada, el entrenador con un borrador y una publicada, y un administrador sin equipos."""
    ana = member(admin, "token-ana", role="jugador", team="masculino")
    boss = member(admin, "token-luis", role="admin", team=None, coached_team_ids=[])
    create(ana, name="Privada-ANA")
    create(admin, name="Borrador-EQUIPO")
    create(admin, name="Publicada-EQUIPO", published=True)
    return {"admin": admin, "ana": ana, "boss": boss}


def test_la_copia_de_un_administrador_no_lleva_las_jugadas_privadas(club):
    data = backup(club["boss"])
    assert names(club["boss"]) == ["Borrador-EQUIPO", "Publicada-EQUIPO"]
    assert "Privada-ANA" not in json.dumps(data)
    assert data["counts"]["boards"] == 2


def test_tampoco_la_del_administrador_principal(club):
    assert names(club["admin"]) == ["Borrador-EQUIPO", "Publicada-EQUIPO"]


def test_la_copia_conserva_borradores_publicadas_y_alineaciones(club):
    admin = club["admin"]  # noqa: F811
    player = admin.post("/api/players", json={"team_id": "masculino", "name": "Lola", "position": "Receptor"}).json()["id"]
    lineup = admin.post("/api/board-lineups", json={"team_id": "masculino", "name": "Base", "tokens": [{**TOKEN, "player_id": player}]})
    assert lineup.status_code == 201, lineup.text
    for client in (club["boss"], admin):
        assert names(client) == ["Borrador-EQUIPO", "Publicada-EQUIPO"]
        assert names(client, "board_lineups") == ["Base"]


def test_la_copia_dice_su_alcance(club):
    data = backup(club["boss"])
    assert "jugadas privadas" in data["boards_scope"]
    assert "notes_scope" in data


def test_si_el_autor_descarga_su_propia_privada_la_conserva(club, db):  # noqa: F811
    boss_id = club["boss"].get("/api/auth/me").json()["id"]
    asyncio.run(db.boards.insert_one({**body(name="Privada-del-que-descarga"), "id": "x1", "private": True, "published": False, "created_by": boss_id, "updated_by": boss_id, "court": "pista", "recording": None, "steps": [], "created_at": datetime.now(), "updated_at": datetime.now()}))
    assert "Privada-del-que-descarga" in names(club["boss"])
    assert "Privada-del-que-descarga" not in names(club["admin"])


def test_las_pizarras_en_la_aplicacion_no_cambian(club):
    private = next(item for item in listing(club["ana"])["boards"] if item["name"] == "Privada-ANA")
    assert sorted(item["name"] for item in listing(club["ana"])["boards"]) == ["Privada-ANA", "Publicada-EQUIPO"]
    assert sorted(item["name"] for item in listing(club["boss"])["boards"]) == ["Borrador-EQUIPO", "Publicada-EQUIPO"]
    for client in (club["boss"], club["admin"]):
        assert client.get(f"/api/boards/{private['id']}").status_code == 404
        assert client.put(f"/api/boards/{private['id']}", json=content()).status_code == 404
        assert client.delete(f"/api/boards/{private['id']}").status_code == 404
    assert club["ana"].get(f"/api/boards/{private['id']}").status_code == 200


def delete_account(client):
    return client.request("DELETE", "/api/profile", json={"confirm": "BORRAR"})


def stored(db, **query):  # noqa: F811
    return sorted(item["name"] for item in asyncio.run(db.boards.find(query).to_list(100)))


def test_borrar_la_cuenta_borra_sus_jugadas_privadas_y_no_las_de_otros(club, db):  # noqa: F811
    create(club["boss"], name="Equipo-del-boss")  # un administrador crea una del equipo (no privada)
    assert delete_account(club["ana"]).status_code == 204
    assert stored(db, private=True) == []
    assert stored(db) == ["Borrador-EQUIPO", "Equipo-del-boss", "Publicada-EQUIPO"]
    assert asyncio.run(db.users.find_one({"name": "Ana"})) is None


def test_borrar_la_cuenta_no_toca_las_jugadas_de_equipo_que_creo(admin, db):  # noqa: F811
    coach = member(admin, "token-luis", role="entrenador", team="masculino", coached_team_ids=["masculino"])
    ana = member(admin, "token-ana", role="jugador", team="masculino")
    create(coach, name="Del-entrenador", published=True)
    create(coach, name="Borrador-del-entrenador")
    create(ana, name="Privada-ANA")
    assert delete_account(coach).status_code == 204
    assert stored(db) == ["Borrador-del-entrenador", "Del-entrenador", "Privada-ANA"]
    assert delete_account(ana).status_code == 204
    assert stored(db) == ["Borrador-del-entrenador", "Del-entrenador"]


def test_las_privadas_de_otro_usuario_no_se_borran(admin, db):  # noqa: F811
    ana = member(admin, "token-ana", role="jugador", team="masculino")
    luis = member(admin, "token-luis", role="jugador", team="masculino")
    create(ana, name="Privada-ANA")
    create(luis, name="Privada-LUIS")
    assert delete_account(ana).status_code == 204
    assert stored(db, private=True) == ["Privada-LUIS"]


def fail_once(monkeypatch, db, method, collection):  # noqa: F811
    """Hace fallar una vez `method` de esa colección; devuelve cómo dejar de fallar."""
    cls = type(getattr(db, collection))
    original = getattr(cls, method)
    state = {"fail": True}

    async def broken(self, *args, **kwargs):
        if state["fail"] and self.name == collection:
            raise RuntimeError("fallo simulado")
        return await original(self, *args, **kwargs)

    monkeypatch.setattr(cls, method, broken)
    return lambda: state.update(fail=False)


def test_si_falla_el_borrado_de_las_jugadas_no_se_borra_nada_y_se_puede_repetir(admin, db, monkeypatch):  # noqa: F811
    ana = member(admin, "token-ana", role="jugador", team="masculino")
    create(ana, name="Privada-ANA")
    ana.post("/api/chat/channels/masculino/messages", json={"text": "Hola"})
    repair = fail_once(monkeypatch, db, "delete_many", "boards")
    with pytest.raises(RuntimeError):
        delete_account(ana)
    # Nada a medias: la cuenta, la sesión, sus mensajes y su jugada siguen ahí.
    assert ana.get("/api/auth/me").status_code == 200
    assert stored(db, private=True) == ["Privada-ANA"]
    assert asyncio.run(db.chat_messages.count_documents({})) == 1
    repair()
    assert delete_account(ana).status_code == 204
    assert stored(db) == [] and asyncio.run(db.chat_messages.count_documents({})) == 0


def test_si_falla_el_final_la_cuenta_sigue_y_se_repite_entrando_otra_vez(admin, db, monkeypatch):  # noqa: F811
    ana = member(admin, "token-ana", role="jugador", team="masculino")
    create(ana, name="Privada-ANA")
    repair = fail_once(monkeypatch, db, "delete_one", "users")
    with pytest.raises(RuntimeError):
        delete_account(ana)
    # La cuenta no se borró (es lo último que se borra); la sesión sí se había quitado, pero se vuelve a entrar y se repite.
    assert asyncio.run(db.users.find_one({"name": "Ana"})) is not None
    repair()
    again = client_for("token-ana")
    assert delete_account(again).status_code == 204
    assert asyncio.run(db.users.find_one({"name": "Ana"})) is None
    assert stored(db) == []
