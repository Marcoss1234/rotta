import { useMemo } from "react";
import { Gift, Sparkles } from "lucide-react";

// Números repetibles a partir de una clave (para que la celebración salga igual si se vuelve a pintar).
function seeded(seed) {
  let value = Math.abs(Math.floor(seed)) % 2147483646 + 1;
  return () => {
    value = (value * 16807) % 2147483647;
    return value / 2147483647;
  };
}

// Estrella de cinco puntas como puntos de un polígono (cabe en un cuadrado de 20).
const STAR_POINTS = Array.from({ length: 10 }, (_, index) => {
  const radius = index % 2 ? 4.4 : 9.4;
  const angle = -Math.PI / 2 + (index * Math.PI) / 5;
  return `${(Math.cos(angle) * radius).toFixed(2)},${(Math.sin(angle) * radius).toFixed(2)}`;
}).join(" ");

const STAR_COLORS = ["#facc15", "#fde68a", "#ffffff", "#f9a8d4", "#c4b5fd"];
const CONFETTI_COLORS = ["#facc15", "#f97316", "#22d3ee", "#a78bfa", "#4ade80", "#ffffff", "#f472b6"];
const PARTICLES = 34;

// Al conseguir un objeto de la tienda (comprado o regalo): un aro de luz, estrellas o confeti que salen disparados
// desde el personaje y el nombre del objeto en grande. Se pinta encima del escaparate (hay que quitarlo a los ~2,6 s).
// `celebration`: { key, name, star, gift }; con «reducir movimiento» solo sale el nombre.
export default function PurchaseCelebration({ celebration }) {
  const particles = useMemo(() => {
    if (!celebration) return [];
    const random = seeded(celebration.key);
    return Array.from({ length: PARTICLES }, (_, index) => {
      const angle = (index / PARTICLES) * Math.PI * 2 + (random() - 0.5) * 0.5;
      const distance = 70 + random() * 120;
      return {
        dx: Math.cos(angle) * distance,
        // Algo más ancho que alto: el escaparate es apaisado.
        dy: Math.sin(angle) * distance * 0.75 - 20,
        rot: (random() - 0.5) * 720,
        delay: Math.floor(random() * 160),
        size: 13 + Math.floor(random() * 15),
        color: (celebration.star ? STAR_COLORS : CONFETTI_COLORS)[Math.floor(random() * (celebration.star ? STAR_COLORS : CONFETTI_COLORS).length)],
        star: celebration.star || index % 3 === 0,
      };
    });
  }, [celebration]);
  if (!celebration) return null;

  return (
    <div key={celebration.key} className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center overflow-hidden" data-testid="purchase-celebration">
      <span className="sr-only" role="status">{`¡${celebration.name} conseguido!`}</span>
      <span aria-hidden="true" className="buy-ring absolute h-40 w-40 rounded-full border-4 border-amber-300 shadow-[0_0_40px_10px_rgba(250,204,21,0.55)]" />
      {particles.map((particle, index) => (
        <span
          key={index}
          aria-hidden="true"
          className="buy-particle absolute"
          style={{ "--dx": `${particle.dx}px`, "--dy": `${particle.dy}px`, "--rot": `${particle.rot}deg`, animationDelay: `${particle.delay}ms`, width: particle.size, height: particle.size }}
        >
          {particle.star ? (
            <svg viewBox="-10 -10 20 20" className="h-full w-full drop-shadow-[0_0_4px_rgba(250,204,21,0.9)]">
              <polygon points={STAR_POINTS} fill={particle.color} stroke="rgba(0,0,0,0.35)" strokeWidth="0.8" strokeLinejoin="round" />
            </svg>
          ) : (
            <span className="block h-full w-full rounded-sm" style={{ background: particle.color }} />
          )}
        </span>
      ))}
      <span aria-hidden="true" className="buy-title absolute top-5 flex max-w-[88%] flex-col items-center gap-1 text-center">
        <span className="flex items-center gap-1.5 rounded-full bg-amber-300 px-4 py-1 font-display text-lg font-extrabold text-amber-950 shadow-[0_6px_24px_rgba(250,204,21,0.6)]">
          {celebration.gift ? <Gift className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}
          {celebration.gift ? "¡Regalo reclamado!" : "¡Es tuyo!"}
        </span>
        <span className="rounded-full bg-black/70 px-3 py-1 text-sm font-bold text-white ring-1 ring-white/20">{celebration.name}</span>
      </span>
    </div>
  );
}
