// Colores de una pista de verdad (decisión D27): no siguen el tema ni la identidad del club, como el rojo del
// calendario o el oro del podio. Pista: parqué naranja con zona libre azul y líneas blancas. Playa: arena y cintas azules.
export const COURT = {
  surround: "#2c5f8d",
  floor: "#c9793f",
  front: "#d4864a",
  line: "#ffffff",
  zones: "rgba(255,255,255,0.38)",
};
export const BEACH = {
  surround: "#d8bb78",
  floor: "#e8cf95",
  front: "#e8cf95",
  line: "#1d4ed8",
  zones: "rgba(29,78,216,0.35)",
};
export const courtColors = (beach) => (beach ? BEACH : COURT);
