# Novedades de Rotta

Resumen de lo que cambia en la app, día a día, en lenguaje sencillo. El detalle técnico está en `CLAUDE.md` y
el punto exacto de trabajo en `docs/PROGRESO_ROTTA.md`.

## 30-11-2026

Todo esto está publicado en `main` (último commit del día: 7e82f1d).

### Plan y pruebas
- Hoja de ruta aprobada (`docs/roadmap.md`) como referencia principal, con las decisiones D25 a D29.
- Pruebas del servidor otra vez en marcha.

### Notas y ranking
- Las notas (detalle, evolución y comentarios) solo las ven el jugador y los entrenadores de su equipo. Ser
  administrador no da permiso para ver ni poner notas.
- Cada club elige qué ven los compañeros en el ranking: nada (de serie), el podio, el puesto o la nota.
- Ranking más compacto en el móvil: equipo, semana/mes y posición en una sola fila; «Ver premios» dentro de su
  tarjeta y «Poner notas» como barra para entrenadores.
- Decididos los premios sin notas (D28) y la escala de notas 1-10 por habilidad, global 0-100 y por semanas (D29).

### Pantallas en el móvil, tableta y escritorio
- Sin franjas pequeñas: el equipo es un desplegable en la misma fila que las pestañas (Inicio, Plantilla,
  Pizarra y Ranking).
- Inicio por secciones, sin pestañas: Lo próximo, Esta semana, Tus números, Quién va al entreno y Partidos.
- Repasado en tableta y escritorio: Inicio, Pizarra y Premios sin cosas rotas ni columnas estrechas.
- Canchas reales en todas las pistas: parqué naranja, zona libre azul y líneas blancas (playa: arena y cintas
  azules).

### Equipos de cada club
- Cada club crea sus equipos con categoría, sexo y letra, desde la pantalla «Equipos del club», con modelos de
  inicio (cantera, solo sénior, playa), rankings, premio del mes y partidos compartidos.
- Ya no quedan los equipos del TNT de serie. El muñeco de chica sale por el sexo del equipo, no por su nombre.
- La demo usa un club con categorías.

### Antes de que entre un club externo
- Comprobado que un club no puede ver nada de otro.
- La política de privacidad enseña el nombre del club y su correo de privacidad.
- La app instalada en el móvil lleva el nombre y el escudo del club.
- Enlace de invitación por equipo: la solicitud llega con el equipo puesto. Falta el QR (pendiente de
  autorizar la librería).

### Cancha 3D de la pizarra
- Suelo de parqué con tablas, vetas y brillo de barniz; sombra suave bajo los pies de cada jugador; luz de
  pabellón desde arriba con un toque del color del club.
- Botón ✨ en la barra de cámaras para poner calidad baja si el móvil va lento.
- El brillo en los efectos de remate se probó y se quitó (se veía raro).
- Pabellón real: gradas en los cuatro lados pegadas a la pista, público, vallas de publicidad con el nombre del
  club, paredes con pancartas y techo con focos.

### Personajes 3D (pizarra, Perfil y Tienda)
- Nuevo estilo de cómic de deportes, para que no parezcan muñecos genéricos: sombreado por bandas y trazo de
  tinta (sin trazo en calidad baja).
- Cejas que cambian con la expresión: normales, fruncidas al jugar el balón y levantadas al celebrar.
- Cuerpo de atleta: espalda en V, gemelos y antebrazos marcados.
- Todo lo comprado en la tienda se sigue viendo igual (coronas y gafas con su brillo metálico).

### Animaciones
- Paso suave de una acción a otra, sin saltos de golpe.
- Los pies ya no patinan al correr o andar.
- Se mueven igual en un móvil lento que en uno rápido.
- Quietos parecen vivos: cada uno a su ritmo, pasan el peso de un pie a otro, miran alrededor, respiran y dan el
  saltito de espera de vez en cuando.
- La cabeza sigue más al balón.

### Pendiente para seguir
- Probar en el móvil si la pizarra va fluida con 12 jugadores y el pabellón nuevo.
- Seguir mejorando el pabellón (Marcos: «ya lo mejoraremos más»).
- Personajes: ribetes y medias en la equipación y compartir piezas entre jugadores para gastar menos memoria.
- La altura de la red se elige por el nombre de los equipos del TNT: con equipos propios, un equipo masculino
  tendría la red de chicas (2,24 m). Hay que elegirla por el sexo del equipo.
- QR de la invitación, pantalla para elegir lo que se ve del ranking y limpieza de estilos antiguos.
