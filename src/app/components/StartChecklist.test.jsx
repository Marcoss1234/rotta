import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/app/api.js", () => ({ getClubStructure: vi.fn(), listUsers: vi.fn(), saveOnboarding: vi.fn() }));
const identity = { name: "C.V. Costa Azul", crest: "/rotta-logo.svg", custom: { name: true, crest: false } };
vi.mock("@/app/clubIdentity.js", () => ({ useClubIdentity: () => identity }));
import * as api from "@/app/api.js";
import StartChecklist, { checklistSteps } from "./StartChecklist.jsx";

const session = (days = [1], start = null, end = null) => [{ days, start, end }];
const team = (id, schedule = session()) => ({ id, name: id, category: "senior", gender: "femenino", letter: null, beach: false, best_of: 5, match_phrase: null, schedule });
const NEUTRAL = { teams: [{ ...team("equipo"), category: null, gender: null }], groups: [], shared_matches: [] };
const STRUCTURE = { teams: [team("a"), team("b")], groups: [], shared_matches: [] };
const ADMIN = { id: "u1", status: "approved", role: "admin", coached_team_ids: [] };
const coach = { id: "u2", status: "approved", role: "entrenador", coached_team_ids: ["a", "b"] };
const base = { structure: STRUCTURE, users: [ADMIN], hasCrest: false, inviteShared: false, userId: "u1" };
const byId = (steps) => Object.fromEntries(steps.map((step) => [step.id, step]));

describe("checklistSteps: se marca con los datos reales", () => {
  it("un club recién creado: solo los equipos están hechos", () => {
    const steps = byId(checklistSteps(base));
    expect(Object.keys(steps)).toEqual(["crest", "teams", "schedule", "coaches", "invite"]);
    expect(steps.teams.done).toBe(true);
    expect([steps.crest, steps.schedule, steps.coaches, steps.invite].map((step) => step.done)).toEqual([false, false, false, false]);
  });

  it("sin equipos elegidos (estructura neutra) no cuenta como hecho", () => {
    expect(byId(checklistSteps({ ...base, structure: NEUTRAL })).teams.done).toBe(false);
  });

  it("el escudo, las horas, los entrenadores y la invitación", () => {
    const withTimes = { teams: [team("a", session([1], "19:00", "20:30")), team("b", session([2], "20:30", "22:00"))], groups: [], shared_matches: [] };
    const steps = byId(checklistSteps({ structure: withTimes, users: [ADMIN, coach], hasCrest: true, inviteShared: false, userId: "u1" }));
    expect(steps.crest.done && steps.schedule.done && steps.coaches.done).toBe(true);
    // Hay otra persona con cuenta.
    expect(steps.invite.done).toBe(true);
  });

  it("solo una hora sin la otra no cuenta; un entrenador sin aprobar o sin ese equipo no cuenta", () => {
    const half = { teams: [team("a", session([1], "19:00", null))], groups: [], shared_matches: [] };
    expect(byId(checklistSteps({ ...base, structure: half })).schedule.done).toBe(false);
    const pending = { ...coach, status: "pending" };
    expect(byId(checklistSteps({ ...base, users: [ADMIN, pending] })).coaches.done).toBe(false);
    expect(byId(checklistSteps({ ...base, users: [ADMIN, { ...coach, coached_team_ids: ["a"] }] })).coaches.detail).toBe("1 equipo sin entrenador");
  });

  it("copiar o compartir un enlace solo cuenta como invitaciones preparadas, sin decir que alguien las ha recibido", () => {
    const invite = byId(checklistSteps({ ...base, inviteShared: true })).invite;
    expect(invite.title).toBe("Invitaciones preparadas");
    expect(invite.done).toBe(true);
    expect(invite.detail).toBe("Enlaces copiados o compartidos; aún no ha entrado nadie");
    expect(byId(checklistSteps(base)).invite.detail).toBe("Aún no has copiado ni compartido ningún enlace");
    expect(byId(checklistSteps({ ...base, users: [ADMIN, coach] })).invite.detail).toBe("Ya hay gente con cuenta o con solicitud");
  });
});

async function renderList(onboarding = { done: true, step: 4, invite_shared: false, checklist_closed: false }, extra = {}) {
  const onDismiss = vi.fn();
  api.getClubStructure.mockResolvedValue(extra.structure ?? STRUCTURE);
  api.listUsers.mockResolvedValue(extra.users ?? [ADMIN]);
  const onChange = vi.fn();
  await act(async () => {
    render(<MemoryRouter><StartChecklist userId="u1" onboarding={onboarding} onChange={onChange} onAccessLost={vi.fn()} reopened={extra.reopened} onDismiss={onDismiss} /></MemoryRouter>);
  });
  return { onChange, onDismiss };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.saveOnboarding.mockImplementation(async (changes) => ({ step: 4, done: true, invite_shared: false, checklist_closed: false, ...changes }));
});

describe("StartChecklist", () => {
  it("enseña el avance y cada paso pendiente con su botón directo", async () => {
    await renderList();
    expect(screen.getByText("1 de 5 pasos hechos")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Poner el escudo/ }).getAttribute("href")).toBe("/app/perfil");
    expect(screen.getByRole("link", { name: /Poner horarios/ }).getAttribute("href")).toBe("/app/equipos");
    expect(screen.getByRole("link", { name: /Asignar/ }).getAttribute("href")).toBe("/app/usuarios");
    expect(screen.getByRole("button", { name: /Compartir enlaces/ })).toBeTruthy();
    expect(screen.getByTestId("checklist-teams").getAttribute("data-done")).toBe("true");
  });

  it("la X la cierra y lo apunta en el servidor", async () => {
    const { onChange } = await renderList();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cerrar la lista de inicio" })));
    expect(api.saveOnboarding).toHaveBeenCalledWith({ checklist_closed: true });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ checklist_closed: true }));
  });

  it("compartir enlaces abre los de cada equipo y apunta que ya se ha invitado", async () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue() } });
    const { onChange } = await renderList();
    fireEvent.click(screen.getByRole("button", { name: /Compartir enlaces/ }));
    expect(screen.getByTestId("invite-link-a")).toBeTruthy();
    expect(screen.getByTestId("invite-link-b")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copiar enlace de a" })));
    expect(api.saveOnboarding).toHaveBeenCalledWith({ invite_shared: true });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ invite_shared: true }));
  });

  it("completada, desaparece sola y se cierra para siempre", async () => {
    const full = { teams: [team("a", session([1], "19:00", "20:30"))], groups: [], shared_matches: [] };
    identity.custom = { name: true, crest: true };
    const { onChange } = await renderList(undefined, { structure: full, users: [ADMIN, { ...coach, coached_team_ids: ["a"] }] });
    identity.custom = { name: true, crest: false };
    expect(screen.queryByTestId("start-checklist")).toBeNull();
    expect(api.saveOnboarding).toHaveBeenCalledWith({ checklist_closed: true });
    expect(onChange).toHaveBeenCalled();
  });

  it("reabierta y completa: se queda visible, no escribe en el servidor y la X solo la esconde", async () => {
    const full = { teams: [team("a", session([1], "19:00", "20:30"))], groups: [], shared_matches: [] };
    identity.custom = { name: true, crest: true };
    const closed = { done: true, step: 4, invite_shared: true, checklist_closed: true };
    const { onChange, onDismiss } = await renderList(closed, { structure: full, users: [ADMIN, { ...coach, coached_team_ids: ["a"] }], reopened: true });
    identity.custom = { name: true, crest: false };
    expect(screen.getByTestId("start-checklist")).toBeTruthy();
    expect(screen.getByText("Todo listo: 5 de 5 pasos hechos")).toBeTruthy();
    expect(api.saveOnboarding).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cerrar la lista de inicio" })));
    expect(onDismiss).toHaveBeenCalled();
    expect(api.saveOnboarding).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("si no se pueden leer los datos, no enseña nada ni rompe", async () => {
    api.getClubStructure.mockRejectedValue(Object.assign(new Error("x"), { status: 500 }));
    api.listUsers.mockResolvedValue([ADMIN]);
    await act(async () => {
      render(<MemoryRouter><StartChecklist userId="u1" onboarding={{ done: true, step: 4, invite_shared: false, checklist_closed: false }} onChange={vi.fn()} /></MemoryRouter>);
    });
    expect(screen.queryByTestId("start-checklist")).toBeNull();
  });
});
