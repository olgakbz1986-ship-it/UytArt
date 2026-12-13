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

  it("defines fileRequired for all types with correct distribution", () => {
    const typeNames = Object.keys(catalog.types);
    
    for (const type of typeNames) {
      expect(catalog.types[type]).toHaveProperty("fileRequired");
      expect(typeof catalog.types[type].fileRequired).toBe("boolean");
    }

    const requiredTypes = typeNames.filter((type) => catalog.types[type].fileRequired === true);
    const optionalTypes = typeNames.filter((type) => catalog.types[type].fileRequired === false);

    expect(requiredTypes).toHaveLength(6);
    expect(optionalTypes).toHaveLength(7);

    expect(requiredTypes).toEqual(
      expect.arrayContaining(["site", "3d_model", "software", "game", "music", "book"])
    );
    expect(optionalTypes).toEqual(
      expect.arrayContaining(["prompt", "skill", "agent", "subscription", "graphics", "course", "ecosystem"])
    );
  });

  it("has upload limit of 500 MiB", () => {
    expect(catalog.limits.uploadBytes).toBe(524288000);
  });
});
