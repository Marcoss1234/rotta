import * as THREE from "three";
import { canvasTexture } from "@/app/character/character3D.js";
import { BEACH, COURT } from "@/app/courtColors.js";

// Texturas del suelo dibujadas con código (sin archivos de imagen). Mismos colores que las pistas 2D (D27).

// Número aleatorio repetible: así el parqué sale igual cada vez que se abre la pizarra.
export function seeded(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

const shade = (hex, amount) => {
  const color = new THREE.Color(hex);
  const hsl = {};
  color.getHSL(hsl);
  color.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l * (1 + amount))));
  return `#${color.getHexString()}`;
};

// Parqué de la pista (9 x 18 m): tablas a lo largo con vetas y la zona de ataque un poco más clara.
// Devuelve el color y un mapa de rugosidad (barniz: unas tablas brillan un poco más que otras).
export function parquetTextures() {
  const width = 512;
  const height = 1024;
  const plankWidth = width / 48; // unas tablas de 19 cm (más finas se ven como rayas en el móvil)
  const random = seeded(7);
  const planks = [];
  for (let column = 0; column * plankWidth < width; column += 1) {
    let y = -random() * 140;
    while (y < height) {
      const length = 70 + random() * 90;
      planks.push({ x: column * plankWidth, y, length, tone: (random() - 0.5) * 0.12, gloss: random(), grain: random() * 1000 });
      y += length;
    }
  }
  const frontTop = height / 3;
  const frontBottom = (height * 2) / 3;

  const map = canvasTexture(width, height, (context) => {
    planks.forEach((plank) => {
      // La zona de ataque (3 m a cada lado de la red) es del otro naranja.
      const middle = plank.y + plank.length / 2;
      const base = middle > frontTop && middle < frontBottom ? COURT.front : COURT.floor;
      context.fillStyle = shade(base, plank.tone);
      context.fillRect(plank.x, plank.y, plankWidth, plank.length);
      // Vetas: líneas finas y onduladas, más claras y más oscuras.
      const grain = seeded(Math.floor(plank.grain));
      for (let vein = 0; vein < 3; vein += 1) {
        const offset = plank.x + 1.5 + grain() * (plankWidth - 3);
        context.strokeStyle = grain() > 0.5 ? "rgba(255,230,200,0.10)" : "rgba(80,35,10,0.12)";
        context.lineWidth = 0.6 + grain() * 0.6;
        context.beginPath();
        for (let step = 0; step <= 8; step += 1) {
          const y = plank.y + (plank.length * step) / 8;
          const x = offset + Math.sin(step * 0.9 + plank.grain) * 0.9;
          if (step === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.stroke();
      }
      // Junta entre tablas.
      context.fillStyle = "rgba(60,25,5,0.22)";
      context.fillRect(plank.x, plank.y, 0.7, plank.length);
      context.fillRect(plank.x, plank.y, plankWidth, 0.7);
    });
  });
  map.anisotropy = 8;

  const roughnessMap = canvasTexture(width / 4, height / 4, (context) => {
    planks.forEach((plank) => {
      const value = Math.round(255 * (0.34 + plank.gloss * 0.2));
      context.fillStyle = `rgb(${value},${value},${value})`;
      context.fillRect(plank.x / 4, plank.y / 4, plankWidth / 4, plank.length / 4);
    });
  });
  roughnessMap.colorSpace = THREE.NoColorSpace;
  return { map, roughnessMap };
}

// Granito fino que se repite: zona libre (suelo sintético) y arena de playa.
export function grainTexture(hex, { size = 128, amount = 0.06, dots = 2600, seed = 3, repeat = 6 } = {}) {
  const random = seeded(seed);
  const texture = canvasTexture(size, size, (context) => {
    context.fillStyle = hex;
    context.fillRect(0, 0, size, size);
    for (let index = 0; index < dots; index += 1) {
      context.fillStyle = shade(hex, (random() - 0.5) * amount * 4);
      context.fillRect(random() * size, random() * size, 1, 1);
    }
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
}

export const freeZoneTexture = (beach) =>
  beach ? grainTexture(BEACH.surround, { amount: 0.12, dots: 5000, repeat: 14 }) : grainTexture(COURT.surround, { amount: 0.05, repeat: 8 });
export const sandTexture = () => grainTexture(BEACH.floor, { amount: 0.12, dots: 5000, seed: 5, repeat: 10 });

// Sombra de contacto: un disco oscuro difuminado bajo los pies (una sola textura para todos).
export function contactShadowTexture() {
  return canvasTexture(64, 64, (context, w, h) => {
    const gradient = context.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gradient.addColorStop(0, "rgba(0,0,0,1)");
    gradient.addColorStop(0.45, "rgba(0,0,0,0.55)");
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, w, h);
  });
}

// Color del club (la variable CSS del tema), para la luz ambiente del pabellón.
export function clubColor(fallback = 0xff6a2b) {
  const parts = getComputedStyle(document.documentElement).getPropertyValue("--c-tnt").trim().split(/\s+/).map(Number);
  return parts.length === 3 && parts.every(Number.isFinite) ? new THREE.Color(parts[0] / 255, parts[1] / 255, parts[2] / 255) : new THREE.Color(fallback);
}
