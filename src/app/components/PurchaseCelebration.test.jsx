import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PurchaseCelebration from "@/app/components/PurchaseCelebration.jsx";

describe("PurchaseCelebration", () => {
  it("sin celebración no pinta nada", () => {
    const { container } = render(<PurchaseCelebration celebration={null} />);
    expect(container.firstChild).toBeNull();
  });

  it("al comprar dice «¡Es tuyo!» con el nombre, y lo anuncia a los lectores de pantalla", () => {
    render(<PurchaseCelebration celebration={{ key: 1, name: "Diadema de estrellas", star: true, gift: false }} />);
    expect(screen.getByRole("status").textContent).toBe("¡Diadema de estrellas conseguido!");
    expect(screen.getByText("¡Es tuyo!")).toBeTruthy();
    expect(screen.getByText("Diadema de estrellas")).toBeTruthy();
    // Lo de estrellas salen estrellas; hay un buen puñado de partículas.
    expect(document.querySelectorAll(".buy-particle polygon").length).toBeGreaterThan(20);
  });

  it("un regalo reclamado lo dice, y lo que no es de estrellas mezcla confeti", () => {
    render(<PurchaseCelebration celebration={{ key: 2, name: "Camiseta Club Oro", star: false, gift: true }} />);
    expect(screen.getByText("¡Regalo reclamado!")).toBeTruthy();
    expect(document.querySelectorAll(".buy-particle polygon").length).toBeGreaterThan(0);
    expect(document.querySelectorAll(".buy-particle > span").length).toBeGreaterThan(0);
  });
});
