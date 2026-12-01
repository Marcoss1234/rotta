# Duelo de saques (minijuego 1v1) — planteamiento y estado

Rama: `duelo-saques`. Decidido con Marcos el 01-12-2026. Aún **no** está en `main`.

## Qué es

Minijuego por turnos entre dos personas del club (no familias), con sus personajes (imágenes de
`src/app/character/playerSprites.js`, sin motor 3D) sobre la pista semi-3D de la Plantilla (`CourtBoard.jsx`:
`CourtDrawing`, `courtLayout`, `projectCourt`).

**Saque contra recepción** (idea de Marcos): uno saca, se guarda dónde y cómo; el otro recibe poniendo el dedo justo
donde va a caer el balón y su personaje corre ahí. Cada uno saca una vez y recibe una vez; al final se ve quién ha
metido más puntos sacando y quién ha recibido más. Gana quien sume más.

## Turnos (3, 48 h cada uno)

1. Quien reta hace sus **5 saques**.
2. El retado **recibe esos 5** y hace **sus 5 saques**.
3. Quien retó **recibe los 5 del otro** → resultado.

Si caduca: nadie gana; quien jugó se lleva solo el coin de jugar.

## Sacar

Dos toques: **dirección** (mira de lado a lado) y **fuerza** (barra que sube y baja; cada saque un poco más rápido).
Viento por saque (`winds`). Bote (`landing`, igual en `backend/duels.py` y `src/app/duels.js`):
`x = -0.15 + aim*1.3 + viento.x` (0–1; fuera si no) · `depth = -0.2 + power*1.45 + viento.d` (<0 red, >1 fuera).
Zonas 3×3 del campo contrario: esquinas del fondo **3**; fondo centro y bandas del medio **2**; resto **1**.

## Recibir

Se ve venir cada saque del otro (misma trayectoria, ~1,4 s) desde el propio fondo. Tocar donde caerá antes de que
llegue; el personaje corre ahí. El móvil manda `{x, depth, time}` en coordenadas del campo del que saca (la web da la
vuelta: `x_recibe = 1 - x`). Recibida si distancia al bote ≤ ~0,12 y `time` ≤ vuelo.

## Puntos de cada saque

Dentro y no recibido → puntos de la zona para quien saca (ace). Dentro y recibido → para quien recibe.
Red o fuera → 1 para quien recibe. Resultado: puntos, aces y recepciones de cada uno.

## Coins y avisos (decidido)

+5 al que gana, +1 por jugar; máximo 15 al día y 3 retos al día. Avisos tipo `duels` (interruptor «Duelos de saques»).

## Estado de la rama

Hecho (versión **solo saques**, hay que adaptarla):
`backend/duels.py` (+ `server.py`, `notifications.py`), `backend/tests/test_duels.py` (pasan),
`src/app/duels.js`, `src/app/api.js` (`listDuels`, `challengeDuel`, `playDuel`, `declineDuel`),
`src/app/components/DuelGame.jsx` (pantalla de sacar, sin probar), `CourtBoard.jsx` exporta `courtLayout`, `DEPTH`, `LONG`.

Falta:
1. Servidor a 3 turnos: `POST /api/duelos/{id}/jugar` con `{serves?, receptions?}` según el turno; vista con `todo`,
   `incoming` (saques a recibir) y resumen final. Rehacer tests.
2. Modo recibir en `DuelGame.jsx` y encadenar recibir → sacar en el turno 2.
3. Página `/app/duelos` (`DuelsPage.jsx`): te toca / esperando / resultados, Retar, rechazar. Ruta y menú «Duelos».
4. Probar en la demo, enseñárselo a Marcos y publicar en `main`.

Límite conocido: el móvil manda dónde paró cada barra y dónde tocó; con premios pequeños y tope diario no compensa hacer trampa.
