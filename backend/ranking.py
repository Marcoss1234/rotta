from datetime import date, datetime, timedelta
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from pymongo import ASCENDING
from pymongo.errors import DuplicateKeyError

from auth import characters_by_user, heights_by_user, pictures_by_user
from database import get_db
from indexing import once_per_database
from honors import crowns_by_user, give_honor
from notifications import send_notifications, team_member_ids
from players import Position, require_approved
from teams import GroupId, groups

CLUB_TIME = ZoneInfo("Europe/Madrid")
# El ranking principal es el de la semana: solo la nota de la última semana publicada, sin media.
# El del mes es la media de las semanas publicadas de ese mes; hacen falta MIN_WEEKS si el mes ya lleva tantas.
MIN_WEEKS = 2
# En el mes, quien tiene menos semanas de las necesarias sale igual en la tabla, pero con esta penalización en la media
# (de 0 a 100) y la marca de «1 semana»: así aparece, pero una sola semana buena no le sube arriba del todo.
FEW_WEEKS_PENALTY = 10
HISTORY_WEEKS = 12

# Los grupos del ranking son de cada club: teams.groups().

Skill = Literal["saque", "recepcion", "antebrazo", "colocacion", "ataque", "bloqueo"]
SKILLS = [
    {"id": "saque", "label": "Saque"},
    {"id": "recepcion", "label": "Recepción"},
    # Se llamaba "Pase de antebrazo": el id no cambia para conservar las notas ya guardadas.
    {"id": "antebrazo", "label": "Defensa"},
    {"id": "colocacion", "label": "Colocación"},
    {"id": "ataque", "label": "Ataque"},
    {"id": "bloqueo", "label": "Bloqueo"},
]

# Cuánto pesa cada habilidad en el overall de cada posición. Lo que no aparece no se puntúa.
WEIGHTS = {
    "Colocador": {"saque": 10, "recepcion": 5, "antebrazo": 10, "colocacion": 55, "ataque": 5, "bloqueo": 15},
    "Líbero": {"recepcion": 45, "antebrazo": 40, "colocacion": 15},
    "Receptor": {"saque": 15, "recepcion": 30, "antebrazo": 10, "colocacion": 5, "ataque": 30, "bloqueo": 10},
    "Central": {"saque": 15, "antebrazo": 5, "colocacion": 5, "ataque": 35, "bloqueo": 40},
    "Opuesto": {"saque": 15, "recepcion": 5, "antebrazo": 10, "colocacion": 5, "ataque": 50, "bloqueo": 15},
    "Sin definir": {skill["id"]: 1 for skill in SKILLS},
}

Score = Annotated[float, Field(ge=1, le=10, multiple_of=0.5)]
Comment = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]

router = APIRouter(prefix="/api")


class RatingSave(BaseModel):
    model_config = ConfigDict(extra="forbid")

    group_id: GroupId
    week: date
    player_id: str = Field(min_length=1, max_length=64)
    position: Position
    scores: dict[Skill, Score]
    comment: Comment = ""

    @model_validator(mode="after")
    def check_scores(self):
        not_rated = [skill for skill in self.scores if skill not in WEIGHTS[self.position]]
        if not_rated:
            raise ValueError(f"{self.position} no se puntúa en {', '.join(not_rated)}")
        if self.comment and not self.scores:
            raise ValueError("Pon al menos una nota para dejar un comentario")
        return self


class WeekPublish(BaseModel):
    model_config = ConfigDict(extra="forbid")

    group_id: GroupId
    week: date


def overall_of(position, scores):
    """De 0 a 100. Si una habilidad se queda sin nota, su peso se reparte entre las demás."""
    weights = {skill: weight for skill, weight in WEIGHTS[position].items() if skill in scores}
    total = sum(weights.values())
    if not total:
        return None
    return round(sum(scores[skill] * weight for skill, weight in weights.items()) / total * 10, 1)


def _current_monday():
    today = datetime.now(CLUB_TIME).date()
    return today - timedelta(days=today.weekday())


def _check_week(week):
    if week.weekday() != 0:
        raise HTTPException(status_code=422, detail="La semana se indica por su lunes")
    if week > _current_monday():
        raise HTTPException(status_code=422, detail="Esa semana aún no ha empezado")
    return week.isoformat()


def _rated_teams(user):
    """Los equipos cuyas notas ve y pone esta persona: los que entrena. Ser administrador no da permisos sobre las
    notas (decisión de Marcos, 30-11-2026): un administrador que entrena un equipo lo puntúa como su entrenador."""
    # El rol se mira SIEMPRE en el servidor: solo el personal puede puntuar. Los equipos entrenados de una cuenta que no es
    # de administrador ni de entrenador (jugador, familia, sin rol) no dan ningún permiso, estén como estén guardados.
    if user.get("role") not in ("admin", "entrenador"):
        return set()
    coached = set(user.get("coached_team_ids", []))
    if user.get("role") == "entrenador" and user.get("team_id"):
        coached.add(user["team_id"])
    return coached


def _can_view(user, group_id):
    # Las familias no ven nada del ranking. Lo que ve cada uno dentro lo decide _sees_detail y la visibilidad del grupo.
    return user.get("role") != "familia"


def _can_rate(user, group_id):
    return bool(_rated_teams(user) & set(groups()[group_id]["teams"]))


def _sees_detail(user, player):
    """Las notas completas de un jugador (detalle, comentario, evolución) solo las ven él y sus entrenadores."""
    own = bool(player.get("user_id")) and player.get("user_id") == user["id"]
    return own or player.get("team_id") in _rated_teams(user)


def _require_view(user, group_id):
    if not _can_view(user, group_id):
        raise HTTPException(status_code=403, detail="El ranking no está disponible para las familias")


def _require_rate(user, group_id):
    if not _can_rate(user, group_id):
        raise HTTPException(status_code=403, detail="Solo el entrenador de este equipo pone notas")


@once_per_database
async def _ensure_indexes(db):
    await db.ratings.create_index(
        [("group_id", ASCENDING), ("week", ASCENDING), ("player_id", ASCENDING)],
        unique=True,
    )
    await db.rating_weeks.create_index([("group_id", ASCENDING), ("week", ASCENDING)], unique=True)


async def _roster(db, group_id):
    players = await db.players.find({"team_id": {"$in": list(groups()[group_id]["teams"])}}).to_list(500)
    players.sort(key=lambda player: player["name"].casefold())
    pictures = await pictures_by_user(db, [player.get("user_id") for player in players])
    return players, pictures


async def _published_weeks(db, group_id):
    """Las semanas publicadas del grupo, de la más reciente a la más antigua."""
    weeks = await db.rating_weeks.find({"group_id": group_id}).to_list(1000)
    return sorted((week["week"] for week in weeks), reverse=True)


# ---------- Premios: podio de cada semana y jugador del mes ----------

WEEK_PRIZES = {1: 100, 2: 60, 3: 40}
MONTH_PRIZES = {1: 250, 2: 150, 3: 100}
MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]


def _podium(values):
    """Los tres primeros puestos. Con la misma nota (a un decimal) se comparte puesto y premio."""
    result, place, previous = [], 0, None
    for index, (player_id, value) in enumerate(sorted(values.items(), key=lambda item: -item[1]), start=1):
        rounded = round(value, 1)
        if rounded != previous:
            place, previous = index, rounded
        if place > 3:
            break
        result.append((player_id, place))
    return result


def _month_of(week_key):
    return week_key[:7]


def _previous_month(month):
    year, number = int(month[:4]), int(month[5:7])
    return f"{year - 1}-12" if number == 1 else f"{year}-{number - 1:02d}"


def _month_label(month):
    return f"{MONTH_NAMES[int(month[5:7]) - 1]} {month[:4]}"


async def _week_overalls(db, group_id, weeks, roster_ids):
    """La nota de cada jugador en cada una de esas semanas."""
    ratings = await db.ratings.find({"group_id": group_id, "week": {"$in": list(weeks)}}).to_list(5000)
    scores = {}
    for rating in ratings:
        overall = overall_of(rating["position"], rating["scores"])
        if rating["player_id"] in roster_ids and overall is not None:
            scores.setdefault(rating["player_id"], []).append(overall)
    return scores


async def _give_podium(db, group_id, kind, period, podium, by_id, prizes, title_of, current):
    if current:
        # La corona pasa a los nuevos: los de antes se quedan el premio en su historial.
        await db.honors.update_many({"group_id": group_id, "kind": kind, "current": True}, {"$set": {"current": False}})
    winners = {}
    for player_id, place in podium:
        user_id = by_id[player_id].get("user_id")
        title = title_of(place)
        given = await give_honor(
            db,
            group_id=group_id,
            kind=kind,
            period=period,
            player_id=player_id,
            user_id=user_id,
            place=place,
            title=title,
            coins=prizes[place],
            current=current,
        )
        if given and user_id:
            winners[user_id] = (title, prizes[place])
    for user_id, (title, coins) in winners.items():
        await send_notifications(
            db,
            [user_id],
            "ranking",
            {"title": title, "body": f"Has ganado {coins} Club Coins", "url": "/app/perfil", "tag": f"premio-{kind}"},
        )


async def award_week(db, group_id, week_key):
    """Al publicar una semana: premio a los tres mejores de esa semana y, si empieza mes, a los mejores del mes anterior."""
    players, _ = await _roster(db, group_id)
    by_id = {player["id"]: player for player in players}
    published = await _published_weeks(db, group_id)
    latest = bool(published) and published[0] == week_key
    scores = await _week_overalls(db, group_id, [week_key], by_id)
    podium = _podium({player_id: values[0] for player_id, values in scores.items()})
    await _give_podium(db, group_id, "week", week_key, podium, by_id, WEEK_PRIZES, lambda place: f"Top {place} de la semana", latest)

    # El mes se cierra cuando se publica la primera semana del mes siguiente.
    if not latest:
        return
    month = _previous_month(_month_of(week_key))
    weeks = [week for week in published if _month_of(week) == month]
    if not weeks or await db.honors.find_one({"group_id": group_id, "kind": "month", "period": month}):
        return
    scores = await _week_overalls(db, group_id, weeks, by_id)
    required = min(MIN_WEEKS, len(weeks))
    averages = {player_id: sum(values) / len(values) for player_id, values in scores.items() if len(values) >= required}
    label = _month_label(month)

    def title_of(place):
        return f"{groups()[group_id]['month_title']} · {label}" if place == 1 else f"Top {place} de {label}"

    await _give_podium(db, group_id, "month", month, _podium(averages), by_id, MONTH_PRIZES, title_of, True)


def _config():
    return {"skills": SKILLS, "weights": WEIGHTS}


def _public_rating(rating, with_comment=True):
    return {
        "week": rating["week"],
        "position": rating["position"],
        "scores": rating["scores"],
        "comment": rating.get("comment", "") if with_comment else "",
        "overall": overall_of(rating["position"], rating["scores"]),
    }


def _standings(ratings, window, roster_ids):
    """Quién tiene puesto y con qué media, y quién está puntuado pero aún no tiene semanas suficientes."""
    required = min(MIN_WEEKS, len(window))
    overalls = {}
    for rating in ratings:
        overall = overall_of(rating["position"], rating["scores"])
        if rating["week"] in window and rating["player_id"] in roster_ids and overall is not None:
            overalls.setdefault(rating["player_id"], []).append(overall)

    averages, provisional = {}, set()
    for player, values in overalls.items():
        average = sum(values) / len(values)
        if len(values) < required:
            # Pocas semanas: entra igual, pero con penalización (ver FEW_WEEKS_PENALTY).
            average = max(0.0, average - FEW_WEEKS_PENALTY)
            provisional.add(player)
        averages[player] = average
    places, place, previous = {}, 0, None
    for index, (player, average) in enumerate(sorted(averages.items(), key=lambda item: -item[1]), start=1):
        rounded = round(average, 1)
        # Con la misma media se comparte puesto.
        if rounded != previous:
            place, previous = index, rounded
        places[player] = {"rank": place, "overall": rounded, "provisional": player in provisional}
    return places, [player for player in overalls if player not in places]


@router.get("/ranking/groups")
async def list_groups(user=Depends(require_approved)):
    return [
        {"id": group_id, "name": group["name"], "can_rate": _can_rate(user, group_id), "visibility": group["ranking_visibility"]}
        for group_id, group in groups().items()
        if _can_view(user, group_id) and _shows_something(user, group_id)
    ]


def _shows_something(user, group_id):
    """Solo los grupos donde esta persona ve algo: el suyo, los que entrena y los que enseñan su ranking a todos."""
    group = groups()[group_id]
    return group["ranking_visibility"] != "nada" or user.get("team_id") in group["teams"] or _can_rate(user, group_id)


@router.get("/ranking")
async def get_ranking(
    group_id: Annotated[GroupId, Query()],
    period: Literal["week", "month"] = Query("week"),
    user=Depends(require_approved),
    db=Depends(get_db),
):
    """Solo la nota final: el detalle por habilidad y los comentarios no salen aquí.
    Semana: la nota de la última semana publicada, sin media. Mes: la media de las semanas publicadas de ese mes."""
    _require_view(user, group_id)
    players, pictures = await _roster(db, group_id)
    by_id = {player["id"]: player for player in players}
    mine = next((player["id"] for player in players if player.get("user_id") == user["id"]), None)
    published = await _published_weeks(db, group_id)
    if not published:
        return {
            "group_id": group_id,
            "period": period,
            "week": None,
            "month": None,
            "month_label": None,
            "weeks": 0,
            "has_previous": False,
            "entries": [],
            "pending": [],
            "my_player_id": mine,
        }

    latest = published[0]
    month = _month_of(latest)
    if period == "week":
        # Las flechas comparan con el puesto de la semana anterior.
        window, previous_window = [latest], published[1:2]
    else:
        # Las flechas comparan con cómo iba el mes antes de esta semana.
        window = [week for week in published if _month_of(week) == month]
        previous_window = window[1:]
    ratings = await db.ratings.find(
        {"group_id": group_id, "week": {"$in": list({*window, *previous_window})}}
    ).to_list(5000)
    places, pending = _standings(ratings, window, by_id)
    previous_places, _ = _standings(ratings, previous_window, by_id)

    latest_rating = {}
    for rating in sorted((item for item in ratings if item["week"] in window), key=lambda item: item["week"]):
        latest_rating[rating["player_id"]] = rating

    def person(player_id):
        player = by_id[player_id]
        return {
            "player_id": player_id,
            "name": player["name"],
            "number": player.get("number"),
            "picture": pictures.get(player.get("user_id"), ""),
            "position": latest_rating[player_id]["position"],
        }

    entries = []
    for player_id, place in places.items():
        week_rating = latest_rating[player_id] if latest_rating[player_id]["week"] == latest else None
        before = previous_places.get(player_id)
        entries.append(
            {
                **person(player_id),
                **place,
                "week_overall": overall_of(week_rating["position"], week_rating["scores"]) if week_rating else None,
                "movement": before["rank"] - place["rank"] if before else None,
            }
        )
    entries.sort(key=lambda entry: (entry["rank"], entry["name"].casefold()))
    entries = _visible_entries(user, entries, by_id, groups()[group_id]["ranking_visibility"])
    # Quién está aún sin puesto: solo para sus entrenadores (y cada uno, él mismo).
    waiting = sorted(
        (person(player_id) for player_id in pending if _sees_detail(user, by_id[player_id])),
        key=lambda entry: entry["name"].casefold(),
    )
    return {
        "group_id": group_id,
        "period": period,
        "week": latest,
        "month": month,
        "month_label": _month_label(month),
        "weeks": len(window),
        "has_previous": bool(previous_window),
        "entries": entries,
        "pending": waiting,
        "my_player_id": mine,
        "visibility": groups()[group_id]["ranking_visibility"],
        # Cuántos tienen puesto (para «5º de 12»), aunque esta persona no vea a todos.
        "ranked": len(places),
    }


def _visible_entries(user, entries, by_id, visibility):
    """Lo que esta persona ve de la clasificación. Sus filas y las de los jugadores que entrena, enteras;
    las de los demás, según la visibilidad del grupo y siempre sin nota salvo con «nota»."""
    result = []
    for entry in entries:
        if _sees_detail(user, by_id[entry["player_id"]]):
            result.append({**entry, "detail": True})
        elif visibility == "nota" or visibility == "puesto" or (visibility == "podio" and entry["rank"] <= 3):
            hidden = {} if visibility == "nota" else {"overall": None, "week_overall": None, "provisional": False}
            result.append({**entry, **hidden, "detail": False})
    return result


@router.get("/ranking/honors")
async def get_honors(group_id: Annotated[GroupId, Query()], user=Depends(require_approved), db=Depends(get_db)):
    """El podio de la última semana y el mejor del mes, los que llevan corona ahora mismo."""
    _require_view(user, group_id)
    players, pictures = await _roster(db, group_id)
    by_id = {player["id"]: player for player in players}
    honors = await db.honors.find({"group_id": group_id, "current": True}).to_list(100)

    def entry(honor):
        player = by_id.get(honor["player_id"], {})
        return {
            "player_id": honor["player_id"],
            "name": player.get("name", "Jugador"),
            "picture": pictures.get(player.get("user_id"), ""),
            "place": honor["place"],
            "title": honor["title"],
            "coins": honor["coins"],
            "period": honor["period"],
        }

    def of_kind(kind):
        return sorted((entry(honor) for honor in honors if honor["kind"] == kind), key=lambda item: (item["place"], item["name"]))

    return {
        "group_id": group_id,
        "week": of_kind("week"),
        "month": of_kind("month"),
        "month_title": groups()[group_id]["month_title"],
        # Lo que se gana por cada puesto, para enseñarlo en el apartado de recompensas.
        "prizes": {
            "week": [{"place": place, "coins": coins} for place, coins in sorted(WEEK_PRIZES.items())],
            "month": [{"place": place, "coins": coins} for place, coins in sorted(MONTH_PRIZES.items())],
        },
    }


@router.get("/ranking/players/{player_id}")
async def get_player_history(
    player_id: str,
    group_id: Annotated[GroupId, Query()],
    user=Depends(require_approved),
    db=Depends(get_db),
):
    """Las notas de un jugador (detalle, comentario, evolución): solo él y sus entrenadores."""
    _require_view(user, group_id)
    player = await db.players.find_one({"id": player_id, "team_id": {"$in": list(groups()[group_id]["teams"])}})
    if not player:
        raise HTTPException(status_code=404, detail="Jugador no encontrado")
    if not _sees_detail(user, player):
        raise HTTPException(status_code=403, detail="Las notas de cada jugador solo las ven él y sus entrenadores")
    with_comment = True
    published = (await _published_weeks(db, group_id))[:HISTORY_WEEKS]
    ratings = await db.ratings.find({"group_id": group_id, "player_id": player_id, "week": {"$in": published}}).to_list(100)
    ratings.sort(key=lambda rating: rating["week"], reverse=True)
    return {"player_id": player_id, "name": player["name"], "weeks": [_public_rating(item, with_comment) for item in ratings], **_config()}


@router.get("/ranking/sheet")
async def get_sheet(
    group_id: Annotated[GroupId, Query()],
    week: date = Query(...),
    user=Depends(require_approved),
    db=Depends(get_db),
):
    """La hoja del entrenador: aquí sí se ven los borradores."""
    _require_rate(user, group_id)
    week_key = _check_week(week)
    players, pictures = await _roster(db, group_id)
    # Un grupo puede juntar varios equipos: cada entrenador ve y puntúa solo a los suyos.
    players = [player for player in players if player["team_id"] in _rated_teams(user)]
    ratings = await db.ratings.find({"group_id": group_id, "week": week_key}).to_list(500)
    by_player = {rating["player_id"]: rating for rating in ratings}
    published = await db.rating_weeks.find_one({"group_id": group_id, "week": week_key})
    return {
        "group_id": group_id,
        "week": week_key,
        "published": bool(published),
        "rows": [
            {
                "player_id": player["id"],
                "name": player["name"],
                "number": player.get("number"),
                "picture": pictures.get(player.get("user_id"), ""),
                "position": player["position"],
                "rating": _public_rating(by_player[player["id"]]) if player["id"] in by_player else None,
            }
            for player in players
        ],
        **_config(),
    }


@router.put("/ranking/ratings")
async def save_rating(body: RatingSave, user=Depends(require_approved), db=Depends(get_db)):
    """Guarda las notas de un jugador. Sin ninguna nota, queda sin puntuar esa semana."""
    _require_rate(user, body.group_id)
    week_key = _check_week(body.week)
    teams = set(groups()[body.group_id]["teams"]) & _rated_teams(user)
    if not await db.players.find_one({"id": body.player_id, "team_id": {"$in": list(teams)}}):
        raise HTTPException(status_code=404, detail="Ese jugador no está en este equipo")
    key = {"group_id": body.group_id, "week": week_key, "player_id": body.player_id}
    if not body.scores:
        await db.ratings.delete_one(key)
        return {"rating": None}

    await _ensure_indexes(db)
    rating = {
        "position": body.position,
        "scores": body.scores,
        "comment": body.comment,
        "updated_by": user["id"],
        "updated_at": datetime.now(CLUB_TIME),
    }
    try:
        await db.ratings.update_one(key, {"$set": rating}, upsert=True)
    except DuplicateKeyError:
        await db.ratings.update_one(key, {"$set": rating})
    return {"rating": _public_rating({**key, **rating})}


@router.post("/ranking/publish")
async def publish_week(body: WeekPublish, user=Depends(require_approved), db=Depends(get_db)):
    _require_rate(user, body.group_id)
    week_key = _check_week(body.week)
    if not await db.ratings.find_one({"group_id": body.group_id, "week": week_key}):
        raise HTTPException(status_code=422, detail="Pon al menos una nota antes de publicar")
    await _ensure_indexes(db)
    key = {"group_id": body.group_id, "week": week_key}
    change = {"$setOnInsert": {"published_by": user["id"], "published_at": datetime.now(CLUB_TIME)}}
    try:
        result = await db.rating_weeks.update_one(key, change, upsert=True)
    except DuplicateKeyError:
        result = None  # Dos publicaciones a la vez: la semana ya está publicada.
    if result is not None and result.upserted_id is not None:
        await award_week(db, body.group_id, week_key)
        await send_notifications(
            db,
            await team_member_ids(db, groups()[body.group_id]["teams"], user["id"]),
            "ranking",
            {
                "title": "Ranking actualizado",
                "body": f"Ya están las notas de la semana en {groups()[body.group_id]['name']}",
                "url": f"/app/ranking?grupo={body.group_id}",
                "tag": f"ranking-{body.group_id}",
            },
        )
    return {"group_id": body.group_id, "week": week_key, "published": True}


@router.post("/ranking/award")
async def award_published_week(body: WeekPublish, user=Depends(require_approved), db=Depends(get_db)):
    """Los entrenadores del grupo: dar los premios de una semana ya publicada que se quedó sin ellos
    (por ejemplo, porque se publicó antes de que existieran). Si ya estaban dados, no se dan otra vez."""
    _require_rate(user, body.group_id)
    week_key = _check_week(body.week)
    if not await db.rating_weeks.find_one({"group_id": body.group_id, "week": week_key}):
        raise HTTPException(status_code=422, detail="Esa semana no está publicada")
    await award_week(db, body.group_id, week_key)
    honors = await db.honors.find({"group_id": body.group_id, "kind": "week", "period": week_key}).to_list(20)
    return {
        "group_id": body.group_id,
        "week": week_key,
        "winners": [{"place": honor["place"], "player_id": honor["player_id"], "coins": honor["coins"]} for honor in sorted(honors, key=lambda item: item["place"])],
    }


@router.get("/players/{player_id}/profile")
async def get_player_profile(player_id: str, user=Depends(require_approved), db=Depends(get_db)):
    """La ficha de un jugador que ve todo el club: su personaje, sus títulos (semana, mes, MVP) y cómo va en el ranking."""
    player = await db.players.find_one({"id": player_id})
    if not player:
        raise HTTPException(status_code=404, detail="Jugador no encontrado")
    user_id = player.get("user_id")
    pictures = await pictures_by_user(db, [user_id])
    characters = await characters_by_user(db, [user_id])
    heights = await heights_by_user(db, [user_id])
    crowns = await crowns_by_user(db, [user_id])
    honors = await db.honors.find({"player_id": player_id}).to_list(300)
    honors.sort(key=lambda honor: honor.get("created_at") or datetime.min, reverse=True)
    titles = [
        {"title": honor["title"], "kind": honor["kind"], "place": honor["place"], "period": honor["period"], "current": bool(honor.get("current"))}
        for honor in honors
    ]
    counts = {
        "week_wins": sum(1 for honor in honors if honor["kind"] == "week" and honor["place"] == 1),
        "week_podiums": sum(1 for honor in honors if honor["kind"] == "week"),
        "month_wins": sum(1 for honor in honors if honor["kind"] == "month" and honor["place"] == 1),
        "mvp": sum(1 for honor in honors if honor["kind"] == "mvp"),
    }
    ranking = None
    group_id = next((group for group, data in groups().items() if player["team_id"] in data["teams"]), None)
    if group_id and _can_view(user, group_id):
        board = await get_ranking(group_id=group_id, period="week", user=user, db=db)
        entry = next((item for item in board["entries"] if item["player_id"] == player_id), None)
        # Con «podio» no se dice de cuántos es el ranking a quien no lo ve entero.
        if entry and (entry["detail"] or board["visibility"] in ("puesto", "nota")):
            ranking = {
                "group_id": group_id,
                "group_name": groups()[group_id]["name"],
                "rank": entry["rank"],
                "of": board["ranked"],
                "overall": entry["overall"],
                "week_overall": entry["week_overall"],
                "movement": entry["movement"],
                "week": board["week"],
            }
    return {
        "player": {
            "id": player["id"],
            "team_id": player["team_id"],
            "name": player["name"],
            "position": player["position"],
            "number": player.get("number"),
            "picture": pictures.get(user_id, ""),
            "character": characters.get(user_id),
            "height_cm": heights.get(user_id),
            "crown": crowns.get(user_id),
            "linked": bool(user_id),
        },
        "titles": titles,
        "counts": counts,
        "ranking": ranking,
    }
