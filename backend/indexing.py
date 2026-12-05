"""Índices de MongoDB, club por club.

Cada club tiene su propia base de datos (clubs.py) y cada base necesita sus índices (usuarios únicos, sesiones que caducan,
dorsales únicos...). Antes cada módulo recordaba «ya creé mis índices» para TODO el proceso, así que solo la primera base
que se usaba los recibía. Ahora se recuerda por base (y por cliente de Mongo).

Crear un índice que ya existe con la misma definición no hace nada (es idempotente) y nunca toca los datos. Si en una base ya
hay datos que impiden un índice único (por ejemplo, dos usuarios con el mismo nombre), no se rompe la app: se apunta en el
registro (solo el tipo de error, sin los datos, que pueden ser personales) y esa base sigue como estaba. La herramienta
`tools/crear-indices.py` enseña esos casos.
"""
import functools
import logging
import weakref

from pymongo.errors import OperationFailure

log = logging.getLogger("rotta.indices")

# id del cliente de Mongo -> {(base, función)} ya hechos. Atado a ESE cliente (por identidad, no por igualdad: dos clientes
# simulados distintos pueden compararse como iguales): otro cliente, como el de cada prueba, empieza de cero.
_done = {}
# Todas las funciones que crean índices (cada módulo apunta las suyas con el decorador).
REGISTRY = []


def _done_for(db):
    client = db.client
    key = id(client)
    if key not in _done:
        _done[key] = set()
        weakref.finalize(client, _done.pop, key, None)  # al cerrarse el cliente, se olvida
    return _done[key]


def once_per_database(func):
    """La función se ejecuta una vez por base de datos (y no una vez por proceso)."""
    key = f"{func.__module__}.{func.__name__}"

    @functools.wraps(func)
    async def wrapper(db):
        done = _done_for(db)
        if (db.name, key) in done:
            return
        try:
            await func(db)
        except OperationFailure as error:
            # Datos que impiden un índice único u otra definición ya existente: la app sigue como estaba.
            log.error("No se han podido crear los índices de %s en la base %s (%s)", key, db.name, type(error).__name__)
        done.add((db.name, key))

    wrapper.raw = func
    wrapper.key = key
    REGISTRY.append(wrapper)
    return wrapper


async def ensure_all(db):
    """Crea en esta base todos los índices de la app. Devuelve la lista de los que no se han podido crear
    (clave, tipo de error): vacía si todo está bien. Se puede repetir las veces que haga falta."""
    failures = []
    done = _done_for(db)
    for wrapper in REGISTRY:
        try:
            await wrapper.raw(db)
        except OperationFailure as error:
            failures.append((wrapper.key, type(error).__name__))
            continue
        done.add((db.name, wrapper.key))
    # Los límites de ritmo ya llevaban su propia marca por base.
    from limits import _ensure_indexes as limits_indexes

    await limits_indexes(db)
    return failures
