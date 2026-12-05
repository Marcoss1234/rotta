import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from limits import write_limit
from pydantic import BaseModel, ConfigDict, EmailStr, Field

from attendance import router as attendance_router
from auth import router as auth_router
from backup import router as backup_router
from boards import lineups_router as board_lineups_router, router as boards_router
from characters import router as characters_router
from coins import router as coins_router
from duels import duel_live_router, router as duels_router
from announcements import router as announcements_router
from help_requests import router as help_router
from live import router as live_router
from shop import router as shop_router
from chat import router as chat_router
from club_settings import router as club_settings_router
from club_onboarding import router as club_onboarding_router
from club_signup import router as club_signup_router
from spa import SinglePageApp
from database import close_db, get_db
from events import router as events_router
from matches import router as matches_router
from notifications import router as notifications_router
from password_auth import router as password_auth_router
from players import router as players_router
from privacy import router as privacy_router
from ranking import router as ranking_router
from schedules import router as schedules_router
from user_profile import router as profile_router

# Sin documentación interactiva pública (/docs, /redoc, /openapi.json): enseñaría a cualquiera el mapa de todas las rutas.
# Para verla en local: ENABLE_API_DOCS=true.
_DOCS = os.environ.get("ENABLE_API_DOCS", "").lower() == "true"
app = FastAPI(title="Rotta API", docs_url="/docs" if _DOCS else None, redoc_url="/redoc" if _DOCS else None, openapi_url="/openapi.json" if _DOCS else None)


@app.exception_handler(RequestValidationError)
async def validation_error(_request: Request, error: RequestValidationError):
    """Los errores 422 dicen qué campo está mal y por qué, pero NO devuelven lo que se envió: FastAPI lo incluye de serie
    (`input`) y ahí van contraseñas, códigos de invitación y correos. Tampoco `ctx` ni `url`, que no hacen falta."""
    errors = [{key: value for key, value in item.items() if key in ("type", "loc", "msg")} for item in error.errors()]
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(errors)})
api_router = APIRouter(prefix="/api")


class StatusCheck(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str = Field(default_factory=lambda: str(uuid4()))
    client_name: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class StatusCheckCreate(BaseModel):
    client_name: str = Field(min_length=1, max_length=120)


class InscripcionCreate(BaseModel):
    nombre: str = Field(min_length=2, max_length=120)
    email: EmailStr
    telefono: str = Field(min_length=6, max_length=30)
    categoria: Literal[
        "Club Escuela",
        "Club Senior Femenino",
        "Club Masculino",
        "Club Playa",
    ]
    posicion: Literal["Líbero", "Colocador", "Receptor", "Central", "Opuesto"]
    experiencia: str = Field(default="", max_length=600)


class InscripcionResponse(InscripcionCreate):
    id: str
    created_at: datetime


@api_router.get("/")
async def root():
    return {"message": "Rotta Volleyball Club API"}


# Rutas públicas que escriben en la base de datos sin iniciar sesión. La web no las usa
# (el formulario va por WhatsApp), así que solo se activan si se pide expresamente.
legacy_router = APIRouter(prefix="/api")


@legacy_router.post("/status", response_model=StatusCheck)
async def create_status_check(input_data: StatusCheckCreate, db=Depends(get_db)):
    status = StatusCheck(**input_data.model_dump())
    document = status.model_dump()
    document["timestamp"] = status.timestamp.isoformat()
    await db.status_checks.insert_one(document)
    return status


@legacy_router.get("/status", response_model=list[StatusCheck])
async def get_status_checks(db=Depends(get_db)):
    documents = await db.status_checks.find({}, {"_id": 0}).to_list(1000)
    for document in documents:
        if isinstance(document.get("timestamp"), str):
            document["timestamp"] = datetime.fromisoformat(document["timestamp"])
    return documents


@legacy_router.post("/inscripciones", response_model=InscripcionResponse, status_code=201)
async def create_inscripcion(input_data: InscripcionCreate, db=Depends(get_db)):
    created_at = datetime.now(timezone.utc)
    document = input_data.model_dump()
    document["created_at"] = created_at.isoformat()
    result = await db.inscripciones.insert_one(document)
    return InscripcionResponse(
        id=str(result.inserted_id),
        created_at=created_at,
        **input_data.model_dump(),
    )


WRITE_LIMIT = [Depends(write_limit)]
app.include_router(api_router)
app.include_router(auth_router, dependencies=WRITE_LIMIT)
app.include_router(backup_router, dependencies=WRITE_LIMIT)
app.include_router(password_auth_router, dependencies=WRITE_LIMIT)
app.include_router(players_router, dependencies=WRITE_LIMIT)
app.include_router(privacy_router, dependencies=WRITE_LIMIT)
app.include_router(attendance_router, dependencies=WRITE_LIMIT)
app.include_router(announcements_router, dependencies=WRITE_LIMIT)
app.include_router(chat_router, dependencies=WRITE_LIMIT)
app.include_router(club_settings_router, dependencies=WRITE_LIMIT)
app.include_router(club_onboarding_router, dependencies=WRITE_LIMIT)
# El alta de un club no tiene club todavía (no puede usar get_db): lleva sus propios límites en la base central.
app.include_router(club_signup_router)
app.include_router(matches_router, dependencies=WRITE_LIMIT)
app.include_router(events_router, dependencies=WRITE_LIMIT)
app.include_router(ranking_router, dependencies=WRITE_LIMIT)
app.include_router(boards_router, dependencies=WRITE_LIMIT)
app.include_router(board_lineups_router, dependencies=WRITE_LIMIT)
app.include_router(schedules_router, dependencies=WRITE_LIMIT)
app.include_router(duels_router, dependencies=WRITE_LIMIT)
app.include_router(duel_live_router)
app.include_router(notifications_router, dependencies=WRITE_LIMIT)
app.include_router(profile_router, dependencies=WRITE_LIMIT)
app.include_router(characters_router, dependencies=WRITE_LIMIT)
app.include_router(coins_router, dependencies=WRITE_LIMIT)
app.include_router(help_router, dependencies=WRITE_LIMIT)
app.include_router(live_router, dependencies=WRITE_LIMIT)
app.include_router(shop_router, dependencies=WRITE_LIMIT)
if os.environ.get("ENABLE_PUBLIC_WRITE_ROUTES", "").lower() == "true":
    app.include_router(legacy_router, dependencies=WRITE_LIMIT)

frontend_dist = Path(__file__).resolve().parents[1] / "frontend-dist"
if frontend_dist.is_dir():
    app.mount("/", SinglePageApp(frontend_dist), name="frontend")

origins = [
    origin.strip()
    for origin in os.environ.get("CORS_ORIGINS", "http://localhost:5173").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
    allow_headers=["Content-Type"],
)



# Lo más grande que acepta la API en una petición (la foto más grande del chat son 2 MB): se mira ANTES de leer el cuerpo,
# para que nadie agote la memoria del servidor mandando un archivo enorme.
MAX_REQUEST_BYTES = 3 * 1024 * 1024


@app.middleware("http")
async def limit_request_size(request, call_next):
    if request.scope["path"].startswith("/api") and request.method not in ("GET", "HEAD", "OPTIONS"):
        length = request.headers.get("content-length", "")
        chunked = "chunked" in request.headers.get("transfer-encoding", "").lower()
        if chunked or (length and (not length.isdigit() or int(length) > MAX_REQUEST_BYTES)):
            return JSONResponse(status_code=413, content={"detail": "La petición es demasiado grande"})
    return await call_next(request)


@app.middleware("http")
async def security_headers(request, call_next):
    """Cabeceras de seguridad en todas las respuestas (API y web)."""
    response = await call_next(request)
    headers = response.headers
    headers.setdefault("X-Content-Type-Options", "nosniff")
    # Que nadie meta la app dentro de otra página (clics engañosos), ni cargue objetos o formularios ajenos.
    headers.setdefault("X-Frame-Options", "DENY")
    headers.setdefault("Content-Security-Policy", "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'")
    headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
    if os.environ.get("COOKIE_SECURE", "true").lower() != "false":
        headers.setdefault("Strict-Transport-Security", "max-age=31536000")
    # Los datos de la API son de cada persona: que ninguna caché compartida los guarde.
    if request.scope["path"].startswith("/api") and "cache-control" not in headers and headers.get("content-type", "").startswith("application/json"):
        headers["Cache-Control"] = "no-store"
    return response


logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)


@app.on_event("shutdown")
async def shutdown_db_client():
    close_db()
