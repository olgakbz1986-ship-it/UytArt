import { describe, it, expect } from "vitest";
import {
  validate,
  SELLER_PROFILE_PATCH,
  SELLER_LEGAL_INFO_PATCH,
} from "../../server/validators.cjs";

describe("SELLER_PROFILE_PATCH", () => {
  it("принимает полный профиль с витриной и настройками доставки", () => {
    const result = validate(SELLER_PROFILE_PATCH, {
      shopName: "Мастерская",
      masterAvatar: "data:image/png;base64,abc",
      shopLogo: "data:image/png;base64,xyz",
      productionGallery: ["image-1", "image-2"],
      videoTourUrl: "https://example.com/tour.mp4",
      categories: ["Мебель", "Декор"],
      deliverySettings: {
        hasInstallation: true,
        installationTimeHours: 4,
        deliveryCost: 1500,
        nextAvailableDate: "2026-12-20",
        blockedDates: ["2026-12-25"],
      },
      isMaster: true,
      acceptsCustomOrders: false,
    });

    expect(result.ok).toBe(true);
  });

  it("отклоняет дату блокировки неверного формата", () => {
    const result = validate(SELLER_PROFILE_PATCH, {
      deliverySettings: {
        hasInstallation: false,
        installationTimeHours: 0,
        deliveryCost: 0,
        nextAvailableDate: "",
        blockedDates: ["25.12.2026"],
      },
    });

    expect(result.ok).toBe(false);
  });

  it("отклоняет отрицательную стоимость доставки", () => {
    const result = validate(SELLER_PROFILE_PATCH, {
      deliverySettings: {
        hasInstallation: false,
        installationTimeHours: 0,
        deliveryCost: -100,
        nextAvailableDate: "",
        blockedDates: [],
      },
    });

    expect(result.ok).toBe(false);
  });

  it("отклоняет неверный тип boolean", () => {
    const result = validate(SELLER_PROFILE_PATCH, {
      isMaster: "true",
    });

    expect(result.ok).toBe(false);
  });

  it("отклоняет более шести фотографий галереи", () => {
    const result = validate(SELLER_PROFILE_PATCH, {
      productionGallery: Array(7).fill("image"),
    });

    expect(result.ok).toBe(false);
  });

  it("отклоняет некорректный slug", () => {
    const result = validate(SELLER_PROFILE_PATCH, {
      slug: "мой магазин!",
    });

    expect(result.ok).toBe(false);
  });

  it("отклоняет пустой PATCH", () => {
    const result = validate(SELLER_PROFILE_PATCH, {});

    expect(result.ok).toBe(false);
  });

  it("удаляет неизвестные поля из проверенных данных", () => {
    const result = validate(SELLER_PROFILE_PATCH, {
      shopName: "Мастерская",
      unexpectedField: "не должно сохраниться",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).not.toHaveProperty("unexpectedField");
    }
  });
});


describe("SELLER_LEGAL_INFO_PATCH", () => {
  it("принимает корректные юридические реквизиты", () => {
    const result = validate(SELLER_LEGAL_INFO_PATCH, {
      inn: "7707083893",
      ogrn: "1027700132195",
      kpp: "770701001",
      bankDetails: "Банк, БИК 044525225",
      legalName: "ООО Мастерская",
      legalAddress: "Москва",
    });

    expect(result.ok).toBe(true);
  });

  it("принимает ИНН физлица из 12 цифр", () => {
    const result = validate(SELLER_LEGAL_INFO_PATCH, {
      inn: "500100732259",
    });

    expect(result.ok).toBe(true);
  });

  it("принимает пустые строки для очистки реквизитов", () => {
    const result = validate(SELLER_LEGAL_INFO_PATCH, {
      inn: "",
      ogrn: "",
      kpp: "",
    });

    expect(result.ok).toBe(true);
  });

  it.each([
    ["ИНН неверной длины", { inn: "12345" }],
    ["ИНН с буквами", { inn: "770708389A" }],
    ["ОГРН неверной длины", { ogrn: "123456789012" }],
    ["КПП неверной длины", { kpp: "12345" }],
  ])("отклоняет: %s", (_label, patch) => {
    const result = validate(SELLER_LEGAL_INFO_PATCH, patch);

    expect(result.ok).toBe(false);
  });

  it("отклоняет пустой PATCH", () => {
    const result = validate(SELLER_LEGAL_INFO_PATCH, {});

    expect(result.ok).toBe(false);
  });

  it("не пропускает неизвестные поля", () => {
    const result = validate(SELLER_LEGAL_INFO_PATCH, {
      inn: "7707083893",
      status: "approved",
      auditLog: [],
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).not.toHaveProperty("status");
      expect(result.data).not.toHaveProperty("auditLog");
    }
  });
});
