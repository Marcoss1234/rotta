import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/app/api.js", () => ({ deleteAccount: vi.fn() }));
vi.mock("@/app/pages/ConsentPage.jsx", () => ({ default: () => null }));
import * as api from "@/app/api.js";
import PrivacyCard from "./PrivacyCard.jsx";

const fail = (status, message = "x") => Object.assign(new Error(message), { status });
const user = { consent: { adult: true, photos: true } };

async function openAndConfirm() {
  const onSignedOut = vi.fn();
  render(<PrivacyCard user={user} onUserChanged={vi.fn()} onSignedOut={onSignedOut} />);
  fireEvent.click(screen.getByRole("button", { name: /Borrar mi cuenta/ }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "borrar" } });
  return onSignedOut;
}
const press = (name) => act(async () => fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => vi.clearAllMocks());

describe("PrivacyCard: borrar la cuenta", () => {
  it("si va bien, cierra la sesión", async () => {
    api.deleteAccount.mockResolvedValue(null);
    const onSignedOut = await openAndConfirm();
    await press("Borrar para siempre");
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it.each([500, 0])("si falla el servidor (%s), explica que quedó incompleto y deja reintentar", async (status) => {
    api.deleteAccount.mockRejectedValueOnce(fail(status)).mockResolvedValueOnce(null);
    const onSignedOut = await openAndConfirm();
    await press("Borrar para siempre");
    expect(screen.getByText(/El borrado no se ha completado/)).toBeTruthy();
    expect(screen.getByText(/tu cuenta sigue existiendo/)).toBeTruthy();
    expect(onSignedOut).not.toHaveBeenCalled();
    await press("Reintentar el borrado");
    expect(api.deleteAccount).toHaveBeenCalledTimes(2);
    expect(onSignedOut).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/El borrado no se ha completado/)).toBeNull();
  });

  it("si la sesión ya se cerró a medias, explica y lleva a entrar otra vez sin volver a borrar", async () => {
    api.deleteAccount.mockRejectedValue(fail(401, "Inicia sesión"));
    const onSignedOut = await openAndConfirm();
    await press("Borrar para siempre");
    expect(screen.getByText(/El borrado quedó a medias y tu sesión se ha cerrado/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Borrar para siempre" })).toBeNull();
    await press("Entrar de nuevo");
    expect(onSignedOut).toHaveBeenCalledTimes(1);
    expect(api.deleteAccount).toHaveBeenCalledTimes(1);
  });

  it("un rechazo normal (409) enseña el mensaje del servidor, sin hablar de borrado incompleto", async () => {
    api.deleteAccount.mockRejectedValue(fail(409, "El administrador principal no se puede borrar desde la app"));
    await openAndConfirm();
    await press("Borrar para siempre");
    expect(screen.getByText("El administrador principal no se puede borrar desde la app")).toBeTruthy();
    expect(screen.queryByText(/no se ha completado/)).toBeNull();
    expect(screen.getByRole("button", { name: "Borrar para siempre" })).toBeTruthy();
  });

  it.each([
    [500, /El borrado no se ha completado/, "Reintentar el borrado"],
    [401, /El borrado quedó a medias/, "Entrar de nuevo"],
    [409, /El administrador principal/, null],
  ])("«Cancelar» tras un error %s limpia el aviso y el botón, y al reabrir el panel no queda nada antiguo", async (status, notice, oldButton) => {
    api.deleteAccount.mockRejectedValue(fail(status, "El administrador principal no se puede borrar desde la app"));
    await openAndConfirm();
    await press("Borrar para siempre");
    expect(screen.getByText(notice)).toBeTruthy();
    if (oldButton) expect(screen.getByRole("button", { name: oldButton })).toBeTruthy();

    await press("Cancelar");
    fireEvent.click(screen.getByRole("button", { name: /Borrar mi cuenta/ }));

    expect(screen.queryByText(notice)).toBeNull();
    expect(screen.queryByRole("button", { name: "Reintentar el borrado" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Entrar de nuevo" })).toBeNull();
    expect(screen.getByRole("textbox").value).toBe("");
    expect(screen.getByRole("button", { name: "Borrar para siempre" }).disabled).toBe(true);
  });
});
