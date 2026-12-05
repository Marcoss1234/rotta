import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/app/api.js", () => ({
  listRankingGroups: vi.fn().mockResolvedValue([]),
  getRanking: vi.fn(),
  getRankingHonors: vi.fn().mockResolvedValue(null),
  getPlayerProfile: vi.fn(),
  getPlayerRatings: vi.fn(),
}));
vi.mock("@/app/teams.js", async (original) => ({ ...(await original()), ownGroupOf: () => null }));
import RankingPage from "./RankingPage.jsx";

async function renderPage(role) {
  await act(async () => {
    render(<MemoryRouter><RankingPage user={{ id: "u1", role, team_id: null, coached_team_ids: [] }} onAccessLost={vi.fn()} /></MemoryRouter>);
  });
}

describe("Ranking vacío", () => {
  it("al administrador le explica qué es un ranking y le lleva a Equipos del club para añadirlo", async () => {
    await renderPage("admin");
    expect(screen.getByText(/Todavía no hay ningún ranking/)).toBeTruthy();
    const link = screen.getByRole("link", { name: "Añadir un ranking" });
    expect(link.getAttribute("href")).toBe("/app/equipos");
  });

  it("a los demás les dice que lo prepara el club, sin enlace a una pantalla que no pueden usar", async () => {
    await renderPage("jugador");
    expect(screen.getByText(/Cuando el club lo prepare/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Añadir un ranking" })).toBeNull();
  });
});
