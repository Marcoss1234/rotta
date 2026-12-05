"""Restablece la contraseña de un ADMINISTRADOR que ha perdido el acceso. Herramienta privada: solo se usa desde tu ordenador.

Uso (desde la carpeta del proyecto, con backend/.env configurado):
    python tools/restablecer-admin.py marcos --club tnt
    python tools/restablecer-admin.py marcos --club tnt --si      # sin preguntar

Qué hace y qué NO hace:
- Solo vale para cuentas con rol de administrador que entran con usuario y contraseña, y que ya están aprobadas.
  Cualquier otra cuenta (jugadores, entrenadores, familias, cuentas de Google) se rechaza sin tocarla.
- Crea una contraseña temporal que se enseña UNA vez (caduca en 48 horas; la app pide cambiarla al entrar).
- Cierra todas las sesiones de esa cuenta y quita el bloqueo por intentos fallidos.
- No cambia nada más (nombre, rol, correo...). No hay ninguna ruta web que haga esto: no se puede lanzar desde fuera.
- Queda apuntado en el registro central (`club_audit`): club, usuario y fecha (nunca la contraseña).
- Antes de hacerlo enseña de quién es la cuenta y su correo de contacto parcial: comprueba que quien lo pide es esa persona.
"""
import argparse
import asyncio
import importlib.util
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from password_auth import TEMPORARY_ALPHABET, TEMPORARY_LENGTH, TEMPORARY_PASSWORD_LIFETIME, _hash_password  # noqa: E402

# crear-admin.py lleva guion en el nombre: se carga por su ruta (para elegir el club igual que él).
_spec = importlib.util.spec_from_file_location("crear_admin", Path(__file__).resolve().parent / "crear-admin.py")
crear_admin = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(crear_admin)
AccountError = crear_admin.AccountError

RESET_BY = "herramienta-local"


def mask_email(email):
    """«juan.perez@gmail.com» -> «j***@gmail.com»: suficiente para reconocerlo, no para publicarlo."""
    if not email or "@" not in email:
        return "sin correo de contacto"
    name, _, domain = email.partition("@")
    return f"{name[:1]}***@{domain}"


async def find_resettable(db, username):
    """La cuenta, si se puede restablecer. Si no, explica por qué (y no la toca)."""
    username = (username or "").strip().lower()
    user = await db.users.find_one({"username": username})
    if not user:
        raise AccountError(f"No hay ninguna cuenta con el usuario «{username}» en ese club")
    if user.get("role") != "admin":
        raise AccountError("Esa cuenta no es de administrador: esta herramienta solo restablece administradores (a los demás los restablece su administrador desde Usuarios)")
    if user.get("status") != "approved":
        raise AccountError("Esa cuenta no está aprobada")
    if not user.get("password_hash"):
        raise AccountError("Esa cuenta entra con Google y no tiene contraseña que restablecer")
    return user


async def reset_admin_password(db, username, central=None, club_slug=None):
    """Pone una contraseña temporal a un administrador. Devuelve (usuario, contraseña temporal)."""
    user = await find_resettable(db, username)
    temporary = "".join(secrets.choice(TEMPORARY_ALPHABET) for _ in range(TEMPORARY_LENGTH))
    now = datetime.now(timezone.utc)
    # Solo se tocan los campos de la contraseña temporal; "role" y "status" van en el filtro por si cambian a la vez.
    result = await db.users.update_one(
        {"id": user["id"], "role": "admin", "status": "approved"},
        {
            "$set": {
                "password_hash": _hash_password(temporary),
                "must_change_password": True,
                "temporary_password_expires_at": now + TEMPORARY_PASSWORD_LIFETIME,
                "password_reset_by": RESET_BY,
            }
        },
    )
    if result.modified_count != 1:
        raise AccountError("La cuenta ha cambiado mientras tanto: no se ha tocado, vuelve a probar")
    await db.sessions.delete_many({"user_id": user["id"]})
    await db.login_attempts.delete_one({"key": f"login-user:{user['username']}"})
    if central is not None:
        await central.club_audit.insert_one(
            {"id": str(uuid4()), "kind": "admin_password_reset", "at": now, "club_slug": club_slug, "username": user["username"]}
        )
    return user, temporary


async def main(args):
    from clubs import central_db
    from database import get_client

    client = get_client()
    try:
        db, where = await crear_admin.database(client, args.club)
        user = await find_resettable(db, args.usuario)
        print(f"Club: {where}")
        print(f"Cuenta: {user['name']} (usuario «{user['username']}»), correo de contacto: {mask_email(user.get('contact_email') or user.get('email'))}")
        print("Comprueba que quien te lo pide es esa persona. Se cerrarán todas sus sesiones.")
        if not args.si and input("Escribe el usuario para confirmar: ").strip().lower() != user["username"]:
            print("No coincide: no se ha tocado nada.")
            return 1
        _, temporary = await reset_admin_password(db, args.usuario, central=central_db(client), club_slug=args.club)
    except AccountError as error:
        print(f"No se ha restablecido: {error}")
        return 1
    print(f"\nContraseña temporal (solo se enseña ahora, caduca en 48 horas): {temporary}")
    print("Entra en la app con «Entrar», su usuario y esta contraseña: le pedirá poner una suya.")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Restablece la contraseña de un administrador.")
    parser.add_argument("usuario")
    parser.add_argument("--club", help="código del club (el de ?club=...); si no, DEFAULT_CLUB o DB_NAME")
    parser.add_argument("--si", action="store_true", help="no pedir confirmación")
    sys.exit(asyncio.run(main(parser.parse_args())))
