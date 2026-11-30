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
