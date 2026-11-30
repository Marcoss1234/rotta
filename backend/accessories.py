"""Accesorios del personaje (cabeza, espalda, cara, cuello y cola): ropa de fantasía de la tienda, por pocas monedas.

Los ids deben coincidir con src/app/character/accessories.js (que además trae el dibujo en 3D de cada uno).
Cada hueco guarda uno solo; se compran por separado y quedan para siempre (ver shop.py).
"""

# kind -> (categoría de la tienda, campo del personaje, [(id, nombre, precio, color de la tarjeta)])
ACCESSORY_SLOTS = {
    "head": (
        "cabeza",
        "acc_head",
        [
            ("orejas-gato", "Orejas de gato", 60, "#2b2b33"),
            ("orejas-conejo", "Orejas de conejo", 60, "#f9a8d4"),
            ("orejas-oso", "Orejas de oso", 50, "#92400e"),
            ("cuernos-diablo", "Cuernos de diablo", 70, "#c1121f"),
            ("cuernos-ciervo", "Cuernos de ciervo", 80, "#a16207"),
            ("cuerno-unicornio", "Cuerno de unicornio", 90, "#e9d5ff"),
            ("aureola", "Aureola", 80, "#fde047"),
            ("antenas", "Antenas", 50, "#4ade80"),
            ("gorro-fiesta", "Gorro de fiesta", 40, "#f472b6"),
            ("gorro-mago", "Sombrero de mago", 90, "#6d28d9"),
            ("gorra", "Gorra", 50, "#ef4444"),
            ("gorro-lana", "Gorro de lana", 50, "#3b82f6"),
            ("sombrero-pirata", "Sombrero pirata", 90, "#18181b"),
            ("casco-vikingo", "Casco vikingo", 100, "#9ca3af"),
            ("corona-real", "Corona real", 150, "#facc15"),
            ("diadema-estrellas", "Diadema de estrellas", 90, "#6d5bd0"),
        ],
    ),
    "back": (
        "espalda",
        "acc_back",
        [
            ("capa-roja", "Capa roja", 80, "#dc2626"),
            ("capa-azul", "Capa azul", 80, "#2563eb"),
            ("capa-negra", "Capa negra", 80, "#18181b"),
            ("capa-dorada", "Capa dorada", 130, "#e8b923"),
            ("alas-angel", "Alas de ángel", 110, "#f8fafc"),
            ("alas-murcielago", "Alas de murciélago", 110, "#581c87"),
            ("alas-mariposa", "Alas de mariposa", 100, "#f472b6"),
            ("espada", "Espada a la espalda", 90, "#cbd5e1"),
            ("katana", "Katana", 100, "#7f1d1d"),
            ("escudo", "Escudo", 80, "#b91c1c"),
            ("mochila", "Mochila", 50, "#f97316"),
            ("arco", "Arco", 70, "#92400e"),
            ("mochila-estrella", "Mochila de estrella", 70, "#facc15"),
        ],
    ),
    "face": (
        "cara",
        "acc_face",
        [
            ("nariz-payaso", "Nariz de payaso", 30, "#ef4444"),
            ("parche-pirata", "Parche pirata", 40, "#18181b"),
            ("bigote-falso", "Bigote falso", 30, "#27272a"),
            ("pegatina-estrella", "Pegatina de estrella", 40, "#facc15"),
        ],
    ),
    "neck": (
        "cuello",
        "acc_neck",
        [
            ("bufanda-roja", "Bufanda roja", 50, "#dc2626"),
            ("bufanda-azul", "Bufanda azul", 50, "#2563eb"),
            ("pajarita", "Pajarita", 40, "#dc2626"),
            ("medalla-oro", "Medalla de oro", 70, "#e8b923"),
            ("collar-flores", "Collar de flores", 40, "#f472b6"),
            ("collar-estrella", "Collar de estrella", 60, "#e8b923"),
        ],
    ),
    "tail": (
        "cola",
        "acc_tail",
        [
            ("cola-gato", "Cola de gato", 50, "#27272a"),
            ("cola-zorro", "Cola de zorro", 60, "#f97316"),
            ("cola-diablo", "Cola de diablo", 60, "#c1121f"),
            ("cola-dragon", "Cola de dragón", 80, "#22c55e"),
        ],
    ),
}

# Para la tienda: objetos "tipo:id".
ACCESSORY_CATALOG = [
    {"id": f"{kind}:{ident}", "category": category, "name": name, "price": price, "hex": hex_}
    for kind, (category, _field, items) in ACCESSORY_SLOTS.items()
    for ident, name, price, hex_ in items
]
# Campo del personaje de cada tipo.
ACCESSORY_FIELDS = {kind: field for kind, (_category, field, _items) in ACCESSORY_SLOTS.items()}
