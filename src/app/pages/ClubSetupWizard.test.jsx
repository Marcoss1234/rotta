import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/app/api.js", () => ({ getClubStructure: vi.fn(), saveClubStructure: vi.fn(), saveOnboarding: vi.fn() }));
vi.mock("@/app/teams.js", async (original) => ({ ...(await original()), loadClubStructure: vi.fn() }));
vi.mock("@/app/clubIdentity.js", () => ({
  ROTTA: { name: "Rotta", crest: "/rotta-logo.svg" },
  useClubIdentity: () => ({ name: "C.V. Costa Azul", crest: "/rotta-logo.svg", custom: { name: true } }),
}));
import * as api from "@/app/api.js";
import ClubSetupWizard, { teamProblems } from "./ClubSetupWizard.jsx";

const NEUTRAL = { teams: [{ id: "equipo", name: "Primer equipo", match_phrase: null, beach: false, best_of: 5, category: null, gender: null, letter: null, schedule: [{ days: [1, 3], start: null, end: null }] }], shared_matches: [], groups: [] };
const click = async (name) => act(async () => fireEvent.click(screen.getByRole("button", { name })));

async function setup(step = 3, structure = NEUTRAL) {
  let current = structure;
  api.getClubStructure.mockImplementation(async () => current);
  api.saveClubStructure.mockImplementation(async (body) => {
    current = body;
    return body;
  });
  api.saveOnboarding.mockImplementation(async ({ step = 3, done = false }) => ({ step, done }));
  const onProgress = vi.fn();
  const onAccessLost = vi.fn();
  await act(async () => {
    render(<ClubSetupWizard onboarding={{ step, done: false }} onProgress={onProgress} onAccessLost={onAccessLost} />);
  });
  return { onProgress, onAccessLost };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe("reglas de los equipos", () => {
  it("nombre, un día al menos y las dos horas (o ninguna)", () => {
    const ok = { name: "Cadete", schedule: [{ days: [1], start: "19:00", end: "20:30" }] };
    expect(teamProblems([ok])).toEqual([{}]);
    expect(teamProblems([{ ...ok, schedule: [{ days: [1], start: null, end: null }] }])).toEqual([{}]);
    expect(teamProblems([{ name: " ", schedule: [{ days: [], start: "19:00", end: null }] }])[0]).toEqual({
      name: expect.any(String), days: expect.any(String), times: expect.any(String),
    });
    expect(teamProblems([{ ...ok, schedule: [{ days: [1], start: "20:00", end: "19:00" }] }])[0].times).toBeTruthy();
  });
});

describe("Asistente de alta: equipos e invitaciones", () => {
  it("paso 3: ofrece los modelos y un solo equipo", async () => {
    await setup();
    expect(screen.getByText("Paso 3 de 4", { exact: false })).toBeTruthy();
    for (const name of [/Club de cantera/, /Solo sénior/, /Vóley playa/, /Un solo equipo/]) expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  it("elige un modelo, pone horas, guarda y pasa al paso 4 apuntando el avance", async () => {
    const { onProgress } = await setup();
    await click(/Solo sénior/);
    expect(screen.getByDisplayValue("Sénior Femenino")).toBeTruthy();
    fireEvent.change(screen.getAllByLabelText(/^Empieza/)[0], { target: { value: "19:00" } });
    fireEvent.change(screen.getAllByLabelText(/^Acaba/)[0], { target: { value: "20:30" } });
    await click("Guardar y seguir");
    const saved = api.saveClubStructure.mock.calls[0][0];
    expect(saved.teams.map((item) => item.id)).toEqual(["senior-femenino", "senior-masculino"]);
    expect(saved.teams[0].schedule[0]).toMatchObject({ start: "19:00", end: "20:30" });
    expect(api.saveOnboarding).toHaveBeenCalledWith({ step: 4 });
    expect(onProgress).toHaveBeenCalledWith({ step: 4, done: false });
    expect(screen.getByText("Paso 4 de 4", { exact: false })).toBeTruthy();
    expect(screen.getByTestId("invite-link-senior-femenino").textContent).toContain("equipo=senior-femenino");
  });

  it("un solo equipo", async () => {
    await setup();
    await click(/Un solo equipo/);
    expect(screen.getByDisplayValue("Mi equipo")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Quitar/ })).toBeNull(); // el único no se puede quitar
    await click("Guardar y seguir");
    expect(api.saveClubStructure.mock.calls[0][0].teams).toHaveLength(1);
  });

  it("no guarda con problemas: los marca y no llama al servidor", async () => {
    await setup();
    await click(/Un solo equipo/);
    fireEvent.change(screen.getByDisplayValue("Mi equipo"), { target: { value: "" } });
    fireEvent.change(screen.getAllByLabelText(/^Empieza/)[0], { target: { value: "19:00" } });
    await click("Guardar y seguir");
    expect(screen.getByText("Ponle un nombre al equipo")).toBeTruthy();
    expect(screen.getByText("Pon las dos horas, y que acabe después de empezar")).toBeTruthy();
    expect(api.saveClubStructure).not.toHaveBeenCalled();
  });

  it("añadir y quitar equipos, y elegir otro modelo", async () => {
    await setup();
    await click(/Un solo equipo/);
    await click("Añadir equipo");
    expect(screen.getAllByRole("button", { name: /^Quitar/ })).toHaveLength(2);
    await click(/^Quitar Equipo 2/);
    expect(screen.queryByDisplayValue("Equipo 2")).toBeNull();
    await click("Elegir otro modelo");
    expect(screen.getByRole("button", { name: /Club de cantera/ })).toBeTruthy();
  });

  it("error del servidor al guardar: lo dice y se puede reintentar", async () => {
    await setup();
    await click(/Un solo equipo/);
    api.saveClubStructure.mockRejectedValueOnce(Object.assign(new Error("Algo ha fallado. Inténtalo de nuevo"), { status: 500 }));
    await click("Guardar y seguir");
    expect(screen.getByText("Algo ha fallado. Inténtalo de nuevo")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Guardar y seguir" }).disabled).toBe(false);
    await click("Guardar y seguir");
    expect(screen.getByText("Paso 4 de 4", { exact: false })).toBeTruthy();
  });

  it("sesión caducada al guardar: avisa a la app para volver a entrar", async () => {
    const { onAccessLost } = await setup();
    await click(/Un solo equipo/);
    api.saveClubStructure.mockRejectedValueOnce(Object.assign(new Error("x"), { status: 401 }));
    await click("Guardar y seguir");
    expect(onAccessLost).toHaveBeenCalled();
  });

  it("si se interrumpió en el paso 4, sigue ahí con los equipos ya guardados y termina", async () => {
    const saved = { ...NEUTRAL, teams: [{ ...NEUTRAL.teams[0], id: "cadete-femenino", name: "Cadete Femenino", category: "cadete", gender: "femenino" }] };
    const { onProgress } = await setup(4, saved);
    expect(screen.getByText("Paso 4 de 4", { exact: false })).toBeTruthy();
    expect(screen.getByText("Cadete Femenino")).toBeTruthy();
    expect(screen.getByTestId("invite-link-cadete-femenino")).toBeTruthy();
    await click("Terminar");
    expect(api.saveOnboarding).toHaveBeenCalledWith({ step: 4, done: true });
    expect(onProgress).toHaveBeenCalledWith({ step: 4, done: true });
  });

  it("en el paso 4 se puede volver a los equipos; copiar el enlace funciona", async () => {
    const saved = { ...NEUTRAL, teams: [{ ...NEUTRAL.teams[0], id: "senior", name: "Sénior", category: "senior" }] };
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue() } });
    await setup(4, saved);
    await click("Copiar enlace de Sénior");
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining("equipo=senior"));
    expect(screen.getByRole("button", { name: "Copiar enlace de Sénior" }).textContent).toContain("Copiado");
    // Apunta en el servidor que ya se ha compartido un enlace (para la lista de inicio).
    expect(api.saveOnboarding).toHaveBeenCalledWith({ invite_shared: true });
    await click("Atrás");
    expect(screen.getByText("Paso 3 de 4", { exact: false })).toBeTruthy();
  });

  it("si se interrumpió en el paso 3 con equipos ya guardados, los enseña para retocar", async () => {
    const saved = { ...NEUTRAL, teams: [{ ...NEUTRAL.teams[0], id: "senior", name: "Sénior", category: "senior" }] };
    await setup(3, saved);
    expect(screen.getByDisplayValue("Sénior")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Club de cantera/ })).toBeNull();
  });
});
