"""Borra los duelos de saques por turnos (el sistema viejo, colección `duels`) de todos los clubs.

El duelo ahora es en directo y se guarda en otra colección (`duel_matches`): los viejos ya no los usa nadie.
Los Club Coins que se ganaron con ellos NO se tocan.

Uso (desde la carpeta del proyecto, con backend/.env configurado):
    python tools/borrar-duelos-viejos.py        → solo cuenta cuántos hay en cada club
    python tools/borrar-duelos-viejos.py --si   → los borra (no se puede deshacer)
"""
import asyncio
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from clubs import central_db  # noqa: E402
from database import get_client  # noqa: E402


async def main(args):
    if args not in ([], ["--si"]):
        print(__doc__)
        return 1
    client = get_client()
    clubs = await central_db(client).clubs.find({}, {"_id": 0}).sort("slug", 1).to_list(1000)
    names = {club["db_name"]: club["slug"] for club in clubs}
    if os.environ.get("DB_NAME"):
        names.setdefault(os.environ["DB_NAME"], "(club de serie)")
    total = 0
    for db_name, slug in names.items():
        count = await client[db_name].duels.count_documents({})
        total += count
        print(f"{slug:<20} base «{db_name}»: {count} duelos viejos")
        if count and args == ["--si"]:
            await client[db_name].duels.drop()
    if args == ["--si"]:
        print(f"Borrados {total} duelos viejos.")
    else:
        print(f"En total, {total}. Para borrarlos: python tools/borrar-duelos-viejos.py --si")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main(sys.argv[1:])))
