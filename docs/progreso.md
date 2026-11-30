# Progreso del trabajo en curso

Documento operativo: en qué punto está la tarea actual (el plan general está en `docs/roadmap.md`).

## Tarea: equipos a medida de cada club (D25, D26), fases 1 y 2

- Rama `claude/zealous-cerf-yddmcf`; partida desde `fc15b50` (canchas reales, ya en `main`).
- Objetivo: quitar la estructura del TNT como la de serie y dejar que cada club configure sus equipos desde la app.

### Diseño decidido
- Fase 1 (servidor, `backend/teams.py`): `TeamConfig` gana `category` (escuela, benjamín, alevín, infantil, cadete,
  juvenil, junior, sénior, veteranos, otra), `gender` (masculino, femenino, mixto) y `letter` (A–Z), todos opcionales
  (las estructuras guardadas siguen valiendo). La estructura del TNT pasa a `EXAMPLE_STRUCTURE` (pruebas y demo);
  `DEFAULT_STRUCTURE` pasa a ser neutra (un solo equipo «Primer equipo») para un club sin configurar.
  `PUT /api/club/structure` (solo el responsable, hoy rol `admin`): valida y no deja quitar equipos con gente (409).
- Fase 2 (web): pantalla «Equipos del club» para el responsable: lista de equipos, añadir/editar (categoría, sexo,
  letra, playa, sets, horario), modelos de inicio (cantera, solo sénior, playa) y grupos del ranking con su visibilidad.
- Fase 3 (después): quitar lo que queda del TNT por dentro (muñeco de chica por el nombre «femenino», 5 sitios en la
  web), demo con un club de categorías.

### Estado
- [ ] Fase 1 servidor  - [ ] Fase 1 pruebas  - [ ] Fase 2 pantalla  - [ ] Fase 2 pruebas y capturas  - [ ] Publicar

### Próximo paso exacto
Implementar la fase 1 en `backend/teams.py` y `backend/club_settings.py`; fixture en `backend/tests/conftest.py`
que use `EXAMPLE_STRUCTURE`; la demo guarda `EXAMPLE_STRUCTURE` si no se le pasa `DEMO_ESTRUCTURA`.
