import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/app/teams.js", async (original) => ({ ...(await original()), ownGroupOf: () => null }));
vi.mock("@/app/api.js", () => ({ getRanking: vi.fn().mockResolvedValue({ entries: [], week: null, my_player_id: null }), getRankingHonors: vi.fn().mockResolvedValue(null), getPlayerProfile: vi.fn(), getPlayerRatings: vi.fn(), listRankingGroups: vi.fn().mockResolvedValue([{ id: "a", name: "A", can_rate: false }]), getRatingSheet: vi.fn(), publishRatingWeek: vi.fn(), saveRating: vi.fn() }));
import * as api from "@/app/api.js";
import RatingSheetPage, { NoRatingGroups, NOTES_ONLY_FOR_COACHES } from "./RatingSheetPage.jsx";
import RankingPage from "./RankingPage.jsx";
import { canRateNotes } from "@/app/components/AppLayout.jsx";

const draw = (ui, at = "/") => act(async () => { render(<MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter>); });

describe("Notas sin equipos que puntuar", () => {
  it("a un administrador sin equipos le explica por qué y le lleva a Usuarios", () => {
    render(<MemoryRouter><NoRatingGroups isAdmin /></MemoryRouter>);
    expect(screen.getByText("No puedes poner notas todavía")).toBeTruthy();
    expect(screen.getByText(/no da permiso/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ir a Usuarios" }).getAttribute("href")).toBe("/app/usuarios");
    expect(screen.getByRole("link", { name: "Volver al ranking" }).getAttribute("href")).toBe("/app/ranking");
  });

  it("a un entrenador no le manda a Usuarios (no puede entrar)", () => {
    render(<MemoryRouter><NoRatingGroups isAdmin={false} /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: "Ir a Usuarios" })).toBeNull();
    expect(screen.getByRole("link", { name: "Volver al ranking" })).toBeTruthy();
  });

  it("la pantalla enseña la explicación en vez de redirigir cuando no hay grupos", async () => {
    await draw(<RatingSheetPage onAccessLost={vi.fn()} user={{ role: "admin", coached_team_ids: [] }} />);
    expect(api.listRankingGroups).toHaveBeenCalled();
    expect(screen.getByTestId("no-rating-groups")).toBeTruthy();
  });
});

describe("Quien no es del personal abre las notas a mano", () => {
  const open = (user) =>
    draw(
      <Routes>
        <Route path="/app/ranking/notas" element={<RatingSheetPage onAccessLost={vi.fn()} user={user} />} />
        <Route path="/app/ranking" element={<RankingPage user={user} onAccessLost={vi.fn()} />} />
      </Routes>,
      "/app/ranking/notas",
    );

  it.each(["jugador", "familia"])("%s vuelve al ranking con un aviso corto, sin pedir los equipos de notas", async (role) => {
    vi.mocked(api.listRankingGroups).mockClear();
    await open({ id: "u1", role, team_id: "a", coached_team_ids: [] });
    expect(screen.getByText(NOTES_ONLY_FOR_COACHES)).toBeTruthy();
    expect(screen.queryByTestId("no-rating-groups")).toBeNull();
    expect(screen.queryByText(/No puedes poner notas/)).toBeNull();
    // Nada que dé a entender que más adelante podrá entrar.
    expect(screen.queryByText(/Cuando el club prepare/)).toBeNull();
    expect(screen.queryByText(/aparecerá aquí/)).toBeNull();
    // Solo se pidieron los grupos del ranking (una vez, por el ranking), no los de poner notas dos veces.
    expect(api.listRankingGroups).toHaveBeenCalledTimes(1);
  });

  it.each([["entrenador"], ["admin"]])("%s no es rebotado: ve su pantalla de notas, sin el aviso", async (role) => {
    await open({ id: "u1", role, team_id: null, coached_team_ids: [] });
    expect(screen.queryByText(NOTES_ONLY_FOR_COACHES)).toBeNull();
    expect(screen.getByTestId("no-rating-groups")).toBeTruthy();
  });
});

describe("Menú «Notas del ranking»", () => {
  it.each([
    [{ role: "entrenador", coached_team_ids: ["a"] }, true],
    [{ role: "entrenador", coached_team_ids: [] }, true],
    [{ role: "admin", coached_team_ids: ["a"] }, true],
    [{ role: "admin", coached_team_ids: [] }, false],
    [{ role: "admin" }, false],
    [{ role: "jugador", coached_team_ids: ["a"] }, false],
  ])("%j → %s", (user, expected) => expect(canRateNotes(user)).toBe(expected));
});
