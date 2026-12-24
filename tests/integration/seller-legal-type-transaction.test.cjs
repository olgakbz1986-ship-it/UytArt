/* global describe, it, expect, vi */

const express = require("express");
const { mount, commissionRateOf } = require("../../server/tariffs.cjs");

const USER_ID = "00000000-0000-4000-8000-000000000001";

function createHarness({ failAt = null } = {}) {
  const calls = [];
  const released = { value: false };

  const user = {
    id: USER_ID,
    legal_type: "self_employed",
    seller_profile: { shopName: "Старая витрина" },
  };

  const tariff = {
    user_id: USER_ID,
    legal_type: "self_employed",
    seller_plan_id: "tier2",
    buyer_plan_id: "designer",
  };

  const client = {
    query: vi.fn(async (sql, params) => {
      const normalized = sql.trim().replace(/\s+/g, " ");
      calls.push({ sql: normalized, params });

      if (normalized === "BEGIN" || normalized === "COMMIT" ||
          normalized === "ROLLBACK") {
        if (failAt === normalized) throw new Error(`Ошибка ${normalized}`);
        return { rows: [] };
      }

      if (normalized.startsWith("SELECT id, legal_type")) {
        return { rows: [user] };
      }

      if (normalized.startsWith("SELECT * FROM account_tariffs")) {
        return { rows: [tariff] };
      }

      if (normalized.startsWith("UPDATE users SET legal_type")) {
        user.legal_type = params[1];
        user.seller_profile = JSON.parse(params[2]);
        return { rows: [] };
      }

      if (normalized.startsWith("INSERT INTO account_tariffs")) {
        tariff.legal_type = params[1];
        tariff.seller_plan_id = params[2];
        tariff.buyer_plan_id = params[3];
        tariff.commission_rate = params[4];
        return { rows: [] };
      }

      throw new Error(`Неожиданный SQL: ${normalized}`);
    }),
    release: () => {
      released.value = true;
    },
  };

  const ctx = {
    guard: (_req, _res, next) => next(),
    db: {
      mode: "postgres (test)",
      pool: {
        connect: async () => client,
      },
    },
  };

  mount(express(), ctx);

  return { ctx, calls, client, user, tariff, released };
}

describe("changeSellerLegalType PostgreSQL transaction", () => {
  it("атомарно обновляет правовую форму, профиль и тариф, сохраняя планы", async () => {
    const h = createHarness();

    const result = await h.ctx.changeSellerLegalType(
      USER_ID,
      "ip",
      { shopName: "Новая витрина" }
    );

    const expectedRate = commissionRateOf("ip", "tier2");

    expect(result.ok).toBe(true);
    expect(result.legalType).toBe("ip");
    expect(result.commissionRate).toBe(expectedRate);
    expect(result.sellerPlanId).toBe("tier2");
    expect(result.buyerPlanId).toBe("designer");

    expect(h.user.legal_type).toBe("ip");
    expect(h.user.seller_profile.legalType).toBe("ip");
    expect(h.user.seller_profile.shopName).toBe("Новая витрина");

    expect(h.tariff.legal_type).toBe("ip");
    expect(h.tariff.seller_plan_id).toBe("tier2");
    expect(h.tariff.buyer_plan_id).toBe("designer");
    expect(h.tariff.commission_rate).toBe(expectedRate);

    expect(h.calls[0].sql).toBe("BEGIN");
    expect(h.calls.at(-1).sql).toBe("COMMIT");
    expect(h.calls.some((c) => c.sql === "ROLLBACK")).toBe(false);
    expect(h.released.value).toBe(true);
  });

  it("откатывает транзакцию при ошибке обновления пользователя", async () => {
    const h = createHarness({ failAt: null });
    const originalQuery = h.client.query;

    h.client.query = vi.fn(async (sql, params) => {
      if (sql.trim().startsWith("UPDATE users SET legal_type")) {
        throw new Error("Ошибка обновления пользователя");
      }
      return originalQuery(sql, params);
    });

    await expect(
      h.ctx.changeSellerLegalType(USER_ID, "ooo")
    ).rejects.toThrow("Ошибка обновления пользователя");

    expect(h.calls.some((c) => c.sql === "ROLLBACK")).toBe(true);
    expect(h.calls.some((c) => c.sql === "COMMIT")).toBe(false);
    expect(h.released.value).toBe(true);
  });

  it("не скрывает исходную ошибку, если ROLLBACK тоже завершился ошибкой", async () => {
    const h = createHarness();
    const originalQuery = h.client.query;

    h.client.query = vi.fn(async (sql, params) => {
      if (sql.trim().startsWith("UPDATE users SET legal_type")) {
        throw new Error("Исходная ошибка");
      }
      if (sql.trim() === "ROLLBACK") {
        throw new Error("Ошибка отката");
      }
      return originalQuery(sql, params);
    });

    await expect(
      h.ctx.changeSellerLegalType(USER_ID, "ooo")
    ).rejects.toThrow("Исходная ошибка");

    expect(h.released.value).toBe(true);
  });
});
