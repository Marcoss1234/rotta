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
