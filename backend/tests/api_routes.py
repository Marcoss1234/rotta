"""Lista las rutas de la API (método, ruta completa, nombres de sus dependencias), valga la versión de FastAPI que sea."""
from fastapi.routing import APIRoute


def api_routes(app):
    for route in app.routes:
        original = getattr(route, "original_router", None)  # FastAPI reciente agrupa cada router incluido
        if original is not None:
            context = route.include_context
            extra = {dependency.dependency.__name__ for dependency in context.dependencies}
            for sub in original.routes:
                if isinstance(sub, APIRoute):
                    yield sub, context.prefix + sub.path, extra
        elif isinstance(route, APIRoute):
            yield route, route.path, set()


def route_methods(app):
    """(método, ruta, nombres de dependencias) por cada método de cada ruta."""
    for route, path, extra in api_routes(app):
        names = {dependency.call.__name__ for dependency in route.dependant.dependencies} | extra
        for method in route.methods - {"HEAD", "OPTIONS"}:
            yield method, path, names
