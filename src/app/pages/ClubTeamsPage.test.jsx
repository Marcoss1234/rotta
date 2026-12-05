import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/app/api.js", () => ({ getClubStructure: vi.fn(), saveClubStructure: vi.fn() }));
vi.mock("@/app/teams.js", async (original) => ({ ...(await original()), loadClubStructure: vi.fn() }));
import * as api from "@/app/api.js";
import ClubTeamsPage from "./ClubTeamsPage.jsx";

const NEUTRAL = { teams: [{ id: "equipo", name: "Primer equipo", match_phrase: null, beach: false, best_of: 5, category: null, gender: null, letter: null, schedule: [{ days: [1, 3], start: null, end: null }] }], shared_matches: [], groups: [] };

beforeEach(() => vi.clearAllMocks());

async function renderPage(structure = NEUTRAL) {
  api.getClubStructure.mockResolvedValue(structure);
  api.saveClubStructure.mockImplementation(async (body) => body);
  await act(async () => {
    render(<MemoryRouter><ClubTeamsPage onAccessLost={vi.fn()} /></MemoryRouter>);
  });
}

async function renderWithNav(structure = NEUTRAL) {
  api.getClubStructure.mockResolvedValue(structure);
  api.saveClubStructure.mockImplementation(async (body) => body);
  await act(async () => {
    render(
      <MemoryRouter initialEntries={["/app/equipos"]}>
        <Link to="/app/usuarios">Ir a Usuarios</Link>
        <Routes>
          <Route path="/app/equipos" element={<ClubTeamsPage onAccessLost={vi.fn()} />} />
          <Route path="/app/usuarios" element={<p>Pantalla de Usuarios</p>} />
        </Routes>
      </MemoryRouter>,
    );
  });
}

describe("Equipos del club: salir con cambios sin guardar", () => {
  it("sin cambios se sale sin preguntar", async () => {
    await renderWithNav();
    fireEvent.click(screen.getByRole("link", { name: "Ir a Usuarios" }));
    expect(screen.getByText("Pantalla de Usuarios")).toBeTruthy();
  });

  it("con cambios pregunta: Cancelar se queda con los cambios y Salir sin guardar los pierde", async () => {
    await renderWithNav();
    fireEvent.click(screen.getByRole("button", { name: /Solo sénior/ }));
    fireEvent.click(screen.getByRole("link", { name: "Ir a Usuarios" }));
    expect(screen.getByText(/Tienes cambios sin guardar/)).toBeTruthy();
    expect(screen.queryByText("Pantalla de Usuarios")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByText(/Tienes cambios sin guardar/)).toBeNull();
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeTruthy(); // los cambios siguen
    fireEvent.click(screen.getByRole("link", { name: "Ir a Usuarios" }));
    fireEvent.click(screen.getByRole("button", { name: "Salir sin guardar" }));
    expect(screen.getByText("Pantalla de Usuarios")).toBeTruthy();
  });

  it("tras guardar ya no pregunta", async () => {
    await renderWithNav();
    fireEvent.click(screen.getByRole("button", { name: /Solo sénior/ }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" })));
    fireEvent.click(screen.getByRole("link", { name: "Ir a Usuarios" }));
    expect(screen.getByText("Pantalla de Usuarios")).toBeTruthy();
  });

  it("al cerrar o recargar la pestaña con cambios, el navegador avisa", async () => {
    await renderWithNav();
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Solo sénior/ }));
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });
});

describe("Equipos del club", () => {
  it("un club nuevo empieza con un modelo y guarda sus equipos con nombre y código", async () => {
    await renderPage();
    expect(screen.getByText("Empieza con un modelo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Club de cantera/ }));
    expect(screen.queryByText("Primer equipo")).toBeNull();
    expect(screen.getByText("Cadete Femenino")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    });
    const saved = api.saveClubStructure.mock.calls[0][0];
    expect(saved.teams).toHaveLength(11);
    expect(saved.teams.map((team) => team.id)).toContain("cadete-femenino");
    expect(new Set(saved.teams.map((team) => team.id)).size).toBe(11);
    expect(screen.getByText(/Guardado/)).toBeTruthy();
  });

  it("sin cambios no hay botón de guardar", async () => {
    await renderPage();
    expect(screen.queryByRole("button", { name: "Guardar cambios" })).toBeNull();
  });
});
