"""Por dónde va el asistente de alta de un club (pasos 3 y 4) y su lista de inicio, para seguir si se interrumpe.

Se guarda en `club_settings {"id": "club"}.onboarding = {"step": 3 | 4, "done": bool, "invite_shared": bool,
"checklist_closed": bool}`: `done` es el asistente; `invite_shared` y `checklist_closed` son de la lista de inicio de la
pantalla de Inicio (enlaces compartidos y lista cerrada). Los demás pasos de la lista se calculan con los datos reales. Solo lo crea el alta de un club
(club_signup.py); los clubs que ya existían no lo tienen y se tratan como terminados: no se les enseña el asistente.
Solo lo ven y lo cambian los administradores.
"""
from typing import Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from auth import require_admin
from database import get_db

router = APIRouter(prefix="/api")

FIRST_STEP = 3  # los pasos 1 y 2 (cuenta y club) son el propio alta
LAST_STEP = 4


def initial_state():
    return {"step": FIRST_STEP, "done": False, "invite_shared": False, "checklist_closed": False}


def _clean(state):
    if not isinstance(state, dict):
        return {"step": LAST_STEP, "done": True, "invite_shared": False, "checklist_closed": True}
    step = state.get("step")
    step = step if isinstance(step, int) and FIRST_STEP <= step <= LAST_STEP else FIRST_STEP
    return {
        "step": step,
        "done": bool(state.get("done")),
        "invite_shared": bool(state.get("invite_shared")),
        "checklist_closed": bool(state.get("checklist_closed")),
    }


class OnboardingUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Todo opcional: cada pantalla manda solo lo suyo. Nada retrocede (lo hecho no se deshace).
    step: Optional[int] = Field(default=None, ge=FIRST_STEP, le=LAST_STEP)
    done: bool = False
    invite_shared: bool = False
    checklist_closed: bool = False


@router.get("/club/onboarding")
async def get_onboarding(_admin=Depends(require_admin), db=Depends(get_db)):
    settings = await db.club_settings.find_one({"id": "club"}, {"onboarding": 1}) or {}
    return _clean(settings.get("onboarding"))


@router.put("/club/onboarding")
async def save_onboarding(body: OnboardingUpdate, _admin=Depends(require_admin), db=Depends(get_db)):
    settings = await db.club_settings.find_one({"id": "club"}, {"onboarding": 1}) or {}
    current = settings.get("onboarding")
    if not isinstance(current, dict):
        # Un club que no pasó por el asistente no lo estrena por aquí.
        return _clean(None)
    # Nunca se retrocede ni se reabre un asistente terminado: un cliente atrasado no puede deshacer el avance.
    before = _clean(current)
    state = {
        "step": max(body.step or FIRST_STEP, before["step"]),
        "done": before["done"] or body.done,
        "invite_shared": before["invite_shared"] or body.invite_shared,
        "checklist_closed": before["checklist_closed"] or body.checklist_closed,
    }
    await db.club_settings.update_one({"id": "club"}, {"$set": {"onboarding": state}})
    return state
