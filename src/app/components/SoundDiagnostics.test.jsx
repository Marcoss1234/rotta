import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import SoundDiagnostics from "@/app/components/SoundDiagnostics.jsx";
import { soundLog, soundReport } from "@/app/components/board/boardSounds.js";

describe("diagnóstico de sonido", () => {
  it("enseña el estado del audio y los sucesos", () => {
    soundLog("prueba de suceso");
    render(<SoundDiagnostics onClose={() => {}} />);
    expect(screen.getByText(/Audio de la app/)).toBeTruthy();
    expect(screen.getByText(/prueba de suceso/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Prueba 1/ })).toBeTruthy();
    expect(Object.keys(soundReport())).toContain("Sesión de audio del iPhone");
  });
});
