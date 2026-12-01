import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import UserDialog from "@/app/components/UserDialog.jsx";

const TEAMS = [{ id: "femenino", name: "Club Senior Femenino" }];
const USER = { id: "u1", name: "Dreaj", username: "dreah", status: "approved", role: "admin", team_id: null, coached_team_ids: [], also_plays: false, match_editor: false };

const setup = (props = {}) => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<UserDialog user={USER} isSelf={false} teams={TEAMS} onSave={onSave} onCreateTemporaryPassword={vi.fn()} onClose={vi.fn()} {...props} />);
  return { onSave };
};

describe("UserDialog: nombre", () => {
  it("quien no puede gestionar no ve el campo del nombre", () => {
    setup({ canManage: false });
    expect(screen.queryByLabelText("Nombre")).toBeNull();
  });

  it("quien puede cambia el nombre, sin cambios no se guarda y se manda recortado; ya no hay regalos", async () => {
    const { onSave } = setup({ canManage: true });
    expect(screen.queryByTestId("gifts")).toBeNull();
    expect(screen.getByRole("button", { name: "Guardar" }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: " Dreah " } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Guardar" })));
    expect(onSave).toHaveBeenCalledWith({ name: "Dreah" });
  });
});
