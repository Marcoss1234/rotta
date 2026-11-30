import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AnnouncementComposer from "@/app/components/AnnouncementComposer.jsx";
import AnnouncementPopup from "@/app/components/AnnouncementPopup.jsx";
import * as api from "@/app/api.js";

vi.mock("@/app/api.js", () => ({
  sendAnnouncement: vi.fn(),
  listSentAnnouncements: vi.fn(),
  deleteAnnouncement: vi.fn(),
}));

const announcement = {
  id: "a1",
  team_id: "femenino",
  team_name: "Club Senior Femenino",
  text: "Mañana traed el uniforme blanco",
  created_at: new Date().toISOString(),
  author: { id: "u1", name: "Javier Ortega", picture: "", character: null, height_cm: null },
};

describe("AnnouncementPopup", () => {
  it("enseña quién lo manda, a qué equipo y el texto, y se cierra con «Cerrar»", () => {
    const onClose = vi.fn();
    render(<AnnouncementPopup announcement={announcement} onClose={onClose} />);
    expect(screen.getByRole("heading", { name: "Mensaje de Javier" })).toBeTruthy();
    expect(screen.getByText(/Senior Femenino/)).toBeTruthy();
    // Para quien usa lector de pantalla, el texto entero está desde el principio.
    expect(screen.getByRole("status").textContent).toContain("Mañana traed el uniforme blanco");
    expect(screen.getByRole("button", { name: /Otra vez/ })).toBeTruthy();
    // Hay dos botones «Cerrar» (la X de arriba y el de abajo): se prueba el de abajo.
    const buttons = screen.getAllByRole("button", { name: "Cerrar" });
    fireEvent.click(buttons[buttons.length - 1]);
    expect(onClose).toHaveBeenCalled();
  });

  it("la X de arriba también lo cierra", () => {
    const onClose = vi.fn();
    render(<AnnouncementPopup announcement={announcement} onClose={onClose} />);
    // Hay dos botones «Cerrar» (la X y el de abajo): los dos cierran.
    const buttons = screen.getAllByRole("button", { name: "Cerrar" });
    expect(buttons.length).toBe(2);
    fireEvent.click(buttons[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

const SENT = { ...announcement, id: "n1", text: "Entreno cancelado" };

describe("AnnouncementComposer", () => {
  const teams = [
    { id: "femenino", name: "Club Senior Femenino" },
    { id: "masculino", name: "Club Senior Masculino" },
  ];
  beforeEach(() => {
    vi.clearAllMocks();
    api.listSentAnnouncements.mockResolvedValue([]);
    api.sendAnnouncement.mockResolvedValue({ id: "n1" });
  });

  it("un entrenador solo puede escribir a sus equipos", async () => {
    const coach = { role: "entrenador", team_id: "femenino", coached_team_ids: ["femenino"] };
    await act(async () => render(<AnnouncementComposer user={coach} teams={teams} defaultTeamId="femenino" onClose={() => {}} />));
    // Un solo equipo: no hay desplegable, solo el nombre.
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText(/Para: Club Senior Femenino/)).toBeTruthy();
  });

  it("el administrador elige entre todos los equipos y envía el texto", async () => {
    const admin = { role: "admin", team_id: null, coached_team_ids: [] };
    await act(async () => render(<AnnouncementComposer user={admin} teams={teams} defaultTeamId="femenino" onClose={() => {}} />));
    expect(screen.getAllByRole("option")).toHaveLength(2);
    const send = screen.getByRole("button", { name: "Enviar mensaje" });
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "masculino" } });
    fireEvent.change(screen.getByLabelText("Mensaje"), { target: { value: "  Hay que traer agua " } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Enviar mensaje" })));
    await waitFor(() => expect(api.sendAnnouncement).toHaveBeenCalledWith("masculino", "Hay que traer agua"));
    expect(await screen.findByText(/¡Enviado!/)).toBeTruthy();
  });

  it("al tocar un enviado se abre la misma ventana que ve el equipo", async () => {
    api.listSentAnnouncements.mockResolvedValue([SENT]);
    const admin = { role: "admin", team_id: null, coached_team_ids: [] };
    await act(async () => render(<AnnouncementComposer user={admin} teams={teams} defaultTeamId="femenino" onClose={() => {}} />));
    await act(async () => fireEvent.click(await screen.findByRole("button", { name: /Ver cómo lo ve el equipo: Entreno cancelado/ })));
    expect(await screen.findByRole("heading", { name: "Mensaje de Javier" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Otra vez/ })).toBeTruthy();
  });

  it("se pueden retirar los enviados", async () => {
    api.listSentAnnouncements.mockResolvedValue([SENT]);
    api.deleteAnnouncement.mockResolvedValue(null);
    const admin = { role: "admin", team_id: null, coached_team_ids: [] };
    await act(async () => render(<AnnouncementComposer user={admin} teams={teams} defaultTeamId="femenino" onClose={() => {}} />));
    expect(await screen.findByText("Entreno cancelado")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Retirar este mensaje" })));
    await waitFor(() => expect(api.deleteAnnouncement).toHaveBeenCalledWith("n1"));
    await waitFor(() => expect(screen.queryByText("Entreno cancelado")).toBeNull());
  });
});
