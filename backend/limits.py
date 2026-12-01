"""Límites de ritmo: que una cuenta (sea de verdad o robada) no pueda inundar el chat ni llenar la base de datos.

Los intentos de entrar ya tienen los suyos en password_auth.py. Aquí van los de quien YA tiene sesión:
- un límite general para cualquier acción que cambia datos (write_limit, puesto en todas las rutas), y
- límites más estrictos para lo que más pesa (fotos, mensajes, avisos, avatares): `allow_or_429`.
"""
import ipaddress
import os
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, Request
from pymongo import ASCENDING, ReturnDocument
from pymongo.errors import DuplicateKeyError

from clubs import session_cookie
from database import get_db

# Acciones por minuto y sesión: de sobra para usar la app (el directo de un partido es lo que más toca, unas 2 por segundo).
WRITES_PER_MINUTE = 240
TOO_FAST = "Vas demasiado deprisa. Espera un momento y vuelve a probar"
_indexed = set()


def _now():
    return datetime.now(timezone.utc)


async def _ensure_indexes(db):
    if db.name in _indexed:
        return
    await db.rate_limits.create_index("key", unique=True)
    await db.rate_limits.create_index([("expires_at", ASCENDING)], expireAfterSeconds=0)
    _indexed.add(db.name)


async def allow(db, key, limit, window):
    """Cuenta una acción con esta clave y dice si aún cabe en el límite (`limit` acciones cada `window`)."""
    await _ensure_indexes(db)
    now = _now()
    await db.rate_limits.delete_one({"key": key, "expires_at": {"$lte": now}})
    update = {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": now + window}}
    try:
        entry = await db.rate_limits.find_one_and_update({"key": key}, update, upsert=True, return_document=ReturnDocument.AFTER)
    except DuplicateKeyError:
        entry = await db.rate_limits.find_one_and_update({"key": key}, {"$inc": {"count": 1}}, return_document=ReturnDocument.AFTER)
    return entry["count"] <= limit


async def allow_or_429(db, key, limit, window, detail=TOO_FAST):
    if not await allow(db, key, limit, window):
        raise HTTPException(status_code=429, detail=detail)


async def write_limit(request: Request, db=Depends(get_db)):
    """Se pone en todas las rutas: limita lo que cambia datos, por sesión."""
    if request.method in ("GET", "HEAD", "OPTIONS") or request.scope["path"].endswith("/typing"):
        return
    token = request.cookies.get(session_cookie())
    if not token:
        return  # Sin sesión no hay a quién contar (y entrar y crear cuenta tienen sus propios límites por IP).
    from auth import _hash_token  # aquí dentro: auth también usa este módulo

    await allow_or_429(db, f"writes:{_hash_token(token)}", WRITES_PER_MINUTE, timedelta(minutes=1))


def _trusted_proxies():
    try:
        return max(1, int(os.environ.get("TRUSTED_PROXIES", "1")))
    except ValueError:
        return 1


def client_ip(request):
    """La IP de quien llama, para limitar intentos.

    Cada servidor por el que pasa la petición añade AL FINAL de X-Forwarded-For la IP de quien le llamó. Lo que haya a la
    izquierda lo puede inventar el cliente (si no, bastaría cambiar la cabecera en cada intento para saltarse el límite),
    así que solo vale lo que añadió nuestro proxy: el último valor (TRUSTED_PROXIES=1, como en Render) o el anterior si
    hubiera otro proxy delante (TRUSTED_PROXIES=2). Una IPv6 se agrupa por su bloque /64, que es lo que tiene una casa."""
    parts = [part.strip() for part in request.headers.get("x-forwarded-for", "").split(",") if part.strip()]
    raw = parts[max(0, len(parts) - _trusted_proxies())] if parts else (request.client.host if request.client else "desconocida")
    try:
        address = ipaddress.ip_address(raw)
    except ValueError:
        return raw[:64]
    if address.version == 6:
        return str(ipaddress.ip_network(f"{address}/64", strict=False).network_address)
    return str(address)
