# Duelo de saques en directo (1 contra 1)

Decidido con Marcos el 01-12-2026: el duelo es **en tiempo real**, con los dos conectados a la vez (inspiración: el enfrentamiento
directo y el control con el dedo de los juegos de penaltis, pero con voleibol). El modo por turnos y la física de la «fase B» se han
quitado: Marcos probó la línea de la fase B y «no te hace mucho caso».

## Cómo se juega

1. En **Duelos de saques** (`/app/duelos`) retas a alguien del club. Le llega un aviso (`duels`) con enlace al duelo y el reto le
   espera **5 minutos** (`INVITE_MINUTES`). Puede decir que no; quien reta puede retirarlo (salir de la sala de espera lo retira).
2. Cuando los dos están en la pantalla del duelo (`/app/duelos/jugar/:id`), empieza: «tú contra él» y a jugar.
3. **Sacáis uno cada vez** (empieza quien reta). Gana el **primero a 5** (`POINTS_TO_WIN`). El ganador se lleva **3 coins**, con un
   tope de 6 al día en duelos.
4. **Sacar**: tocas para empezar la carrerilla; justo antes del golpe el tiempo se para y la cámara sube (`LINE_CAM`) para que se vea
   todo el campo del rival. **Dibujas con el dedo la línea del saque sobre la pista**: el balón va por esa línea y cae donde levantas el
   dedo. Rápido = saque tenso; lento = bombeado (como mucho 6,5 m de alto). Siempre pasa la red si la línea acaba al otro lado. Si
   acaba en tu campo, red; si acaba fuera de las líneas (o por encima del horizonte), fuera. Sin viento ni azar.
   **Límites del efecto** (`tameLine`): el balón siempre avanza hacia donde cae (un rosco o ir hacia atrás no se hace: sale la curva),
   se aparta como mucho 4,5 m de la recta (`BEND_MAX`) y no puede ir y volver de lado sin fin (`BEND_TRAVEL`): una curva grande o una
   S, sí; un zigzag de muchas vueltas queda suave. Pedido por Marcos: «que no puedas mantener el balón en el aire todo el rato».
   Si no tocas en 10 s, la carrerilla empieza sola; si no dibujas en 9 s, sale un saque normal al fondo.
5. **Recibir**: ves al otro sacar en ese momento (cámara alta y quieta detrás de tu fondo, `PLAY_CAM`, con tu campo entero a la vista).
   Tu jugador va **pegado al dedo al 100 %**. Te metes en el círculo que sale donde cae el balón y sueltas el dedo cuando se cierra (ver
   «Habilidad y recompensa»).
6. Punto: ace → para quien saca; recibida, red, fuera o se acabó el tiempo → para quien recibe.

## Habilidad y recompensa (02-12-2026, pedido por Marcos: «que sea de habilidad, difícil, pero que recompense hacerlo muy bien»)

- **La línea en vivo** (02-12-2026, pedido por Marcos: «la línea que ves es la que se pone»): sale del balón, solo crece hacia delante
  (ir hacia atrás o hacer un rosco no la mueve) y llega tan lejos como permita lo rápido que mueves el dedo (`reachFor`: de 9,5 m a
  21 m; si te pasas, se para en el tope). Nada se recoloca después de soltar: el balón va por esa línea y cae donde acaba
  (`extendLine` en serveLine.js). Un medidor a la derecha enseña lo que llevas gastado, tu tope y las marcas «Red» y «Fondo».
- **Tiempo corto**: el tiempo ya no se para para dibujar; los últimos 170 ms antes del golpe duran ~2,2 s (cámara lenta). Si llega el
  golpe sin línea, sale un saque flojo («¡Tarde!»).
- **Saque al límite** (`isEdge`, a menos de 1 m de una línea): el círculo del que recibe encoge (×0,75).
- **Efecto con límites** (02-12-2026, pedido por Marcos): un solo efecto por saque (en cuanto la línea gira más de 10° hacia un lado,
  ya no gira hacia el otro: sigue recta), como mucho 120° en total (`MAX_TURN`), y tirar del dedo hacia atrás no cuenta. El efecto se mide desde que el dedo ha recorrido 1,5 m y con la dirección de tu dedo (no la
  del balón a tu dedo, que casi siempre sale torcida: con eso el saque se iba siempre de lado). Lo que dibujas por detrás del balón no cuenta.
  Todo mientras dibujas (`extendLine`). Al recibir, el círculo se mueve con el efecto: está donde caería el balón si siguiera recto
  desde donde va y llega al sitio de verdad justo cuando cae. Nunca
  sale de tu campo: si el balón va por fuera por el efecto, el círculo sigue la línea.
- **Sin trampas en la línea** (02-12-2026, Marcos: «lo llevo a su cancha y hago un flick hacia otro lado»):
  - curva poco a poco: como mucho 22° por metro (`TURN_PER_METER`), y cada vez menos según se aleja del balón: a 16 m (`SPIN_FADE`) ya
    no gira. El efecto sale del golpe; un flick al final casi no desvía;
  - siempre hacia la red: como mucho 65° a un lado (`FORWARD_CONE`);
  - lo lejos que llega y la fuerza salen de la velocidad MEDIA del trazo (`strokeLevel`), no del pico: un tirón rápido y luego dibujar
    despacio no sirve. Si frenas, el tope baja (lo dibujado se queda, pero no crece);
  - el servidor comprueba la línea con las mismas reglas (`line_is_fair`); una línea hecha a mano que no las cumple cuenta como fuera.
    Probado con 500 trazos al azar dibujados con las reglas de la web: el servidor los acepta todos.
- **El círculo según cómo sacas** (02-12-2026, idea de Marcos: «ya lo vas regulando tú»): lo grande que le queda el círculo al que
  recibe depende de lo que tardaste en dibujar y del efecto (`circleSize`/`circle_size`): recta y rapidísima, pequeño (×0,75); una
  curva enorme aunque sea rápida, o una línea lenta, lo abren (hasta ×1,9). Al sacar te sale «Círculo rival: pequeño/mediano/grande».
  El servidor lo calcula con tu línea y el tiempo que manda tu móvil (sin tiempo, el máximo) y lo manda a los dos (`size`).
- **Recibir con el círculo** (02-12-2026, idea de Marcos): donde va a caer el balón sale un círculo que se cierra mientras baja hasta el
  de dentro (0,85 m, `RECEIVE_RADIUS`) justo cuando llega; solo sale en los últimos 0,7 s (`CIRCLE_MS`). Te metes dentro
  arrastrando (sin saltos: al tocar, el jugador no va a tu dedo; se mueve lo mismo que él, así lo llevas «cogido por detrás» y
  el dedo no tapa nada) y **sueltas el dedo** (o espacio) cuando se cierra: a ±90 ms «¡Perfecta!», a ±220 ms «¡Bien!» (recibes); antes «¡Pronto!», después o sin clic «¡Tarde!» (se te va: punto para
  el otro). Los pies de tu jugador (0,35 m, `PLAYER_RADIUS`) tienen que quedar ENTEROS dentro del círculo: si asoman un poco, aunque sueltes bien, se te va. Soltar más de 0,45 s antes (`TAP_OPEN_MS`) no cuenta (solo te paras). El servidor recibe el clic (`timing`) y arbitra con `judge`.
- **Recepción perfecta** (soltar perfecto dentro del círculo) → tu siguiente saque va **en llamas**.
- **En llamas 🔥**: también tras 2 aces seguidos. Más rápido (`FIRE_BOOST`, `FIRE_DROP`) y el círculo del otro encoge (×0,75; con
  el límite, como mucho hasta ×0,6).
- Se ve: sombra del balón en el suelo, estela (naranja en llamas), avisos grandes («¡Clavado!», «¡Al límite!», «¡Punto de partido!»,
  «🔥 ¡Saque en llamas!») y, al final, aces, perfectas y saques al límite de cada uno.
- Al recibir, la cámara NO se mueve nunca (si se moviera, el dedo apuntaría a otro sitio del suelo: Marcos lo probó). Un balón muy
  alto se sigue por su sombra y por una flecha en el borde de arriba de la pantalla.
- El servidor arbitra con la misma cuenta (`verdict_at`, `is_edge`, `receive_scale`, `judge` en backend/duels.py) y es quien dice si un
  saque va en llamas (`fire` en los mensajes `point` y `serve`). En `serve` y `result` manda también dónde cae y si es dentro o
  fuera (`land`, `verdict`, `edge`): las dos pantallas usan eso, así nunca ve uno fuera y el otro dentro.

## Cómo está hecho

- **El saque** (`src/app/serveLine.js`): `lineShot(points, speed, start)` convierte la línea del suelo y la velocidad del dedo en el
  vuelo entero (recorrido por el suelo, duración, altura en cada momento). Es determinista: los dos móviles calculan lo mismo con los
  mismos datos, y solo viajan `points` (la línea en el suelo, máx. 32 puntos) y `speed`. El visor 3D pasa el dedo de la pantalla al
  suelo con `floorRef` (Viewer3D). Una vez lanzado, la línea se pinta sobre la pista (se mueve con la cámara).
- **La pantalla** (`components/DuelGame.jsx`): sala de espera → presentación → puntos → final (con «Revancha»). Un «director» aplica
  lo que manda el servidor cuando la pantalla está lista (el resultado se enseña cuando el balón cae en tu pantalla).
  `duelScene.js` monta cada saque y recepción con el motor de la pizarra; `duelCamera.js` dirige la cámara.
- **El directo** (`src/app/duelSocket.js` ↔ `backend/duels.py`): WebSocket en `/api/duelos/{id}/directo` (con `?club=`). Se
  reconecta solo; si alguien se va en mitad, el otro gana a los 25 s (`AWAY_SECONDS`). Solo se aceptan conexiones de la propia web
  (`_origin_ok`). El servidor hace de árbitro (`Room`): turnos, plazos, `verdict_at` (red/fuera/dentro, la misma cuenta que
  `verdictAt`) y `judge` (el círculo y el clic, igual que `judgeReception` en duelScene.js).
  Mensajes: servidor → `hello`, `start`, `point`, `serve`, `pos`, `result`, `end`, `away`, `back`, `declined`/`cancelled`/`expired`;
  móvil → `serve`, `pos`, `reception`, `ready`, `ping`.
- **Ojo**: las salas viven en la memoria del proceso (`ROOMS`). Hace falta **un solo servidor** (como ahora en Render). Con varios
  procesos habría que pasarlas a algo compartido.
- Guardado en `duel_matches` (estado, marcador, ganador, coins). Al borrar su cuenta, quien se va pasa a un marcador anónimo (`DELETED_ID`) y su rival conserva el historial; ver `anonymize_user_duels` y `docs/PROGRESO_ROTTA.md`. Los duelos por turnos viejos (`duels`) se borran con
  `python tools/borrar-duelos-viejos.py --si` (sin `--si` solo los cuenta); los coins ya ganados no se tocan.
- Proxy: `vite.config.js` (`ws: true`) y `docker/nginx.conf` (cabeceras `Upgrade`) dejan pasar el WebSocket.

## Probar

- Pruebas: `src/app/serveLine.test.js`, `duelScene.test.js`, `duelCamera.test.js`, `duelFraming.test.js` y
  `backend/tests/test_duels.py` (partidas enteras por el directo).
- Con la demo (`npm run demo`): entra como Carmen en `http://localhost:5180/app` y como Daniel en `http://[::1]:5180/app` (son
  direcciones distintas, así cada pestaña tiene su sesión). Ojo: una pestaña en segundo plano no anima (el navegador la frena), así
  que el que recibe tiene que estar delante; con dos móviles no pasa.

## Pendiente

- Probar en dos móviles de verdad: tacto de la línea, dificultad de recibir (tamaño del círculo y ventanas del clic) y retardo.
- La jugada sigue después de recibir (colocación, ataque…): por ahora el punto acaba en la recepción.
