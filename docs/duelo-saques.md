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

## Coins (cambiado el 01-12-2026, a petición de Marcos)

Gana 3 coins quien gane; jugar no da nada; 2 retos al día por persona y tope de 6 coins de duelos al día.
Puntos: sin recibir = los de su zona; recibido = 2 para quien recibe; red o fuera = 1 para quien recibe.

## Estado de la rama (01-12-2026)

Servidor a 3 turnos (`backend/duels.py`, `test_duels.py`, 11 pasan) y página `/app/duelos` (`DuelsPage.jsx`).
El minijuego es una pantalla aparte (`/app/duelos/jugar/:id`, `DuelPlayPage.jsx`), montada **fuera de `AppLayout`** y
cargada con `lazy`: mientras se juega no hay menú ni consultas de las demás pantallas.

**En 3D** (el mismo motor y pabellón que la pizarra, `Viewer3D`; por Marcos: «que no sea estático»):
- `src/app/duelScene.js`: cada saque y cada recepción es una jugada corta de `buildPlay` (saque, recepción, defensa).
  Al recibir, el rival saca y, al tocar el suelo, mi jugador corre desde ese momento (recepción si acierto, plancha si no).
- `src/app/duelCamera.js`: la cámara dirigida por momentos: «tú contra él» (cara a cara junto a la red y VS), paso por
  encima hasta detrás de quien saca, sobre el hombro al apuntar, siguiendo el balón al sacar, sobre el rival al recibir y
  plano de jugar, y giro alrededor de los dos al terminar. Cortes con cortinilla en negro.
- `Viewer3D` gana `cameraShot` (cámara dirigida) y `onFloorTap` (toque en el suelo con rayo).
- `DuelGame.jsx`: máquina de momentos intro → dolly → aim/power → flying → landed (y ready/incoming al recibir) → done.
  Mini campo con las zonas y el viento para apuntar; barra de fuerza.
- Pruebas: `duelScene.test.js`, `duelCamera.test.js`. Probado en la demo con 3D por software (capturas): presentación,
  saque con cámara siguiendo el balón y recibir. No medido en un móvil real (peso y fluidez del 3D).

Falta: probar en un móvil real (fluidez y peso), afinar la dificultad de recibir (radio 0,12), celebración al ganar,
probar con dos móviles, publicar en `main` (sin commit ni subida: el commit fue bloqueado por permisos).
