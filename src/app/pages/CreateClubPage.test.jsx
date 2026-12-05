import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/app/api.js", () => ({ registerClub: vi.fn() }));
vi.mock("@/app/clubIdentity.js", () => ({
  ROTTA: { name: "Rotta", crest: "/rotta-logo.svg" },
  useClubIdentity: () => ({ name: "Otro Club", crest: "/escudo.png", custom: { name: true, crest: true } }),
}));
import * as api from "@/app/api.js";
import CreateClubPage, { accountProblems, clubProblems } from "./CreateClubPage.jsx";

const apiError = (message, status) => Object.assign(new Error(message), { status });
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = async (name) => act(async () => fireEvent.click(screen.getByRole("button", { name })));

function fillAccount(extra = {}) {
  type("Código de invitación", extra.code ?? "ABCD-EFGH-IJKL-MNOP");
  type("Nombre y apellidos", "Lucía Prueba");
  type("Usuario", "lucia");
  type(/^Contraseña/, "Clave-segura-9-x");
  type("Correo de contacto", "lucia@clubprueba.es");
}

const setup = () => {
  const goTo = vi.fn();
  render(<CreateClubPage goTo={goTo} />);
  return { goTo };
};

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/app/crear-club");
});

describe("reglas de los campos", () => {
  it("cuenta: avisa de cada campo y acepta unos datos buenos", () => {
    const bad = accountProblems({ code: "", name: "L", username: "A b", email: "nada", password: "corta" });
    expect(Object.keys(bad).sort()).toEqual(["code", "email", "name", "password", "username"]);
    expect(accountProblems({ code: "ABCD-EFGH-IJKL-MNOP", name: "Lucía Prueba", username: "lucia", email: "l@club.es", password: "Clave-segura-9-x" })).toEqual({});
    expect(accountProblems({ code: "ABCDEFGH", name: "Lu Ci", username: "lucia", email: "l@club.es", password: "xxLUCIAxx" }).password).toMatch(/usuario/);
  });
  it("club: nombre, dirección opcional y condiciones", () => {
    expect(Object.keys(clubProblems({ clubName: "", address: "Mal Sitio", accepts: false })).sort()).toEqual(["accepts", "address", "clubName"]);
    expect(clubProblems({ clubName: "C.V. Costa Azul", address: "", accepts: true })).toEqual({});
    expect(clubProblems({ clubName: "C.V. Costa Azul", address: "costa-azul", accepts: true })).toEqual({});
  });
});

describe("Crear un club (pasos 1 y 2)", () => {
  it("usa la marca de Rotta aunque el móvil recuerde otro club, y dice la verdad sobre el correo", () => {
    setup();
    expect(screen.getAllByText("Rotta").length).toBeGreaterThan(0);
    expect(screen.queryByText("Otro Club")).toBeNull();
    expect(screen.getByText(/no se envían correos ni sirve para recuperar la cuenta/)).toBeTruthy();
    expect(screen.getByText("Paso 1 de 4", { exact: false })).toBeTruthy();
  });

  it("siguiente sin rellenar: avisa en cada campo, el foco va al primero y no llama al servidor", async () => {
    setup();
    await click("Siguiente");
    expect(screen.getByText("Escribe el código que te han dado")).toBeTruthy();
    expect(screen.getByText("Escribe tu nombre y apellidos")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Código de invitación"));
    expect(api.registerClub).not.toHaveBeenCalled();
  });

  it("el código del enlace ya viene puesto", () => {
    window.history.replaceState(null, "", "/app/crear-club?codigo=ZZZZ-YYYY-XXXX-WWWW");
    setup();
    expect(screen.getByLabelText("Código de invitación").value).toBe("ZZZZ-YYYY-XXXX-WWWW");
  });

  it("recorrido completo: crea el club, recuerda su dirección y entra en él", async () => {
    api.registerClub.mockResolvedValue({ club: { slug: "costa-azul", name: "C.V. Costa Azul" }, user: {} });
    const { goTo } = setup();
    fillAccount();
    await click("Siguiente");
    expect(screen.getByText("Paso 2 de 4", { exact: false })).toBeTruthy();
    // Sin aceptar las condiciones no se crea.
    type("Nombre del club", "C.V. Costa Azul");
    await click("Crear mi club");
    expect(screen.getByText("Tienes que aceptar las condiciones para crear el club")).toBeTruthy();
    expect(api.registerClub).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox"));
    await click("Crear mi club");
    expect(api.registerClub).toHaveBeenCalledWith({
      code: "ABCD-EFGH-IJKL-MNOP", club_name: "C.V. Costa Azul", slug: undefined, name: "Lucía Prueba", username: "lucia",
      password: "Clave-segura-9-x", email: "lucia@clubprueba.es", accepts_terms: true,
    });
    expect(window.localStorage.getItem("rotta-club")).toBe("costa-azul");
    expect(window.sessionStorage.getItem("rotta-alta-borrador")).toBeNull();
    expect(goTo).toHaveBeenCalledWith("/app?club=costa-azul");
  });

  it("con dirección propia, la manda; la contraseña no se guarda en el borrador", async () => {
    api.registerClub.mockResolvedValue({ club: { slug: "costa", name: "X" }, user: {} });
    setup();
    fillAccount();
    expect(window.sessionStorage.getItem("rotta-alta-borrador")).not.toContain("Clave-segura");
    await click("Siguiente");
    type("Nombre del club", "Costa");
    type(/Dirección del club/, "costa");
    fireEvent.click(screen.getByRole("checkbox"));
    await click("Crear mi club");
    expect(api.registerClub.mock.calls[0][0].slug).toBe("costa");
  });

  it("código malo: vuelve al paso 1 con el aviso en el código y sin perder lo escrito", async () => {
    api.registerClub.mockRejectedValue(apiError("Ese código no es válido o ya no se puede usar", 403));
    setup();
    fillAccount();
    await click("Siguiente");
    type("Nombre del club", "Costa");
    fireEvent.click(screen.getByRole("checkbox"));
    await click("Crear mi club");
    expect(screen.getByText("Paso 1 de 4", { exact: false })).toBeTruthy();
    expect(screen.getByText("Ese código no es válido o ya no se puede usar")).toBeTruthy();
    expect(screen.getByLabelText("Usuario").value).toBe("lucia");
  });

  it("dirección ocupada: se queda en el paso 2 con el aviso en la dirección", async () => {
    api.registerClub.mockRejectedValue(apiError("Esa dirección ya está en uso: elige otra", 409));
    setup();
    fillAccount();
    await click("Siguiente");
    type("Nombre del club", "Costa");
    fireEvent.click(screen.getByRole("checkbox"));
    await click("Crear mi club");
    expect(screen.getByText("Paso 2 de 4", { exact: false })).toBeTruthy();
    expect(screen.getByText("Esa dirección ya está en uso: elige otra")).toBeTruthy();
    // Y se puede volver a intentar (el botón no se queda bloqueado).
    expect(screen.getByRole("button", { name: "Crear mi club" }).disabled).toBe(false);
  });

  it("demasiados intentos o sin conexión: mensaje claro y se puede reintentar", async () => {
    api.registerClub.mockRejectedValue(apiError("No se ha podido conectar con el servidor", 0));
    setup();
    fillAccount();
    await click("Siguiente");
    type("Nombre del club", "Costa");
    fireEvent.click(screen.getByRole("checkbox"));
    await click("Crear mi club");
    expect(screen.getByText("No se ha podido conectar con el servidor")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Crear mi club" }).disabled).toBe(false);
  });

  it("si se recarga a medias, lo escrito vuelve (menos la contraseña)", () => {
    const first = render(<CreateClubPage goTo={vi.fn()} />);
    fillAccount();
    first.unmount();
    render(<CreateClubPage goTo={vi.fn()} />);
    expect(screen.getByLabelText("Usuario").value).toBe("lucia");
    expect(screen.getByLabelText("Correo de contacto").value).toBe("lucia@clubprueba.es");
    expect(screen.getByLabelText(/^Contraseña/).value).toBe("");
  });
});
