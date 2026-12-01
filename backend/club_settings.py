"""Lo que es de cada club y ve todo el mundo: su nombre y su escudo, sus colores y sus equipos.

Se lee también desde la pantalla de entrada, antes de iniciar sesión, y solo lo cambia un administrador.
Cada persona elige además claro u oscuro en su móvil; eso no se guarda aquí.
Todo va en `club_settings`, documento `{"id": "club"}`; el escudo, en `club_files` (`{"id": "crest"}`).
"""
import json
from datetime import timedelta, datetime, timezone
from typing import Annotated, Literal, Optional, get_args
from uuid import uuid4

from bson import Binary
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from auth import require_admin
from clubs import with_club
from database import get_db
from limits import allow_or_429
from teams import ClubStructure, structure

router = APIRouter(prefix="/api")

# La app reduce el escudo antes de subirlo; esto es solo el tope por si alguien llama directamente.
MAX_CREST_BYTES = 200 * 1024


@router.get("/club/structure")
async def get_club_structure(_db=Depends(get_db)):
    """Los equipos del club, qué equipos juegan juntos y los grupos del ranking (ver teams.py).
    Pública, como los colores: la app la carga al arrancar. get_db ya la ha dejado a mano."""
    return structure().model_dump()


@router.put("/club/structure")
async def save_club_structure(body: ClubStructure, _admin=Depends(require_admin), db=Depends(get_db)):
    """El responsable del club guarda sus equipos (pantalla «Equipos del club»). No deja quitar un equipo que aún
    tiene gente (jugadores o cuentas): primero hay que pasarlos a otro equipo."""
    kept = {team.id for team in body.teams}
    in_use = set(await db.users.distinct("team_id")) | set(await db.players.distinct("team_id"))
    removed = sorted(team for team in in_use if team and team not in kept and team in {t.id for t in structure().teams})
    if removed:
        names = ", ".join(team_name_of(team) for team in removed)
        raise HTTPException(status_code=409, detail=f"Estos equipos tienen gente: {names}. Pásala a otro equipo antes de quitarlos.")
    await db.club_settings.update_one({"id": "club"}, {"$set": {"structure": body.model_dump()}}, upsert=True)
    return body.model_dump()


def team_name_of(team_id):
    return next((team.name for team in structure().teams if team.id == team_id), team_id)



# ---------- Nombre y escudo ----------

ClubName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=40, pattern=r"^[^\x00-\x1f\x7f<>]+$")]


# A quién escribir sobre los datos personales (sale en la política de privacidad, A1): un correo.
PrivacyContact = Annotated[str, StringConstraints(strip_whitespace=True, max_length=120, pattern=r"^$|^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$")]


class ClubIdentity(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[ClubName] = None
    privacy_contact: Optional[PrivacyContact] = None


def _crest_type(data):
    """Se mira el contenido, no lo que diga quien sube el archivo. Sin SVG: puede llevar código dentro."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


async def club_identity(db):
    """El nombre y el escudo del club. Sin ellos, None: la app enseña los de Rotta."""
    saved = (await db.club_settings.find_one({"id": "club"}, {"_id": 0, "identity": 1}) or {}).get("identity", {})
    version = saved.get("crest_version")
    return {
        "name": saved.get("name"),
        "privacy_contact": saved.get("privacy_contact") or None,
        "crest": with_club(f"/api/club/crest?v={version}") if version else None,
    }


@router.get("/club/identity")
async def get_club_identity(db=Depends(get_db)):
    return await club_identity(db)


@router.put("/club/identity")
async def save_club_identity(body: ClubIdentity, _user=Depends(require_admin), db=Depends(get_db)):
    # Solo lo que se manda: cambiar el nombre no borra el contacto, ni al revés.
    changes = {f"identity.{key}": value for key, value in body.model_dump(exclude_unset=True).items() if value is not None or key == "privacy_contact"}
    if not changes:
        raise HTTPException(status_code=422, detail="No hay nada que guardar")
    await db.club_settings.update_one({"id": "club"}, {"$set": changes}, upsert=True)
    return await club_identity(db)


@router.put("/club/crest")
async def upload_club_crest(request: Request, _user=Depends(require_admin), db=Depends(get_db)):
    await allow_or_429(db, f"crest:{_user['id']}", 10, timedelta(hours=1), "Has cambiado el escudo muchas veces. Espera un rato")
    data = await request.body()
    if len(data) > MAX_CREST_BYTES:
        raise HTTPException(status_code=413, detail="El escudo es demasiado grande")
    content_type = _crest_type(data)
    if not content_type:
        raise HTTPException(status_code=415, detail="Sube el escudo en PNG, JPG o WebP")
    await db.club_files.update_one(
        {"id": "crest"},
        {"$set": {"data": Binary(data), "content_type": content_type, "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    await db.club_settings.update_one({"id": "club"}, {"$set": {"identity.crest_version": uuid4().hex[:12]}}, upsert=True)
    return await club_identity(db)


@router.delete("/club/crest")
async def delete_club_crest(_user=Depends(require_admin), db=Depends(get_db)):
    await db.club_files.delete_one({"id": "crest"})
    await db.club_settings.update_one({"id": "club"}, {"$unset": {"identity.crest_version": ""}})
    return await club_identity(db)


def _short_name(name, limit=12):
    if len(name) <= limit:
        return name
    cut = name[: limit + 1].rsplit(" ", 1)[0].strip()
    return cut if cut else name[:limit]


@router.get("/club/manifest.webmanifest")
async def get_club_manifest(db=Depends(get_db)):
    """La app instalada en el móvil con el nombre y el escudo del club (A3). Sin ellos, los de Rotta.
    El navegador la pide sin cabeceras: el club va en el enlace (?club=) o en el subdominio."""
    identity = await club_identity(db)
    name = identity["name"] or "Rotta"
    icons = [{"src": "/rotta-logo.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any"}]
    if identity["crest"]:
        crest = await db.club_files.find_one({"id": "crest"}, {"_id": 0, "content_type": 1})
        icons.insert(0, {"src": identity["crest"], "sizes": "256x256", "type": crest["content_type"], "purpose": "any"})
    start = with_club("/app")
    manifest = {
        "id": start,
        "name": name if name == "Rotta" else f"{name} · con Rotta",
        # Bajo el icono caben unas 12 letras: se corta por palabras, no a mitad de una.
        "short_name": _short_name(name),
        "description": "Plantillas, entrenamientos, partidos y chat de tu club.",
        "lang": "es",
        "start_url": start,
        "scope": "/app",
        "display": "standalone",
        "orientation": "portrait",
        "background_color": "#0A0A0C",
        "theme_color": "#0A0A0C",
        "icons": icons,
    }
    return Response(content=json.dumps(manifest, ensure_ascii=False), media_type="application/manifest+json", headers={"Cache-Control": "no-cache"})


@router.get("/club/crest")
async def get_club_crest(db=Depends(get_db)):
    """Pública: sale en la pantalla de entrada."""
    crest = await db.club_files.find_one({"id": "crest"})
    if not crest:
        raise HTTPException(status_code=404, detail="El club no tiene escudo")
    return Response(
        content=bytes(crest["data"]),
        media_type=crest["content_type"],
        headers={
            # Cada escudo nuevo tiene otra dirección (?v=), así que esta nunca cambia.
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )


# ---------- Colores ----------

HexColor = Field(pattern=r"^#[0-9A-Fa-f]{6}$")
# Los temas de Rotta (los mismos que src/app/themes.js). Un club que no ha elegido usa Tinta.
ThemeStyle = Literal["lima", "naranja", "tinta"]
DEFAULT_STYLE = "tinta"
# Rotta por defecto: morado y cian sobre negro, con el tema Tinta.
DEFAULTS = {"brand": "#7C3AED", "accent": "#22D3EE", "mode": "dark", "style": DEFAULT_STYLE}


class ClubTheme(BaseModel):
    model_config = ConfigDict(extra="forbid")

    brand: str = HexColor
    accent: str = HexColor
    mode: Literal["light", "dark"]
    # Opcional: una app que todavía no conoce los temas guarda sus colores sin cambiar el tema del club.
    style: ThemeStyle | None = None


async def club_theme(db):
    saved = await db.club_settings.find_one({"id": "club"}, {"_id": 0, "theme": 1})
    theme = {**DEFAULTS, **(saved or {}).get("theme", {})}
    # Un tema que ya no existe (o escrito a mano mal) no rompe la app: vuelve al de por defecto.
    if theme["style"] not in get_args(ThemeStyle):
        theme["style"] = DEFAULT_STYLE
    return theme


@router.get("/club/theme")
async def get_club_theme(db=Depends(get_db)):
    return await club_theme(db)


@router.put("/club/theme")
async def save_club_theme(body: ClubTheme, user=Depends(require_admin), db=Depends(get_db)):
    changes = {"theme.brand": body.brand.upper(), "theme.accent": body.accent.upper(), "theme.mode": body.mode}
    if body.style is not None:
        changes["theme.style"] = body.style
    await db.club_settings.update_one({"id": "club"}, {"$set": changes}, upsert=True)
    return await club_theme(db)
