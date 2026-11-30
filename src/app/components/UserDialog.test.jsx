import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import UserDialog from "@/app/components/UserDialog.jsx";

const TEAMS = [{ id: "femenino", name: "Club Senior Femenino" }];
const USER = { id: "u1", name: "Dreaj", username: "dreah", status: "approved", role: "admin", team_id: null, coached_team_ids: [], also_plays: false, match_editor: false };

const setup = (props = {}) => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onGift = vi.fn().mockResolvedValue({ gifted: 6, already_owned: 0 });
  render(<UserDialog user={USER} isSelf={false} teams={TEAMS} onSave={onSave} onGift={onGift} onCreateTemporaryPassword={vi.fn()} onClose={vi.fn()} {...props} />);
  return { onSave, onGift };
};

describe("UserDialog: nombre y regalos", () => {
  it("un administrador que no es el principal no ve el nombre ni los regalos, y se le explica por qué", () => {
    setup({ canManage: false });
    expect(screen.queryByLabelText("Nombre")).toBeNull();
    expect(screen.queryByTestId("gifts")).toBeNull();
    expect(screen.getByTestId("manage-note").textContent).toMatch(/administrador principal/);
  });

  it("el principal cambia el nombre y regala las estrellas", async () => {
    const { onSave, onGift } = setup({ canManage: true });
    expect(screen.queryByTestId("manage-note")).toBeNull();
    // El regalo: no se le da nada, se deja para que lo reclame.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Regalar todo lo de estrellas" })));
    expect(onGift).toHaveBeenCalledWith("estrellas");
    expect(screen.getByText(/6 objetos/)).toBeTruthy();
    // El nombre: sin cambios no se puede guardar; con el cambio se manda recortado.
    expect(screen.getByRole("button", { name: "Guardar" }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: " Dreah " } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Guardar" })));
    expect(onSave).toHaveBeenCalledWith({ name: "Dreah" });
  });
});
