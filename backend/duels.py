"""Duelo de saques: un minijuego 1v1 por turnos entre dos personas del club.

Uno reta a otro; cada uno hace 5 saques cuando quiera (el retado tiene 48 h). Cada saque son dos toques en el móvil:
la dirección (`aim`, de 0 a 1, de izquierda a derecha) y la fuerza (`power`, de 0 a 1). El servidor calcula dónde cae
el balón en el campo contrario, con un poco de viento que es el mismo para los dos, y cuántos puntos vale. Cuando los dos
han jugado sale el resultado y se dan los Club Coins (con tope diario).

Lo calcula el servidor (no el móvil), con la misma cuenta que usa la web para la animación (src/app/duels.js).
"""

import random
from datetime import datetime, timedelta, timezone
from typing import Annotated, List
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from pymongo import ASCENDING, DESCENDING

from auth import characters_by_user, heights_by_user
from database import get_db
from honors import crowns_by_user, give_coins
from notifications import send_notifications
from players import require_approved

CLUB_TIME = ZoneInfo("Europe/Madrid")
SERVES = 5
ANSWER_HOURS = 48
# Retos que puede lanzar cada uno al día, y coins de los duelos que puede ganar al día (para que no se juegue solo por
# monedas ni se haga trampa retándose sin parar).
CHALLENGES_PER_DAY = 3
WIN_COINS = 5
PLAY_COINS = 1
DAILY_COINS = 15
MAX_LISTED = 30
# Viento de cada saque: cuánto puede desviar el balón de lado y de largo (en fracción del campo).
WIND_SIDE = 0.08
WIND_DEPTH = 0.06

router = APIRouter(prefix="/api/duelos")
_indexes_ready = False

Unit = Annotated[float, Field(ge=0, le=1)]


class Serve(BaseModel):
    model_config = ConfigDict(extra="forbid")

    aim: Unit
    power: Unit


class Challenge(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rival_id: str = Field(min_length=1, max_length=64)


class Play(BaseModel):
    model_config = ConfigDict(extra="forbid")

    serves: List[Serve] = Field(min_length=SERVES, max_length=SERVES)


async def _ensure_indexes(db):
    global _indexes_ready
    if _indexes_ready:
        return
    await db.duels.create_index([("id", ASCENDING)], unique=True)
    await db.duels.create_index([("players", ASCENDING), ("created_at", DESCENDING)])
    await db.duels.create_index([("challenger_id", ASCENDING), ("created_at", DESCENDING)])
    _indexes_ready = True


def _now():
    return datetime.now(timezone.utc)


def _aware(moment):
    return moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment


def _start_of_day():
    """El principio del día de hoy en el club (para contar retos y coins del día)."""
    today = datetime.now(CLUB_TIME).replace(hour=0, minute=0, second=0, microsecond=0)
    return today.astimezone(timezone.utc)


# ---------- La cuenta de cada saque (la misma que src/app/duels.js) ----------


def landing(aim, power, wind):
    """Dónde cae el balón en el campo contrario: x de 0 a 1 de lado a lado y `depth` de 0 (la red) a 1 (el fondo).
    Fuera de 0–1: fuera (o en la red, si depth < 0)."""
    x = -0.15 + aim * 1.3 + wind["x"]
    depth = -0.2 + power * 1.45 + wind["d"]
    return round(x, 4), round(depth, 4)


def points_at(x, depth):
    """Puntos según la zona: esquinas del fondo 3; fondo centro y bandas del medio 2; el resto 1; red o fuera 0."""
    if depth < 0 or depth > 1 or x < 0 or x > 1:
        return 0
    column = min(2, int(x * 3))
    row = min(2, int(depth * 3))  # 0 cerca de la red, 2 al fondo
    side = column != 1
    if row == 2:
        return 3 if side else 2
    if row == 1:
        return 2 if side else 1
    return 1


def score_serves(serves, winds):
    shots = []
    for serve, wind in zip(serves, winds):
        x, depth = landing(serve["aim"], serve["power"], wind)
        shots.append({"aim": serve["aim"], "power": serve["power"], "x": x, "depth": depth, "points": points_at(x, depth)})
    return shots, sum(shot["points"] for shot in shots)


def new_winds(rng=None):
    rng = rng or random.SystemRandom()
    return [{"x": round(rng.uniform(-WIND_SIDE, WIND_SIDE), 3), "d": round(rng.uniform(-WIND_DEPTH, WIND_DEPTH), 3)} for _ in range(SERVES)]


# ---------- Quién puede jugar ----------


def _can_play(user):
    return user.get("status") == "approved" and user.get("role") != "familia"


def _require_player(user):
    if not _can_play(user):
        raise HTTPException(status_code=403, detail="Los duelos son para jugadores y cuerpo técnico")
    return user


async def _people(db, user_ids):
    users = await db.users.find({"id": {"$in": list(user_ids)}}, {"id": 1, "name": 1, "team_id": 1}).to_list(len(user_ids))
    characters = await characters_by_user(db, user_ids)
    heights = await heights_by_user(db, user_ids)
    crowns = await crowns_by_user(db, user_ids)
    return {
        person["id"]: {
            "id": person["id"],
            "name": person["name"],
            "team_id": person.get("team_id"),
            "character": characters.get(person["id"]),
            "height_cm": heights.get(person["id"]),
            "crown": crowns.get(person["id"]),
        }
        for person in users
    }


# ---------- Coins (con tope diario) ----------


async def _coins_today(db, user_id):
    entries = await db.coin_entries.find({"user_id": user_id, "kind": "duel", "created_at": {"$gte": _start_of_day()}}, {"amount": 1}).to_list(500)
    return sum(entry["amount"] for entry in entries)


async def _pay(db, user_id, amount, label, ref):
    """Da coins de un duelo sin pasarse del tope del día. Devuelve cuántos ha dado."""
    room = max(0, DAILY_COINS - await _coins_today(db, user_id))
    amount = min(amount, room)
    if amount <= 0:
        return 0
    return amount if await give_coins(db, user_id, amount, "duel", label, ref) else 0


# ---------- Estados ----------


async def _settle(db, duel, names):
    """Cierra el duelo si ya han jugado los dos (o caduca si se acabó el plazo). Devuelve el duelo al día."""
    if duel["status"] != "pending":
        return duel
    plays = duel.get("plays", {})
    both = all(player in plays for player in duel["players"])
    expired = not both and _aware(duel["expires_at"]) <= _now()
    if not both and not expired:
        return duel
    changes = {"finished_at": _now()}
    coins = {}
    if both:
        challenger, rival = duel["players"]
        a, b = plays[challenger]["score"], plays[rival]["score"]
        winner = challenger if a > b else rival if b > a else None
        changes.update({"status": "finished", "winner_id": winner})
        for player in duel["players"]:
            other = names.get(rival if player == challenger else challenger, "tu rival")
            amount = PLAY_COINS + (WIN_COINS if player == winner else 0)
            label = f"{'Ganas' if player == winner else 'Juegas'} el duelo de saques contra {other}"[:80]
            coins[player] = await _pay(db, player, amount, label, f"duel:{duel['id']}:{player}")
    else:
        # Nadie gana por no presentarse el otro (si no, bastaría retar a alguien que no entra); quien jugó, su coin.
        changes.update({"status": "expired", "winner_id": None})
        for player in plays:
            coins[player] = await _pay(db, player, PLAY_COINS, "Juegas un duelo de saques", f"duel:{duel['id']}:{player}")
    changes["coins"] = coins
    # Solo lo cierra quien llega primero (dos peticiones a la vez no dan coins dos veces: give_coins tampoco lo permitiría).
    result = await db.duels.update_one({"id": duel["id"], "status": "pending"}, {"$set": changes})
    if result.modified_count:
        duel = {**duel, **changes}
        if both:
            await _notify_result(db, duel, names)
    else:
        duel = await db.duels.find_one({"id": duel["id"]})
    return duel


def _view(duel, me, people):
    """El duelo visto por `me`: la puntuación del otro solo se ve cuando ya ha terminado."""
    challenger, rival = duel["players"]
    other = rival if me == challenger else challenger
    plays = duel.get("plays", {})
    finished = duel["status"] == "finished"
    mine = plays.get(me)
    theirs = plays.get(other)
    winner = duel.get("winner_id")
    return {
        "id": duel["id"],
        "status": duel["status"],
        "challenged_by_me": me == challenger,
        "opponent": people.get(other) or {"id": other, "name": "Alguien que ya no está"},
        "created_at": duel["created_at"],
        "expires_at": duel["expires_at"],
        "winds": duel["winds"],
        "mine": {"score": mine["score"], "shots": mine["shots"]} if mine else None,
        "theirs": {"played": bool(theirs), **({"score": theirs["score"], "shots": theirs["shots"]} if theirs and finished else {})},
        "result": None if not finished else "tie" if winner is None else "won" if winner == me else "lost",
        "coins": duel.get("coins", {}).get(me, 0),
    }


async def _notify_result(db, duel, names):
    challenger, rival = duel["players"]
    for player in duel["players"]:
        other = names.get(rival if player == challenger else challenger, "tu rival")
        result = "¡Has ganado" if duel.get("winner_id") == player else "Empate" if duel.get("winner_id") is None else "Has perdido"
        await send_notifications(
            db, [player], "duels",
            {"title": "Duelo de saques", "body": f"{result} contra {other}!" if result.startswith("¡") else f"{result} contra {other}", "url": "/app/duelos"},
            topic=f"duel-{duel['id'][:20]}",
        )


async def _my_duels(db, user_id):
    duels = await db.duels.find({"players": user_id}).sort("created_at", -1).to_list(MAX_LISTED)
    ids = {player for duel in duels for player in duel["players"]}
    people = await _people(db, ids) if ids else {}
    names = {person_id: person["name"] for person_id, person in people.items()}
    settled = [await _settle(db, duel, names) for duel in duels]
    return [_view(duel, user_id, people) for duel in settled]


# ---------- Rutas ----------


@router.get("")
async def list_duels(user=Depends(require_approved), db=Depends(get_db)):
    """Tus duelos (pendientes, esperando y terminados), contra quién puedes jugar y cuánto te queda hoy."""
    _require_player(user)
    await _ensure_indexes(db)
    rivals = await db.users.find({"status": "approved", "role": {"$ne": "familia"}, "id": {"$ne": user["id"]}}, {"id": 1}).to_list(5000)
    people = await _people(db, [rival["id"] for rival in rivals])
    sent_today = await db.duels.count_documents({"challenger_id": user["id"], "created_at": {"$gte": _start_of_day()}})
    return {
        "duels": await _my_duels(db, user["id"]),
        "rivals": sorted(people.values(), key=lambda person: person["name"].lower()),
        "challenges_left": max(0, CHALLENGES_PER_DAY - sent_today),
        "coins_today": await _coins_today(db, user["id"]),
        "me": (await _people(db, [user["id"]])).get(user["id"]),
        "rules": {"serves": SERVES, "answer_hours": ANSWER_HOURS, "win_coins": WIN_COINS, "play_coins": PLAY_COINS, "daily_coins": DAILY_COINS},
    }


@router.post("", status_code=201)
async def challenge(body: Challenge, user=Depends(require_approved), db=Depends(get_db)):
    _require_player(user)
    await _ensure_indexes(db)
    if body.rival_id == user["id"]:
        raise HTTPException(status_code=422, detail="No puedes retarte a ti mismo")
    rival = await db.users.find_one({"id": body.rival_id})
    if not rival or not _can_play(rival):
        raise HTTPException(status_code=404, detail="Esa persona no puede jugar duelos")
    if await db.duels.count_documents({"challenger_id": user["id"], "created_at": {"$gte": _start_of_day()}}) >= CHALLENGES_PER_DAY:
        raise HTTPException(status_code=429, detail=f"Hoy ya has lanzado {CHALLENGES_PER_DAY} retos. Mañana más")
    open_duel = await db.duels.find_one({"players": {"$all": [user["id"], rival["id"]]}, "status": "pending", "expires_at": {"$gt": _now()}})
    if open_duel:
        raise HTTPException(status_code=409, detail=f"Ya tienes un duelo sin terminar con {rival['name']}")
    now = _now()
    duel = {
        "id": str(uuid4()),
        "players": [user["id"], rival["id"]],
        "challenger_id": user["id"],
        "created_at": now,
        "expires_at": now + timedelta(hours=ANSWER_HOURS),
        "status": "pending",
        "winds": new_winds(),
        "plays": {},
    }
    await db.duels.insert_one(duel)
    await send_notifications(
        db, [rival["id"]], "duels",
        {"title": "¡Te han retado!", "body": f"{user['name']} te reta a un duelo de saques", "url": "/app/duelos"},
        topic=f"duel-{duel['id'][:20]}",
    )
    people = await _people(db, duel["players"])
    return _view(duel, user["id"], people)


@router.post("/{duel_id}/jugar")
async def play(duel_id: str, body: Play, user=Depends(require_approved), db=Depends(get_db)):
    _require_player(user)
    await _ensure_indexes(db)
    duel = await db.duels.find_one({"id": duel_id, "players": user["id"]})
    if not duel:
        raise HTTPException(status_code=404, detail="No encuentro ese duelo")
    people = await _people(db, duel["players"])
    names = {person_id: person["name"] for person_id, person in people.items()}
    duel = await _settle(db, duel, names)
    if duel["status"] != "pending":
        raise HTTPException(status_code=409, detail="Este duelo ya ha terminado")
    if user["id"] in duel.get("plays", {}):
        raise HTTPException(status_code=409, detail="Ya has hecho tus saques en este duelo")
    shots, score = score_serves([serve.model_dump() for serve in body.serves], duel["winds"])
    turn = {"shots": shots, "score": score, "played_at": _now()}
    # Solo si aún no había jugado (dos envíos a la vez no cuentan dos veces).
    result = await db.duels.update_one({"id": duel_id, f"plays.{user['id']}": {"$exists": False}}, {"$set": {f"plays.{user['id']}": turn}})
    if not result.modified_count:
        raise HTTPException(status_code=409, detail="Ya has hecho tus saques en este duelo")
    duel = await _settle(db, await db.duels.find_one({"id": duel_id}), names)
    return _view(duel, user["id"], people)


@router.post("/{duel_id}/rechazar")
async def decline(duel_id: str, user=Depends(require_approved), db=Depends(get_db)):
    """El retado puede decir que no (mientras no haya jugado)."""
    _require_player(user)
    await _ensure_indexes(db)
    duel = await db.duels.find_one({"id": duel_id, "players": user["id"]})
    if not duel:
        raise HTTPException(status_code=404, detail="No encuentro ese duelo")
    if duel["challenger_id"] == user["id"]:
        raise HTTPException(status_code=422, detail="Un reto tuyo no lo puedes rechazar")
    result = await db.duels.update_one(
        {"id": duel_id, "status": "pending", f"plays.{user['id']}": {"$exists": False}},
        {"$set": {"status": "declined", "finished_at": _now()}},
    )
    if not result.modified_count:
        raise HTTPException(status_code=409, detail="Este duelo ya no se puede rechazar")
    people = await _people(db, duel["players"])
    return _view(await db.duels.find_one({"id": duel_id}), user["id"], people)
