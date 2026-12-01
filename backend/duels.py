"""Duelo de saques: un minijuego 1v1 por turnos entre dos personas del club.

Saque contra recepción, en tres turnos (cada uno con 48 h):
  1. Quien reta hace sus 5 saques.
  2. El retado recibe esos 5 y hace sus 5 saques.
  3. Quien retó recibe los 5 del otro: sale el resultado.

Cada saque son dos toques en el móvil: la dirección (`aim`, de 0 a 1, de izquierda a derecha) y la fuerza (`power`,
de 0 a 1). El servidor calcula dónde cae el balón en el campo contrario, con un poco de viento que es el mismo para los
dos, y cuántos puntos vale. Para recibir, el móvil manda dónde tocó el jugador y cuánto tardó (`Reception`): si estaba
dentro del rectángulo de recepción (RECEIVE_HALF) alrededor del bote y a tiempo, el saque se recibe. Al final se dan los Club Coins (con tope diario).

Lo calcula el servidor (no el móvil), con la misma cuenta que usa la web para la animación (src/app/duels.js).
"""

import math
import os
import random
from datetime import datetime, timedelta, timezone
from typing import Annotated, List, Literal, Optional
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
from serve_sim import simulate_serve, sim_config

CLUB_TIME = ZoneInfo("Europe/Madrid")
SERVES = 5
ANSWER_HOURS = 48
# Retos que puede lanzar cada uno al día, y coins de los duelos que puede ganar al día (para que no se juegue solo por
# monedas ni se haga trampa retándose sin parar).
# PRUEBAS: sin límite de retos al día (999). Para volver a 2 al día basta con poner DUEL_CHALLENGES_PER_DAY=2 en el entorno (o cambiarlo aquí).
CHALLENGES_PER_DAY = int(os.getenv("DUEL_CHALLENGES_PER_DAY", "999"))
WIN_COINS = 3
PLAY_COINS = 0
DAILY_COINS = 6
MAX_LISTED = 30
# Viento de cada saque: cuánto puede desviar el balón de lado y de largo (en fracción del campo).
WIND_SIDE = 0.08
WIND_DEPTH = 0.06
# Recibir: a cuánto del bote (en fracción del campo) hay que tocar, lo que tarda en llegar cada saque (cada uno un poco
# más rápido) y la tolerancia de tiempo (el móvil mide el tiempo, no el servidor).
# El que recibe tiene en el dedo un rectángulo pequeño (en el suelo): si el balón cae dentro, lo ha recibido. Medidas de medio rectángulo,
# en fracción del campo (de 9 m): 0,09 de ancho (0,8 m) y 0,06 de largo (0,55 m); un flotante, un 20 % más pequeño.
RECEIVE_HALF_WIDTH = 0.09
RECEIVE_HALF_DEPTH = 0.06
RECEIVE_POINTS = 2
FAULT_POINTS = 1
FLIGHT_MS = 1500
FLIGHT_FASTER = 0.93
TIME_GRACE_MS = 150
# Tipos de saque (se eligen al deslizar el dedo): el potente llega antes; el flotante tarda más, tiembla en el aire (por eso es
# más difícil de colocarse bajo él: radio menor) y no llega a las esquinas del fondo (como mucho 2 puntos).
FLIGHT_BY_KIND = {"power": 0.92, "float": 1.1}
FLOAT_BOX_SCALE = 0.8
FLOAT_MAX_POINTS = 2
# Efecto: cuánto desvía a un lado el balón el efecto máximo (curva de 1), y cuánto tiembla un flotante.
CURVE_SIDE = 0.35
FLOAT_WOBBLE_SIDE = 0.10
FLOAT_WOBBLE_DEPTH = 0.07

# Física nueva del saque (fase B): apagada de serie (el vuelo es el de siempre). Se enciende para todos con DUEL_SIM=on o, en cada
# duelo, al retar (`Challenge.sim`, si DUEL_SIM_CLIENT no es «off»). El duelo guarda los ajustes con los que se creó: los dos jugadores
# y la reproducción usan siempre esos, aunque luego cambie el entorno. Ajustes por entorno: DUEL_SIM_ARCADE, DUEL_SIM_PULL,
# DUEL_SIM_DEPTH (length|speed), DUEL_SIM_TIMESCALE.
SIM_KEYS = ("on", "arcade", "pull", "depth", "timeScale")


def env_sim():
    """Los ajustes de la física del saque que dice el entorno (los de serie si no dice nada)."""
    over = {"on": os.getenv("DUEL_SIM", "off").lower() == "on"}
    for key, name in (("arcade", "DUEL_SIM_ARCADE"), ("pull", "DUEL_SIM_PULL"), ("timeScale", "DUEL_SIM_TIMESCALE")):
        if os.getenv(name):
            try:
                over[key] = float(os.getenv(name))
            except ValueError:
                pass
    if os.getenv("DUEL_SIM_DEPTH"):
        over["depth"] = os.getenv("DUEL_SIM_DEPTH")
    cfg = sim_config(over)
    return {key: cfg[key] for key in SIM_KEYS}


def allow_client_sim():
    return os.getenv("DUEL_SIM_CLIENT", "on").lower() != "off"


def duel_sim(requested):
    """Los ajustes de este duelo: los del entorno y, si se permite y los pide quien reta, los suyos (limitados). None = vuelo de siempre."""
    over = dict(env_sim())
    if requested is not None and allow_client_sim():
        over.update({key: value for key, value in requested.items() if value is not None and key in SIM_KEYS})
    cfg = sim_config(over)
    return {key: cfg[key] for key in SIM_KEYS} if cfg["on"] else None


# Quién juega en cada turno y qué hace.
TURN_TODO = {1: "serve", 2: "receive+serve", 3: "receive"}
LAST_TURN = 3

router = APIRouter(prefix="/api/duelos")
_indexes_ready = False

Unit = Annotated[float, Field(ge=0, le=1)]


class Serve(BaseModel):
    """Un saque: dirección y fuerza (de 0 a 1), el efecto (de -1, curva a la izquierda, a 1, a la derecha) y el tipo."""

    model_config = ConfigDict(extra="forbid")

    aim: Unit
    power: Unit
    curve: Annotated[float, Field(ge=-1, le=1)] = 0.0
    kind: Literal["power", "float"] = "power"
    # La forma del trazo del dedo (desvío a un lado en 8 puntos del recorrido, de -1 a 1): solo para dibujar el vuelo igual que el trazo.
    path: Optional[List[Annotated[float, Field(ge=-1, le=1)]]] = Field(default=None, max_length=8)
    # Solo con la física nueva: la velocidad del dedo (de 0 a 1) y el efecto de arriba/abajo (de -1 a 1). Opcionales: sin ellos, el saque es el de siempre.
    vel: Optional[Unit] = None
    top: Optional[Annotated[float, Field(ge=-1, le=1)]] = None


class Reception(BaseModel):
    """Dónde y cuándo tocó el que recibe, en el campo de quien sacó (x y depth como en `landing`)."""

    model_config = ConfigDict(extra="forbid")

    x: Unit
    depth: Unit
    time: Annotated[int, Field(ge=0, le=10000)]


class SimSwitch(BaseModel):
    """Los ajustes de la física del saque que pide quien reta (todo opcional; se limitan en `sim_config`)."""

    model_config = ConfigDict(extra="forbid")

    on: Optional[bool] = None
    arcade: Optional[Annotated[float, Field(ge=0.5, le=3)]] = None
    pull: Optional[Annotated[float, Field(ge=0, le=1)]] = None
    depth: Optional[Literal["length", "speed"]] = None
    timeScale: Optional[Annotated[float, Field(ge=0.8, le=2.5)]] = None


class Challenge(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rival_id: str = Field(min_length=1, max_length=64)
    sim: Optional[SimSwitch] = None


class Play(BaseModel):
    """Lo que se juega en un turno: los 5 saques y/o las 5 recepciones (null = no llegó a tocar)."""

    model_config = ConfigDict(extra="forbid")

    serves: Optional[List[Serve]] = Field(default=None, min_length=SERVES, max_length=SERVES)
    receptions: Optional[List[Optional[Reception]]] = Field(default=None, min_length=SERVES, max_length=SERVES)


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


def landing(aim, power, wind, curve=0.0, kind="power"):
    """Dónde cae el balón en el campo contrario: x de 0 a 1 de lado a lado y `depth` de 0 (la red) a 1 (el fondo).
    Fuera de 0–1: fuera (o en la red, si depth < 0). El efecto lo desvía a un lado y el flotante tiembla (el temblor es
    el mismo para los dos: sale del sorteo del duelo, `fx` y `fd` de cada saque)."""
    x = -0.15 + aim * 1.3 + wind["x"] + curve * CURVE_SIDE
    depth = -0.2 + power * 1.45 + wind["d"]
    if kind == "float":
        x += wind.get("fx", 0) * FLOAT_WOBBLE_SIDE
        depth += wind.get("fd", 0) * FLOAT_WOBBLE_DEPTH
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


def flight_ms(index, kind="power"):
    """Lo que tarda en llegar el saque número `index` (0 a 4): cada uno, un poco más rápido; el potente, más; el flotante, menos."""
    return round(FLIGHT_MS * FLIGHT_FASTER**index * FLIGHT_BY_KIND.get(kind, 1))


def is_received(shot, reception, index):
    """¿Estaba a tiempo y con el rectángulo de recepción sobre donde cayó el saque? (solo tiene sentido si el saque entró)."""
    if not reception:
        return False
    kind = shot.get("kind", "power")
    flight = (shot.get("sim") or {}).get("ms") or flight_ms(index, kind)  # con la física nueva, lo que dura el vuelo guardado
    if reception["time"] > flight + TIME_GRACE_MS:
        return False
    scale = FLOAT_BOX_SCALE if kind == "float" else 1
    return abs(reception["x"] - shot["x"]) <= RECEIVE_HALF_WIDTH * scale and abs(reception["depth"] - shot["depth"]) <= RECEIVE_HALF_DEPTH * scale


def judge(shot, reception, index):
    """Qué pasó con un saque: «fault» (red o fuera: punto para quien recibe), «received» (recibido: punto para quien
    recibe) o «ace» (cae sin que lo reciba: los puntos de su zona para quien saca)."""
    if shot["points"] == 0:
        return "fault"
    return "received" if is_received(shot, reception, index) else "ace"


def score_serves(serves, winds, sim=None):
    """Dónde cae cada saque y cuántos puntos vale. Con `sim` (los ajustes de física del duelo) se calcula el vuelo entero, con la
    semilla del saque, y se guarda con él: es lo que se reproduce después, sin recalcular."""
    shots = []
    for serve, wind in zip(serves, winds):
        curve, kind = serve.get("curve", 0.0), serve.get("kind", "power")
        flight = None
        if sim:
            flight = simulate_serve(serve, wind, wind.get("sd", 0), sim)
            x, depth = flight["land"]["x"], flight["land"]["depth"]
        else:
            x, depth = landing(serve["aim"], serve["power"], wind, curve, kind)
        points = points_at(x, depth)
        if kind == "float":
            points = min(points, FLOAT_MAX_POINTS)
        shot = {"aim": serve["aim"], "power": serve["power"], "curve": curve, "kind": kind, "path": serve.get("path"), "x": x, "depth": depth, "points": points}
        if flight:
            shot.update({"vel": serve.get("vel"), "top": serve.get("top"), "sim": flight})
        shots.append(shot)
    return shots, sum(shot["points"] for shot in shots)


def summarize(duel):
    """Resultado de cada uno cuando han jugado los tres turnos: puntos (los de sus saques que no se recibieron más los
    de lo que recibió del otro), aces, recepciones y sus saques con lo que pasó con cada uno."""
    summary = {}
    for player in duel["players"]:
        other = [p for p in duel["players"] if p != player][0]
        mine_shots = duel["serves"][player]
        mine_receptions = duel["receptions"][other]  # lo que el otro recibió de mis saques
        their_shots = duel["serves"][other]
        my_receptions = duel["receptions"][player]  # lo que yo recibí de los suyos
        outcomes = [judge(shot, mine_receptions[i], i) for i, shot in enumerate(mine_shots)]
        received_outcomes = [judge(shot, my_receptions[i], i) for i, shot in enumerate(their_shots)]
        ace_points = sum(shot["points"] for shot, outcome in zip(mine_shots, outcomes) if outcome == "ace")
        received = sum(1 for outcome in received_outcomes if outcome == "received")
        faults = sum(1 for outcome in received_outcomes if outcome == "fault")
        summary[player] = {
            "score": ace_points + received * RECEIVE_POINTS + faults * FAULT_POINTS,
            "aces": outcomes.count("ace"),
            "ace_points": ace_points,
            "received": received,
            "faults_forced": faults,
            "shots": [{"x": s["x"], "depth": s["depth"], "points": s["points"], "kind": s.get("kind", "power"), "outcome": o} for s, o in zip(mine_shots, outcomes)],
        }
    return summary


def new_winds(rng=None):
    rng = rng or random.SystemRandom()
    return [
        {
            "x": round(rng.uniform(-WIND_SIDE, WIND_SIDE), 3),
            "d": round(rng.uniform(-WIND_DEPTH, WIND_DEPTH), 3),
            # El temblor de un saque flotante (de -1 a 1 a cada lado y de largo): igual para los dos.
            "fx": round(rng.uniform(-1, 1), 3),
            "fd": round(rng.uniform(-1, 1), 3),
            # La semilla del vuelo con la física nueva (el temblor del flotante): la misma para los dos y para siempre.
            "sd": rng.randrange(1, 2**31),
        }
        for _ in range(SERVES)
    ]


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


# ---------- Turnos y estados ----------


def _turn_player(duel):
    """Quién tiene que jugar ahora: el que retó en los turnos 1 y 3, el retado en el 2."""
    challenger, rival = duel["players"]
    return rival if duel["turn"] == 2 else challenger


async def _expire(db, duel, names):
    """Si se acabó el plazo del turno, el duelo caduca: nadie gana, y quien ya sacó se lleva solo su coin de jugar."""
    if duel["status"] != "pending" or _aware(duel["expires_at"]) > _now():
        return duel
    played = [player for player in duel["players"] if player in duel.get("serves", {})]
    coins = {}
    for player in played:
        coins[player] = await _pay(db, player, PLAY_COINS, "Juegas un duelo de saques", f"duel:{duel['id']}:{player}")
    changes = {"status": "expired", "winner_id": None, "finished_at": _now(), "coins": coins}
    result = await db.duels.update_one({"id": duel["id"], "status": "pending"}, {"$set": changes})
    return {**duel, **changes} if result.modified_count else await db.duels.find_one({"id": duel["id"]})


async def _finish(db, duel, names):
    """Los tres turnos están jugados: se cuentan los puntos, se dan los coins y se avisa a los dos."""
    summary = summarize(duel)
    challenger, rival = duel["players"]
    a, b = summary[challenger]["score"], summary[rival]["score"]
    winner = challenger if a > b else rival if b > a else None
    coins = {}
    for player in duel["players"]:
        other = names.get(rival if player == challenger else challenger, "tu rival")
        amount = PLAY_COINS + (WIN_COINS if player == winner else 0)
        label = f"{'Ganas' if player == winner else 'Juegas'} el duelo de saques contra {other}"[:80]
        coins[player] = await _pay(db, player, amount, label, f"duel:{duel['id']}:{player}")
    changes = {"status": "finished", "winner_id": winner, "finished_at": _now(), "summary": summary, "coins": coins}
    result = await db.duels.update_one({"id": duel["id"], "status": "pending"}, {"$set": changes})
    if not result.modified_count:
        return await db.duels.find_one({"id": duel["id"]})
    duel = {**duel, **changes}
    await _notify_result(db, duel, names)
    return duel


def _view(duel, me, people):
    """El duelo visto por `me`: lo que pasó con los saques solo se ve cuando ya ha terminado."""
    challenger, rival = duel["players"]
    other = rival if me == challenger else challenger
    pending = duel["status"] == "pending"
    my_turn = pending and _turn_player(duel) == me
    todo = TURN_TODO[duel["turn"]] if my_turn else None
    finished = duel["status"] == "finished"
    winner = duel.get("winner_id")
    summary = duel.get("summary") or {}
    return {
        "id": duel["id"],
        "status": duel["status"],
        "turn": duel["turn"],
        "my_turn": my_turn,
        "todo": todo,
        "challenged_by_me": me == challenger,
        "opponent": people.get(other) or {"id": other, "name": "Alguien que ya no está"},
        "created_at": duel["created_at"],
        "expires_at": duel["expires_at"],
        "winds": duel["winds"],
        "sim": duel.get("sim"),
        # Los saques del otro que me toca recibir: dónde caen (coordenadas de su campo).
        "incoming": [{"x": shot["x"], "depth": shot["depth"], "points": shot["points"], "kind": shot.get("kind", "power"), "curve": shot.get("curve", 0.0), "path": shot.get("path"), "sim": shot.get("sim")} for shot in duel["serves"][other]] if todo and "receive" in todo else None,
        "mine": summary.get(me) if finished else None,
        "theirs": summary.get(other) if finished else None,
        "result": None if not finished else "tie" if winner is None else "won" if winner == me else "lost",
        "coins": duel.get("coins", {}).get(me, 0),
    }


async def _notify_result(db, duel, names):
    challenger, rival = duel["players"]
    for player in duel["players"]:
        other = names.get(rival if player == challenger else challenger, "tu rival")
        won = duel.get("winner_id") == player
        tie = duel.get("winner_id") is None
        body = f"¡Has ganado contra {other}!" if won else f"Empate contra {other}" if tie else f"Has perdido contra {other}"
        await send_notifications(db, [player], "duels", {"title": "Duelo de saques", "body": body, "url": "/app/duelos"}, topic=f"duel-{duel['id'][:20]}")


async def _my_duels(db, user_id):
    duels = await db.duels.find({"players": user_id}).sort("created_at", -1).to_list(MAX_LISTED)
    # El retado no ve el reto hasta que quien lo lanzó ha hecho sus saques (antes no tiene nada que jugar).
    duels = [duel for duel in duels if duel["challenger_id"] == user_id or duel["turn"] > 1 or duel["status"] != "pending"]
    ids = {player for duel in duels for player in duel["players"]}
    people = await _people(db, ids) if ids else {}
    names = {person_id: person["name"] for person_id, person in people.items()}
    settled = [await _expire(db, duel, names) for duel in duels]
    return [_view(duel, user_id, people) for duel in settled]


# ---------- Rutas ----------


@router.get("")
async def list_duels(user=Depends(require_approved), db=Depends(get_db)):
    """Tus duelos (te toca, esperando y terminados), contra quién puedes jugar y cuánto te queda hoy."""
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
        "rules": {
            "serves": SERVES,
            "answer_hours": ANSWER_HOURS,
            "win_coins": WIN_COINS,
            "play_coins": PLAY_COINS,
            "daily_coins": DAILY_COINS,
            "receive_half_width": RECEIVE_HALF_WIDTH,
            "receive_half_depth": RECEIVE_HALF_DEPTH,
            "receive_points": RECEIVE_POINTS,
            "fault_points": FAULT_POINTS,
            "float_box_scale": FLOAT_BOX_SCALE,
            "float_max_points": FLOAT_MAX_POINTS,
            # La física nueva del saque: cómo está por defecto y si la puede pedir quien reta.
            "sim": {**env_sim(), "client": allow_client_sim()},
        },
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
        "turn": 1,
        "winds": new_winds(),
        "sim": duel_sim(body.sim.model_dump(exclude_none=True) if body.sim else None),
        "serves": {},
        "receptions": {},
    }
    await db.duels.insert_one(duel)
    # Al retado no se le avisa aún: le toca cuando quien reta haya hecho sus 5 saques.
    people = await _people(db, duel["players"])
    return _view(duel, user["id"], people)


def _check_play(duel, body, me):
    """Que lo que se manda sea justo lo que toca en este turno."""
    todo = TURN_TODO[duel["turn"]]
    wants_serves, wants_receptions = "serve" in todo, "receive" in todo
    if (body.serves is not None) != wants_serves or (body.receptions is not None) != wants_receptions:
        raise HTTPException(status_code=422, detail="Esto no es lo que toca jugar ahora en este duelo")


@router.post("/{duel_id}/jugar")
async def play(duel_id: str, body: Play, user=Depends(require_approved), db=Depends(get_db)):
    _require_player(user)
    await _ensure_indexes(db)
    duel = await db.duels.find_one({"id": duel_id, "players": user["id"]})
    if not duel:
        raise HTTPException(status_code=404, detail="No encuentro ese duelo")
    people = await _people(db, duel["players"])
    names = {person_id: person["name"] for person_id, person in people.items()}
    duel = await _expire(db, duel, names)
    if duel["status"] != "pending":
        raise HTTPException(status_code=409, detail="Este duelo ya ha terminado")
    if _turn_player(duel) != user["id"]:
        raise HTTPException(status_code=409, detail="Ahora le toca jugar a tu rival")
    _check_play(duel, body, user["id"])
    turn = duel["turn"]
    changes = {"turn": turn + 1, "expires_at": _now() + timedelta(hours=ANSWER_HOURS)}
    if body.serves is not None:
        shots, _ = score_serves([serve.model_dump() for serve in body.serves], duel["winds"], duel.get("sim"))
        changes[f"serves.{user['id']}"] = shots
    if body.receptions is not None:
        changes[f"receptions.{user['id']}"] = [reception.model_dump() if reception else None for reception in body.receptions]
    # Solo si el turno sigue siendo este (dos envíos a la vez no cuentan dos veces).
    result = await db.duels.update_one({"id": duel_id, "status": "pending", "turn": turn}, {"$set": changes})
    if not result.modified_count:
        raise HTTPException(status_code=409, detail="Este turno ya está jugado")
    duel = await db.duels.find_one({"id": duel_id})
    if turn == LAST_TURN:
        duel = await _finish(db, duel, names)
    else:
        # Le toca al otro: se le avisa.
        other = _turn_player(duel)
        text = "te reta a un duelo de saques" if turn == 1 else "ha jugado: te toca recibir sus saques"
        await send_notifications(
            db, [other], "duels",
            {"title": "¡Te toca en el duelo!" if turn == 2 else "Duelo de saques", "body": f"{user['name']} {text}", "url": "/app/duelos"},
            topic=f"duel-{duel['id'][:20]}",
        )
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
    result = await db.duels.update_one({"id": duel_id, "status": "pending", "turn": 2}, {"$set": {"status": "declined", "finished_at": _now()}})
    if not result.modified_count:
        raise HTTPException(status_code=409, detail="Este duelo ya no se puede rechazar")
    people = await _people(db, duel["players"])
    return _view(await db.duels.find_one({"id": duel_id}), user["id"], people)
