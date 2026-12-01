"""Mensajes del entrenador al equipo.

Un entrenador (de sus equipos) o un administrador (de cualquiera) escribe un texto. A cada persona del equipo le sale en
el Inicio, con el personaje de quien lo envía «diciéndolo». Cada persona lo cierra por su cuenta: al cerrarlo deja de
salirle, a las demás no les afecta.
"""

from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pymongo import ASCENDING

from auth import characters_by_user, heights_by_user, pictures_by_user
from database import get_db
from limits import allow_or_429
from notifications import send_notifications, team_member_ids
from players import _is_staff, require_approved
from teams import TeamId, team_name

router = APIRouter(prefix="/api/announcements")

MAX_LENGTH = 280
# Un mensaje sin cerrar deja de salir pasados estos días (si nadie lo abre en una semana, ya no tiene sentido).
VISIBLE_DAYS = 7
# A cada persona le salen como mucho estos de golpe (los más antiguos primero).
MAX_PENDING = 5
SENT_LIST = 20
_indexes_ready = False


def _now():
    # Mongo guarda milisegundos: se recorta para que lo devuelto coincida con lo guardado.
    now = datetime.now(timezone.utc)
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


class AnnouncementCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    team_id: TeamId
    text: str = Field(min_length=1, max_length=MAX_LENGTH)

    @field_validator("text")
    @classmethod
    def not_blank(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Escribe un mensaje")
        return value


async def _ensure_indexes(db):
    global _indexes_ready
    if _indexes_ready:
        return
    await db.announcements.create_index([("id", ASCENDING)], unique=True)
    await db.announcements.create_index([("team_id", ASCENDING), ("created_at", ASCENDING)])
    _indexes_ready = True


def _sendable_teams(user):
    """A qué equipos puede escribir: el administrador, a todos; el entrenador, a los suyos."""
    if user.get("role") == "admin":
        return None
    return {user.get("team_id"), *user.get("coached_team_ids", [])} - {None}


def _can_send(user, team_id):
    teams = _sendable_teams(user)
    return _is_staff(user) and (teams is None or team_id in teams)


def _audience_teams(user):
    """De qué equipos recibe mensajes: el suyo y, si entrena, los que entrena. Un administrador (que suele no tener
    equipo) recibe los de todos: supervisa todo el club. Devuelve None para «todos»."""
    if user.get("role") == "admin":
        return None
    teams = {user.get("team_id")}
    if user.get("role") == "entrenador":
        teams |= set(user.get("coached_team_ids", []))
    return teams - {None}


async def _authors(db, announcements):
    ids = {item["author_id"] for item in announcements}
    pictures = await pictures_by_user(db, ids)
    characters = await characters_by_user(db, ids)
    heights = await heights_by_user(db, ids)
    return pictures, characters, heights


def _public(item, authors=None):
    pictures, characters, heights = authors or ({}, {}, {})
    return {
        "id": item["id"],
        "team_id": item["team_id"],
        "team_name": team_name(item["team_id"]),
        "text": item["text"],
        "created_at": item["created_at"].isoformat() if hasattr(item["created_at"], "isoformat") else item["created_at"],
        "author": {
            "id": item["author_id"],
            "name": item["author_name"],
            "picture": pictures.get(item["author_id"], ""),
            "character": characters.get(item["author_id"]),
            "height_cm": heights.get(item["author_id"]),
        },
    }


@router.post("", status_code=201)
async def send_announcement(body: AnnouncementCreate, user=Depends(require_approved), db=Depends(get_db)):
    if not _can_send(user, body.team_id):
        raise HTTPException(status_code=403, detail="Solo puedes escribir a tus equipos")
    await allow_or_429(db, f"announce:{user['id']}", 20, timedelta(hours=1), "Has mandado muchos mensajes seguidos. Espera un rato")
    await _ensure_indexes(db)
    item = {
        "id": str(uuid4()),
        "team_id": body.team_id,
        "text": body.text,
        "author_id": user["id"],
        "author_name": user["name"],
        "created_at": _now(),
        "dismissed_by": [],
    }
    await db.announcements.insert_one(item)
    # Un aviso al móvil de quien tenga las notificaciones activas (mismo ajuste que el chat). Si falla, el mensaje ya está.
    recipients = await team_member_ids(db, [body.team_id], user["id"])
    await send_notifications(
        db,
        recipients,
        "chat",
        {"title": f"Mensaje de {user['name']}", "body": body.text[:140], "url": "/app", "tag": f"announcement-{item['id']}"},
    )
    return _public(item, await _authors(db, [item]))


@router.get("/pending")
async def pending_announcements(user=Depends(require_approved), db=Depends(get_db)):
    """Los mensajes que esta persona aún no ha cerrado, del más antiguo al más nuevo."""
    teams = _audience_teams(user)
    if teams is not None and not teams:
        return []
    since = _now() - timedelta(days=VISIBLE_DAYS)
    query = {
        "author_id": {"$ne": user["id"]},
        "dismissed_by": {"$ne": user["id"]},
        "created_at": {"$gt": since},
    }
    if teams is not None:
        query["team_id"] = {"$in": list(teams)}
    items = (
        await db.announcements.find(query)
        .sort("created_at", ASCENDING)
        .limit(MAX_PENDING)
        .to_list(MAX_PENDING)
    )
    authors = await _authors(db, items)
    return [_public(item, authors) for item in items]


@router.post("/{announcement_id}/dismiss", status_code=204)
async def dismiss_announcement(announcement_id: str, user=Depends(require_approved), db=Depends(get_db)):
    # Se cierra solo para esta persona; si el mensaje ya no existe, tampoco hay nada que cerrar.
    await db.announcements.update_one({"id": announcement_id}, {"$addToSet": {"dismissed_by": user["id"]}})


@router.get("")
async def sent_announcements(user=Depends(require_approved), db=Depends(get_db)):
    """Lo enviado recientemente a los equipos a los que esta persona puede escribir (para retirarlo si hace falta)."""
    if not _is_staff(user):
        raise HTTPException(status_code=403, detail="Solo para entrenadores y administradores")
    teams = _sendable_teams(user)
    query: dict = {} if teams is None else {"team_id": {"$in": list(teams)}}
    items = await db.announcements.find(query).sort("created_at", -1).limit(SENT_LIST).to_list(SENT_LIST)
    # Con el personaje de quien lo escribió: así se puede abrir la misma ventana que ve el equipo.
    authors = await _authors(db, items)
    return [_public(item, authors) for item in items]


@router.delete("/{announcement_id}", status_code=204)
async def delete_announcement(announcement_id: str, user=Depends(require_approved), db=Depends(get_db)):
    item: Optional[dict] = await db.announcements.find_one({"id": announcement_id})
    if not item:
        raise HTTPException(status_code=404, detail="Ese mensaje ya no existe")
    # Lo retira quien lo escribió o un administrador.
    if user.get("role") != "admin" and item["author_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Solo puede retirarlo quien lo escribió")
    await db.announcements.delete_one({"id": announcement_id})
