import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import DuelGame from "@/app/components/DuelGame.jsx";

// El duelo se dibuja con el 3D, que aquí no existe: se sustituye por un recuadro. Lo que se prueba es que el juego entero (los tres
// turnos posibles) se monta y avanza sin fallos de código (una constante sin definir dejó una vez la pantalla en blanco al recibir).
vi.mock("@/app/components/board/Viewer3D.jsx", () => ({ default: () => <div data-testid="viewer-3d" />, webglAvailable: () => true }));
vi.mock("@/app/api.js", () => ({ playDuel: vi.fn(async () => ({ status: "pending" })) }));
vi.mock("@/app/character/playerSprites.js", () => ({ spriteFor: vi.fn(async () => null) }));

const wind = { x: 0.02, d: -0.01, fx: 0.3, fd: -0.2 };
const person = (id, name) => ({ id, name, team_id: null, character: null, height_cm: null });
const incoming = Array.from({ length: 5 }, (_, i) => ({ x: 0.2 + i * 0.15, depth: 0.7, points: 2, kind: i % 2 ? "float" : "power", curve: i % 2 ? 0 : 0.4 }));
const duel = (todo) => ({
  id: "d1",
  todo,
  turn: todo === "serve" ? 1 : todo === "receive" ? 3 : 2,
  opponent: person("o", "Luis Gil"),
  winds: Array.from({ length: 5 }, () => wind),
  incoming: todo.includes("receive") ? incoming : null,
});

describe("DuelGame", () => {
  it.each(["serve", "receive+serve", "receive"])("se monta y avanza hasta jugar en el turno «%s» sin fallar", async (todo) => {
    vi.useFakeTimers();
    try {
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      render(<DuelGame duel={duel(todo)} me={person("m", "Ana Pérez")} onDone={() => {}} onClose={() => {}} />);
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(screen.getByTestId("viewer-3d")).toBeTruthy();
      // La presentación («tú contra él»), el corte y el primer plano de jugar.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(12000);
      });
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(errors.mock.calls.filter(([message]) => /ReferenceError|TypeError|not defined/.test(String(message)))).toEqual([]);
      errors.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });
});
