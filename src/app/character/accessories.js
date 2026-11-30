// Accesorios de la tienda (ropa de fantasía). Deben coincidir con backend/accessories.py.
// Sin Three.js: lo usan el editor, la tienda y las pruebas. El dibujo en 3D de cada uno está en accessories3D.js.

const HEAD = [
  { id: "none", label: "Nada" },
  { id: "orejas-gato", label: "Orejas de gato", shop: "head:orejas-gato" },
  { id: "orejas-conejo", label: "Orejas de conejo", shop: "head:orejas-conejo" },
  { id: "orejas-oso", label: "Orejas de oso", shop: "head:orejas-oso" },
  { id: "cuernos-diablo", label: "Cuernos de diablo", shop: "head:cuernos-diablo" },
  { id: "cuernos-ciervo", label: "Cuernos de ciervo", shop: "head:cuernos-ciervo" },
  { id: "cuerno-unicornio", label: "Cuerno de unicornio", shop: "head:cuerno-unicornio" },
  { id: "aureola", label: "Aureola", shop: "head:aureola" },
  { id: "antenas", label: "Antenas", shop: "head:antenas" },
  { id: "gorro-fiesta", label: "Gorro de fiesta", shop: "head:gorro-fiesta" },
  { id: "gorro-mago", label: "Sombrero de mago", shop: "head:gorro-mago" },
  { id: "gorra", label: "Gorra", shop: "head:gorra" },
  { id: "gorro-lana", label: "Gorro de lana", shop: "head:gorro-lana" },
  { id: "sombrero-pirata", label: "Sombrero pirata", shop: "head:sombrero-pirata" },
  { id: "casco-vikingo", label: "Casco vikingo", shop: "head:casco-vikingo" },
  { id: "corona-real", label: "Corona real", shop: "head:corona-real" },
  { id: "diadema-estrellas", label: "Diadema de estrellas", shop: "head:diadema-estrellas" },
];

const BACK = [
  { id: "none", label: "Nada" },
  { id: "capa-roja", label: "Capa roja", shop: "back:capa-roja" },
  { id: "capa-azul", label: "Capa azul", shop: "back:capa-azul" },
  { id: "capa-negra", label: "Capa negra", shop: "back:capa-negra" },
  { id: "capa-dorada", label: "Capa dorada", shop: "back:capa-dorada" },
  { id: "alas-angel", label: "Alas de ángel", shop: "back:alas-angel" },
  { id: "alas-murcielago", label: "Alas de murciélago", shop: "back:alas-murcielago" },
  { id: "alas-mariposa", label: "Alas de mariposa", shop: "back:alas-mariposa" },
  { id: "espada", label: "Espada a la espalda", shop: "back:espada" },
  { id: "katana", label: "Katana", shop: "back:katana" },
  { id: "escudo", label: "Escudo", shop: "back:escudo" },
  { id: "mochila", label: "Mochila", shop: "back:mochila" },
  { id: "arco", label: "Arco", shop: "back:arco" },
  { id: "mochila-estrella", label: "Mochila de estrella", shop: "back:mochila-estrella" },
];

const FACE = [
  { id: "none", label: "Nada" },
  { id: "nariz-payaso", label: "Nariz de payaso", shop: "face:nariz-payaso" },
  { id: "parche-pirata", label: "Parche pirata", shop: "face:parche-pirata" },
  { id: "bigote-falso", label: "Bigote falso", shop: "face:bigote-falso" },
  { id: "pegatina-estrella", label: "Pegatina de estrella", shop: "face:pegatina-estrella" },
];

const NECK = [
  { id: "none", label: "Nada" },
  { id: "bufanda-roja", label: "Bufanda roja", shop: "neck:bufanda-roja" },
  { id: "bufanda-azul", label: "Bufanda azul", shop: "neck:bufanda-azul" },
  { id: "pajarita", label: "Pajarita", shop: "neck:pajarita" },
  { id: "medalla-oro", label: "Medalla de oro", shop: "neck:medalla-oro" },
  { id: "collar-flores", label: "Collar de flores", shop: "neck:collar-flores" },
  { id: "collar-estrella", label: "Collar de estrella", shop: "neck:collar-estrella" },
];

const TAIL = [
  { id: "none", label: "Nada" },
  { id: "cola-gato", label: "Cola de gato", shop: "tail:cola-gato" },
  { id: "cola-zorro", label: "Cola de zorro", shop: "tail:cola-zorro" },
  { id: "cola-diablo", label: "Cola de diablo", shop: "tail:cola-diablo" },
  { id: "cola-dragon", label: "Cola de dragón", shop: "tail:cola-dragon" },
];

// Un hueco por tipo: qué campo del personaje guarda cada uno y cómo se llama en el editor.
export const ACCESSORY_SLOTS = [
  { kind: "head", field: "acc_head", label: "Cabeza", options: HEAD },
  { kind: "back", field: "acc_back", label: "Espalda", options: BACK },
  { kind: "face", field: "acc_face", label: "Cara", options: FACE },
  { kind: "neck", field: "acc_neck", label: "Cuello", options: NECK },
  { kind: "tail", field: "acc_tail", label: "Cola", options: TAIL },
];
export const ACCESSORY_FIELDS = ACCESSORY_SLOTS.map((slot) => slot.field);
