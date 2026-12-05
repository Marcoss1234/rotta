"""Códigos de invitación para que alguien cree su propio club en Rotta. Los das tú; tú controlas qué clubs se crean.

Uso (desde la carpeta del proyecto, con backend/.env configurado):
    python tools/codigo-club.py crear --nota "David, C.V. Ejemplo"            # 1 uso, 14 días
    python tools/codigo-club.py crear --nota "Ana, club X" --usos 2 --dias 30
    python tools/codigo-club.py listar                                       # códigos, usos que quedan y clubs creados con cada uno
    python tools/codigo-club.py revocar <id>                                 # el código deja de valer ya

- El código se enseña UNA sola vez al crearlo (en la base solo queda su huella): apúntalo o mándalo en ese momento.
- Cada uso queda apuntado: qué código, qué club y cuándo. `listar` lo enseña.
- Nunca mandes un código por un sitio público. Si se filtra, `revocar` y crea otro.
"""
import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from club_signup import DEFAULT_CODE_DAYS, create_invite, list_invites, revoke_invite  # noqa: E402
from clubs import central_db  # noqa: E402
from database import get_client  # noqa: E402


def day(value):
    return value.strftime("%d-%m-%Y") if value else "-"


async def main(args):
    central = central_db(get_client())
    if args.orden == "crear":
        try:
            invite, code = await create_invite(central, args.nota, uses=args.usos, days=args.dias)
        except ValueError as error:
            print(f"No se ha creado: {error}")
            return 1
        print(f"Código creado para «{invite['note']}» (id {invite['id'][:8]}): {invite['max_uses']} uso(s), caduca el {day(invite['expires_at'])}.")
        print(f"\n    {code}\n")
        print("Solo se enseña ahora. El enlace para el entrenador: <dirección de la app>/app/crear-club?codigo=" + code)
        return 0
    if args.orden == "revocar":
        found = [item for item in await list_invites(central) if item["id"].startswith(args.id)]
        if len(found) != 1:
            print("No he encontrado un código con ese id (usa los primeros caracteres que enseña «listar»).")
            return 1
        await revoke_invite(central, found[0]["id"])
        print(f"Código «{found[0]['note']}» revocado.")
        return 0
    invites = await list_invites(central)
    if not invites:
        print("Todavía no hay códigos.")
    for item in invites:
        state = "revocado" if item.get("revoked_at") else f"{item['uses_left']}/{item['max_uses']} usos, caduca {day(item['expires_at'])}"
        print(f"{item['id'][:8]}  {item['note']:<40} {state}")
        for use in item.get("uses", []):
            print(f"          -> club «{use['club_slug']}» el {day(use['at'])}")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Códigos de invitación para crear clubs.")
    sub = parser.add_subparsers(dest="orden", required=True)
    create = sub.add_parser("crear")
    create.add_argument("--nota", required=True, help="a quién se lo das (se ve en «listar»)")
    create.add_argument("--usos", type=int, default=1)
    create.add_argument("--dias", type=int, default=DEFAULT_CODE_DAYS)
    sub.add_parser("listar")
    revoke = sub.add_parser("revocar")
    revoke.add_argument("id")
    sys.exit(asyncio.run(main(parser.parse_args())))
