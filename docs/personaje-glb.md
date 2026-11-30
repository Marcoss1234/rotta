# Personaje modular: qué debe traer el `.glb` maestro

Especificación para exportar desde Blender el personaje de Rotta (tarea 3 de `docs/PROGRESO_ROTTA.md`).
Estilo: arcade deportivo limpio, proporciones estilizadas (cabeza grande y redonda, cuerpo sencillo, manos
redondas), colores planos con sombreado por bandas y trazo negro suave. **Inspirado** en el género de Just
Volleyball, pero con diseño propio de Rotta (proporciones, caras y equipaciones nuestras): no copiar sus
personajes ni su aspecto concreto.

El prototipo que lo carga y lo comprueba está en `tools/personaje-nuevo/` (ver «Probarlo» al final).

## 0. Proporciones cartoon (decididas el 30-11-2026: «un poco más cartoon»)

Medidas de la maqueta, que son la referencia (de pie, en metros):
- Altura total ~1,6 m (sin pelo). **Cabeza enorme y redonda**: ~0,5 m de alto (casi un tercio del total), centro a
  ~1,30 m. Cuello casi invisible.
- **Tronco corto en forma de judía** (camiseta): de 0,68 a 1,0 m, ancho ~0,32 m, algo aplanado de delante a atrás.
- **Piernas cortas** (pelvis a ~0,68 m) y **zapatillas grandes** (~0,3 m de largo, suela gruesa de color).
- **Manos redondas grandes** (~0,17 m de diámetro), flotantes: sin brazos visibles.
- Cara: ojos grandes con dos brillos, cejas gruesas y boca expresiva (se dibujan en `M_Face`).
- Sombreado de dos tonos (luz y sombra) y trazo negro grueso: lo pone la app.

## 1. Escena, escala y orientación

- Un solo archivo: `tools/personaje-nuevo/modelos/maestro.glb` (glTF binario, **+Y arriba**).
- **Metros**, de pie en el origen, pies en `y = 0`, con las proporciones del apartado 0.
- **Mirando al frente de Blender (−Y)**: al exportar a glTF queda mirando a **+Z**, como espera `createPoser`.
- Postura de reposo: **T-pose con las palmas hacia el suelo** (obligatorio: el sistema deduce de ahí qué lado de la
  mano es la palma). Escala y rotaciones **aplicadas** (Ctrl+A) en todos los objetos antes de exportar.
- Un solo esqueleto (`Armature`) para todo. Todo lo que se deforma con el cuerpo es malla con piel (skinned) de
  ese esqueleto; lo rígido (pelo, gafas, corona) va **emparentado a un hueso** (Parent → Bone).
- Por complexión: `maestro.glb` (chico) y `maestro-chica.glb` (chica), con **los mismos nombres** en todo.
  Si solo hay uno, vale para los dos.

## 2. Huesos (nombres exactos; esqueleto estándar de Unreal, el que ya usa `realPlayer.js`)

Obligatorios:

| Zona | Huesos |
| --- | --- |
| Raíz y tronco | `root` → `pelvis` → `spine_01` → `spine_02` → `spine_03` → `neck_01` → `Head` |
| Brazos (×2, `_l` y `_r`) | `clavicle_l` → `upperarm_l` → `lowerarm_l` → `hand_l` |
| Piernas (×2) | `thigh_l` → `calf_l` → `foot_l` → `ball_l` |

- La **pelvis a la altura real del modelo** (en la maqueta, 0,68 m): con ella se escalan las posturas (hechas para
  una pelvis a 0,95 m), así que todo el movimiento se adapta a las piernas cortas.
- Las posturas orientan cada hueso hacia su hijo: `pelvis→spine_01…`, `upperarm→lowerarm→hand`,
  `thigh→calf→foot→ball`. Cada hueso debe apuntar de verdad hacia el siguiente.

Dedos (**obligatorios como huesos**, aunque la mano sea redonda y no se vean: el código los usa para orientar la
mano y saber dónde está la palma):

- `thumb_01_l`, `thumb_02_l`, `thumb_03_l`, `thumb_04_leaf_l`
- `index_01_l` … `index_03_l`, `index_04_leaf_l` (igual con `middle`, `ring` y `pinky`)
- Con dedos funcionan las formas de mano por gesto que ya existen: plataforma (recepción), colocar (cuenco),
  abierta (remate y saque), bloqueo (dedos abiertos), puño y relajada.
- Mano redonda «de dibujo» sin dedos visibles: se dejan los huesos de dedos igualmente (pesan poco) y la malla de
  la mano va con piel solo de `hand_*`.
- Las posturas afinadas en el editor de gestos (`tools/editor-gestos/gestures.json`) están guardadas como giros de
  huesos **del esqueleto de Quaternius**: no valen tal cual para otro esqueleto (otros ejes de hueso). Con el modelo
  nuevo, las posturas se calculan con los puntos de siempre (`createPoser(…, { useSavedPoses: false })`) hasta
  volver a afinarlas en el editor con este esqueleto.

## 3. Sub-mallas (nombres de objeto exactos)

Todas con piel del mismo esqueleto salvo las marcadas como «al hueso».

| Objeto | Qué es | Materiales | Notas |
| --- | --- | --- | --- |
| `Body` | Cuerpo base de una pieza | `M_Skin`, `M_Socks`, `M_Shoes`, `M_Sole` | Piel visible (cuello, piernas, brazos si los hay) + medias + zapatillas. Sin camiseta ni pantalón (van aparte). |
| `Hand_L`, `Hand_R` | Manos | `M_Skin` | Con piel de `hand_*` (y dedos si los hay). Si el estilo es de manos flotantes, el cuerpo no lleva brazos y solo existen estas. |
| `HeadMesh` | Cabeza | `M_Skin`, `M_Face` | Con piel de `Head` (y `neck_01`). `M_Face` es la zona de la cara donde se dibujan ojos, cejas y boca. **No llamarla `Head`**: chocaría con el hueso `Head` (el cargador renombra uno de los dos y las posturas dejan de encontrar el hueso). |
| `Ears` | Orejas (opcional) | `M_Skin` | Se apagan con pelos que las tapan. |
| `Shirt` | Camiseta | `M_Shirt`, `M_Trim` | Con piel. `M_Trim`: cuello y bocamangas (color de ribete). |
| `Number_Back`, `Number_Front` | Dorsal y número del pecho | `M_NumberBack`, `M_NumberFront` | Planos con piel de `spine_03`, encima de la camiseta, con UV 0–1 (se pinta un canvas). |
| `Shorts` | Pantalón | `M_Shorts` | Con piel. |
| `KneePad_L`, `KneePad_R` | Rodilleras | `M_KneePad` | Con piel de `calf_*`/`thigh_*`. Se apagan si no lleva. |
| `Wristband_L`, `Wristband_R` | Muñequeras (opcional) | `M_Wristband` | Con piel de `hand_*`/`lowerarm_*`. |
| `Hair_<estilo>` | Un peinado por estilo | `M_Hair` | **Al hueso** `Head`. Estilos (los de la tienda, `looks.js`): `Hair_corto`, `Hair_rapado`, `Hair_tupe`, `Hair_rizos`, `Hair_raya`, `Hair_coleta`, `Hair_mono`, `Hair_melena`, `Hair_trenza`, `Hair_media`. «Sin pelo» = ninguno visible. |
| `Beard_<tipo>` | Barba | `M_Hair` | **Al hueso** `Head`: `Beard_stubble`, `Beard_short`, `Beard_full`, `Beard_moustache`, `Beard_goatee`, `Beard_moustache_goatee`. |
| `Headband` | Cinta del pelo | `M_Headband` | **Al hueso** `Head`. |
| `Glasses_<tipo>` | Gafas | `M_GlassesFrame`, `M_GlassesLens` | **Al hueso** `Head`. Tipos de `looks.js` (`Glasses_redondas`, `Glasses_sol`, `Glasses_deporte`). |
| `Crown_<tipo>` | Coronas del ranking | `M_Crown` | **Al hueso** `Head`: `Crown_gold`, `Crown_silver`, `Crown_bronze`, `Crown_month`. Metálicas (no se pasan a bandas). |

- Los nombres son **de objeto** (los que se ven en el Outliner). En glTF se exportan como nombres de nodo.
- Si un objeto tiene varios materiales, Blender lo exporta como varias primitivas: no pasa nada, se reconocen por
  el nombre del material.
- Un mismo material puede estar en varias mallas (`M_Skin` en `Body`, `Head` y manos): así un solo cambio de color
  vale para todo.

## 4. Materiales (nombres exactos)

Colores **planos** (Base Color sin textura, o con una textura plana sencilla). El sombreado por bandas y el trazo
se ponen en la app; no hace falta hornear sombras.

| Material | Color que se pone por código |
| --- | --- |
| `M_Skin` | Tono de piel elegido (`SKINS` de `looks.js`) |
| `M_Face` | Textura de la cara dibujada en canvas (ojos, cejas, boca): necesita **UV 0–1** limpia de la cara, con el centro de la cara en el centro de la UV |
| `M_Hair` | Color de pelo |
| `M_Hair2` | Segundo color de pelo (pelo de dos colores, «mitad y mitad» o «arriba y abajo»): en cada peinado, la parte que cambia de color lleva este material; si no lleva segundo color, se le pone el mismo que a `M_Hair` |
| `M_Shirt`, `M_Trim` | Color de la camiseta del club y del ribete (o estampado de las camisetas especiales de la tienda, por eso la camiseta necesita **UV** sin solapes) |
| `M_Shorts` | Pantalón del club |
| `M_Socks` | Medias |
| `M_Shoes`, `M_Sole` | Zapatillas elegidas y suela |
| `M_KneePad`, `M_Wristband`, `M_Headband` | Color elegido en la tienda |
| `M_NumberBack`, `M_NumberFront` | Canvas con dorsal, nombre y escudo |
| `M_GlassesFrame`, `M_GlassesLens`, `M_Crown` | Se quedan con brillo (no pasan a bandas) |

## 5. Expresiones

Dos maneras; se puede usar una o las dos:

1. **Cara dibujada** (recomendada para este estilo): `M_Face` recibe un canvas con ojos, cejas y boca que la app
   redibuja (lo que ya hacen `faceTexture`, `eyeLayer` y `browTexture` en `character3D.js`): parpadeo, ojos que
   siguen al balón, cejas concentradas al jugar y levantadas al celebrar, boca contenta.
2. **Shape Keys** en `HeadMesh` (se exportan como morph targets, mismos nombres):
   `Blink_L`, `Blink_R`, `Smile`, `Grin`, `MouthOpen`, `Focus` (ceño), `BrowsUp`, `Surprise`, `Shout`.
   Opcionales; la app los busca por nombre y usa los que existan.

## 5b. Todo personalizable (lo que hay hoy en la tienda y el editor)

| Qué | Cómo se hace con el .glb |
| --- | --- |
| Piel (6 tonos) | Color de `M_Skin` |
| Peinado (11) y color de pelo (incluidos los de la tienda) | `Hair_<estilo>` visible + color de `M_Hair` / `M_Hair2` |
| Ojos, boca, coloretes y pecas | Se dibujan en `M_Face` |
| Barba (6) | `Beard_<tipo>` visible + color de pelo |
| Gafas, coronas, cinta, rodilleras, muñequeras | Encender su pieza + color de su material |
| Zapatillas | Color de `M_Shoes` (y `M_Sole`) |
| Camisetas especiales (6) | Textura de estampado en `M_Shirt` (por eso la camiseta necesita UV) |
| **Peso y músculo** (0–100) | **Shape Keys `Weight` y `Muscle`** en `Body`, `Shirt` y `Shorts` (mismos nombres en las tres) |
| Estatura | Escala del esqueleto (no necesita nada en el modelo) |
| Efectos de remate, recepción y colocación | Van en la pista, no en el modelo |

## 6. Exportar desde Blender

File → Export → glTF 2.0 (`.glb`):
- Include: *Selected Objects* (o todo), **Custom Properties** no hace falta.
- Transform: **+Y Up** activado.
- Data → Mesh: *Apply Modifiers*, UVs y Normales activados. Data → **Shape Keys** activado.
- Data → Armature: *Use Rest Position*; **sin** *Export Deformation Bones Only* si hay huesos de dedos «leaf».
- Animation: **desactivado** (las animaciones las pone la app).
- Compression: Draco o **meshopt** (si se activa, decírmelo: el prototipo necesita su decodificador).

Presupuesto para que vaya fluido con 12 jugadores en el móvil: **unos 8.000–15.000 triángulos por jugador** con
todo puesto, texturas de **512 px** como mucho y el archivo por debajo de **1–1,5 MB**.

## 7. Punto de partida: la maqueta

`tools/personaje-nuevo/modelos/maestro.glb` es una **maqueta** generada por código que ya cumple esta especificación
(63/63 huesos, todas las mallas y materiales obligatorios, 10 peinados, cinta, gafas deportivas, corona de oro,
1,1 MB). Es fea a propósito: sirve de plantilla. En Blender: File → Import → glTF, y sustituir cada pieza por la
buena **conservando nombres de objetos, materiales y huesos**. Al exportar, se sobrescribe ese mismo archivo.

**Modelo bueno (30-11-2026):** `maestro.glb` ya no es la maqueta. Lo genera
`tools/personaje-nuevo/modelar_maestro.py` en Blender a partir de la maqueta (la de git, commit 6bb6508), con
estilo de dibujo deportivo sencillo y diseño propio: cabeza enorme con mofletes y barbilla suaves, tronco en forma
de judía con hombros redondos, piernas cortas, zapatillas gordas con punta, talón, suela y cordones, manos redondas
con pulgar y 10 peinados a mechones. Mismos nombres de objetos, materiales y huesos, misma T-pose y escala; añade
`Ears`, `Wristband_L/R`, `M_Hair2`, `M_Wristband`, `M_GlassesFrame` y las shape keys `Weight`/`Muscle` en `Body`,
`Shirt` y `Shorts`. Unos 12.000 triángulos por jugador, 0,87 MB. Ojos, boca, nariz, cejas, coloretes y pecas van
dibujados en `M_Face` (la cabeza es lisa a propósito para que quepan muchas caras). Notas para quien lo toque:
- Las mallas hijas de `Hair_*`, `Glasses_*`, `Crown_*` y `Headband` no pueden empezar por esos prefijos (la app
  enciende y apaga por prefijo); el script las llama `MallaA_<pieza>`.
- `M_Face`, `M_NumberBack` y `M_NumberFront` deben exportarse con alfa (BLEND): si salen opacos, lo transparente del
  canvas se ve negro. El script les pone alfa 0,999 para que Blender los exporte así.
- Uso: `blender -b --factory-startup --python tools/personaje-nuevo/modelar_maestro.py -- <maqueta.glb> <salida.glb> [carpeta_de_capturas]`.

## 8. Probarlo

1. Copiar el archivo a `tools/personaje-nuevo/modelos/maestro.glb`.
2. `npm run dev` y abrir `http://localhost:5173/tools/personaje-nuevo/` (o el puerto que diga Vite).
3. El prototipo dice qué huesos, mallas y materiales ha encontrado y cuáles faltan, aplica las bandas y el trazo,
   lo mueve con las posturas de Rotta y deja cambiar peinado, expresión y colores de equipación.
   Sin `maestro.glb`, carga el modelo de Quaternius aparcado para probar el sistema.
