import { afterEach, describe, expect, it, vi } from "vitest";
import { resetWebglCheck, webglAvailable } from "@/app/components/board/Viewer3D.jsx";

describe("webglAvailable", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetWebglCheck();
  });

  it("abre un solo contexto de prueba por muchas veces que se pregunte y lo suelta (uno por fotograma dejaba el juego en blanco)", () => {
    const lose = vi.fn();
    const fakeGl = { getExtension: () => ({ loseContext: lose }) };
    window.WebGLRenderingContext = function WebGLRenderingContext() {};
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => fakeGl);
    for (let frame = 0; frame < 300; frame += 1) expect(webglAvailable()).toBe(true);
    expect(getContext.mock.calls.length).toBeLessThanOrEqual(1);
    expect(lose).toHaveBeenCalledTimes(1);
  });

  it("sin 3D en el navegador dice que no, también una sola vez", () => {
    window.WebGLRenderingContext = undefined;
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
    for (let frame = 0; frame < 50; frame += 1) expect(webglAvailable()).toBe(false);
    expect(getContext.mock.calls.length).toBeLessThanOrEqual(1);
  });
});
