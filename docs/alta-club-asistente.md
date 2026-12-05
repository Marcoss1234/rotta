# Alta de club y asistente de inicio (diseño, 05-12-2026)

Estado: **solo diseño, sin código.** Pedido por Marcos tras recorrer el alta como administrador nuevo (informe en el chat del 05-12-2026).

## Decisiones tomadas por Marcos (05-12-2026)
1. **Crear un club solo con un código que da Marcos.** Un entrenador nuevo se registra y monta su club con ese código. (Motivo: Atlas gratis aguanta ~15-18 clubs y así no se crean clubs basura; la revisión legal A5 sigue pendiente.)
2. **Rediseño visual: primero propuestas** (2-3 versiones de las pantallas clave) y se elige antes de cambiar nada.
3. **Orden: primero el asistente**, luego el diseño.

## Qué ve un entrenador nuevo (flujo)
0. Marcos genera un código con `python tools/codigo-club.py` (se enseña una vez; se guarda cifrado) y manda al entrenador un enlace: `…/app/crear-club?codigo=XXXX`.
1. El entrenador abre el enlace. Pantalla completa, sin menú, con **barra de pasos** (1 de 4).
2. **Paso 1, tu cuenta:** nombre, usuario y contraseña (el código ya viene puesto).
3. **Paso 2, tu club:** nombre del club; la dirección sale sola del nombre (editable) y avisa si está ocupada. Al continuar se crea el club y la cuenta de administrador, y se entra con sesión.
4. **Privacidad:** se mantiene la pantalla actual de permisos (no se salta).
5. **Paso 3, tus equipos:** modelos (cantera, solo sénior, playa, **un solo equipo**) y, por cada equipo, **días y hora de entreno y pabellón**. Así no queda un horario inventado.
6. **Paso 4, invita a tu gente:** botón **Compartir** (WhatsApp y demás) con el enlace de cada equipo.
7. **Fin:** Inicio con la **lista de inicio** (5 pasos) hasta completarla.
- Si cierra a medias, al volver a entrar continúa en el paso donde lo dejó (se guarda en `club_settings.onboarding`).

## Lista de inicio (Inicio del administrador, primera tarjeta)
Se marca sola según los datos reales:
1. Nombre y escudo del club.
2. Equipos creados.
3. Horario y pabellón de cada equipo.
4. Entrenadores asignados a sus equipos.
5. Gente invitada (enlace compartido).
Cada paso tiene un botón directo a su pantalla. Se cierra con la X o al completarla.

## Servidor
- **Colección central `club_invites`:** `{id, code_hash, note, uses_left, expires_at, created_at}`. El código se guarda con hash.
- **`tools/codigo-club.py`:** crear (usos, días, nota), listar y borrar códigos.
- **`POST /api/clubs/register`** (pública): `{code, club_name, slug?, name, username, password}`.
  - Límite por IP en la base central (mismo sistema que `limits.allow`).
  - El código se consume de forma atómica (`find_one_and_update` con `uses_left > 0`); si algo falla después, se devuelve el uso.
  - Mensaje igual para código malo, caducado o gastado (no se puede adivinar).
  - Crea el club con `create_club`, la cuenta de administrador aprobada con contraseña elegida y la sesión con la cookie de ese club.
  - Códigos de club reservados (`www`, `api`, `admin`, `app`, `soporte`…).
  - Tope de clubs configurable por variable de entorno (`MAX_CLUBS`; sin valor, sin tope): para no agotar Atlas.
- **`GET /api/clubs/slug-available`** (pública, con límite) para el aviso en vivo.
- **`GET/PUT /api/club/onboarding`** (administrador): pasos hechos, invitación compartida y si cerró la lista.
- **Tests nuevos** (`test_club_signup.py`): alta correcta, código de un solo uso, caducado, equivocado, código de club ocupado o reservado, límite por IP, contraseña débil, tope de clubs, y que el nuevo administrador no ve datos de otro club.

## Web
- Ruta pública `/app/crear-club` con `AuthShell` y las piezas existentes (`PasswordInput`, `ChipGroup`).
- Los modelos de equipo salen de `ClubTeamsPage.jsx` a un archivo común (`src/app/clubTemplates.js`) para usarlos también en el asistente.
- Enlace «¿Eres entrenador y quieres crear tu club?» en la pantalla de entrada.
- Tras crear el club, el móvil recuerda el club (`rotta-club`) y entra directamente.

## Arreglos del informe que se hacen a la vez
Del informe de recorrido (los marcados con * son los que impiden que el asistente sirva):
- 1* Avisar al salir de «Equipos del club» con cambios sin guardar.
- 2* El Inicio no enseña «Martes y jueves / Pabellón municipal / Somos pocos» ni destacados sin entrenos configurados.
- 3* Al guardar a alguien como entrenador sin equipos que entrena: aviso.
- 5* Ranking vacío: explicar y enlazar a «Equipos del club > Añadir ranking».
- 6 Enlace de invitación: abre «Crear cuenta» y dice de qué equipo y club es.
- El resto (jerga, estilo del diálogo de Usuarios) queda para el rediseño.

## Fases
| Fase | Qué | Cómo se da por buena |
|---|---|---|
| 1 | Servidor: códigos, alta y tests | Tests nuevos y toda la batería pasando |
| 2 | Web del asistente (con el estilo actual) | Recorrido con navegador en móvil como entrenador nuevo, sin ayuda |
| 3 | Lista de inicio y arreglos 1, 2, 3, 5 y 6 | Mismo recorrido y tests de web |
| 4 | **Propuestas visuales** (2-3) de entrada, Inicio y asistente | Marcos elige una |
| 5 | Rediseño aplicado a la app | Revisión pantalla a pantalla (móvil y escritorio) |

## Riesgos y preguntas abiertas
- **Recuperar la cuenta:** la cuenta del entrenador no lleva correo. Si olvida la contraseña, nadie la restablece, y el administrador es el único que restablece contraseñas. Hay que decidir: pedir un correo opcional, o que Marcos la restablezca con `crear-admin.py`/contraseña temporal.
- **Legal:** crear clubs de terceros antes de cerrar A5 (revisión legal) y A7 (producción propia). El código de Marcos lo limita, pero conviene un texto de condiciones en el paso 2.
- **Clubs con el mismo nombre:** el código de club se saca del nombre; si está ocupado, el asistente propone otro.
- **Atlas gratis:** cada club son varias colecciones; con `MAX_CLUBS` bien puesto no se agota.
- **Rediseño:** ya se intentó una limpieza automática el 26-11 y hubo que revertirla; por eso va por propuestas y pantalla a pantalla.


---

# Ajustes de Marcos y Fase 1 (05-12-2026)

## Ajustes pedidos antes de empezar
1. **Correo al registrarse**, para poder recuperar la cuenta.
2. **La dirección del club no se deduce del nombre**: es opcional; sin ella se pone una neutra (`club-xxxxxxxx`) que se podrá cambiar.
3. **Códigos con caducidad, usos controlados y trazabilidad.**
4. **Revisión especial de seguridad y protección de datos** (equipos de menores).
5. Se mantiene el flujo de cuatro pasos y la lista de inicio.

## Fase 1: hecha (servidor, lógica de creación y tests). Sin commit.
**Archivos nuevos:** `backend/club_signup.py`, `backend/tests/test_club_signup.py`, `tools/codigo-club.py`.
**Archivos tocados:** `backend/server.py` (registra la ruta, sin el límite de escrituras porque no hay club todavía), `backend/auth.py`, `backend/players.py` y `backend/roster_sync.py` (solo se separa la creación de índices en una función reutilizable; el comportamiento no cambia) y `backend/tests/test_intrusion.py` (la ruta nueva se añade a las públicas esperadas).

**Qué hace:**
- `POST /api/clubs/register` (pública): `{code, club_name, slug?, name, username, password, email, accepts_terms}`. Crea el club con su base de datos y la cuenta de administrador aprobada, y deja la sesión iniciada.
- **Códigos** (`club_invites`, base central): se guardan solo como huella SHA-256; 16 caracteres (~79 bits); caducan (14 días de serie, máximo 90); 1 a 10 usos; se pueden revocar; cada uso apunta club y fecha.
- **`python tools/codigo-club.py crear|listar|revocar`**: el código se enseña una sola vez al crearlo.
- **Auditoría** (`club_audit`, base central): club creado (club, código, usuario) y códigos rechazados con su motivo, **sin guardar el código escrito ni la IP**; los rechazos caducan a los 90 días.
- **Correo:** se guarda en `contact_email` con `contact_email_verified: false`. **Nunca en `email`**, que es lo que usa `ADMIN_EMAILS` para dar el rol de administrador principal: un correo sin verificar no puede abrir esa puerta (hay test). Las cuentas existentes no se tocan (el campo es nuevo y opcional).
- **Dirección del club:** opcional (3 a 30 caracteres, minúsculas, números y guiones; lista de reservadas); si falta, `club-` + 8 caracteres aleatorios.
- **Condiciones:** hay que aceptarlas; se guarda la versión (`borrador-2026-12`) y la fecha. El texto real depende de la revisión legal (A5).

**Seguridad comprobada con tests:** código malo, caducado, gastado o revocado dan **la misma respuesta**; un código de un solo uso no crea dos clubs; límite de 10 intentos por hora y dirección (y 300 en total); tope de clubs configurable (`MAX_CLUBS`, sin valor = sin tope) que no gasta el código; si algo falla a medias se devuelve el uso y se borra el club a medio crear; la dirección ocupada se comprueba **después** de validar el código (sin código no se puede averiguar qué clubs existen); no se admiten campos extra (nadie puede pedir otro rol); la sesión de un club no vale en otro; el club nuevo tiene sus índices (usuarios únicos y sesiones que caducan).

**Pruebas:** 27 nuevas (`test_club_signup.py`) y batería completa del servidor: **736 pasan**. Probada también la herramienta de códigos con una base simulada.

## Pendiente antes de seguir (decisiones y riesgos)
1. **Recuperar la cuenta por correo todavía no funciona.** Hoy el servidor no envía correos. Falta elegir un servicio de envío (hay opciones gratuitas con límites), verificar el correo y crear el restablecimiento (con sus propios límites). Mientras tanto, el correo queda guardado y sin verificar.
2. **Sin herramienta para restablecer a un administrador que olvide la contraseña.** `crear-admin.py` no toca cuentas que ya existen. Hay que añadir una orden de restablecer (contraseña temporal), usable por ti.
3. **Fallo que ya existía y que conviene arreglar:** los índices de usuarios, sesiones y plantillas se crean una sola vez por proceso y no una vez por club. Con varios clubs, solo el primero que se usa los tiene (usuarios repetidos posibles y sesiones que no caducan en los demás). Para los clubs nuevos ya se crean aquí; para los existentes falta cambiarlo. Requiere tu autorización por tocar código ya existente.
4. **Texto de condiciones** (borrador) y revisión legal (A5): hay que tenerlo antes de dar códigos a terceros con datos reales de menores.
5. **Correos reservados por el sistema:** `email-validator` rechaza dominios de prueba (`@example.com`, `.test`) con un 422; la demo debe usar uno realista.
6. No se ha probado con MongoDB real (solo base simulada): las garantías de unicidad y de atomicidad dependen de los índices, que sí se crean, pero conviene un ensayo en Atlas.
7. Sigue pendiente toda la web: asistente de cuatro pasos, lista de inicio, arreglos del informe y rediseño (fases 2 a 5).


---

# Resolución de los tres puntos y comprobaciones (05-12-2026, sin commit)

1. **Correo:** se sigue pidiendo y se guarda como `contact_email` sin verificar. **No existe recuperación por correo** y la app no debe presentarla como tal (el texto del asistente web tendrá que decir «correo de contacto»). Integración futura en `docs/correo-futuro.md`.
2. **Restablecer a un administrador:** `python tools/restablecer-admin.py usuario --club codigo` (solo en tu ordenador; no hay ruta web, con test que lo comprueba). Solo cuentas `admin` aprobadas con contraseña; cualquier otra se rechaza sin tocarla. Contraseña temporal de 48 h que se enseña una vez, cierra sus sesiones, quita el bloqueo por intentos, solo cambia los campos de la contraseña y apunta el hecho en `club_audit` (sin la contraseña). Pide escribir el usuario para confirmar y enseña el correo de contacto parcial.
3. **Índices:** el fallo era real (marcas por proceso, no por base). Nuevo `backend/indexing.py`: se recuerda por base y cliente; 15 módulos convertidos; `ensure_all(db)`. Los clubs existentes los reciben solos en su primer uso y, de golpe, con `python tools/crear-indices.py [--club x]` (idempotente, no borra ni cambia datos; si hay datos repetidos que impiden un índice único lo cuenta y sigue).

## Comprobado
- **Batería completa:** 752 pasan, 3 saltadas (las de MongoDB real, que se activan con `ROTTA_TEST_MONGO`).
- **MongoDB 8.0 real** (contenedor local; `tests/test_mongo_real.py`, 3 pruebas, pasan, y las bases de prueba se borran): alta completa con índices únicos y de caducidad creados de verdad y unicidad exigida por el servidor; **código de un solo uso con 8 peticiones a la vez: exactamente 1 club creado**; tres clubs antiguos sin índices reciben los mismos y repetir no cambia nada.
- Clubs existentes: tests multi-club (`test_clubs.py`, `test_structure.py`, `test_indexing.py`) y toda la batería siguen en verde.

## NO comprobado / riesgos
- **Atlas** (nube) no probado, solo MongoDB 8.0 local; Atlas gratis limita colecciones (`MAX_CLUBS`).
- **Navegador/web:** no hay asistente web todavía (fase 2).
- **Condiciones legales** siguen en borrador (A5); hay datos de menores.
- Sin correo: un administrador que pierde la contraseña depende de ti (herramienta local; necesitas acceso a la base de producción).
- `TRUSTED_PROXIES` bien configurado en el hosting (si no, el límite por IP se puede esquivar o bloquear a todos).
- `ADMIN_EMAILS` sigue usando `email`, por eso el correo de contacto nunca se copia ahí.
- No se ha probado crear-indices contra la base de producción real.
- **Pendiente antes de desplegar:** revisar el rol `readWriteAnyDatabase` del usuario de Atlas y confirmar su capacidad real (ver `docs/PROGRESO_ROTTA.md`).
