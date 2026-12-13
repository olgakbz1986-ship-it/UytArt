import { describe, expect, it } from "vitest";
import catalog from "../../shared/digital-catalog.json";
import { ALLOWED_FILE_FORMATS, getCategoriesByType, getTypeFromCategory } from "../../src/types/digital";
import serverFormats from "../../server/digital-formats.cjs";

describe("digital catalog contract", () => {
  it("defines and validates all thirteen product types from one catalog", () => {
    const typeNames = Object.keys(catalog.types).sort();
    expect(typeNames).toHaveLength(13);
    expect(Object.keys(ALLOWED_FILE_FORMATS).sort()).toEqual(typeNames);
    expect(Object.keys(serverFormats.formats).sort()).toEqual(typeNames);

    for (const type of typeNames) {
      expect(serverFormats.formats[type]).toEqual(ALLOWED_FILE_FORMATS[type]);
      expect(getCategoriesByType(type as keyof typeof catalog.types).length).toBeGreaterThan(0);
    }
  });

  it("does not guess between types sharing a category", () => {
    expect(getTypeFromCategory("ai_agents")).toBeNull();
    expect(getTypeFromCategory("ai_agents", "skill")).toBe("skill");
    expect(getTypeFromCategory("ai_agents", "site")).toBeNull();
    expect(getTypeFromCategory("models_3d")).toBe("3d_model");
  });
});
