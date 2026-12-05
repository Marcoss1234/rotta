from datetime import datetime, timezone

from bson import json_util
from fastapi import APIRouter, Depends
from fastapi.responses import Response

from auth import require_admin
from ranking import _rated_teams
from clubs import current_club
from database import get_db

# Copia de seguridad: todo lo que cuesta rehacer, en un archivo que el administrador se descarga.
# No van las sesiones, los avisos al móvil ni los "está escribiendo", que se rehacen solos.
# Tampoco las fotos (perfil y chat): pesan demasiado para una sola descarga.
COLLECTIONS = [
    "users",
    "players",
    "attendance",
    "matches",
    "match_answers",
    "events",
    "ratings",
    "rating_weeks",
    "coin_entries",
    "honors",
    "live_matches",
    "training_stars",
    "team_schedules",
    "boards",
    "board_lineups",
    "chat_messages",
    "chat_reads",
    "inscripciones",
]
# Las notas y comentarios de los jugadores son privados (D24): en la copia solo salen las de los equipos que entrena quien
# la descarga. Un administrador que no entrena ningún equipo no se lleva ninguna nota; los administradores no tienen acceso
# automático. (La copia completa de todo el club, para restaurar, es la de GitHub: `tools/backup-db.sh`, que no pasa por aquí.)
PRIVATE_NOTES = "ratings"
# Las jugadas privadas de los jugadores (`boards` con `private: true`) solo las ve su autor en la app, ni siquiera los
# administradores; en la copia tampoco. Las del equipo (publicadas y borradores) y las alineaciones siguen como siempre.
BOARDS = "boards"

# Nunca salen de la base de datos, ni en la copia.
SECRET_FIELDS = {"password_hash", "temporary_password", "temporary_password_expires_at"}
MAX_PER_COLLECTION = 50_000

router = APIRouter(prefix="/api/admin")


@router.get("/backup")
async def download_backup(user=Depends(require_admin), db=Depends(get_db)):
    now = datetime.now(timezone.utc)
    data = {}
    for name in COLLECTIONS:
        if name == PRIVATE_NOTES:
            rated = _rated_teams(user)
            player_ids = [player["id"] async for player in db.players.find({"team_id": {"$in": list(rated)}}, {"id": 1})] if rated else []
            query = {"player_id": {"$in": player_ids}}
        elif name == BOARDS:
            query = {"$or": [{"private": {"$ne": True}}, {"created_by": user["id"]}]}
        else:
            query = {}
        documents = await db[name].find(query, {"_id": 0}).to_list(MAX_PER_COLLECTION)
        if name == "users":
            documents = [{key: value for key, value in document.items() if key not in SECRET_FIELDS} for document in documents]
        data[name] = documents
    payload = {
        "app": "Rotta",
        "created_at": now,
        "created_by": user["id"],
        "notes_scope": "Solo las notas de los equipos que entrena quien descarga la copia",
        "boards_scope": "Jugadas del equipo (publicadas y borradores) y alineaciones; sin las jugadas privadas de los jugadores",
        "counts": {name: len(documents) for name, documents in data.items()},
        "collections": data,
    }
    return Response(
        content=json_util.dumps(payload, ensure_ascii=False, indent=1),
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="copia-{current_club.get() or "club"}-{now.date().isoformat()}.json"',
            "Cache-Control": "no-store",
        },
    )
