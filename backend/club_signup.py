"""Alta de un club nuevo desde la web, solo con un código de invitación que da Marcos.

Quién entra con un código válido crea su club (su propia base de datos, ver clubs.py) y su cuenta de administrador, y
queda dentro. Sin código no se crea nada: Rotta gestiona equipos de menores y el hosting gratis tiene un tope de clubs.

Seguridad (resumen):
- El código se guarda solo como huella (SHA-256), nunca en claro. Es largo (16 caracteres, ~79 bits): no se puede adivinar.
- Caduca, tiene un número de usos y se puede revocar; cada uso queda apuntado (código, club, fecha).
- Se consume de forma atómica: dos peticiones a la vez con un código de un solo uso no crean dos clubs.
- Código malo, caducado, gastado o revocado: la MISMA respuesta (no se puede saber cuál es), y se apunta el motivo sin guardar
  lo que se escribió ni la dirección IP de nadie.
- Límite de intentos por IP y global, y tope de clubs configurable (MAX_CLUBS).
- El correo se guarda aparte (`contact_email`, sin verificar). NUNCA en `email`: ese campo lo usa ADMIN_EMAILS para dar el
  rol de administrador principal y un correo sin verificar no puede abrir esa puerta.
- Si algo falla a medias, se devuelve el uso del código y se borra el club a medio crear.
"""
import hashlib
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from auth import _public_user, start_session
from clubs import central_db, clean_slug, create_club, current_club
from database import get_client
from club_onboarding import initial_state
from indexing import ensure_all
from limits import allow, client_ip
from password_auth import FullName, Password, RESERVED_USERNAMES, Username, _hash_password, _reject_weak_password

router = APIRouter(prefix="/api/clubs")

# Versión del texto de condiciones que se acepta al crear el club (borrador hasta la revisión legal, A5 del roadmap).
TERMS_VERSION = "borrador-2026-12"

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # sin 0, O, 1, I, L: no se confunden al copiarlo
CODE_LENGTH = 16
DEFAULT_CODE_DAYS = 14
MAX_CODE_DAYS = 90
MAX_CODE_USES = 10

ATTEMPTS_PER_IP = 10  # intentos por hora y dirección
ATTEMPTS_GLOBAL = 300  # intentos por hora, en total (freno a un ataque repartido entre muchas direcciones)
ATTEMPTS_WINDOW = timedelta(hours=1)
REJECTION_KEEP = timedelta(days=90)

INVALID_CODE = "Ese código no es válido o ha caducado. Pídele uno nuevo a quien te invitó"
TOO_FAST = "Demasiados intentos. Espera un rato y vuelve a probar"
NO_ROOM = "Ahora mismo no se pueden crear más clubs. Escríbenos y lo vemos"

# Direcciones que no se pueden usar como código de club: son de la propia plataforma o harían pasar por ella.
RESERVED_SLUGS = {
    "www", "api", "app", "admin", "administrador", "administracion", "soporte", "support", "rotta", "club", "clubs",
    "demo", "mail", "correo", "ftp", "static", "assets", "docs", "status", "help", "ayuda", "test", "staging", "dev",
    "login", "registro", "privacidad", "tnt",
}
CUSTOM_SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$")

_indexed = set()


def _now():
    return datetime.now(timezone.utc)


def _as_utc(value):
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


# ---------- Códigos de invitación ----------


def normalize_code(raw):
    """Mayúsculas y sin espacios ni guiones: «abcd-efgh…» y «ABCD EFGH…» son el mismo código."""
    return re.sub(r"[^A-Z0-9]", "", (raw or "").upper())


def hash_code(code):
    return hashlib.sha256(normalize_code(code).encode()).hexdigest()


def generate_code():
    raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    return "-".join(raw[i : i + 4] for i in range(0, CODE_LENGTH, 4))


async def ensure_central_indexes(central):
    if central.name in _indexed:
        return
    await central.clubs.create_index("slug", unique=True)
    await central.club_invites.create_index("id", unique=True)
    await central.club_invites.create_index("code_hash", unique=True)
    await central.club_audit.create_index("expires_at", expireAfterSeconds=0)
    _indexed.add(central.name)


async def create_invite(central, note, uses=1, days=DEFAULT_CODE_DAYS):
    """Crea un código. Devuelve (documento sin el código, código en claro): el código solo existe aquí, ahora."""
    note = (note or "").strip()
    if not 2 <= len(note) <= 120:
        raise ValueError("Pon una nota (de 2 a 120 caracteres) para saber a quién se lo has dado")
    if not 1 <= uses <= MAX_CODE_USES:
        raise ValueError(f"Los usos tienen que ser de 1 a {MAX_CODE_USES}")
    if not 1 <= days <= MAX_CODE_DAYS:
        raise ValueError(f"Los días tienen que ser de 1 a {MAX_CODE_DAYS}")
    await ensure_central_indexes(central)
    code = generate_code()
    now = _now()
    invite = {
        "id": str(uuid4()),
        "code_hash": hash_code(code),
        "note": note,
        "max_uses": uses,
        "uses_left": uses,
        "created_at": now,
        "expires_at": now + timedelta(days=days),
        "revoked_at": None,
        "uses": [],
    }
    await central.club_invites.insert_one(dict(invite))
    invite.pop("code_hash")
    return invite, code


async def list_invites(central):
    return await central.club_invites.find({}, {"_id": 0, "code_hash": 0}).sort("created_at", -1).to_list(500)


async def revoke_invite(central, invite_id):
    result = await central.club_invites.update_one(
        {"id": invite_id, "revoked_at": None}, {"$set": {"revoked_at": _now()}}
    )
    return result.modified_count == 1


async def _audit(central, kind, **data):
    event = {"id": str(uuid4()), "kind": kind, "at": _now(), **data}
    if kind == "code_rejected":
        event["expires_at"] = event["at"] + REJECTION_KEEP  # los rechazos caducan; los clubs creados, no
    await central.club_audit.insert_one(event)


async def _rejection_reason(central, code_hash, now):
    invite = await central.club_invites.find_one({"code_hash": code_hash})
    if not invite:
        return "desconocido"
    if invite.get("revoked_at"):
        return "revocado"
    if _as_utc(invite["expires_at"]) <= now:
        return "caducado"
    return "gastado"


async def _consume(central, code):
    """Gasta un uso del código de forma atómica. Devuelve el código (con sus datos) o None si no vale."""
    now = _now()
    code_hash = hash_code(code)
    invite = await central.club_invites.find_one_and_update(
        {"code_hash": code_hash, "revoked_at": None, "uses_left": {"$gt": 0}, "expires_at": {"$gt": now}},
        {"$inc": {"uses_left": -1}},
        return_document=ReturnDocument.AFTER,
    )
    if invite is None:
        await _audit(central, "code_rejected", reason=await _rejection_reason(central, code_hash, now))
    return invite


async def _give_back(central, invite_id):
    await central.club_invites.update_one({"id": invite_id}, {"$inc": {"uses_left": 1}})


# ---------- Alta ----------


class ClubSignup(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(min_length=8, max_length=64)
    club_name: str = Field(min_length=2, max_length=40)
    # Opcional: sin ella se pone una neutra y se puede cambiar más adelante. No se deduce del nombre.
    slug: Optional[str] = Field(default=None, max_length=30)
    name: FullName
    username: Username
    password: Password
    email: EmailStr
    accepts_terms: bool

    @field_validator("club_name")
    @classmethod
    def clean_club_name(cls, value):
        value = " ".join(value.split())
        if len(value) < 2 or any(ord(char) < 32 for char in value):
            raise ValueError("El nombre del club no es válido")
        return value

    @field_validator("slug")
    @classmethod
    def clean_custom_slug(cls, value):
        value = (value or "").strip().lower()
        if not value:
            return None
        if not CUSTOM_SLUG.match(value) or value in RESERVED_SLUGS:
            raise ValueError("Esa dirección no está disponible: usa de 3 a 30 letras minúsculas, números o guiones")
        return value

    @field_validator("username")
    @classmethod
    def not_reserved(cls, value):
        if value in RESERVED_USERNAMES:
            raise ValueError("Ese nombre de usuario no está disponible")
        return value

    @field_validator("email")
    @classmethod
    def lower_email(cls, value):
        return value.casefold()

    @field_validator("accepts_terms")
    @classmethod
    def must_accept(cls, value):
        if value is not True:
            raise ValueError("Tienes que aceptar las condiciones para crear el club")
        return value


async def _free_slug(central):
    for _ in range(8):
        slug = "club-" + "".join(secrets.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(8))
        if not await central.clubs.find_one({"slug": slug}):
            return slug
    raise HTTPException(status_code=503, detail="No se ha podido crear el club. Vuelve a probar")


async def _prepare_database(db):
    """Todos los índices de un club nuevo, desde el primer día (ver indexing.py)."""
    await ensure_all(db)


def _room_left_check(count):
    try:
        limit = int(os.environ.get("MAX_CLUBS", "0"))
    except ValueError:
        limit = 0
    return limit <= 0 or count < limit


@router.post("/register", status_code=201)
async def register_club(body: ClubSignup, request: Request, response: Response):
    client = get_client()
    central = central_db(client)
    await ensure_central_indexes(central)

    if not await allow(central, f"club-signup:ip:{client_ip(request)}", ATTEMPTS_PER_IP, ATTEMPTS_WINDOW):
        raise HTTPException(status_code=429, detail=TOO_FAST)
    if not await allow(central, "club-signup:global", ATTEMPTS_GLOBAL, ATTEMPTS_WINDOW):
        raise HTTPException(status_code=429, detail=TOO_FAST)
    _reject_weak_password(body.password, body.username)
    if not _room_left_check(await central.clubs.count_documents({})):
        raise HTTPException(status_code=503, detail=NO_ROOM)

    invite = await _consume(central, body.code)
    if invite is None:
        raise HTTPException(status_code=403, detail=INVALID_CODE)

    club = None
    try:
        slug = body.slug or await _free_slug(central)
        if clean_slug(slug) is None:
            raise HTTPException(status_code=422, detail="Esa dirección no es válida")
        try:
            club = await create_club(client, slug, body.club_name)
        except ValueError as error:
            raise HTTPException(status_code=409, detail="Esa dirección ya está en uso: elige otra") from error
        except DuplicateKeyError as error:
            raise HTTPException(status_code=409, detail="Esa dirección ya está en uso: elige otra") from error

        db = client[club["db_name"]]
        await _prepare_database(db)
        # El asistente de alta sigue en los pasos 3 y 4 (equipos e invitaciones) hasta que se termine.
        await db.club_settings.update_one({"id": "club"}, {"$set": {"onboarding": initial_state()}}, upsert=True)
        now = _now()
        user_id = str(uuid4())
        user = {
            "id": user_id,
            "google_sub": f"local:{user_id}",
            # `email` queda vacío a propósito (ver el aviso de arriba). El de contacto es solo un dato guardado y SIN verificar:
            # hoy no se usa para recuperar nada (no hay envío de correos). Ver docs/correo-futuro.md.
            "email": None,
            "contact_email": body.email,
            "contact_email_verified": False,
            "username": body.username,
            "password_hash": await run_in_threadpool(_hash_password, body.password),
            "name": body.name,
            "picture": "",
            "status": "approved",
            "role": "admin",
            "terms_accepted_at": now,
            "terms_version": TERMS_VERSION,
            "created_at": now,
            "last_login_at": now,
        }
        await db.users.insert_one(user)
        current_club.set(club["slug"])  # la cookie de sesión lleva el código del club
        await start_session(db, user, response)
    except BaseException:
        # A medias: se devuelve el uso del código y se borra lo que se hubiera creado (el club solo si lo creamos aquí).
        await _give_back(central, invite["id"])
        if club is not None:
            await central.clubs.delete_one({"slug": club["slug"]})
            try:
                await client.drop_database(club["db_name"])
            except Exception:  # noqa: BLE001 - limpieza: si no se puede, el club ya no figura en la lista
                pass
        raise

    await central.club_invites.update_one(
        {"id": invite["id"]}, {"$push": {"uses": {"club_slug": club["slug"], "at": now}}}
    )
    await central.clubs.update_one(
        {"slug": club["slug"]},
        {"$set": {"invite_id": invite["id"], "owner_username": body.username, "terms_version": TERMS_VERSION}},
    )
    await _audit(central, "club_created", club_slug=club["slug"], invite_id=invite["id"], owner_username=body.username)
    return {"club": {"slug": club["slug"], "name": club["name"]}, "user": _public_user(user)}
