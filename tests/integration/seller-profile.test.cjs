/* global beforeEach, describe, it, expect */

const express = require("express");
const request = require("supertest");
const { mount } = require("../../server/seller-profile.cjs");

const USER_ID = "seller-test-user";

describe("seller profile HTTP routes", () => {
  let app;
  let user;
  let updateCalls;
  let tariffChanges;

  beforeEach(() => {
    updateCalls = [];
    tariffChanges = [];
    user = {
      id: USER_ID,
      seller_profile: {
        shopName: "Старая витрина",
        city: "Казань",
      },
      legal_info: {
        inn: "7707083893",
        bankDetails: "Старые банковские реквизиты",
      },
    };

    const db = {
      byId: async (id) => id === USER_ID ? user : null,
      update: async (id, patch) => {
        if (id !== USER_ID) return null;
        updateCalls.push({ id, patch: { ...patch } });
        Object.assign(user, patch);
        return user;
      },
    };

    app = express();
    app.use(express.json());

    const guard = (req, res, next) => {
      req.userId = USER_ID;
      next();
    };

    const tariffs = {
      changeSellerLegalType: async (uid, legalType, profilePatch) => {
        tariffChanges.push({ uid, legalType, profilePatch });

        const profile = {
          ...user.seller_profile,
          ...profilePatch,
          legalType,
          commissionRate: 0.12,
        };

        user.legal_type = legalType;
        user.seller_profile = profile;

        return {
          ok: true,
          legalType,
          commissionRate: 0.12,
          sellerPlanId: "tier2",
          buyerPlanId: "designer",
          profile,
        };
      },
    };

    mount(app, { guard, db, tariffs });
  });

  it("смена правовой формы синхронизирует профиль и тарифные данные", async () => {
    const res = await request(app)
      .patch("/api/seller/profile")
      .send({
        legalType: "ip",
        shopName: "Обновлённая витрина",
      });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(user.legal_type).toBe("ip");
    expect(user.seller_profile.legalType).toBe("ip");
    expect(user.seller_profile.shopName).toBe("Обновлённая витрина");
    expect(user.seller_profile.commissionRate).toBe(0.12);
    expect(res.body.tariff.legalType).toBe("ip");
    expect(res.body.tariff.commissionRate).toBe(0.12);
    expect(res.body.tariff.sellerPlanId).toBe("tier2");
    expect(res.body.tariff.buyerPlanId).toBe("designer");
    expect(tariffChanges).toHaveLength(1);
    expect(tariffChanges[0].uid).toBe(USER_ID);
    expect(tariffChanges[0].legalType).toBe("ip");
    expect(tariffChanges[0].profilePatch.shopName).toBe("Обновлённая витрина");
  });

  it("отклоняет неизвестную правовую форму без изменения данных", async () => {
    const res = await request(app)
      .patch("/api/seller/profile")
      .send({ legalType: "invalid" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation");
    expect(user.seller_profile.legalType).toBeUndefined();
    expect(user.legal_type).toBeUndefined();
    expect(tariffChanges).toHaveLength(0);
    expect(updateCalls).toHaveLength(0);
  });

  it("GET возвращает профиль продавца и юридические реквизиты", async () => {
    const res = await request(app).get("/api/seller/profile");

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.profile.shopName).toBe("Старая витрина");
    expect(res.body.legal_info.inn).toBe("7707083893");
  });

  it("PATCH профиля сохраняет витрину и не затрагивает legal_info", async () => {
    const res = await request(app)
      .patch("/api/seller/profile")
      .send({ shopName: "Новая витрина" });

    expect(res.status).toBe(200);
    expect(res.body.profile.shopName).toBe("Новая витрина");
    expect(user.legal_info.inn).toBe("7707083893");
    expect(user.legal_info.bankDetails).toBe("Старые банковские реквизиты");
  });

  it("PATCH юридических реквизитов сохраняет legal_info и не затрагивает витрину", async () => {
    const res = await request(app)
      .patch("/api/seller/legal-info")
      .send({ legalName: "Новое юридическое название" });

    expect(res.status).toBe(200);
    expect(res.body.legal_info.legalName).toBe("Новое юридическое название");
    expect(res.body.legal_info.bankDetails).toBe("Старые банковские реквизиты");
    expect(user.seller_profile.shopName).toBe("Старая витрина");
  });

  it("отклоняет некорректный ИНН и не изменяет данные", async () => {
    const res = await request(app)
      .patch("/api/seller/legal-info")
      .send({ inn: "12345" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation");
    expect(user.legal_info.inn).toBe("7707083893");
  });

  it("отклоняет пустой PATCH юридических реквизитов", async () => {
    const res = await request(app)
      .patch("/api/seller/legal-info")
      .send({});

    expect(res.status).toBe(400);
    expect(user.legal_info.inn).toBe("7707083893");
  });

  it("отклоняет неизвестные поля в PATCH профиля", async () => {
    const res = await request(app)
      .patch("/api/seller/profile")
      .send({ verificationStatus: "approved" });

    expect(res.status).toBe(400);
    expect(user.seller_profile.shopName).toBe("Старая витрина");
  });

  it("complete совместно сохраняет витрину и юридические реквизиты одним обновлением", async () => {
    const res = await request(app)
      .patch("/api/seller/profile/complete")
      .send({
        profile: { shopName: "Новая витрина" },
        legalInfo: { legalName: "Новое юридическое название" },
      });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(user.seller_profile.shopName).toBe("Новая витрина");
    expect(user.legal_info.legalName).toBe("Новое юридическое название");
    expect(user.legal_info.inn).toBe("7707083893");
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].patch.seller_profile.shopName).toBe("Новая витрина");
    expect(updateCalls[0].patch.legal_info.legalName).toBe("Новое юридическое название");
  });

  it("complete сохраняет только профиль, не затрагивая legal_info", async () => {
    const res = await request(app)
      .patch("/api/seller/profile/complete")
      .send({ profile: { shopName: "Только витрина" } });

    expect(res.status).toBe(200);
    expect(user.seller_profile.shopName).toBe("Только витрина");
    expect(user.legal_info.inn).toBe("7707083893");
    expect(user.legal_info.bankDetails).toBe("Старые банковские реквизиты");
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].patch).not.toHaveProperty("legal_info");
  });

  it("complete сохраняет только юридические данные, не затрагивая профиль", async () => {
    const res = await request(app)
      .patch("/api/seller/profile/complete")
      .send({ legalInfo: { legalName: "Только юридические данные" } });

    expect(res.status).toBe(200);
    expect(user.legal_info.legalName).toBe("Только юридические данные");
    expect(user.seller_profile.shopName).toBe("Старая витрина");
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].patch).not.toHaveProperty("seller_profile");
  });

  it("complete отклоняет неверные данные целиком и не выполняет запись", async () => {
    const res = await request(app)
      .patch("/api/seller/profile/complete")
      .send({
        profile: { shopName: "Не должно сохраниться" },
        legalInfo: { inn: "12345" },
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation");
    expect(user.seller_profile.shopName).toBe("Старая витрина");
    expect(user.legal_info.inn).toBe("7707083893");
    expect(updateCalls).toHaveLength(0);
  });

  it("complete отклоняет пустой запрос без записи", async () => {
    const res = await request(app)
      .patch("/api/seller/profile/complete")
      .send({});

    expect(res.status).toBe(400);
    expect(updateCalls).toHaveLength(0);
  });
});

describe("seller profile PostgreSQL transaction", () => {
  it("complete обновляет данные под FOR UPDATE и фиксирует транзакцию", async () => {
    const queries = [];
    let released = false;
    const current = {
      seller_profile: { shopName: "Старая витрина", city: "Казань" },
      legal_info: { inn: "7707083893", bankDetails: "Старые реквизиты" },
    };

    const client = {
      query: async (sql, params = []) => {
        queries.push({ sql, params });

        if (sql.includes("SELECT seller_profile")) {
          return { rows: [current] };
        }

        if (sql.includes("UPDATE users")) {
          return {
            rows: [{
              seller_profile: params[1] ? JSON.parse(params[2]) : current.seller_profile,
              legal_info: params[3] ? JSON.parse(params[4]) : current.legal_info,
            }],
          };
        }

        return { rows: [] };
      },
      release: () => { released = true; },
    };

    const app = express();
    app.use(express.json());
    const guard = (req, res, next) => {
      req.userId = USER_ID;
      next();
    };

    mount(app, {
      guard,
      db: { pool: { connect: async () => client } },
      tariffs: {},
    });

    const res = await request(app)
      .patch("/api/seller/profile/complete")
      .send({
        profile: { shopName: "Новая витрина" },
        legalInfo: { legalName: "Новое юрлицо" },
      });

    expect(res.status).toBe(200);
    expect(res.body.profile).toEqual({
      shopName: "Новая витрина",
      city: "Казань",
    });
    expect(res.body.legal_info).toEqual({
      inn: "7707083893",
      bankDetails: "Старые реквизиты",
      legalName: "Новое юрлицо",
    });
    expect(queries[0].sql).toBe("BEGIN");
    expect(queries[1].sql).toContain("FOR UPDATE");
    expect(queries[2].sql).toContain("UPDATE users");
    expect(queries[3].sql).toBe("COMMIT");
    expect(released).toBe(true);
  });

  it("PATCH профиля выполняет атомарное объединение JSONB через FOR UPDATE", async () => {
    const queries = [];
    let released = false;
    const current = {
      seller_profile: { shopName: "Старая витрина", city: "Казань" },
      legal_info: { inn: "7707083893" },
    };

    const client = {
      query: async (sql, params = []) => {
        queries.push({ sql, params });

        if (sql.includes("SELECT seller_profile")) {
          return { rows: [current] };
        }

        if (sql.includes("UPDATE users")) {
          return {
            rows: [{
              seller_profile: JSON.parse(params[2]),
              legal_info: current.legal_info,
            }],
          };
        }

        return { rows: [] };
      },
      release: () => { released = true; },
    };

    const app = express();
    app.use(express.json());
    const guard = (req, res, next) => {
      req.userId = USER_ID;
      next();
    };

    mount(app, {
      guard,
      db: { pool: { connect: async () => client } },
      tariffs: {},
    });

    const res = await request(app)
      .patch("/api/seller/profile")
      .send({ shopName: "Новая витрина" });

    expect(res.status).toBe(200);
    expect(res.body.profile).toEqual({
      shopName: "Новая витрина",
      city: "Казань",
    });
    expect(queries[0].sql).toBe("BEGIN");
    expect(queries[1].sql).toContain("FOR UPDATE");
    expect(queries[2].sql).toContain("UPDATE users");
    expect(queries[3].sql).toBe("COMMIT");
    expect(released).toBe(true);
  });

  it("PATCH юридических реквизитов выполняет атомарное объединение JSONB через FOR UPDATE", async () => {
    const queries = [];
    let released = false;
    const current = {
      seller_profile: { shopName: "Старая витрина" },
      legal_info: {
        inn: "7707083893",
        bankDetails: "Старые реквизиты",
      },
    };

    const client = {
      query: async (sql, params = []) => {
        queries.push({ sql, params });

        if (sql.includes("SELECT seller_profile")) {
          return { rows: [current] };
        }

        if (sql.includes("UPDATE users")) {
          return {
            rows: [{
              seller_profile: current.seller_profile,
              legal_info: JSON.parse(params[4]),
            }],
          };
        }

        return { rows: [] };
      },
      release: () => { released = true; },
    };

    const app = express();
    app.use(express.json());
    const guard = (req, res, next) => {
      req.userId = USER_ID;
      next();
    };

    mount(app, {
      guard,
      db: { pool: { connect: async () => client } },
      tariffs: {},
    });

    const res = await request(app)
      .patch("/api/seller/legal-info")
      .send({ legalName: "Новое юридическое название" });

    expect(res.status).toBe(200);
    expect(res.body.legal_info).toEqual({
      inn: "7707083893",
      bankDetails: "Старые реквизиты",
      legalName: "Новое юридическое название",
    });
    expect(queries[0].sql).toBe("BEGIN");
    expect(queries[1].sql).toContain("FOR UPDATE");
    expect(queries[2].sql).toContain("UPDATE users");
    expect(queries[3].sql).toBe("COMMIT");
    expect(released).toBe(true);
  });

});
