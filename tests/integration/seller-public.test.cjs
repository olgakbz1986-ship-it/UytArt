/* global describe, it, expect */

const express = require("express");
const request = require("supertest");
const { mount } = require("../../server/seller-public.cjs");

describe("public seller HTTP route", () => {
  const seller = {
    seller_id: "seller-row-1",
    user_id: "owner-user-1",
    type: "shop",
    slug: "rezba",
    name: "Лавка Резьба",
    city: "Казань",
    avatar_url: "/avatar.png",
    description: "Мастерская",
    legal_type: "ip",
    seller_profile: {
      shopLogo: "/logo.png",
      masterAvatar: "/master.png",
      isMaster: true,
      acceptsCustomOrders: true,
      masterName: "Иван",
      yearsExperience: 12,
      businessStory: "История мастерской",
      achievements: ["Награда"],
      categories: ["Дерево"],
      productionGallery: ["/work.png"],
      videoTourUrl: "/tour.mp4",
      submittedAt: "2026-01-01",
      shopGeoMode: "city",
      shopGeoCities: ["Казань"],
      deliverySettings: {
        hasInstallation: true,
        installationTimeHours: 2,
        deliveryCost: 500,
        nextAvailableDate: "2026-12-20",
        blockedDates: [],
        privateInternalNote: "must-not-be-public",
      },
      email: "private@example.com",
      phone: "+79990000000",
      inn: "7707083893",
      kpp: "770701001",
      bankAccount: "private-bank-account",
      legal_info: { inn: "7707083893" },
      docs: ["private-document"],
      auditLog: [{ action: "private" }],
      verificationStatus: "pending",
      internalStatus: "private",
    },
  };

  function createApp(getPublicSellerBySlug) {
    const app = express();
    app.use(express.json());

    mount(app, {
      repo: { getPublicSellerBySlug },
    });

    return app;
  }

  it("возвращает публичный профиль гостю без авторизации", async () => {
    const app = createApp(async (slug) => {
      expect(slug).toBe("rezba");
      return seller;
    });

    const res = await request(app).get("/api/seller/public/rezba");

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.seller).toMatchObject({
      sellerId: "seller-row-1",
      ownerId: "owner-user-1",
      type: "shop",
      slug: "rezba",
      name: "Лавка Резьба",
      city: "Казань",
      avatarUrl: "/avatar.png",
      description: "Мастерская",
      legalType: "ip",
    });
  });

  it("возвращает только разрешённые поля профиля", async () => {
    const app = createApp(async () => seller);

    const res = await request(app).get("/api/seller/public/rezba");

    expect(res.status).toBe(200);
    expect(res.body.seller.profile).toEqual({
      shopLogo: "/logo.png",
      masterAvatar: "/master.png",
      isMaster: true,
      acceptsCustomOrders: true,
      masterName: "Иван",
      yearsExperience: 12,
      businessStory: "История мастерской",
      achievements: ["Награда"],
      categories: ["Дерево"],
      productionGallery: ["/work.png"],
      videoTourUrl: "/tour.mp4",
      submittedAt: "2026-01-01",
      shopGeoMode: "city",
      shopGeoCities: ["Казань"],
      deliverySettings: {
        hasInstallation: true,
        installationTimeHours: 2,
        deliveryCost: 500,
        nextAvailableDate: "2026-12-20",
        blockedDates: [],
      },
    });

    expect(
      res.body.seller.profile.deliverySettings
    ).not.toHaveProperty("privateInternalNote");

    const json = JSON.stringify(res.body);
    for (const secret of [
      "private@example.com",
      "+79990000000",
      "7707083893",
      "770701001",
      "private-bank-account",
      "private-document",
      "verificationStatus",
      "auditLog",
      "internalStatus",
      "must-not-be-public",
    ]) {
      expect(json).not.toContain(secret);
    }
  });

  it("возвращает 404 для неизвестного или неактивного продавца", async () => {
    const app = createApp(async () => null);

    const res = await request(app).get("/api/seller/public/unknown");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      ok: false,
      error: "seller_not_found",
    });
  });

  it("возвращает пустой публичный профиль, если seller_profile отсутствует", async () => {
    const app = createApp(async () => ({
      ...seller,
      seller_profile: null,
    }));

    const res = await request(app).get("/api/seller/public/rezba");

    expect(res.status).toBe(200);
    expect(res.body.seller.profile).toEqual({});
  });

  it("возвращает 500 при ошибке репозитория без раскрытия деталей", async () => {
    const app = createApp(async () => {
      throw new Error("private database connection details");
    });

    const res = await request(app).get("/api/seller/public/rezba");

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      ok: false,
      error: "server",
    });
    expect(JSON.stringify(res.body)).not.toContain("private database");
  });
});
