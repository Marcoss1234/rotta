import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/app/api.js", () => ({ getClubStructure: vi.fn(), saveClubStructure: vi.fn() }));
vi.mock("@/app/teams.js", async (original) => ({ ...(await original()), loadClubStructure: vi.fn() }));
import * as api from "@/app/api.js";
import ClubTeamsPage from "./ClubTeamsPage.jsx";

const NEUTRAL = { teams: [{ id: "equipo", name: "Primer equipo", match_phrase: null, beach: false, best_of: 5, category: null, gender: null, letter: null, schedule: [{ days: [1, 3], start: null, end: null }] }], shared_matches: [], groups: [] };

async function renderPage(structure = NEUTRAL) {
  api.getClubStructure.mockResolvedValue(structure);
  api.saveClubStructure.mockImplementation(async (body) => body);
  await act(async () => {
    render(<MemoryRouter><ClubTeamsPage onAccessLost={vi.fn()} /></MemoryRouter>);
  });
}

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
