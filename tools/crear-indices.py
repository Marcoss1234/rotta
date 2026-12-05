"""Crea los índices que faltan en TODOS los clubs que ya existen. Se puede repetir sin riesgo.

Uso (desde la carpeta del proyecto, con backend/.env configurado):
    python tools/crear-indices.py            # todos los clubs y la base de serie (DB_NAME)
    python tools/crear-indices.py --club tnt # solo uno

Qué hace y qué NO hace:
- Crea índices que no existen (usuarios únicos, sesiones que caducan, dorsales únicos...). Si ya existen con la misma
  definición, no hace nada. No borra ni cambia ningún dato ni ningún índice.
- Si en un club hay datos que impiden un índice único (por ejemplo dos usuarios con el mismo nombre), no se rompe
  nada: lo cuenta en el informe (solo el tipo de error, sin datos personales) y sigue con los demás.
"""
import argparse
import asyncio
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from clubs import central_db  # noqa: E402
from indexing import ensure_all  # noqa: E402


async def ensure_indexes_everywhere(client, only_club=None):
    """Devuelve {nombre de la base: lista de fallos}. Una lista vacía = todos los índices están."""
    central = central_db(client)
    names = {}
    if only_club:
        found = await central.clubs.find_one({"slug": only_club.strip().lower()}, {"_id": 0})
        if not found:
            raise SystemExit(f"No existe el club «{only_club}»")
        names[found["slug"]] = found["db_name"]
    else:
        async for club in central.clubs.find({}, {"_id": 0}):
            names[club["slug"]] = club["db_name"]
        if os.environ.get("DB_NAME"):
            names.setdefault("(base de serie)", os.environ["DB_NAME"])
    report = {}
    for label, db_name in names.items():
        report[label] = await ensure_all(client[db_name])
    return report


async def main(args):
    from database import get_client

    report = await ensure_indexes_everywhere(get_client(), args.club)
    bad = 0
    for label, failures in report.items():
        if failures:
            bad += 1
            print(f"- {label}: FALTAN {len(failures)} índices (probablemente datos repetidos): " + ", ".join(f"{k} [{e}]" for k, e in failures))
        else:
            print(f"- {label}: todos los índices están")
    print(f"\n{len(report)} bases revisadas, {bad} con problemas.")
    return 1 if bad else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Crea los índices que faltan en todos los clubs.")
    parser.add_argument("--club", help="solo este club")
    sys.exit(asyncio.run(main(parser.parse_args())))
