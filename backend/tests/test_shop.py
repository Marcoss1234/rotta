import asyncio
from datetime import datetime, timezone

import honors
from test_auth import client_for, db  # noqa: F401
from test_characters import member, save


def give(db, client, amount):  # noqa: F811
    me = client.get("/api/auth/me").json()["id"]
    asyncio.run(
        db.coin_entries.insert_one(
            {"id": "x", "user_id": me, "amount": amount, "kind": "test", "label": "Regalo", "ref": f"test:{me}", "created_at": datetime.now(timezone.utc)}
        )
    )


def test_la_tienda_lista_lo_que_hay_y_lo_que_tienes(db):  # noqa: F811
    honors._indexes_ready = False
    ana = member(client_for("token-admin"))
    shop = ana.get("/api/shop").json()
    assert shop["balance"] == 0 and len(shop["items"]) > 5 and not any(item["owned"] for item in shop["items"])


def test_comprar_cobra_una_vez_y_se_puede_llevar(db):  # noqa: F811
    honors._indexes_ready = False
    ana = member(client_for("token-admin"))
    # Sin comprar, no se puede llevar.
    assert save(ana, hair_color="oro").status_code == 403
    assert save(ana, glasses="sol").status_code == 403
    assert ana.post("/api/shop/buy", json={"item_id": "glasses:sol"}).status_code == 422
    give(db, ana, 500)
    bought = ana.post("/api/shop/buy", json={"item_id": "glasses:sol"})
    assert bought.status_code == 200 and bought.json()["balance"] == 350
    assert ana.post("/api/shop/buy", json={"item_id": "glasses:sol"}).status_code == 409
    assert ana.post("/api/shop/buy", json={"item_id": "nada"}).status_code == 404
    assert save(ana, glasses="sol").status_code == 200
    assert ana.get("/api/profile").json()["owned_items"] == ["glasses:sol"]
    assert ana.get("/api/coins").json()["entries"][0]["label"] == "Tienda: Gafas de sol"
    # Lo normal sigue siendo gratis.
    assert save(ana, glasses="none", hair_color="rubio").status_code == 200


def test_los_accesorios_son_baratos_y_hay_que_comprarlos_para_llevarlos(db):  # noqa: F811
    from accessories import ACCESSORY_CATALOG

    honors._indexes_ready = False
    assert len(ACCESSORY_CATALOG) >= 30 and all(30 <= item["price"] <= 150 for item in ACCESSORY_CATALOG)
    assert len({item["id"] for item in ACCESSORY_CATALOG}) == len(ACCESSORY_CATALOG)
    ana = member(client_for("token-admin"))
    shop = ana.get("/api/shop").json()
    assert {"head:orejas-gato", "back:capa-roja", "back:espada", "tail:cola-gato"} <= {item["id"] for item in shop["items"]}
    # Sin comprar, no se puede llevar; comprado, sí; y se puede quitar gratis.
    assert save(ana, acc_head="orejas-gato").status_code == 403
    assert save(ana, acc_back="capa-roja").status_code == 403
    give(db, ana, 500)
    assert ana.post("/api/shop/buy", json={"item_id": "head:orejas-gato"}).json()["balance"] == 440
    assert save(ana, acc_head="orejas-gato").status_code == 200
    assert ana.get("/api/profile").json()["character"]["acc_head"] == "orejas-gato"
    assert save(ana, acc_head="none").status_code == 200
    # Un accesorio que no existe se rechaza.
    assert save(ana, acc_head="sombrero-inventado").status_code == 422
