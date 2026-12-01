// Imágenes de cuerpo entero de cada personaje para la pista semi-3D de Plantilla.
// Dibujar un personaje en 3D cuesta (el motor 3D y el modelo), así que cada imagen se dibuja UNA vez y se guarda en el
// móvil (Cache API); la pista solo enseña imágenes. Se vuelve a dibujar cuando cambia algo de su personaje
// (ropa de la tienda, pelo, estatura, corona…), porque eso cambia la clave.
// El motor 3D (spriteRenderer.js) solo se descarga si falta alguna imagen.

// Súbelo si cambia cómo se dibujan (cámara, luz, tamaño): así se rehacen todas.
const SPRITE_VERSION = 3;
const CACHE_NAME = "rotta-personajes";
const memory = new Map();
let queue = Promise.resolve();
let renderer = null;

// Un número corto a partir de un texto (para la clave; no tiene que ser seguro, solo distinto).
function hash(text) {
  let value = 5381;
  for (let index = 0; index < text.length; index += 1) value = ((value << 5) + value + text.charCodeAt(index)) | 0;
  return (value >>> 0).toString(36);
}

// Lo que cambia el dibujo: su personaje (o, sin personaje, su id, que decide el de serie), estatura, corona,
// si es líbero (otra camiseta) y si el equipo es femenino.
export function spriteKey(player, female) {
  const look = player.character ?? { seed: player.id };
  return `v${SPRITE_VERSION}-${hash(JSON.stringify([look, player.height_cm ?? null, player.crown ?? null, player.position === "Líbero", Boolean(female)]))}`;
}

const cacheUrl = (key) => `${location.origin}/__personajes/${key}.webp`;

async function fromCache(key) {
  try {
    if (typeof caches === "undefined") return null;
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(cacheUrl(key));
    return response ? URL.createObjectURL(await response.blob()) : null;
  } catch {
    return null;
  }
}

async function toCache(key, blob) {
  try {
    if (typeof caches === "undefined") return;
    const cache = await caches.open(CACHE_NAME);
    await cache.put(cacheUrl(key), new Response(blob, { headers: { "Content-Type": blob.type || "image/webp" } }));
  } catch {
    // Sin sitio o sin permiso: se volverá a dibujar la próxima vez.
  }
}

// Dibuja de una en una (un solo motor 3D para todas) para no bloquear el móvil.
function draw(player, female, walk) {
  const job = queue.then(async () => {
    renderer ??= await import("@/app/character/spriteRenderer.js");
    return renderer.renderSprite(player, female, walk);
  });
  queue = job.catch(() => {});
  return job;
}

function image(key, player, female, walk = null) {
  if (!memory.has(key)) {
    const pending = (async () => {
      const saved = await fromCache(key);
      if (saved) return saved;
      const blob = await draw(player, female, walk);
      if (!blob) return null;
      await toCache(key, blob);
      return URL.createObjectURL(blob);
    })().catch(() => null);
    memory.set(key, pending);
  }
  return memory.get(key);
}

// La imagen de su personaje quieto y de frente (una dirección blob:), o null si este navegador no puede dibujar en 3D.
export const spriteFor = (player, female) => image(spriteKey(player, female), player, female);

// Las posturas de su zancada (andando hacia la izquierda; hacia la derecha se voltean), para cuando se le arrastra.
// Se piden la primera vez que se le arrastra y se guardan como las demás. null si no se pueden dibujar.
export const WALK_FRAMES = 6;
export async function walkFramesFor(player, female) {
  const key = spriteKey(player, female);
  const frames = await Promise.all(
    Array.from({ length: WALK_FRAMES }, (_, index) => image(`${key}-paso${index}`, player, female, { phase: (index / WALK_FRAMES) * Math.PI * 2 })),
  );
  return frames.every(Boolean) ? frames : null;
}
