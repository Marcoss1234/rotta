"""Duelo de saques en directo: un 1 contra 1 en tiempo real entre dos personas del club.

1. Uno reta a otro (`POST /api/duelos`): al retado le llega un aviso y el reto le espera unos minutos.
2. Los dos abren la pantalla del duelo y su móvil se conecta aquí en directo (`/api/duelos/{id}/directo`, WebSocket).
3. Punto a punto (sacan uno cada vez, empieza quien reta): quien saca dibuja con el dedo la línea del saque y la manda
   (`points` en el suelo y `speed`); el servidor se la pasa al otro, que la ve venir y mueve a su jugador para recibirla.
   El que recibe manda dónde estaba su jugador cuando cayó el balón (`reception`) y el servidor decide el punto:
   - la línea acaba en su propio campo → red: punto para quien recibe;
   - acaba fuera de la pista → fuera: punto para quien recibe;
   - cae dentro y el balón cae dentro del rectángulo de recepción del otro → recibida: punto para quien recibe;
   - cae dentro y no la recibe → ace: punto para quien saca.
4. Gana el primero que llega a POINTS_TO_WIN. El ganador se lleva WIN_COINS (con tope al día).

El vuelo del balón lo calculan los dos móviles con la misma cuenta (src/app/serveLine.js) a partir de lo que se manda; aquí solo
hace falta dónde acaba la línea (el último punto) para saber si es red, fuera o dentro (`verdict_at`, igual que `verdictAt`).

Las salas en directo viven en la memoria de este proceso (`ROOMS`): el servidor tiene que ser uno solo (como ahora en Render).
"""

import asyncio
import logging
import math
import os
import random
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field
from pymongo import ASCENDING, DESCENDING

from auth import characters_by_user, current_user, heights_by_user
from database import get_db
from indexing import once_per_database
from honors import crowns_by_user, give_coins
from notifications import send_notifications
from players import require_approved

logger = logging.getLogger(__name__)

CLUB_TIME = ZoneInfo("Europe/Madrid")
POINTS_TO_WIN = 5
WIN_COINS = 3
DAILY_COINS = 6
INVITE_MINUTES = 5  # lo que espera un reto a que entre el retado
MAX_LISTED = 20

# El campo en la pizarra (de 0 a 1; 10 m de ancho y 19 de largo), visto desde quien saca: la red en y = 0,5 y el campo del rival arriba.
NET_Y = 0.5
COURT_LEFT, COURT_RIGHT, COURT_FAR = 0.05, 0.95, 0.5 / 19
BALL_ON_LINE_X, BALL_ON_LINE_Y = 0.11 / 10, 0.11 / 19
# Recibir: el jugador tiene que estar a menos de RECEIVE_RADIUS m de donde cae el balón y hacer clic a tiempo (igual que duelScene.js).
RECEIVE_RADIUS = 0.85
PLAYER_RADIUS = 0.35  # los pies del jugador tienen que quedar ENTEROS dentro del círculo
MAX_LINE_POINTS = 64
# Habilidad y recompensa (igual que src/app/serveLine.js y duelScene.js):
# - saque al límite: cae a menos de EDGE_METERS de una línea → el círculo del que recibe, más pequeño (EDGE_SCALE);
# - el clic del que recibe: «perfect» (a ±90 ms de que llegue el balón) es una recepción perfecta → tu siguiente saque va en llamas;
#   «good» (a ±220 ms) recibe; «early», «late» o sin clic, se le va;
# - en llamas: también tras FIRE_ACES aces seguidos; ese saque va más rápido y el círculo del otro es más pequeño (FIRE_SCALE).
EDGE_METERS = 1.0
EDGE_SCALE = 0.75
FIRE_SCALE = 0.75
MIN_SCALE = 0.6
FIRE_ACES = 2

# Tiempos del directo (segundos).
SERVE_SECONDS = 45  # para sacar; si no, punto para el otro
RECEPTION_SECONDS = 12  # desde que sale el saque hasta que el que recibe dice dónde estaba; si no, ace
READY_SECONDS = 9  # entre puntos: lo que se espera a que los dos digan que están listos
AWAY_SECONDS = 25  # si alguien se va en mitad del duelo, lo que se le espera antes de darle el duelo al otro
START_SECONDS = 1.0  # cuando entran los dos, antes del primer punto (la presentación la lleva cada móvil)

# TEMP CPU TEST: rival CPU para probar los duelos en solitario. Quitar antes de abrirlo a todos.
CPU_ID = "cpu"
# Quien borra su cuenta deja de salir en los duelos: su id pasa a este marcador (no es un uuid, que es lo que tienen los usuarios
# de verdad, ni "cpu"). En un mismo duelo nunca hay dos: si los dos participantes se han ido, el duelo se borra.
DELETED_ID = "deleted-user"
GENERIC_WIN_LABEL = "Ganas un duelo de saques"
CPU_PERSON = {"id": CPU_ID, "name": "CPU (Entrenamiento)", "team_id": None, "character": None, "height_cm": None, "crown": None}

router = APIRouter(prefix="/api/duelos")
duel_live_router = APIRouter()  # el directo va aparte: sin el límite de escrituras (que es para peticiones normales)


class Challenge(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rival_id: str = Field(min_length=1, max_length=64)


@once_per_database
async def _ensure_indexes(db):
    await db.duel_matches.create_index([("id", ASCENDING)], unique=True)
    await db.duel_matches.create_index([("players", ASCENDING), ("created_at", DESCENDING)])


def _now():
    return datetime.now(timezone.utc)


def _aware(moment):
    return moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment


def _start_of_day():
    """El principio del día de hoy en el club (para el tope de coins del día)."""
    today = datetime.now(CLUB_TIME).replace(hour=0, minute=0, second=0, microsecond=0)
    return today.astimezone(timezone.utc)


# ---------- La cuenta de cada saque (la misma que src/app/serveLine.js) ----------


def verdict_at(land):
    """Qué pasa con un saque cuya línea acaba en `land` ({x, y} de la pizarra, visto desde quien saca): «in», «out» o «net»."""
    if land["y"] >= NET_Y:
        return "net"
    inside = COURT_LEFT - BALL_ON_LINE_X <= land["x"] <= COURT_RIGHT + BALL_ON_LINE_X and land["y"] >= COURT_FAR - BALL_ON_LINE_Y
    return "in" if inside else "out"


# Las reglas de la línea del saque (las mismas que `extendLine` en src/app/serveLine.js). El móvil ya dibuja así; aquí se comprueba por si
# alguien manda una línea hecha a mano (con un margen por el redondeo). Una línea que no las cumple cuenta como saque fuera.
SERVE_CONTACT = {"x": 0.545, "y": 0.955}  # de donde sale el saque (SERVE_CONTACT en duelScene.js)
REACH_MAX = 21
LAUNCH = 1.5
MAX_TURN = math.radians(120)
SPIN_SETTLE = math.radians(10)
TURN_PER_METER = math.radians(22)
SPIN_FADE = 16
# El círculo del que recibe según cómo saca el otro (igual que `circleSize` en serveLine.js): más tiempo dibujando y más efecto, más grande.
CIRCLE_MIN, CIRCLE_MAX = 0.75, 1.9
CIRCLE_PER_SECOND, CIRCLE_PER_SPIN = 0.4, 0.75
FORWARD_CONE = math.radians(65)
_TOLERANCE = math.radians(4)


def _meters(a, b):
    return math.hypot((a["x"] - b["x"]) * 10, (a["y"] - b["y"]) * 19)


def _heading(a, b):
    return math.atan2((b["y"] - a["y"]) * 19, (b["x"] - a["x"]) * 10)


def _wrap(angle):
    return math.atan2(math.sin(angle), math.cos(angle))


def line_turn(points):
    """Cuánto efecto tiene la línea (radianes, con signo), medido como en serveLine.js: desde que el dedo ha recorrido LAUNCH m."""
    launch = next((i for i, point in enumerate(points) if i > 1 and _meters(points[1], point) >= LAUNCH), None)
    if launch is None:
        return 0.0
    heading = _heading(points[1], points[launch])
    turn = 0.0
    for i in range(launch + 1, len(points)):
        nxt = _heading(points[i - 1], points[i])
        turn += _wrap(nxt - heading)
        heading = nxt
    return turn


def circle_size(turn, draw_ms):
    """Lo que mide el círculo del que recibe (1 = normal) por la línea del otro: su efecto y lo que tardó en dibujarla."""
    seconds = max(0.0, draw_ms / 1000 - 0.25)
    spin = min(1.0, abs(turn) / MAX_TURN)
    size = CIRCLE_MIN + CIRCLE_PER_SECOND * seconds + CIRCLE_PER_SPIN * spin
    return round(max(CIRCLE_MIN, min(CIRCLE_MAX, size)), 3)


def line_is_fair(points):
    """¿Cumple la línea las reglas del saque? Sale del balón, va hacia delante y alejándose, no pasa del tope, y el efecto: un solo
    sentido, poco a poco (y menos según se aleja), como mucho un cuarto de vuelta y dentro del cono hacia la red."""
    start = points[0]
    if _meters(start, SERVE_CONTACT) > 0.02:
        return False
    last_distance = 0
    for point in points[1:]:
        distance = _meters(start, point)
        if point["y"] > start["y"] - 0.005 or distance < last_distance - 0.02 or distance > REACH_MAX + 0.1:
            return False
        last_distance = distance
    launch = next((i for i, point in enumerate(points) if i > 1 and _meters(points[1], point) >= LAUNCH), None)
    if launch is None:
        return True
    heading = _heading(points[1], points[launch])
    turn = 0.0
    for i in range(launch + 1, len(points)):
        length = _meters(points[i - 1], points[i])
        if length < 0.2:
            continue  # un tramo muy corto (el último, cortado en el tope): su dirección no dice nada
        nxt = _heading(points[i - 1], points[i])
        step = _wrap(nxt - heading)
        fade = max(0.0, 1 - _meters(start, points[i - 1]) / SPIN_FADE)
        if abs(step) > TURN_PER_METER * length * fade + _TOLERANCE:
            return False
        if abs(turn) > SPIN_SETTLE and step * turn < 0 and abs(step) > _TOLERANCE:
            return False
        turn += step
        if abs(turn) > MAX_TURN + _TOLERANCE or abs(_wrap(nxt + math.pi / 2)) > FORWARD_CONE + _TOLERANCE:
            return False
        heading = nxt
    return True


def is_edge(land):
    """¿Saque al límite? Cae dentro, pero a menos de EDGE_METERS de una línea (las bandas o el fondo). Igual que `isEdge` (serveLine.js)."""
    if verdict_at(land) != "in":
        return False
    return min((land["x"] - COURT_LEFT) * 10, (COURT_RIGHT - land["x"]) * 10, (land["y"] - COURT_FAR) * 19) < EDGE_METERS


def receive_scale(land, fire=False, size=1.0):
    """Lo que mide el círculo del que recibe ante este saque (1 = normal): más pequeño al límite y en llamas. Igual que `receiveScale`."""
    scale = (EDGE_SCALE if is_edge(land) else 1) * (FIRE_SCALE if fire else 1)
    return max(MIN_SCALE, scale) * size


RECEIVE_TOLERANCE = 0.15  # margen para que no se escape por centímetros (igual que RECEIVE_TOLERANCE en duelScene.js)


def receive_reach(scale):
    """Lo lejos (m) del bote que puede estar el centro del que recibe con el círculo a `scale`: los pies dentro (o, con el círculo
    pequeño, el centro en la mitad de dentro) más el margen. Igual que `receiveReach` en duelScene.js."""
    radius = RECEIVE_RADIUS * scale
    return max(radius - PLAYER_RADIUS, radius * 0.5) + RECEIVE_TOLERANCE


RECEIVED_TIMINGS = ("perfect", "good")


def judge(land, spot, fire=False, timing="late", size=1.0):
    """La recepción: «perfect», «received» o «ace». `land`: donde cae (visto desde quien saca); `spot`: dónde estaba el jugador que
    recibe (visto desde su campo, el de abajo; se pasa uno al campo del otro, en espejo); `timing`: el clic («perfect», «good», «early»
    o «late»). Hay que estar dentro del círculo y hacer clic a tiempo. Igual que `judgeReception` en duelScene.js."""
    if not spot:
        return "ace"
    meters = math.hypot((1 - land["x"] - spot["x"]) * 10, (1 - land["y"] - spot["y"]) * 19)
    if meters > receive_reach(receive_scale(land, fire, size)) or timing not in RECEIVED_TIMINGS:
        return "ace"
    return "perfect" if timing == "perfect" else "received"


def is_received(land, spot, fire=False, timing="good"):
    return judge(land, spot, fire, timing) != "ace"


def _number(value, low, high):
    """Un número válido entre `low` y `high`, o None."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        return None
    return value if low <= value <= high else None


def clean_line(points):
    """El trazo que manda quien saca, comprobado: de 2 a MAX_LINE_POINTS puntos {x, y} entre -0,5 y 1,5. None si no vale."""
    if not isinstance(points, list) or not 2 <= len(points) <= MAX_LINE_POINTS:
        return None
    clean = []
    for point in points:
        if not isinstance(point, dict):
            return None
        x, y = _number(point.get("x"), -0.5, 1.5), _number(point.get("y"), -0.5, 1.5)
        if x is None or y is None:
            return None
        clean.append({"x": round(x, 4), "y": round(y, 4)})
    return clean


def clean_spot(message):
    x, y = _number(message.get("x"), -0.5, 1.5), _number(message.get("y"), -0.5, 1.5)
    return None if x is None or y is None else {"x": round(x, 4), "y": round(y, 4)}


# ---------- Quién puede jugar ----------


def _can_play(user):
    return user.get("status") == "approved" and user.get("role") != "familia"


def _require_player(user):
    if not _can_play(user):
        raise HTTPException(status_code=403, detail="Los duelos son para jugadores y cuerpo técnico")
    return user


async def _people(db, user_ids):
    user_ids = list(user_ids)
    users = await db.users.find({"id": {"$in": user_ids}}, {"id": 1, "name": 1, "team_id": 1}).to_list(len(user_ids))
    characters = await characters_by_user(db, user_ids)
    heights = await heights_by_user(db, user_ids)
    crowns = await crowns_by_user(db, user_ids)
    people = {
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
    if CPU_ID in user_ids:  # TEMP CPU TEST
        people[CPU_ID] = dict(CPU_PERSON)
    return people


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


# ---------- Los duelos guardados ----------


async def _settle(db, match):
    """Un reto que nadie ha abierto a tiempo caduca."""
    if match["status"] == "waiting" and _aware(match["expires_at"]) <= _now():
        await db.duel_matches.update_one({"id": match["id"], "status": "waiting"}, {"$set": {"status": "expired", "finished_at": _now()}})
        return {**match, "status": "expired"}
    return match


def _view(match, me, people):
    challenger, rival = match["players"]
    other = rival if me == challenger else challenger
    score = match.get("score") or {}
    winner = match.get("winner_id")
    return {
        "id": match["id"],
        "status": match["status"],
        "challenged_by_me": me == challenger,
        "opponent": people.get(other) or {"id": other, "name": "Alguien que ya no está"},
        "created_at": match["created_at"],
        "expires_at": match["expires_at"],
        "my_points": score.get(me, 0),
        "their_points": score.get(other, 0),
        "result": None if match["status"] != "finished" else "won" if winner == me else "lost",
        "reason": match.get("reason"),
        "coins": (match.get("coins") or {}).get(me, 0),
    }


def _rules():
    return {
        "points_to_win": POINTS_TO_WIN,
        "win_coins": WIN_COINS,
        "daily_coins": DAILY_COINS,
        "invite_minutes": INVITE_MINUTES,
        "receive_radius": RECEIVE_RADIUS,
    }


# ---------- Rutas ----------


@router.get("")
async def list_duels(user=Depends(require_approved), db=Depends(get_db)):
    """Contra quién puedes jugar, los retos abiertos (los que te hacen y los que has hecho) y los últimos duelos."""
    _require_player(user)
    await _ensure_indexes(db)
    rivals = await db.users.find({"status": "approved", "role": {"$ne": "familia"}, "id": {"$ne": user["id"]}}, {"id": 1}).to_list(5000)
    matches = await db.duel_matches.find({"players": user["id"]}).sort("created_at", -1).to_list(MAX_LISTED)
    matches = [await _settle(db, match) for match in matches]
    ids = {rival["id"] for rival in rivals} | {player for match in matches for player in match["players"]} | {user["id"]}
    people = await _people(db, ids)
    views = [_view(match, user["id"], people) for match in matches]
    return {
        "invites": [view for view in views if view["status"] == "waiting" and not view["challenged_by_me"]],
        "outgoing": [view for view in views if view["status"] == "waiting" and view["challenged_by_me"]],
        "playing": [view for view in views if view["status"] == "playing"],
        "recent": [view for view in views if view["status"] not in ("waiting", "playing")],
        "rivals": sorted((people[rival["id"]] for rival in rivals if rival["id"] in people), key=lambda person: person["name"].lower()),
        "coins_today": await _coins_today(db, user["id"]),
        "me": people.get(user["id"]),
        "rules": _rules(),
    }


@router.post("", status_code=201)
async def challenge(body: Challenge, user=Depends(require_approved), db=Depends(get_db)):
    """Retar a alguien: se crea el duelo y se le avisa para que entre. Si ya hay uno abierto entre los dos, se devuelve ese."""
    _require_player(user)
    await _ensure_indexes(db)
    if body.rival_id == user["id"]:
        raise HTTPException(status_code=422, detail="No puedes retarte a ti mismo")
    is_cpu = body.rival_id == CPU_ID  # TEMP CPU TEST
    rival = {"id": CPU_ID} if is_cpu else await db.users.find_one({"id": body.rival_id})
    if not rival or (not is_cpu and not _can_play(rival)):
        raise HTTPException(status_code=404, detail="Esa persona no puede jugar duelos")
    people = await _people(db, [user["id"], rival["id"]])
    open_match = await db.duel_matches.find_one({"players": {"$all": [user["id"], rival["id"]]}, "status": {"$in": ["waiting", "playing"]}})
    if open_match:
        open_match = await _settle(db, open_match)
        if open_match["status"] in ("waiting", "playing"):
            return _view(open_match, user["id"], people)
    now = _now()
    # TEMP CPU TEST: contra la CPU el duelo empieza en cuanto entras (Room.join no espera a nadie más).
    match = {
        "id": str(uuid4()),
        "players": [user["id"], rival["id"]],
        "challenger_id": user["id"],
        "created_at": now,
        "expires_at": now + timedelta(minutes=INVITE_MINUTES),
        "status": "waiting",
        "score": {user["id"]: 0, rival["id"]: 0},
    }
    await db.duel_matches.insert_one(match)
    if not is_cpu:
        await send_notifications(
            db, [rival["id"]], "duels",
            {"title": "¡Te retan a un duelo!", "body": f"{user['name']} te reta a un duelo de saques en directo. Entra ya", "url": f"/app/duelos/jugar/{match['id']}"},
            topic=f"duel-{match['id'][:20]}",
        )
    return _view(match, user["id"], people)


@router.post("/{match_id}/rechazar")
async def decline(match_id: str, user=Depends(require_approved), db=Depends(get_db)):
    """Decir que no a un reto (el retado) o retirarlo (quien retó), mientras nadie haya empezado a jugar."""
    _require_player(user)
    await _ensure_indexes(db)
    match = await db.duel_matches.find_one({"id": match_id, "players": user["id"]})
    if not match:
        raise HTTPException(status_code=404, detail="No encuentro ese duelo")
    status = "cancelled" if match["challenger_id"] == user["id"] else "declined"
    result = await db.duel_matches.update_one({"id": match_id, "status": "waiting"}, {"$set": {"status": status, "finished_at": _now()}})
    if not result.modified_count:
        raise HTTPException(status_code=409, detail="Este duelo ya no se puede rechazar")
    room = ROOMS.get(_room_key(db, match_id))
    if room:
        await room.close_all({"type": status})
    people = await _people(db, match["players"])
    return _view(await db.duel_matches.find_one({"id": match_id}), user["id"], people)


# ---------- El directo ----------


def _room_key(db, match_id):
    return f"{getattr(db, 'name', '')}:{match_id}"


class Room:
    """Un duelo en marcha: los dos móviles conectados, el marcador y el punto que se está jugando."""

    def __init__(self, db, match, people):
        self.db = db
        self.key = _room_key(db, match["id"])
        self.id = match["id"]
        self.players = list(match["players"])
        self.people = people
        self.score = {player: (match.get("score") or {}).get(player, 0) for player in self.players}
        self.sockets = {}
        self.phase = "waiting"  # waiting → between → serving → flying → between … → over
        self.point = 0
        self.server_id = None
        self.shot = None
        self.ready = set()
        self.fire = set()  # quién tiene el siguiente saque en llamas
        self.aces_in_row = {player: 0 for player in self.players}
        self.stats = {player: {"aces": 0, "perfect": 0, "edge": 0} for player in self.players}
        self.timer = None
        self.away = {}
        self.lock = asyncio.Lock()
        self.cpu_task = None  # TEMP CPU TEST
        self.closed = False  # cerrado desde fuera (se ha borrado una cuenta): no sigue ni cobra nada
        self.expires_at = _aware(match["expires_at"]).isoformat()

    # --- envíos ---

    async def send(self, user_id, message):
        socket = self.sockets.get(user_id)
        if socket is None:
            return
        try:
            await socket.send_json(message)
        except Exception:  # se ha cortado: ya lo recogerá `leave`
            pass

    async def broadcast(self, message):
        for player in list(self.sockets):
            await self.send(player, message)

    async def close_all(self, message):
        await self.broadcast(message)
        self._cancel_timer()
        for player, socket in list(self.sockets.items()):
            try:
                await socket.close()
            except Exception:
                pass
        self.sockets.clear()
        ROOMS.pop(self.key, None)

    # --- relojes ---

    def _cancel_timer(self):
        if self.cpu_task and not self.cpu_task.done() and self.cpu_task is not asyncio.current_task():  # TEMP CPU TEST
            self.cpu_task.cancel()
        if self.timer and not self.timer.done() and self.timer is not asyncio.current_task():
            self.timer.cancel()
        self.timer = None

    def _after(self, seconds, action):
        self._cancel_timer()

        async def run():
            try:
                await asyncio.sleep(seconds)
                async with self.lock:
                    if self.closed:
                        return
                    await action()
            except asyncio.CancelledError:
                pass
            except Exception:
                logger.exception("Duelo %s: fallo en un reloj", self.id)

        self.timer = asyncio.create_task(run())

    # --- quién es quién ---

    def other(self, user_id):
        return self.players[1] if user_id == self.players[0] else self.players[0]

    def receiver(self):
        return self.other(self.server_id)

    def humans(self):
        return len([player for player in self.players if player != CPU_ID])

    # --- TEMP CPU TEST: la CPU saca y recibe sola ---

    def _cpu_later(self, seconds, message):
        """La CPU manda `message` (como si fuera su móvil) dentro de `seconds`, si sigue siendo el mismo punto."""
        point = self.point

        async def run():
            try:
                await asyncio.sleep(seconds)
                async with self.lock:
                    if self.phase != "over" and self.point == point:
                        await self.handle(CPU_ID, {**message, "n": point})
            except asyncio.CancelledError:
                pass
            except Exception:
                logger.exception("Duelo %s: fallo en la CPU", self.id)

        self.cpu_task = asyncio.create_task(run())

    def _cpu_serve(self):
        # Línea recta desde el balón hasta el campo rival; casi siempre dentro, a veces al límite o fuera.
        if random.random() < 0.8:
            land = {"x": random.uniform(0.15, 0.85), "y": random.uniform(0.08, 0.42)}
        else:
            land = {"x": random.uniform(0.02, 0.98), "y": random.uniform(0.0, 0.45)}
        steps = 8
        points = [{"x": SERVE_CONTACT["x"] + (land["x"] - SERVE_CONTACT["x"]) * i / steps,
                   "y": SERVE_CONTACT["y"] + (land["y"] - SERVE_CONTACT["y"]) * i / steps} for i in range(steps + 1)]
        self._cpu_later(random.uniform(1.5, 3.0), {"type": "serve", "points": points, "speed": round(random.uniform(0.4, 0.9), 3), "ms": random.randint(600, 2500)})

    def _cpu_receive(self):
        # Se coloca cerca de donde cae (en su campo, en espejo) y acierta el clic la mayoría de las veces.
        land = self.shot["land"]
        x = 1 - land["x"] + random.uniform(-0.03, 0.03)
        y = 1 - land["y"] + random.uniform(-0.015, 0.015)
        timing = random.choices(["perfect", "good", "late"], weights=[15, 55, 30])[0]
        self._cpu_later(random.uniform(1.2, 2.0), {"type": "reception", "x": x, "y": y, "timing": timing})

    def state(self, user_id):
        return {
            "type": "hello",
            "match_id": self.id,
            "me": self.people.get(user_id),
            "opponent": self.people.get(self.other(user_id)) or {"id": self.other(user_id), "name": "Tu rival"},
            "challenged_by_me": user_id == self.players[0],
            "phase": self.phase,
            "score": self.score,
            "expires_at": self.expires_at,
            "rules": _rules(),
        }

    # --- entrar y salir ---

    async def join(self, user_id, socket):
        old = self.sockets.get(user_id)
        self.sockets[user_id] = socket
        if old is not None and old is not socket:
            try:
                await old.close(code=4409)
            except Exception:
                pass
        away = self.away.pop(user_id, None)
        if away:
            away.cancel()
        await self.send(user_id, self.state(user_id))
        if self.phase == "waiting":
            if len(self.sockets) == self.humans():  # TEMP CPU TEST: contra la CPU basta con que entres tú
                await self.start()
            return
        # Vuelve a mitad de duelo: se le cuenta por dónde va y el otro sabe que ha vuelto.
        await self.send(self.other(user_id), {"type": "back"})
        if self.phase == "serving":
            await self.send(user_id, self._point_message())
        elif self.phase == "flying" and self.shot:
            await self.send(user_id, self._point_message())
            await self.send(user_id, self._serve_message())

    async def leave(self, user_id, socket):
        if self.sockets.get(user_id) is not socket:
            return
        del self.sockets[user_id]
        if self.phase in ("waiting", "over"):
            if not self.sockets:
                self._cancel_timer()
                ROOMS.pop(self.key, None)
            return
        await self.send(self.other(user_id), {"type": "away", "seconds": AWAY_SECONDS})

        async def gone():
            try:
                await asyncio.sleep(AWAY_SECONDS)
                async with self.lock:
                    if user_id in self.sockets or self.phase == "over":
                        return
                    other = self.other(user_id)
                    if other in self.sockets:
                        await self.finish(other, reason="left")
                    else:
                        await self.abandon()
            except asyncio.CancelledError:
                pass

        self.away[user_id] = asyncio.create_task(gone())

    # --- el juego ---

    async def start(self):
        self.phase = "between"
        await self.db.duel_matches.update_one({"id": self.id, "status": "waiting"}, {"$set": {"status": "playing", "started_at": _now()}})
        await self.broadcast({"type": "start", "score": self.score})
        self._after(START_SECONDS, self.next_point)

    def _point_message(self):
        target = POINTS_TO_WIN - 1
        match_point = any(points >= target for points in self.score.values())
        return {"type": "point", "n": self.point, "server_id": self.server_id, "score": self.score, "fire": self.server_id in self.fire, "match_point": match_point}

    def _serve_message(self):
        return {"type": "serve", "n": self.point, "by": self.server_id, "points": self.shot["points"], "speed": self.shot["speed"], "fire": self.shot["fire"],
                "land": self.shot["land"], "verdict": self.shot["verdict"], "edge": is_edge(self.shot["land"]), "size": self.shot["size"]}

    async def next_point(self):
        if self.phase == "over":
            return
        self.point += 1
        # Sacan uno cada vez; empieza quien retó.
        self.server_id = self.players[(self.point - 1) % 2]
        self.shot = None
        self.ready = set()
        self.phase = "serving"
        await self.broadcast(self._point_message())
        self._after(SERVE_SECONDS, self._serve_timeout)
        if self.server_id == CPU_ID:  # TEMP CPU TEST
            self._cpu_serve()

    async def _serve_timeout(self):
        if self.phase == "serving":
            await self.resolve("time", None)

    async def _reception_timeout(self):
        if self.phase == "flying":
            await self.resolve("ace", None)

    async def _ready_timeout(self):
        if self.phase == "between":
            await self.next_point()

    async def handle(self, user_id, message):
        if self.closed or not isinstance(message, dict):
            return
        kind = message.get("type")
        if kind == "ping":
            await self.send(user_id, {"type": "pong"})
            return
        if message.get("n") is not None and message.get("n") != self.point:
            return  # de un punto que ya pasó
        if kind == "serve" and self.phase == "serving" and user_id == self.server_id:
            points = clean_line(message.get("points"))
            speed = _number(message.get("speed"), 0, 1)
            if points is None or speed is None:
                await self.send(user_id, {"type": "error", "detail": "Ese saque no se ha entendido"})
                return
            if not line_is_fair(points):
                # Una línea que no cumple las reglas (hecha a mano): saque fuera.
                self.fire.discard(self.server_id)
                self.phase = "flying"
                await self.resolve("out", None)
                return
            fire = self.server_id in self.fire
            self.fire.discard(self.server_id)
            land = points[-1]  # cae donde acaba la línea
            # Lo que tardó en dibujarla (lo dice su móvil; como mucho 10 s) y su efecto: lo grande que le queda el círculo al otro.
            draw_ms = _number(message.get("ms"), 0, 600000)
            size = circle_size(line_turn(points), min(10000, draw_ms if draw_ms is not None else 10000))
            self.shot = {"points": points, "speed": round(speed, 3), "land": land, "verdict": verdict_at(land), "fire": fire, "size": size}
            if is_edge(land):
                self.stats[self.server_id]["edge"] += 1
            self.phase = "flying"
            await self.broadcast(self._serve_message())
            if self.shot["verdict"] != "in":
                await self.resolve(self.shot["verdict"], None)
            else:
                self._after(RECEPTION_SECONDS, self._reception_timeout)
                if self.receiver() == CPU_ID:  # TEMP CPU TEST
                    self._cpu_receive()
        elif kind == "pos" and self.phase == "flying" and user_id == self.receiver():
            spot = clean_spot(message)
            if spot:
                await self.send(self.server_id, {"type": "pos", "n": self.point, **spot})
        elif kind == "reception" and self.phase == "flying" and user_id == self.receiver():
            spot = clean_spot(message)
            timing = message.get("timing") if message.get("timing") in ("perfect", "good", "early", "late") else "late"
            await self.resolve(judge(self.shot["land"], spot, self.shot["fire"], timing, self.shot["size"]), spot, timing)
        elif kind == "ready" and self.phase == "between":
            self.ready.add(user_id)
            if self.ready >= set(self.sockets):
                await self.next_point()

    async def resolve(self, outcome, spot, timing=None):
        """Se acabó el punto: `outcome` = «ace» (para quien saca) o «perfect», «received», «net», «out», «time» (para quien recibe)."""
        winner = self.server_id if outcome == "ace" else self.receiver()
        self.score[winner] += 1
        # Las rachas: dos aces seguidos o una recepción perfecta ponen tu siguiente saque en llamas.
        if outcome == "ace":
            self.stats[self.server_id]["aces"] += 1
            self.aces_in_row[self.server_id] += 1
            if self.aces_in_row[self.server_id] >= FIRE_ACES:
                self.fire.add(self.server_id)
                self.aces_in_row[self.server_id] = 0
        else:
            self.aces_in_row[self.server_id] = 0
        if outcome == "perfect":
            self.stats[self.receiver()]["perfect"] += 1
            self.fire.add(self.receiver())
        self.phase = "between"
        self.ready = set()
        await self.db.duel_matches.update_one({"id": self.id}, {"$set": {"score": self.score}})
        await self.broadcast({"type": "result", "n": self.point, "outcome": outcome, "winner_id": winner, "score": self.score, "reception": spot, "timing": timing, "fire": sorted(self.fire)})
        if self.score[winner] >= POINTS_TO_WIN:
            await self.finish(winner, reason="points")
        else:
            self._after(READY_SECONDS, self._ready_timeout)

    async def finish(self, winner, reason):
        self.phase = "over"
        self._cancel_timer()
        loser = self.other(winner)
        # TEMP CPU TEST: contra la CPU no se ganan coins. El texto no lleva el nombre del rival: se queda en los coins del ganador
        # aunque el rival borre su cuenta.
        paid = 0 if CPU_ID in self.players else await _pay(self.db, winner, WIN_COINS, GENERIC_WIN_LABEL, f"duel:{self.id}:{winner}")
        coins = {winner: paid, loser: 0}
        await self.db.duel_matches.update_one(
            {"id": self.id},
            {"$set": {"status": "finished", "winner_id": winner, "score": self.score, "reason": reason, "coins": coins, "stats": self.stats, "finished_at": _now()}},
        )
        await self.broadcast({"type": "end", "winner_id": winner, "score": self.score, "reason": reason, "coins": coins, "stats": self.stats})
        if not self.sockets:
            ROOMS.pop(self.key, None)

    async def abandon(self):
        """Se han ido los dos: el duelo se queda sin ganador."""
        self.phase = "over"
        self._cancel_timer()
        await self.db.duel_matches.update_one({"id": self.id}, {"$set": {"status": "abandoned", "score": self.score, "finished_at": _now()}})
        ROOMS.pop(self.key, None)


ROOMS = {}


def _origin_ok(socket):
    """Solo se conecta la propia app (otra web no puede abrir el directo con la sesión de alguien)."""
    origin = socket.headers.get("origin")
    if not origin:
        return True
    origin_host = (urlparse(origin).hostname or "").lower()
    host = (urlparse("//" + (socket.headers.get("host") or "")).hostname or "").lower()
    if origin_host == host:
        return True
    allowed = {item.strip().rstrip("/") for item in os.environ.get("CORS_ORIGINS", "http://localhost:5173").split(",") if item.strip()}
    if origin.rstrip("/") in allowed:
        return True
    root = os.environ.get("ROOT_DOMAIN", "").strip().lower()
    if root and (origin_host == root or origin_host.endswith("." + root)):
        return True
    local = ("localhost", "127.0.0.1", "::1")
    return origin_host in local and host in local


@duel_live_router.websocket("/api/duelos/{match_id}/directo")
async def live(socket: WebSocket, match_id: str, db=Depends(get_db)):
    if not _origin_ok(socket):
        await socket.close(code=4403)
        return
    try:
        user = await current_user(socket, db)
    except HTTPException:
        await socket.close(code=4401)
        return
    if not _can_play(user) or user.get("must_change_password"):
        await socket.close(code=4403)
        return
    await _ensure_indexes(db)
    key = _room_key(db, match_id)
    room = ROOMS.get(key)
    if room is None:
        match = await db.duel_matches.find_one({"id": match_id, "players": user["id"]})
        if match:
            match = await _settle(db, match)
        if not match or match["status"] not in ("waiting", "playing"):
            await socket.close(code=4404)
            return
        room = ROOMS.get(key)
        if room is None:
            room = Room(db, match, await _people(db, match["players"]))
            if match["status"] == "playing":
                room.phase = "between"  # el servidor se reinició a mitad: se sigue con el marcador guardado
            ROOMS[key] = room
            if match["status"] == "waiting":
                seconds = max(1.0, (_aware(match["expires_at"]) - _now()).total_seconds())
                room._after(seconds, room_expired(room))
    if user["id"] not in room.players:
        await socket.close(code=4404)
        return
    await socket.accept()
    async with room.lock:
        await room.join(user["id"], socket)
        if room.phase == "between" and len(room.sockets) == room.humans() and room.timer is None:
            room._after(START_SECONDS, room.next_point)
    try:
        while True:
            message = await socket.receive_json()
            async with room.lock:
                await room.handle(user["id"], message)
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.info("Duelo %s: se cierra una conexión", match_id, exc_info=True)
    finally:
        async with room.lock:
            await room.leave(user["id"], socket)


def room_expired(room):
    async def expire():
        if room.phase != "waiting":
            return
        await room.db.duel_matches.update_one({"id": room.id, "status": "waiting"}, {"$set": {"status": "expired", "finished_at": _now()}})
        await room.close_all({"type": "expired"})

    return expire


async def _close_room(db, match_id):
    """Cierra la sala en memoria de un duelo (si la hay) y la deja sin poder continuar ni cobrar."""
    room = ROOMS.get(_room_key(db, match_id))
    if room is None:
        return
    async with room.lock:
        room.closed = True
        room.phase = "over"
        await room.close_all({"type": "cancelled"})


def _without(mapping, user_id):
    """El mismo diccionario con la clave de esta persona cambiada por el marcador anónimo."""
    return {(DELETED_ID if key == user_id else key): value for key, value in mapping.items()}


async def anonymize_user_duels(db, user_id):
    """Al borrar una cuenta: sus duelos dejan de identificarla. Se puede repetir las veces que haga falta (cada duelo se
    arregla de una vez y, ya sin su id, no vuelve a salir).

    - Abiertos (esperando o jugándose): se cancelan y se cierra su sala.
    - Contra la CPU o contra alguien que ya se fue: se borran (no queda nadie a quien le sirvan).
    - Los demás se conservan para el rival: su historial y sus estadísticas no cambian; solo el id de quien se va pasa al marcador.
    - Los textos de coins del rival sobre ese duelo no llevan nombres nuevos; los viejos se pasan a un texto genérico.
    """
    matches = await db.duel_matches.find({"players": user_id}).to_list(None)
    for match in matches:
        others = [player for player in match["players"] if player != user_id]
        open_duel = match["status"] in ("waiting", "playing")
        if open_duel:
            await _close_room(db, match["id"])
        for other in others:
            await db.coin_entries.update_many({"kind": "duel", "ref": f"duel:{match['id']}:{other}"}, {"$set": {"label": GENERIC_WIN_LABEL}})
        if all(other in (DELETED_ID, CPU_ID) for other in others):
            await db.duel_matches.delete_one({"id": match["id"]})
            continue
        changes = {
            "players": [DELETED_ID if player == user_id else player for player in match["players"]],
            "challenger_id": DELETED_ID if match.get("challenger_id") == user_id else match.get("challenger_id"),
        }
        for field in ("score", "coins", "stats"):
            if isinstance(match.get(field), dict):
                changes[field] = _without(match[field], user_id)
        if match.get("winner_id") == user_id:
            changes["winner_id"] = DELETED_ID
        if open_duel:
            changes.update({"status": "cancelled" if match["status"] == "waiting" else "abandoned", "finished_at": _now()})
        await db.duel_matches.update_one({"id": match["id"]}, {"$set": changes})


def _reset_rooms():
    """Para las pruebas: sin salas de antes."""
    for room in list(ROOMS.values()):
        room._cancel_timer()
    ROOMS.clear()

