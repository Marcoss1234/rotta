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
- [x] Fase 1 servidor  - [x] Fase 1 pruebas  - [x] Fase 2 pantalla  - [x] Fase 2 pruebas y capturas  - [x] Publicar (30-11-2026)

### Fase 3 (hecha el 30-11-2026)
- Web: el de serie es un equipo neutro; el club de ejemplo solo en las pruebas (`src/test/exampleStructure.js`, cargado
  en `src/test/setup.js`). Muñeco de chica por el sexo del equipo (`isFemaleTeam` en `src/app/teams.js`), no por su
  nombre (5 sitios).
- Demo: nombres de un club por categorías (Sénior Masculino/Femenino, Escuela A/B, Playa Mixto) en `demo_structure()`.
- Pantalla: premio del mes de cada ranking y partidos compartidos.
- Desplegable del equipo: «Fem.»/«Masc.» y como mucho un 46 % de la fila (comprobado a 360 y 390 px).

### Próximo paso exacto
Tarea cerrada. Después (30-11-2026) se hicieron: D28/D29 (premios y escala), repaso en tableta y escritorio, y A1, A3,
A4 (enlace; QR pendiente de autorizar la librería `qrcode`) y A6.

## Siguiente tarea: rediseñar un poco Inicio (pedido por Marcos el 30-11-2026)
- Marcos: «la información está mal organizada y nada separada; necesito un diseño llamativo». Aprobó este orden:
  avisos, Lo próximo, Esta semana, Tus números, Quién va (y Partidos al final).
- Hecho y publicado en `main` (30-11-2026, Marcos dio el visto bueno): sin pestañas Entrenos/Partidos; secciones con título
  (`HomeSection`); «Lo próximo» = tarjeta del entreno sin la pista (`showGoing={false}`) + próximo partido; «Esta
  semana» = `WeekStrip` (7 días, entreno y partido, hoy con el color del club); «Tus números»; «Quién va al entreno»
  (pista + lista + destacados); «Partidos» (la lista de siempre, con su título de sección). En escritorio, «Esta
  semana» y «Tus números» a la derecha. `?pestana=partidos` baja hasta Partidos.
- Tarea cerrada. Siguiente tema: mejorar la cancha 3D (pizarra y directo); plan en el mensaje de Marcos del 30-11-2026 (fases: imagen, personajes, animaciones; sin cambiar el muñeco de código ni la tienda).
- Inicio es `src/app/pages/HomePage.jsx` (cabecera con saludo y coins, equipo + Entrenos/Partidos en una fila en el
  móvil, tarjeta del próximo entreno con hora grande, Voy/No voy y la pista de quién va, aviso de solicitudes, partido
  en directo, «tus números» y próximo partido en la columna derecha en escritorio).

## Tarea: cancha 3D más bonita (pedida por Marcos el 30-11-2026)
- Rama `claude/laughing-maxwell-ioi0of`, partida desde `1296d4f` (`main`). Sin cambiar de muñeco (el de código), sin tocar tienda ni compras.
- Fases: 1 imagen de la cancha · 2 personajes · 3 animaciones. Cada una probada, con commit y subida a la rama.
- El 3D solo está en `Viewer3D.jsx` (pizarra y escaparate de la tienda); el directo es 2D.

### Fase 1 (hecha, 30-11-2026)
- Archivos: `src/app/components/board/courtTextures.js` (nuevo) y `Viewer3D.jsx` (suelo, luces, sombras de contacto, bloom, botón de calidad).
- La iluminación ya era la misma que la del Perfil (`studioLighting`, ACES 1,05): no hacía falta unificar.
- Medido aquí (render por software, solo para comparar): un fotograma sin efectos tarda 5 → 7 ms; 703 → 707 llamadas de dibujo.
  No medido en un móvil real.
- Capturas antes/después en tamaño móvil (390 x 844) revisadas; brillo comprobado con un efecto de prueba (sin efectos, la
  imagen con y sin bloom es igual).

### Hallazgos (sin tocar, fuera del encargo)
- Con 12 jugadores hay unas 700 llamadas de dibujo (~55 por muñeco): es lo que más pesa; se ataca en la fase 2
  (compartir geometrías y materiales).
- `netHeight` en `Viewer3D.jsx` elige la altura de la red por el id del equipo (`masculino`, `playa`), ids del TNT: con
  equipos a medida, un equipo masculino tendría la red de chicas (2,24). Debería ir por `gender`/playa del equipo.

### Próximo paso exacto
Fase 2 (personajes): en `character3D.js`, segmentos según lo que se ve, contorno apagable en calidad baja, cejas con la
expresión y compartir geometrías y materiales entre jugadores (medir las llamadas de dibujo antes y después).

### Fase 2: prueba de estilo (30-11-2026, sin aprobar)
- Marcos: «quiero que no parezcan simples personajes de IA». Propuesta: estilo cómic de deportes.
- Prueba hecha en `character3D.js`: `stylize()` al final de `createPlayer` convierte los materiales a `MeshToonMaterial`
  (bandas `TOON_STEPS`; en la cara un solo paso suave, `FACE_STEPS`) y añade trazo de tinta (`OUTLINE_MATERIAL`, casco
  invertido, un material para todos). Lo metálico (coronas, monturas) no se toca. La cara contenta sigue funcionando
  (cambia el `map` del material que tenga puesto la cabeza).
- Coste medido aquí: 707 → 1289 llamadas de dibujo y 9 ms por fotograma (antes 7). Demasiado para un móvil con 12:
  falta trazo solo en piezas grandes y apagado en calidad baja, y compartir geometrías.
- Marcos eligió «cómic de deportes». Hecho: trazo solo en piezas grandes (`userData.ink`) y apagado en calidad baja; cejas
  con expresión (`browTexture`, `FOCUS_ACTIONS`); cara con luz plana; espalda en V, gemelos y antebrazos; orejas+nariz y
  palma+pulgar unidas; sin sombra en piezas pequeñas; brazos y piernas con 20 segmentos (antes 28).
- Medido aquí (12 jugadores, pasada principal): 707 → 964 llamadas de dibujo (por los trazos), pero las piezas que
  proyectan sombra bajan de ~45 a 26 por jugador (la pasada de sombras no entra en esa cuenta). 413k → 576k triángulos.
  Calidad baja quita los trazos (vuelve a menos de 707). No medido en un móvil real.
- Revisado: pizarra (lejos y cerca), tres expresiones de cejas y Perfil con corona y camiseta de fuego.
- Pendiente de la fase 2: compartir geometrías entre jugadores (memoria, no llamadas de dibujo) y detalles de equipación
  (ribetes, medias). Siguiente: fase 3 (animaciones).

### Fase 3 (hecha, 30-11-2026)
- Marcos: «que sean naturales sus movimientos, y cuando estén en posición neutral también».
- `character3D.js`: fundido de 0,2 s entre acciones (`BLEND_MS`), suavizado por tiempo (`perTime`), pie apoyado en línea
  recta (`footForward`, `strideAdvance`), espera irregular (`wobble`: peso, rodilla, brazos, vistazos, saltito variable),
  respiración a destiempo, cabeza hasta ~30° hacia el balón. `Viewer3D.jsx`: pasa `phase`, zancada con `strideAdvance`
  y giro por tiempo.
- Medido (pruebas `motion.test.js`): el pie apoyado resbalaba 3,1 veces lo que avanza el cuerpo; ahora 0,03 corriendo y
  0,01 andando. A 30 y a 60 FPS la postura coincide (<2 cm). Al empezar un remate, ningún punto salta más de 3 cm por
  fotograma. En espera, dos jugadores no van sincronizados y la cabeza se mueve menos que la cadera.
- No comprobado a ojo en movimiento (el contenedor pinta a ~2 FPS): falta verlo en un móvil.
- Herramientas aparcadas (`tools/editor-gestos`, `tools/captura-gestos`): sin `phase` siguen con la zancada de antes.

### Próximo paso exacto
Que Marcos pruebe la pizarra en su móvil (fluidez con y sin ✨, carrera y espera). Pendiente de la fase 2: ribetes y
medias, y compartir geometrías. Hallazgo pendiente: altura de la red por id de equipo (`netHeight`).
- Publicado en `main` el 30-11-2026 (0866acc), a petición de Marcos, para probarlo en su móvil. GitHub registró el
  despliegue automático; no pude ver en Vercel si terminó bien.
- Quitado el brillo (bloom) de los efectos el 30-11-2026: a Marcos no le gustaba («se ve raro»).
- Pabellón real (30-11-2026, pedido por Marcos: «mejora el fondo y las gradas, sin espacio entre gradas y cancha»):
  `arena3D.js`. Medido aquí: 964 → 975 llamadas de dibujo (las gradas antiguas eran 20 piezas; ahora todo va
  instanciado), 576k → 720k triángulos por el público. Publicado en `main`.

## Cierre del 30-11-2026
- Resumen del día para Marcos en `docs/novedades.md`. Todo publicado en `main`; la rama de la sesión está igual.
- Para seguir mañana: «Proyecto ROTTA. Lee CLAUDE.md, docs/PROGRESO_ROTTA.md y docs/novedades.md. Seguimos mejorando la
  cancha 3D (pabellón y personajes) según lo que Marcos haya visto en su móvil».

## Siguiente tarea: auditoría visual y de experiencia (pedida por Marcos, 30-11-2026). SIN cambiar código.
(Este documento se llamaba `docs/progreso.md`; Marcos pidió `docs/PROGRESO_ROTTA.md`.)

### Encargo de Marcos (resumen fiel)
- Objetivo: que Rotta no sea solo correcta (buenos colores, tarjetas redondeadas, piezas consistentes) sino un producto
  deportivo moderno que sorprenda, agradable y reconocible, y que dé ganas de seguir navegando. Exigencia alta: que una
  pantalla funcione y pase las pruebas no significa que esté visualmente terminada.
- Muy importante: intuitiva y fluida. Un entrenador entra, encuentra lo que necesita y hace su tarea sin pasos de más.
- Pantallas, en móvil y escritorio a la vez:
  1. Inicio: jerarquía, composición, personalidad y facilidad para encontrar la información.
  2. Plantilla: presentación de los jugadores, distribución y atractivo.
  3. Ranking: posiciones, premios, estadísticas y notas.
  4. Pizarra: impacto visual, calidad del 3D y facilidad de uso.
- No buscar solo detalles (márgenes, colores, sombras): estudiar si las composiciones atraen, si hay variedad visual,
  si cada pantalla tiene personalidad y si se aprovecha el diseño moderno.
- Investigar referencias reales para aprender (no copiar): Strava, Duolingo, Linear, Nike Training Club, Mobbin,
  Dribbble y Behance.
- Para cada pantalla: qué funciona; qué es genérico, lineal o poco atractivo; qué cambiaría y por qué; alternativas de
  composición o presentación; impacto de cada mejora en la experiencia.
- Normas: no implementar cambios en esta fase; no tocar funciones, lógica, permisos ni navegación; no meter piezas o
  sistemas de diseño nuevos sin justificarlo; mantener la identidad y los temas de Rotta; conservar el trabajo
  pendiente y el estado de Git. Resultados de la auditoría en este documento. Después Marcos decide qué se hace.

### Cómo hacerla (plan)
1. Demo (`PATH=$PWD/.venv/bin:$PATH npm run demo`) y capturas de las 4 pantallas como entrenador y como jugadora,
   a 390 x 844 y a 1280 x 800 (guion de capturas: Playwright, entrar por el botón «Javier Ortega» / «Carmen López»).
2. Referencias: buscar en la web cómo resuelven lo mismo Strava (actividad y retos), Duolingo (progreso, ligas y
   premios), Linear (densidad y fluidez en escritorio) y Nike Training Club (contenido visual y personajes).
3. Escribir aquí, por pantalla: funciona / genérico / cambios y por qué / alternativas / impacto, con prioridad.
4. Resumen de propuestas ordenadas por impacto y esfuerzo para que Marcos elija.

## Siguiente tarea (2): mejorar visualmente las animaciones del voleibol 3D — análisis inicial, SIN implementar (30-11-2026)

### Criterio visual vigente, aclarado por Marcos
- El objetivo es que las jugadas se vean chulas, expresivas y bien animadas; no que imiten la física real.
- Los saltos altos o la suspensión pueden quedarse si aportan estilo. No son fallos por sí solos.
- La física solo se cambia si ayuda al resultado visual; no es un requisito ni un criterio de aceptación.
- El análisis y las fases F1–F4 de abajo son hipótesis iniciales sobre realismo, no un plan aprobado. No implementar alturas realistas, parábolas ni otros cambios solo para hacer la jugada más física.

### Aspectos visuales mencionados en el análisis inicial
- Remates: secuencia completa (preparación, aproximación, salto, armado, golpeo, aterrizaje); golpeo en la posición
  real de la pelota; la pelota no se para, no cambia de trayectoria rara ni es atraída a la mano; el jugador adapta el
  salto a la trayectoria; contacto convincente.
- Saques: mejor preparación, lanzamiento natural y sincronizado, brazo coordinado con el contacto, mejor salto en
  suspensión, sin movimientos bruscos.
- Saltos y aterrizajes (lo que más le importa): preparación, impulso, elevación y aterrizaje naturales; pies que
  despegan y apoyan con coherencia; cuerpo que acompaña; ni flotantes ni bruscos ni mecánicos; bloqueo, remate y saque
  distintos.
- Balón y jugadores como un conjunto: animaciones según trayectoria y velocidad; contacto sincronizado; sin
  teletransportes, pausas ni correcciones visuales; coherente aunque el balón llegue de sitios difíciles.
- Peso, anticipación, aceleración y frenada: que parezcan deportistas. Sin trucos que oculten fallos: corregir causas.
  Sin perder rendimiento en el móvil. Primero explicar causas y solución; después implementar y comprobar con jugadas.

### Causas encontradas (comprobadas en el código)
1. **Dos cuerpos distintos.** La altura del balón en cada toque (`CONTACT_HEIGHT` en `Board3D.jsx`) sale del muñeco
   de palitos 2D, no del personaje 3D: no cuenta su estatura (`height_cm`), sus posturas del editor ni su salto real.
2. **El balón se lleva a la mano.** Para tapar ese desajuste, `Viewer3D` (`state.strikes`, `at.lerp(strike.point,
   weight)`) arrastra el balón hacia la mano durante ±14 % del gesto: es la «atracción artificial».
3. **Trayectoria sin física.** En horizontal, el balón sigue el arrastre grabado del entrenador (velocidad irregular);
   en vertical, una curva de Bézier en el tiempo (`ballStateAt`). No hay gravedad: puede acelerar o frenar en el aire.
4. **Pausas.** Entre dos vuelos el balón se queda quieto a la altura de contacto (`landed` → `CONTACT_HEIGHT`) si la
   grabación tiene un parón; y el toque del jugador se empareja con el vuelo con hasta 140 ms de margen
   (`CONTACT_MATCH_MS`): toques adelantados o atrasados.
5. **Saltos sin gravedad.** `jumpAt` usa `altura · sen(π·t)^hang`: no es una parábola (despega lento y se queda
   arriba). Tiempos y alturas de `gesture-times.json` no casan con la gravedad (medido con sus datos):
   remate 1,20 m en 0,93 s (≈ físico, pero `hang` 0,71 lo hace flotar); saque 0,72 m en 1,19 s (físico: 0,77 s →
   flota); bloqueo 1,08 m en 0,60 s (físico: 0,94 s → brusco). Además 1,2 m es mucho para un jugador de club.
6. **El jugador no se adapta al balón.** El gesto empieza cuando se grabó y dura lo mismo siempre; la posición sale de
   su propia pista. Nada ajusta el salto ni la batida a dónde y cuándo llega el balón.
7. **Saque.** El lanzamiento es una curva a trozos (62 % subida suave, 38 % caída) sin gravedad, no ligada a la mano
   que lanza ni al brazo que golpea.
8. **Pies.** En el aire y al caer, los pies siguen la postura; en el suelo no se «clavan» (no hay bloqueo de pie),
   y el aterrizaje solo tiene el aplastado visual (`squash`), no la flexión real de rodillas según la velocidad.

### Propuesta técnica inicial (no aprobada; priorizaba realismo)
- **F1 · Balón con física y contacto real.** Un solo cuerpo: el punto de contacto de cada toque se calcula con la mano
  del personaje 3D (postura del editor + estatura + salto). Vuelos balísticos entre contactos (gravedad real,
  velocidad horizontal constante) con la duración grabada; el toque del jugador se alinea exacto con el vuelo (sin
  margen de 140 ms). Se quita el arrastre a la mano. Si un ataque grabado es demasiado lento para ir hacia abajo, se
  avisa/ajusta el tiempo al grabar (no se dobla la física). Pruebas: mano-balón < 3 cm en cada contacto; en el aire
  solo actúa la gravedad; sin saltos de posición.
- **F2 · Saltos físicos y distintos.** Parábola real (tiempo en el aire = 2·√(2h/g)); alturas de club (remate ~0,7 m,
  bloqueo ~0,5 m, saque en suspensión ~0,6 m); preparación y flexión al caer proporcionales a la velocidad; pies
  clavados mientras apoyan. Bloqueo vertical con dos pies, remate con batida y avance, saque con lanzamiento y avance.
  Las posturas del editor se respetan; cambian los tiempos del salto.
- **F3 · El jugador se adapta al balón.** Antes del despegue, el jugador ajusta (poco) la batida y la altura del salto
  para que la mano llegue al balón, en vez de mover el balón. Saque: lanzamiento balístico desde la mano y golpeo cuando
  el balón baja a la altura de la mano. Cabeza y ojos siguiendo la trayectoria.
- **F4 · Comprobación.** Jugadas de prueba (recepción-colocación-remate, saque en suspensión, bloqueo, balón desde
  lejos) a 0,5x y 1x, con capturas y medidas; y que en el móvil siga fluido (todo se calcula una vez por jugada).
- Ojo: `ballStateAt` lo usa también la pizarra 2D y el 3D sin WebGL; habrá que mantenerlos coherentes.

### Corrección de Marcos (30-11-2026): espectacular, no realista
- «No me preocupa que salte mucho o que se quede suspendido, eso mola. Me preocupa que no estén chulas y queden mal
  hechas. Quiero que estén guapas visualmente, no que sean realistas.»
- Estilo: anime de vóley. Se MANTIENEN los saltos altos y el tiempo suspendido en el aire (`hang`). No se pasa a física
  real ni a alturas de club. Lo que hay que quitar es lo que se ve «mal hecho»:
  1. El balón arrastrado a la mano (`state.strikes`): el balón debe seguir una curva limpia y llegar él solo a la mano
     del personaje 3D (contacto calculado con la mano 3D y el salto de verdad, no con el muñeco 2D).
  2. Balón que acelera, frena o se para raro en el aire: curva suave y continua entre toques (puede ser «de dibujo»,
     no hace falta gravedad real), sin parones ni desfases de 140 ms.
  3. Saltos que arrancan o aterrizan de golpe: el `hang` se queda, pero con despegue explosivo (preparación marcada) y
     caída con amortiguación visible; bloqueo, remate y saque con carácter propio.
  4. Pies que flotan o resbalan al apoyar, posturas que se cruzan raras en las transiciones.
  5. Añadir «pegada» de estilo: anticipación más marcada, pausa breve en el golpe (impacto), brazo que se arquea,
     estela y efecto del balón (ya existe) bien sincronizados con el contacto.
- Fases: F1 contacto limpio (balón llega a la mano 3D sin arrastre, curva continua); F2 saltos espectaculares bien
  hechos (despegue, suspensión y caída); F3 estilo y pegada; F4 comprobar con jugadas a 0,5x y 1x en el móvil.

## Siguiente tarea (3): personaje nuevo de verdad, hecho por código (opción A, elegida por Marcos el 30-11-2026)
- Marcos: «sigo pensando que parecen mucha IA nuestros personajes» → «quiero la opción A, mejorar nuestro personaje,
  pero de verdad». Descartado usar su modelo de Mixamo como cuerpo (opción B). Las animaciones de Mixamo se podrán
  pasar a nuestras posturas más adelante (herramienta parecida a `tools/captura-gestos`).
- Por qué parece «de IA» (causa, no detalle): está hecho de piezas sueltas: cabeza = bola con la cara pintada; brazos y
  piernas = tubos con bolas en las articulaciones; manos = palma + pulgar. Con retoques no deja de parecer de plantilla.
- Reglas: sigue siendo de código (sin archivos de modelo de terceros); no se rompe nada de la tienda ni de lo comprado
  (piel, peinados, barba, gafas, coronas, rodilleras, muñequeras, cintas, zapatillas, camisetas especiales, efectos);
  las posturas del editor (`gestures.json`, `gesture-times.json`) y el `Literal` de `backend/characters.py` se
  respetan; fluido en un móvil con 12 jugadores. Estilo: cómic/anime de deportes, espectacular (no realista).

### Diseño técnico propuesto
1. **Cuerpo de una sola pieza que se dobla** (`SkinnedMesh`): esqueleto de verdad (cadera, columna, pecho, cuello,
   cabeza, hombros, brazos, antebrazos, manos con dedos, muslos, piernas, pies). La forma se genera con código a partir
   de cápsulas fundidas con unión suave (campo de distancias + `MarchingCubes`/superficie), una vez por complexión
   (chico/chica) y compartida por todos los jugadores; peso y músculo con «morph targets»; estatura con la escala de
   huesos. Pesos de la piel calculados por distancia a cada hueso.
2. **Cabeza modelada**: cráneo, mandíbula, pómulos, nariz y orejas fundidos (no una bola); ojos como piezas propias que
   giran para mirar (no una textura que se desplaza), párpados que parpadean, cejas y boca con expresiones.
3. **Manos con dedos** y posturas de mano por gesto: colocación (cuenco), recepción (manos juntas), remate (mano
   abierta firme), bloqueo (dedos abiertos), reposo (relajada) y puño en celebraciones.
4. **Ropa**: camiseta, pantalón, medias y rodilleras como capas del mismo cuerpo (copias ligeramente hinchadas de su
   zona), con UV para pintar dorsal, escudo y camisetas especiales de la tienda.
5. **Movimiento**: las posturas actuales (`posePoints`) mueven los huesos, reutilizando la lógica de
   `tools/editor-gestos/realPlayer.js` (ya orienta huesos hacia esos puntos). Todo lo hecho en animaciones (fundido,
   pies sin patinar, espera viva) sigue valiendo.
6. **Tienda**: cada objeto se engancha a su hueso (cabeza: pelo, corona, gafas, cinta; rodillas; muñecas; pies).
7. **Rendimiento esperado**: de ~55 piezas por jugador a ~8-10 (cuerpo + ropa + pelo + accesorios); a medir.

### Fases (cada una con capturas antes/después y visto bueno de Marcos antes de seguir)
- **F0 · Prototipo aparte** (página de prueba o herramienta, sin tocar la app): cuerpo de una pieza + cabeza modelada,
  movido por las posturas actuales, al lado del muñeco actual. Medir piezas, triángulos y FPS con 12. Punto de decisión.
- F1 · Cara: ojos, párpados, cejas y boca con expresiones.
- F2 · Manos con dedos y sus posturas por gesto.
- F3 · Ropa y equipaciones (casa, líbero, rival, entrenador) y camisetas especiales.
- F4 · Objetos de la tienda enganchados a los huesos; comprobar uno a uno lo que se vende.
- F5 · Cambiarlo en la app (pizarra, Perfil, tienda, editor de personaje), medir en el móvil y publicar.

### Para empezar (sesión nueva, recomendado para no arrastrar contexto)
«Proyecto ROTTA. Lee CLAUDE.md y docs/PROGRESO_ROTTA.md (tarea 3) y empieza la F0 del personaje nuevo.»

### Tarea 3 · cambio de rumbo de Marcos (30-11-2026): kit modular en un .glb maestro
- Marcos: estilo arcade tipo «Just Volleyball» (inspiración, no copia): proporciones estilizadas, colores planos,
  bandas (toon) y trazo negro; cabeza grande y redonda, cara dibujada, manos redondas flotantes. Nada de anatomía por
  código ni modelos de IA: un `.glb` maestro hecho en Blender, con esqueleto estándar, cuyas piezas se encienden o
  colorean por código. El modelo lo hará con un chat de Claude en su ordenador (Blender).
- Hecho (F0, en la rama de la sesión; no publicado en `main`):
  - `docs/personaje-glb.md`: especificación exacta (huesos de Unreal, T-pose con palmas abajo, dedos obligatorios
    como huesos, sub-mallas, materiales, shape keys, exportación y presupuesto para el móvil).
  - `tools/editor-gestos/realPlayer.js`: la lógica de posturas sale a `createPoser(group, root, { useSavedPoses })`
    (sin cambiar lo que hace); `createRealPlayer` la usa. Con otro esqueleto, `useSavedPoses: false` (las guardadas
    del editor son giros del esqueleto de Quaternius).
  - `tools/personaje-nuevo/` (prototipo, solo con `npm run dev`): carga `modelos/maestro.glb` (o la maqueta), lo
    comprueba contra la especificación, pone bandas y trazo, lo mueve con las posturas de Rotta, cara dibujada con
    expresiones automáticas, peinados, accesorios, colores de equipación, dorsal y prueba con 12.
  - `tools/personaje-nuevo/modelos/maestro.glb`: maqueta que cumple la especificación (plantilla para Blender).
- Medido aquí (render por software): 1 jugador = 44 dibujos y 27k triángulos.
- Siguiente: Marcos hace el modelo bueno en Blender sobre la maqueta; luego se prueba aquí con 12, y la F1 lo mete en
  la pizarra, el Perfil y la tienda (con todo lo comprado).
- 30-11-2026: «un poco más cartoon» → maqueta y prototipo con cabeza enorme (~1/3 de la altura), tronco de judía,
  piernas cortas (pelvis 0,68), zapatillas grandes, manos redondas grandes, ojos y cejas grandes, dos tonos y trazo
  grueso. Especificación con las proporciones (apartado 0) y lo que faltaba para que todo sea personalizable:
  shape keys `Weight`/`Muscle` y material `M_Hair2` (pelo de dos colores). Maqueta re-exportada (1,15 MB).

### Tarea 3 · modelo bueno y metido en la app (30-11-2026, publicado en `main`)
- `maestro.glb` ya es el personaje modelado (estilo dibujo deportivo, diseño propio), generado en Blender por
  `tools/personaje-nuevo/modelar_maestro.py` sobre la maqueta (commit 6bb6508). Mismos nombres; añade orejas,
  muñequeras, `M_Hair2`, `M_GlassesFrame` y shape keys `Weight`/`Muscle`. ~12.000 triángulos por jugador, 0,87 MB.
  Cabeza un 13 % más pequeña que la maqueta (`HEAD_SCALE`, pedido por Marcos). Notas en `docs/personaje-glb.md`.
- En la app (Perfil, tienda y pizarra 3D): `modelLoader.js` lo carga al arrancar y `createPlayer` lo usa
  (`createModelPlayer` en `character3D.js`); si no carga, sale el muñeco de piezas. Lo viste con el look de cada
  uno (piel, pelo y segundo color, peinado, equipación y camisetas especiales, dorsal, rodilleras, muñequeras, cinta,
  gafas, corona, peso y músculo). Cara: las capas de siempre recortadas a la UV de la cara del modelo; el iris en su
  propia capa sigue al balón y la cabeza solo acompaña un 15 %. Trazo negro propio, más grueso (`MODEL_OUTLINE`).
- Provisional: se mueve con las posturas calculadas (`createPoser` del editor de gestos, `useSavedPoses: false`).

### Próximo paso exacto (tarea 3)
Animaciones de verdad para este esqueleto: afinar en el editor de gestos (`tools/editor-gestos`) las posturas de cada
gesto con el modelo nuevo (espera, correr, remate, saque, recepción, colocación, bloqueo, defensa y celebraciones) y
usarlas en la app (`useSavedPoses`). Pendiente también: un modelo por cada tipo de gafas y de corona (ahora todas
salen deportivas / con la misma forma), y los peinados que no existen en el modelo salen como «corto».
Los 7 tests de `WelcomeCard.test.jsx` ya fallaban antes de esta tarea (sin mirar).

### 30-11-2026 · vuelve el muñeco de piezas (pedido por Marcos)
- El modelo `maestro.glb` queda apagado (`USE_MODEL = false` en `src/app/character/modelLoader.js`); la app usa el muñeco de piezas. Para retomar el modelo, ponerlo a `true`.
- Trazo negro más grueso (`OUTLINE_MATERIAL`, 0,0075 + 0,0019·distancia) y la cabeza acompaña al balón como mucho ~15°.
- Sin verificar en pantalla: Marcos debe mirar trazo y cabeza en el móvil.
- Corrección (30-11-2026): me equivoqué al apagar el modelo; lo que Marcos quería (primera foto) era el modelo de Blender con la cabeza grande. Restaurados `maestro.glb` y `modelar_maestro.py` a 1b6f82e (`MODEL_HEIGHT_M` 1,57) y `USE_MODEL = true`. Se mantienen el trazo más grueso y la cabeza al 15 % hacia el balón. Comprobado en `tools/personaje-nuevo` (recepción con manos abajo, colocación con manos al balón); sin comprobar en el Perfil de la app.
- Brazos y colocación (30-11-2026): el modelo solo trae manos flotantes; `createModelPlayer` les pone manga (M_Shirt) y antebrazo (M_Skin) como tubos hijos de los huesos, con trazo. En la colocación (`SET_HAND_GAP`, `SET_HAND_LIFT`, `SET_HAND_FORWARD` en `tools/editor-gestos/realPlayer.js`) las manos van abiertas a los lados y por delante de la cara, en V. Visto en la demo (Perfil); recepción con brazos sin mirar. Publicado en `main` para que Marcos lo vea en la app.

### 30-11-2026 · pelo vs. objetos y cámara de la tienda (rama `claude/exciting-dijkstra-xm7940`, sin commit)
- Revisados en pantalla los 22 peinados y los accesorios (cabeza, espalda, cuello, cara, cola) con el modelo de Blender.
- Fallos vistos y arreglados: el afro tapaba los ojos y se tragaba gorros, cuernos y corona (`hair3D.js`: afro más pequeño y atrás); el bigote falso era enorme (`accessories3D.js`).
- Pelo + cosas en la cabeza: `hairHeadgearFit` (`hair3D.js`). Afro, tupé alto, puas y mohicano suben el accesorio (`lift`; un gorro, 60 %); moños dobles, cola alta, rastas, puas y mohicano se esconden bajo gorros/cascos/corona (`COVERING_HEADGEAR`) y queda el peinado de debajo. `attachAccessories(model, look, { headLift })`.
- Tienda y editor (`AvatarStage.jsx`): con una pestaña abierta se puede girar (también en vertical), acercar (rueda / pellizco, `minDistance` 0,6) y la cámara se queda donde se deja; cambiar de pestaña o doble toque vuelve al encuadre.
- Pruebas: `hair3D.test.js` (+1), 243 tests web pasan, build correcto. Mirado en pantalla con un banco temporal (borrado); sin probar en móvil real.
- Visto y NO tocado: la capa de espalda queda pegada al cuello con pelo largo, y la cola sale por detrás sin comprobar con el balón/saque. Pelo largo (`melena`) detrás de alas queda bien.
- Reacciones del personaje, en primera persona porque el personaje eres tú (30-11-2026, sin commit): al contestar «Voy», «No voy», «Voy a los dos» o un partido, el bocadillo dice una frase (`reactionFor` en `src/app/welcomeMessage.js`; `react` en `HomePage.jsx`, pasa `onReact` a `MatchesSection`). «Voy» y «a los dos» también lo hacen celebrar; con 3 o más respuestas en 25 s se impacienta («¿Te aclaras?», «¡Decídete ya, tío!», «Me estás mareando…»). A los 6,5 s vuelve a la bienvenida. 249 tests pasan; visto en la demo (móvil).
- Tutorial del personaje (30-11-2026, sin commit): botón «?» sobre el personaje del Inicio; al pulsarlo, el bocadillo enseña la app en 6 pasos en primera persona (`TUTORIAL_STEPS` en `welcomeMessage.js`; botones Siguiente / Salir / ¡Entendido! y contador en `PlayerHeroCard`). Solo lo ven los jugadores con ficha (los entrenadores y familias no tienen personaje en el Inicio). 250 tests pasan; visto en la demo (móvil).
- Voz de las frases (30-11-2026): el que contesta, gana coins, compra y mira el ranking es la persona, no el personaje; las frases del tutorial lo dicen en segunda persona («contestas tú», «ganas +10 coins») y el personaje solo habla de lo suyo (sus ganas, su look). Quitado «Tócame y celebro» (ya no celebra al tocarlo). Test que impide «contesto/gano/pierdo/me compro/miro mi» en el tutorial. Sin commit.
- Consejos en vez de tutorial (30-11-2026): el «?» del personaje ya no hace un tutorial por pasos; suelta UNA frase cada vez (`TIPS` en `welcomeMessage.js`, 29 frases de toda la app) con `pickTip`/`nextTip`: no repite ninguna hasta haberlas dicho todas y al reiniciar no empieza por la última; recuerda en el móvil cuáles ha dicho (`rotta-consejos-vistos`). Las acciones de la persona se dicen en segunda persona. 256 tests; visto en la demo (3 pulsaciones = 3 frases distintas). Sin commit.
- Voces de Rotta (30-11-2026, sin commit): voces neuronales gratuitas (Piper) que se generan EN el móvil, opcionales. Elegidas por Marcos tras oír muestras: Sharvard (hombre y mujer, mismo modelo, CC BY 3.0 → crédito en el panel y en `public/voces/CREDITOS.txt`; COMPRIMIDO a 8 bits con `onnxruntime.quantization.quantize_dynamic` de 77 a 22 MB, que Marcos oyó y le parece bien; va dentro de la app en `public/voces/`) y Ligera (carlfm x_low, 28 MB, dominio público). Descartadas MLS 10246/9972 (suenan mal) y davefx/claude. `src/app/piper/piperEngine.js`: descarga a petición a la Cache API (vale en iPhone; OPFS no), motor ONNX (`onnxruntime-web@1.18.0`, trozo aparte de 538 KB que solo carga quien usa las voces), conversor texto→sonido `piper_phonemize` (jsDelivr, no va en la app) y modelos desde Hugging Face; audios de frases ya dichas en caché (120 máx.). `speech.js`: `piperVoice` en la config, `speak` usa la voz de Rotta si está descargada y si falla cae a la voz del móvil; `prepareVoice` la calienta al entrar. `VoiceDialog.jsx`: sección «Voces de Rotta» (descargar con %, quitar, elegir); con voz de Rotta solo hay Velocidad (el tono no se puede). Medido en Chromium de escritorio con archivos locales: 1.ª frase 3,4-3,7 s, 2.ª 1,2-1,8 s, repetida 35 ms. SIN probar: móvil real (rapidez, memoria con Sharvard, iPhone), las direcciones públicas de jsDelivr/cdnjs/Hugging Face desde fuera de este entorno, y el sonido (no se puede oír aquí). Aviso legal para cuando se venda Rotta: el conversor lleva espeak-ng (GPL-3.0); se carga de su dirección pública y no se distribuye con la app, pero conviene revisarlo. Tests: 258.
- Ligera comprimida también (30-11-2026): 28 → 15 MB (`public/voces/es_ES-carlfm-x_low-q8.onnx`); Marcos nota un ruidillo de fondo y acepta «por ahora»; pendiente si se quiere algo más profesional: probar otra cuantización o quitar la Ligera. Comprobadas en el navegador las tres voces (Mujer, Hombre, Ligera) con los modelos comprimidos.
- Mensajes del entrenador al equipo (30-11-2026, sin commit): `backend/announcements.py` (`POST /api/announcements`, `GET /pending`, `POST /{id}/dismiss`, `GET` lo enviado, `DELETE /{id}`): un entrenador escribe a sus equipos (`coached_team_ids` + el suyo) y el administrador a cualquiera; hasta 280 caracteres; cada persona del equipo (menos quien lo escribe) lo ve hasta que lo cierra (`dismissed_by`, individual), máximo 5 de golpe, los más antiguos primero, y deja de salir a los 7 días; el autor o un administrador lo retiran; además avisa al móvil con el ajuste de notificaciones «chat». Web: botón «Mensaje al equipo» en el Inicio de entrenadores y administradores (`AnnouncementComposer.jsx`: equipo, texto con contador, lista de enviados con retirar) y ventana para el resto (`AnnouncementPopup.jsx`: personaje del entrenador en 3D diciéndolo con la voz de cada uno, «Otra vez», X y «Cerrar»; consulta cada 60 s en el Inicio; mientras está abierta la bienvenida del personaje no habla). `useTyped` pasó a `src/app/useTyped.js`. Tests: 11 de servidor (`test_announcements.py`, 667 en total) y 5 de web (263). Visto en la demo: el entrenador envía, la jugadora lo ve con su personaje, lo cierra y al recargar no vuelve. Decisión: NO se cierra solo al terminar de hablar (si la voz está apagada o el móvil la bloquea, el mensaje se perdería sin leer); se cierra con la X. Pendiente de valorar: que salga también fuera del Inicio, y que el entrenador vea quién lo ha cerrado.

### 1-12-2026 · animaciones de la cancha (pasos y gestos), pedido por Marcos «súper bien y que esté bien timeado»
- **Regla que se respeta:** el planificador (`boardPlanner.js`) y las jugadas ya guardadas dependen de la DURACIÓN, el momento del TOQUE y el del DESPEGUE de cada gesto (`contactTime`, `takeoffTime`). Se mantienen: saque 2400 ms (toque 1865), bloqueo 850 (toque 425, despegue 136), recepción/colocación/defensa (toque `CONTACT_MS` 360). El remate sigue siendo el capturado de vídeo (110 fotogramas) y no se toca. Probado en `gestures.test.js`.
- **Pasos según la dirección** (`runPose`/`directionOf` en `character3D.js`; `Viewer3D.jsx`): `posePlayer` recibe `dirX` (derecha) y `dirZ` (atrás) = hacia dónde va el cuerpo respecto a donde mira. De frente: carrera de siempre, mejorada (más inclinación, rodilla que sube más, brazos doblados que empujan, rebote). De lado o hacia atrás: postura de espera baja con manos delante, el pie de fuera da el paso y el otro cierra sin cruzar las piernas. `strideAdvance(meters, run, scale, dirX, dirZ)` acorta la zancada según la dirección para que el pie apoyado no patine (medido: <35 % de resbalamiento en las 4 direcciones y 3 velocidades). En la pizarra, quien corre a poca velocidad (`run < 0.6`) y se desplaza de lado o atrás con el balón a la vista sigue mirándolo y da pasos laterales/atrás (como en defensa y bloqueo); si va rápido o se aleja, se gira y corre como antes.
- **Saque** (ahora saque en salto flotante): sin tocar duración ni golpe; balón en la mano (`serveReady`), lanzamiento con el brazo armado atrás (`serveToss`), despegue a 0,62, golpe en el aire a 0,7772 cerca de lo más alto (0,55 m), caída con el brazo que baja. Antes estaba de pie casi todo el tiempo y el salto de 0,72 m duraba 1,19 s (flotaba).
- **Bloqueo:** carga con los brazos abajo, `blockRise` (brazos suben pegados a la cara al despegar), alcance con brazos más estirados por encima de la red (`blockReach`), recogida y caída; salto de 0,55 m en 0,6 s (antes 1,08 m, brusco).
- **Defensa:** `digLow` → `digReach` (zancada larga) → toque con el cuerpo ya estirado (`digDive`, antes se tocaba y luego se tiraba) → `digRoll` (sentada, el giro que amortigua) → `digUp` (de rodillas) → de pie. Antes se levantaba de golpe del suelo.
- **Recepción y colocación:** tiempos alineados con el toque de la pizarra (0,48 = 360 ms).
- **Saltos:** `jumpAt` es ahora una parábola 4·t·(1−t) (antes seno, más flotante).
- Pruebas nuevas: `src/app/character/gestures.test.js` (14: toque/despegue conservados, posturas existentes, parábola, defensa completa, piernas sin cruzarse, zancada por dirección, pies sin patinar en 4 direcciones × 3 velocidades). Tests: 293 de web y 676 de servidor.
- **No comprobado:** móvil real, ni cómo se ve la jugada completa con cada combinación de jugadores; sin vídeos de referencia (no hay acceso): las posturas salen de conocimiento de técnica de vóley y de las fotos que ya había. Pendiente: giro del tronco (hoy el modelo no gira hombros y caderas por separado), saque con carrerilla, colocación en salto, paso cruzado en desplazamientos rápidos laterales, y afinar con vídeos reales si Marcos los pasa.

## 2026-12-01 — Revisión de seguridad y sonido del iPhone

**Seguridad (probado con tests: backend 697, web 294):**
- `backend/limits.py`: límite de escrituras (240/min por sesión), límites por usuario en chat, fotos, avatar, escudo y avisos; IP del cliente solo de proxies de confianza (`TRUSTED_PROXIES`, 1 por defecto: Render) y no falsificable.
- `server.py`: cabeceras de seguridad, tope de 3 MB por petición, documentación de la API apagada salvo `ENABLE_API_DOCS=true`.
- Administrador principal protegido: no se puede cambiar/borrar ni restablecer su contraseña; solo él restablece la de otros admins (evita robo de cuentas). Opcional: `MAIN_ADMIN_USERNAMES`, `GIFTS_ONLY_MAIN_ADMIN=1`.
- Login con Google limitado por IP. FastAPI 0.165 y uvicorn 0.55 (sin vulnerabilidades conocidas). Regalos de la tienda quitados.
- Barrido automático (`test_intrusion.py`): toda ruta exige sesión salvo las públicas listadas.
- Sin arreglo (por diseño o no explotable): aviso de react-router, edición de plantilla entre equipos por entrenadores, copia de seguridad solo admin.
- Pendiente para Marcos: comprobar que `ADMIN_EMAILS` en Render solo tiene su correo.

**Sonido del iPhone (no verificable sin un iPhone; hecho por las reglas conocidas de Safari):**
- `chime.js` y la voz Piper (`speech.js`) usan ahora el audio ya desbloqueado (`soundOutput`, `playVoiceBlob` en `boardSounds.js`) en vez de crear audios nuevos fuera de un toque (nacían mudos).
- `audioSession.js` (instalado en `main.jsx`): cualquier toque (touchend/pointerup/click/tecla) reactiva el audio suspendido o interrumpido.
- La voz que esperaba un toque usa esos eventos y no `pointerdown`; `speechSynthesis.resume()` antes de hablar.
- Siguiente paso: que Marcos lo pruebe en el iPhone (apagar pantalla, llamada, volver a la app) y avise si se repite.

## 2026-12-01 — Remate arreglado (tiempo, altura y red) — sin subir
- **Causa**: la pizarra contaba con el gesto «capturado» de vídeo (golpe a los 945 ms, `captured-gestures.json`) pero el personaje modelado usaba el plan del editor (otra duración, golpe a 0,82): el balón llegaba mucho antes que la mano y se «tiraba» hacia ella. Además la mano llegaba a 2,1 m (bajo la red de 2,43 m) y el balón rozaba la red.
- **Hecho** (medido en un laboratorio con Playwright y reloj virtual): un solo plan de remate (`gesture-times.json`: 1814 ms, despegue 0,30, golpe 0,521 = 945 ms como antes, así las jugadas guardadas cuadran, aterriza 0,80, salto 1,5 → mano a ~2,7 m); `captured-gestures.json` vacío; `hitFraction` entiende posturas con otro nombre (`bases`); con sitio, corre la batida hasta poco antes de despegar (`realPlayer.js`, `JUMPING_APPROACH`) y sin sitio salta en el sitio; mira a la red al saltar (`Viewer3D.jsx`, `spiking`); el balón que cruza la red pasa siempre por encima (`clearNet`, `Board3D.jsx`); cámara de la tienda más alejada.
- **Pruebas**: `gestures.test.js` (golpe, salto, red). Falta verlo en la app real.

## 2026-12-01 — Sonido del iPhone, segunda pasada (sin subir)
- Causa probable (fallo conocido de Safari, también en la app del TNT): al bloquear la pantalla, recibir una llamada o cambiar de app, el audio de la web queda cortado y al volver puede decir «running» sin sonar. No verificable sin un iPhone.
- `boardSounds.js`: al salir de la app (`visibilitychange`, `pagehide`, `pageshow`) el audio se da por viejo y el siguiente toque crea uno nuevo (`dropContext`); también si el sistema lo cierra o su reloj no avanza (`looksDead`); `soundOutputReady` espera a que arranque en el mismo toque (voz de Rotta y sonido de comprar). Pruebas en `boardSounds.test.js`.
- Tercera pasada (1-12-2026, sin subir): caso real de Marcos: otra web con audio funcionaba y, tras cerrarla y reabrirla, Rotta se quedaba muda hasta reabrir. `boardSounds.js`: si tras un toque el audio sigue sin arrancar, el siguiente toque crea uno nuevo; avisos `onstatechange` y `audioSession.onstatechange` (iOS 17); el audio mudo en bucle también se rehace; `resetSound()` y botón «¿No suena? Toca aquí para reactivarlo» en el menú lateral (`SideMenu.jsx`); apagar y encender el altavoz de la pizarra también reinicia el audio.
- Diagnóstico de sonido (1-12-2026, sin subir): menú lateral → «Diagnóstico de sonido» (`SoundDiagnostics.jsx`, `soundReport`/`soundEvents`/`testWebAudio`/`testAudioElement` en `boardSounds.js`). Enseña el estado del audio, la sesión de audio del iPhone y los últimos sucesos, y tiene dos pruebas (pitido agudo por Web Audio, grave por `<audio>`) para saber qué camino falla; se puede copiar el texto.
- Alta de club con código, fase 1 (05-12-2026, rama `claude/vigilant-hawking-gphobq`): servidor del alta con código de invitación (`backend/club_signup.py`, `POST /api/clubs/register`, `tools/codigo-club.py`), correo guardado aparte y sin verificar, auditoría sin IP, límites y tope de clubs. 27 tests nuevos, 736 en total. Diseño, resultados y pendientes en `docs/alta-club-asistente.md`. Web (asistente, lista de inicio) y rediseño sin empezar.


## Alta de club, fase 1 – cierre de los tres puntos (05-12-2026)
- Correo = `contact_email` sin verificar; sin recuperación (docs/correo-futuro.md).
- `tools/restablecer-admin.py` (+ `tests/test_restablecer_admin.py`, 7) y `tools/crear-indices.py` (+3 tests en `test_indexing.py`); `backend/indexing.py` corrige los índices por club.
- `tests/test_mongo_real.py` (3, MongoDB real con `ROTTA_TEST_MONGO`): pasan. Batería: 752 pasan, 3 saltadas.
- Detalle y riesgos pendientes: final de `docs/alta-club-asistente.md`. Siguiente: fase 2 (asistente web) cuando Marcos lo autorice. Nada subido ni desplegado.
- **Pendiente antes de desplegar el alta de clubs:** revisar que el usuario de Atlas tiene el rol `readWriteAnyDatabase` (cada club es una base nueva) y confirmar la capacidad real de Atlas (plan gratis: 500 colecciones, unos 32 por club ≈ 15 clubs; poner `MAX_CLUBS`; comprobar que permite `drop_database` en el deshacer del alta). No se ha tocado Atlas ni producción; `tools/crear-indices.py` no se ha ejecutado contra producción.

## Alta de club, fase 2: asistente web (05-12-2026, sin commit)
- `/app/crear-club` (pasos 1-2) + asistente de equipos e invitaciones (pasos 3-4) con avance guardado en el servidor (`backend/club_onboarding.py`). Modelos de equipos movidos a `src/app/clubTemplates.js`.
- 757 tests de servidor, 370 de web, build correcto, recorrido real en móvil y escritorio. Detalle y pendientes (pabellón, lista de inicio, rediseño) al final de `docs/alta-club-asistente.md`. Sin lista de inicio ni rediseño.
- Revisión final (05-12-2026, sin commit): contraseñas con argon2id (sin cambios) y manejador de errores 422 que ya no devuelve lo enviado (`server.py`, `tests/test_error_responses.py`). 765 tests de servidor, 370 de web.

## Alta de club, fase 3: lista de inicio y arreglos del informe (05-12-2026, sin commit)
- Lista de inicio de 5 pasos en Inicio del administrador (solo clubs creados con el asistente), avisos al salir de Equipos con cambios, al dejar un entrenador sin equipos y con el ranking vacío, enlace de invitación que abre «Crear cuenta», y Inicio sin «Pabellón municipal» ni horario de serie en clubs sin equipos. Servidor: `club_onboarding.py` guarda `invite_shared` y `checklist_closed`. Ajustes: el paso de invitar dice «Invitaciones preparadas» (copiar un enlace no es que alguien lo haya recibido) y el administrador puede reabrir la lista desde un botón en Inicio. Limitación conocida: el botón «atrás» del navegador no avisa en Equipos del club.
- 766 tests de servidor, 395 de web, build correcto, recorrido en navegador. Detalle y pendientes (lugar de entreno, botón atrás) al final de `docs/alta-club-asistente.md`. Sin rediseño.

## Administrador-entrenador, fase 1: privacidad de las notas (05-12-2026)
Auditoría de roles (informe en el chat del 05-12-2026): un administrador puede entrenar equipos con la misma cuenta (`coached_team_ids`), sin rol nuevo. Dos fallos de privacidad, corregidos y con prueba:
- **Copia descargable (`GET /api/admin/backup`):** llevaba TODAS las notas y comentarios a cualquier administrador. Ahora `ratings` solo trae las de los equipos que entrena quien la descarga (un administrador sin equipos no se lleva ninguna) y la copia dice su alcance (`notes_scope`). El resto de colecciones no cambia. **Restaurar no se ve afectado:** la descarga es una exportación (no hay ruta de restauración en la app); la copia completa para restaurar es la de GitHub (`tools/backup-db.sh`), que va directa a la base y lleva todo. Pendiente aparte: las jugadas privadas de los jugadores (`boards`) también salen en la descarga de cualquier administrador.
- **Permisos de notas:** `_rated_teams` (`ranking.py`) ya no da permisos a cuentas que no son administrador ni entrenador, aunque tengan `coached_team_ids` guardados (jugador, familia, sin rol). Además `PATCH /api/users/{id}` guarda `coached_team_ids = []` si la cuenta no es de personal o deja de serlo. No se ha migrado ningún dato existente: los datos antiguos con equipos entrenados en cuentas sin rol de personal quedan sin efecto, pero siguen guardados.
- Pruebas: `backend/tests/test_notas_permisos.py` (11; 8 fallaban antes del arreglo). Servidor: 777 pasan, 3 saltadas.
- Pendiente (fases 2 y 3): avisos al móvil del administrador-entrenador; pizarra, perfil y pantalla de notas para el administrador sin equipos. Documentación: `docs/ranking-y-notas.md` corregida (los administradores ya no ven comentarios).

## Administrador-entrenador, fase 2: avisos al móvil (05-12-2026, sin commit)
- `team_member_ids` (`backend/notifications.py`, lo usan avisos de entrenadores, partidos nuevos o cambiados, partido en directo y publicar el ranking): un administrador recibe ahora los avisos de los equipos que entrena (`coached_team_ids`), aunque no juegue en ellos. Para el administrador solo cuentan esos equipos, no su `team_id`; un administrador sin equipos entrenados no recibe nada nuevo (sigue recibiendo el chat de todos los canales, como antes). El entrenador y quien juega no cambian.
- Pruebas en `backend/tests/test_notifications.py` (+7): administrador-entrenador (partido, mensaje del entrenador, ranking, solo sus equipos, entrena y juega = un solo aviso), administrador sin equipos (nada de equipo, chat igual), administrador con equipo propio sin entrenar ni jugar (nada) y entrenador normal (igual que antes). Sin el arreglo fallan 2 (las de recibir); las otras 5 comprueban que lo demás no cambia. Servidor: 784 pasan, 3 saltadas.
- Pendiente: fase 3 (pizarra, perfil y pantalla de notas para un administrador sin equipos) y la fase aparte de `boards` en la copia descargable.

## Administrador-entrenador, `boards` en la copia descargable y al borrar la cuenta (05-12-2026, sin commit)
- **Fase 2 commiteada** en local (`737a98f`, avisos); la fase 1 es `a65a7fc`. Sin push.
- **Fallos (reproducidos):** las jugadas privadas de los jugadores (`boards` con `private: true`; en la app solo las ve su autor, ni los administradores) salían en `GET /api/admin/backup` para cualquier administrador, con `created_by` y `updated_by`; y borrar la cuenta no borraba esas jugadas (`privacy.py` borra por `user_id` y las jugadas llevan `created_by`).
- **Arreglo:** (1) `backend/backup.py`: `boards` sale sin las privadas de otros (se incluyen las no privadas y las privadas cuyo autor es quien descarga); borradores, publicadas y `board_lineups` siguen igual; la copia declara `boards_scope` (además de `notes_scope`). (2) `backend/privacy.py`: al borrar la cuenta se borran sus jugadas privadas (`private: true` y `created_by` suyo), nunca las del equipo. Va el primer paso del borrado: si falla, no se ha borrado nada (cuenta, sesión y datos siguen); si falla un paso posterior, la cuenta se borra la última, así que sigue existiendo, se vuelve a entrar y se repite (cada paso se puede repetir). No hay migración ni limpieza de datos antiguos: las privadas de cuentas ya borradas siguen en la base. (3) `src/app/components/BackupCard.jsx`: el texto dice qué lleva y qué no (jugadas privadas, notas de equipos que no entrenas, fotos y contraseñas). Los permisos de las pizarras en la app no cambian (hay prueba).
- **Pruebas:** `backend/tests/test_boards_privacidad.py` (11; 10 fallan sin el arreglo y el otro comprueba que la app no cambia): copia sin privadas para un administrador y para el principal, borradores, publicadas y alineaciones presentes, alcance en la cabecera, privada del propio autor conservada, pizarras de la app iguales (404 para administradores), borrado de cuenta (solo sus privadas, no las del equipo ni las de otros) y fallo simulado al principio y al final del borrado. Servidor: 795 pasan, 3 saltadas. Web: 395 pasan (el 397 que ponían estos documentos para la fase 3 era un error de recuento), build correcto.
- **Pendiente:** la fase 3 del administrador-entrenador (pizarra, perfil, pantalla de notas); las copias cifradas de GitHub conservan 30 días lo que se borre (ya lo dice la política); limpieza opcional de privadas huérfanas de cuentas antiguas (toca datos, no hecha).

## Administrador-entrenador, fase 3: perfil, pizarra, pantalla de notas y borrado de cuenta (05-12-2026, commit local `64a3b0d`)
- **Pizarra:** `GET /api/coaches` (`backend/players.py`, `list_coaches`) incluye a los administradores que entrenan equipos (`coached_team_ids` no vacío), con el mismo formato que un entrenador; un administrador sin equipos no sale. Para entrenadores no cambia nada y no se duplica a nadie.
- **Perfil:** `coached_team_names` (`backend/user_profile.py`) solo se rellena para administrador y entrenador (un jugador con ids antiguos ya no muestra «Entrena:»).
- **Pantalla de notas vacía:** en vez de redirigir sin explicar, `RatingSheetPage.jsx` enseña `NoRatingGroups`: por qué no puede poner notas (ser administrador no da permiso), con enlace a Usuarios (solo administradores) y a Ranking.
- **Jugador o familia que abre las notas a mano:** vuelven a `/app/ranking` con el aviso «La sección de notas del ranking está reservada al personal entrenador y administrador del club.» (una vez; no sale al recargar) y sin pedir los grupos de notas; no se les promete acceso futuro. Administrador y entrenador no se redirigen (si no tienen equipos que puntuar ven `NoRatingGroups`). `RatingSheetPage.jsx` (`NOTES_ONLY_FOR_COACHES`) y `RankingPage.jsx` (aviso por `location.state`). Visto en navegador en móvil y tableta.
- **Menús:** «Notas del ranking» (móvil y escritorio) solo para entrenadores y administradores que entrenan algún equipo (`canRateNotes` en `AppLayout.jsx`). Solicitudes sigue para todo el personal.
- **Borrado de cuenta (UX):** `PrivacyCard.jsx`. Fallo del servidor o de red: «El borrado no se ha completado… tu cuenta sigue existiendo» y botón «Reintentar el borrado» (el servidor permite repetirlo). Si la sesión ya se cerró a medias (401): explica y el botón pasa a «Entrar de nuevo». Un rechazo normal (p. ej. 409) enseña el mensaje del servidor tal cual.
- **Pruebas:** `backend/tests/test_admin_entrenador.py` (6; 3 fallan sin el arreglo), `PrivacyCard.test.jsx` (8), `RatingSheetPage.test.jsx` (13). Servidor: 801 pasan, 3 saltadas, sin fallos. Web: 416 pasan; build correcto. Corrección (05-12-2026): una versión anterior de esta nota decía que `test_announcements::test_pasada_una_semana_ya_no_sale` fallaba por un problema previo de orden de pruebas; era falso. El fallo lo causaba `test_admin_entrenador.py`: `asyncio.run()` deja la hebra sin bucle de eventos y `test_announcements` pide `asyncio.get_event_loop()`. Arreglado con un bucle propio que se cierra (`set_coached`); la prueba de anuncios no se ha tocado (sigue dependiendo de que haya un bucle actual, otras pruebas que usen `asyncio.run` antes podrían volver a romperla).
- **Revisión en navegador (05-12-2026, demo local, móvil 390 y escritorio 1280, tres perfiles):** menús, «Entrena:», pantalla de notas, pizarra (Entrenadores sin duplicados) y textos del borrado (500, red, 401 y 409, simulados en el navegador) correctos. Defecto encontrado y corregido: tras un error de borrado, «Cancelar» y volver a abrir dejaba el aviso antiguo y el botón «Reintentar»/«Entrar de nuevo»; ahora `Cancelar` limpia `error` y `problem` (3 pruebas de regresión: 500, 401 y 409; fallan sin la corrección). No revisado: tableta.
- **Hallazgos pendientes (no tocados):** `duel_matches` (resuelto en el apartado «Duelos y privacidad»; lo anterior al arreglo no se ha limpiado); al borrar una cuenta, su id queda como autor en contenido de equipos (chat, pizarras publicadas…).

## Duelos y privacidad: `duel_matches` al borrar la cuenta (05-12-2026, commit local `84fdf2f`)
- **Problema (auditoría del mismo día):** al borrar una cuenta, `duel_matches` seguía con su id (`players`, `challenger_id`, `winner_id`, claves de `score`, `coins` y `stats`), y el texto de los coins del ganador llevaba el nombre del perdedor («Ganas el duelo de saques contra Ana»).
- **Arreglo:** `anonymize_user_duels` (`backend/duels.py`), llamada desde el borrado de cuenta (`backend/privacy.py`, justo después de las jugadas privadas y antes de las colecciones personales).
  - El id de quien se va pasa al marcador `DELETED_ID = "deleted-user"` (no es un uuid ni `"cpu"`; nadie puede retarlo). En un duelo nunca hay dos marcadores: si el otro participante ya es el marcador o la CPU, el duelo se borra.
  - Duelos abiertos (esperando o jugándose): se cancelan (`cancelled` y `abandoned`, sin ganador) y su sala en memoria se cierra (`Room.closed`: sin relojes, sin mensajes y sin cobrar); el rival conectado recibe `{"type": "cancelled"}`.
  - El rival conserva historial, marcador y estadísticas (solo cambia el id de quien se va). Los duelos ajenos no se tocan.
  - Coins: los textos nuevos son genéricos («Ganas un duelo de saques»). Al borrar una cuenta, los coins del rival sobre esos duelos (por `ref`, solo `kind: duel`) pasan al texto genérico; el resto de movimientos, igual.
  - Cada duelo se arregla con una sola escritura y, sin el id, no vuelve a salir: se puede repetir.
- **Política** (`PrivacyPage.jsx`): una línea en «Qué datos guarda» y un párrafo en «Cuánto tiempo». **REVISIÓN LEGAL PENDIENTE antes del lanzamiento comercial** (nota en el código). No se ha subido `POLICY_VERSION`: decidir con quien revise si obliga a pedir otra vez la aceptación. Observación aparte, sin tocar: «Dónde se guardan» dice que la web está en Vercel y es Render.
- **Pruebas:** `backend/tests/test_duelos_privacidad.py` (58: marcador, rival superviviente, abiertos y salas, coins, CPU, borrar a los dos en los dos órdenes, repetir, y fallo en cada una de las 35 operaciones del borrado seguido de reintento) y una en `PrivacyPage.test.jsx`. Servidor: 859 pasan, 3 saltadas. Web: 417 pasan; build correcto.
- **No incluido (por decisión):** colección antigua `duels` y la CPU de prueba (tareas aparte).
- **Limitaciones:** (1) no se ha limpiado lo anterior: duelos de cuentas ya borradas siguen con su id y sus textos de coins con nombre (haría falta una limpieza aparte y autorizada); (2) las copias de GitHub guardan 30 días lo anterior al borrado; (3) la prueba del directo se quedaría esperando (no fallaría) si se rompiera el cierre de la sala; (4) un duelo `playing` tras un reinicio del servidor sigue sin cerrarse solo si nadie borra la cuenta (no verificado, ya existía).

## Cierre del bloque «administrador que entrena + privacidad» (05-12-2026) — PUNTO DE REANUDACIÓN
**Git (verificado el 05-12-2026):** rama `claude/vigilant-hawking-gphobq`, HEAD `84fdf2f`. Origin está en `17cad0b`: **5 commits locales sin subir** (nada publicado, nada desplegado). `main` (lo que publica Render) sigue en `e962c88` y va por detrás de esta rama.

| Commit | Contenido |
|---|---|
| `a65a7fc` | Copia descargable solo con las notas de los equipos que entrena quien la pide; los equipos entrenados no dan permisos de notas a cuentas que no son admin ni entrenador. `test_notas_permisos.py`. |
| `737a98f` | Avisos al móvil: el administrador que entrena recibe los de sus equipos (`team_member_ids`). 7 pruebas. |
| `52282ff` | Jugadas privadas: fuera de la copia descargable y se borran con la cuenta. `test_boards_privacidad.py` (11). |
| `64a3b0d` | Fase 3 de UI: pizarra (`list_coaches`), perfil, pantalla de notas, menús, aviso al jugador que abre notas a mano, UX del borrado de cuenta. |
| `84fdf2f` | Privacidad de `duel_matches` al borrar la cuenta (marcador `deleted-user`, duelos abiertos cancelados, coins genéricos). `test_duelos_privacidad.py` (58). |

**Última verificación:** servidor 859 pasan (3 saltadas), web 417, build correcto. En este contenedor el venv del proyecto no existía; se usó uno de sesión.
**Sin seguimiento y fuera de todo commit (a propósito):** `docs/voz-azure.md`, `docs/mudanza-hetzner.md`, `docs/auditoria-produccion.md`, `docs/atlas-verificacion.md`. No tocar sin orden.

**Incidente de producción (05-12-2026, resuelto por Marcos):** la app mostraba «No se ha podido conectar con el servidor». Causa: la lista de IPs de Atlas solo tenía la del ordenador de pruebas, así que Render no llegaba a la base (`/api/` responde sin base y por eso el health check seguía en verde; el resto daba 500). Arreglo: Marcos añadió `0.0.0.0/0` en Atlas; `/api/club/structure` vuelve a dar datos y la app carga. Diagnóstico sin tocar nada desde aquí. Consecuencias: la copia nocturna de GitHub también necesita esa entrada; abrir a cualquier IP exige contraseña de Atlas larga y única (no comprobado) y más adelante restringir (IP de salida de Render o plan de pago con IP fija/red privada).

**Pendiente técnico (sin empezar, sin autorización de ampliar):**
1. Mensaje de error de la app (`AuthError`): distinguir «servidor arrancando», «error del servidor» y «sin conexión» (hoy cualquier fallo no 401 dice «no se ha podido conectar»).
2. Limpieza de duelos anteriores al arreglo (migración aparte, con autorización): ids reales y textos de coins con nombre de cuentas ya borradas.
3. Colección antigua `duels` y código de CPU de prueba («TEMP CPU TEST», `CPU_ID`): decidir si se quitan.
4. Limpieza opcional de jugadas privadas huérfanas de cuentas antiguas.
5. Al borrar una cuenta su id sigue como autor en contenido de equipos (chat, pizarras publicadas…): decidir criterio.
6. `test_announcements` depende de que haya un bucle de eventos; otras pruebas con `asyncio.run` antes podrían romperla.
7. Tableta sin revisar del todo (burbuja del saludo cortada en Inicio a 768 px, sin verificar). Botón «atrás» sin aviso en Equipos con cambios. Lugar del entreno por equipo. QR de invitación (librería sin autorizar). Limpieza de estilos antiguos pantalla a pantalla.

**Pendiente de privacidad y legal:**
- Revisión legal de la política (párrafo de duelos redactado por desarrollo) y decisión sobre subir `POLICY_VERSION` (obliga a re-aceptar). No se ha subido.
- La política dice que el alojamiento es Vercel; es Render (corregir tras decidir el hosting definitivo). Fecha de la política desactualizada.
- Condiciones de uso reales (hoy solo `borrador-2026-12`), contrato de encargado de tratamiento (RGPD art. 28), lista de subencargados y región de Atlas, menores de 14 (¿basta la casilla con nombre del tutor?, ¿EIPD?), derecho de acceso/portabilidad por persona, plazos de conservación, procedimiento de brecha (72 h), datos legales de Rotta y forma jurídica.
- `ADMIN_EMAILS` global: decidir quitarla en producción o documentarla (contrato y política) con verificación en dos pasos y registro de accesos en `club_audit`.

**Pendiente de Atlas y producción (detalle en `docs/auditoria-produccion.md` y `docs/atlas-verificacion.md`, sin seguir en Git):**
- Verificar en un Atlas de pruebas: rol `readWriteAnyDatabase`, si permite `dropDatabase` (alta fallida deja bases huérfanas), región UE, copias incluidas, límite de 500 colecciones (~15 clubs); poner `MAX_CLUBS`.
- Producción para clubs externos aparte: servicio nuevo, base central separada, sin base «de serie» (`DB_NAME`/`DEFAULT_CLUB` vacíos), dominio con subdominios (`ROOT_DOMAIN`), `GOOGLE_CLIENT_ID`; hosting de pago (Render gratis se duerme y tiene 512 MB). Publicar `main` cuando se decida.
- Copias: ensayar una restauración completa y por club, alerta si la copia falla, frase de cifrado fuera de GitHub, RPO/RTO. Monitorización y alertas.

**Pendiente comercial:** facturación (manual al principio), planes y límites en servidor, web de presentación y marca definitiva, baja del club con exportación y borrado de datos, correo (verificación y recuperación), panel interno, ensayo completo con club de prueba (A8). Voz con Azure: decidida, sin programar (`voz-azure.md`).

**Orden recomendado para la siguiente etapa:**
1. Revisar y decidir qué subir: push de los 5 commits y publicación de `main` (orden expresa de Marcos).
2. Atlas: contraseña fuerte comprobada, ensayo en cluster de pruebas, decisión de IPs.
3. Mejora del mensaje de error de la app (pequeña, evita confusión como la del incidente).
4. Decisión de soporte (`ADMIN_EMAILS`) y corrección de la política (Vercel→Render).
5. Ensayo de restauración y alerta de copia fallida.
6. Producción nueva separada (hosting de pago, dominio, `MAX_CLUBS`).
7. Baja de club y exportación personal; migración de duelos antiguos si se decide.
8. Abogado de protección de datos (política, condiciones, contrato) en paralelo desde el paso 2.
9. Ensayo con club de prueba y primer club real solo cuando 1–8 estén. Después: facturación, web de presentación, correo, monitorización.

## Publicación en `main` y despliegue (05-12-2026)
- **Publicado:** `main` pasó de `e962c88` a `b20a27c` por avance rápido (sin fusiones ni historial reescrito). Entran **17 commits**: los 5 de este bloque (`a65a7fc`, `737a98f`, `52282ff`, `64a3b0d`, `84fdf2f`), `b20a27c` (arreglo de `test_announcements` con bucle propio, demostrado: falla sin el cambio y pasa con él) y **11 anteriores que nunca habían estado en producción** (alta de club con código, asistente, lista de inicio, índices por club en `indexing.py`, error 422 sin datos enviados, herramientas `tools/`). Los 4 documentos sin seguimiento no entraron.
- **Revisión previa:** servidor 859 pasan (3 saltadas), web 417, build correcto. Los índices nuevos son idempotentes, no tocan datos y un fallo se registra sin romper la app. El alta de club sigue cerrada sin código de invitación. `npm audit` (producción): 2 avisos (react-router, alto y moderado) que ya estaban en `main`; arreglarlos obliga a pasar a react-router 7 (cambio mayor): **pendiente, no bloquea** (no usamos renderizado en servidor; redirecciones con datos de usuario: revisar).
- **Despliegue:** Render lo recogió solo al subir a `main`; el despliegue de GitHub para `b20a27c` pasó de `in_progress` a **`success`** (21:28 UTC). Es lo único comprobado desde aquí.
- **Copia de seguridad:** la de GitHub de hoy (12:28 UTC) terminó bien y hay copias de los últimos 9 días sin caducar (~16 KB). **Restauración sin ensayar** (sigue pendiente).
- **NO verificado (sin acceso desde esta sesión):** la URL de producción está bloqueada para mí, no hay acceso a Render ni a Atlas, y no se crearon cuentas ni datos en la base real. Faltan por comprobar, a mano, con cuentas de prueba: inicio de sesión, los cuatro perfiles, ranking/notas/permisos, pizarras, duelos y borrado de una cuenta de prueba, y los registros de Render sin errores. Esas comprobaciones están cubiertas por pruebas automáticas, no por pruebas en producción.
