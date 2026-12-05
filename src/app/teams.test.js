import { afterEach, describe, expect, it, vi } from "vitest";
import example from "../../tools/estructura-ejemplo.json";
import { applyStructure, groupOfTeam, isNeutralStructure, loadClubStructure, ownGroupOf, teamNameOf } from "./teams.js";

describe("grupo del ranking por defecto", () => {
  it("con los equipos de serie: el de su equipo (la Escuela junta dos)", () => {
    expect(ownGroupOf({ team_id: "masculino" })).toBe("masculino");
    expect(ownGroupOf({ team_id: "escuela-mj" })).toBe("escuela");
    expect(groupOfTeam("playa")).toBeNull();
    expect(ownGroupOf({ team_id: "playa" })).toBeNull();
  });

  it("un entrenador sin equipo: el del primer equipo que entrena", () => {
    expect(ownGroupOf({ team_id: null, coached_team_ids: ["playa", "escuela-lm"] })).toBe("escuela");
    expect(ownGroupOf({})).toBeNull();
  });

  describe("con los equipos de otro club", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("no supone nombres: un jugador del Alevín B abre el grupo Alevín", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => example })));
      await loadClubStructure();
      expect(ownGroupOf({ team_id: "alevin-b" })).toBe("alevin");
      expect(ownGroupOf({ team_id: "senior" })).toBe("senior");
      expect(ownGroupOf({ team_id: "escuela-mj" })).toBeNull();
    });
  });
});

describe("estructura neutra y nombres", () => {
  const neutral = { teams: [{ id: "equipo", name: "Primer equipo", category: null, gender: null, schedule: [{ days: [1, 3], start: null, end: null }] }], shared_matches: [], groups: [] };
  it("un club sin equipos elegidos tiene la estructura neutra; con categoría o más equipos, no", () => {
    expect(isNeutralStructure(neutral)).toBe(true);
    expect(isNeutralStructure({ ...neutral, teams: [{ ...neutral.teams[0], category: "senior" }] })).toBe(false);
    expect(isNeutralStructure({ ...neutral, teams: [...neutral.teams, { ...neutral.teams[0], id: "otro" }] })).toBe(false);
  });
  it("el nombre de un equipo, o null si ya no existe", () => {
    applyStructure(neutral);
    expect(teamNameOf("equipo")).toBe("Primer equipo");
    expect(teamNameOf("nada")).toBeNull();
  });
});
