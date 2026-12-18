/* global beforeAll, beforeEach, afterAll, describe, it, expect, vi */
const express = require("express");
const request = require("supertest");
const fs = require("fs");
const path = require("path");
const {
  mount,
  SELLER_LIMITS,
} = require("../../server/tariffs.cjs");

const UID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DB_FILE = path.resolve(__dirname, "../../server/dev-db.json");

let originalDb;
let hadOriginalDb;
let app;
let savedProducts;
let upsertProduct;

function fixture(products = []) {
  return {
    users: [{ id: UID, legal_type: "self_employed" }],
    tariffs: {
      [UID]: {
        user_id: UID,
        legal_type: "self_employed",
        seller_plan_id: "legend",
        buyer_plan_id: "free",
      },
    },
    subscriptions: {},
    products,
  };
}

function csv(rows) {
  return [
    "name,category,price,stock,material,description",
    ...rows,
  ].join("\n");
}

beforeAll(() => {
  hadOriginalDb = fs.existsSync(DB_FILE);
  if (hadOriginalDb) originalDb = fs.readFileSync(DB_FILE);
});

beforeEach(() => {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(fixture(), null, 2));

  savedProducts = [];
  upsertProduct = vi.fn(async (product, userId, options) => {
    savedProducts.push({ product, userId, options });
  });

  app = express();
  app.use(express.json());

  mount(app, {
    guard(req, res, next) {
      req.userId = UID;
      next();
    },
    db: {
      mode: "file",
      byId: async () => null,
    },
    repo: {
      upsertProduct,
      getSubscriptionState: async () => ({}),
      saveSubscriptionState: async () => {},
    },
  });
});

afterAll(() => {
  if (hadOriginalDb) {
    fs.writeFileSync(DB_FILE, originalDb);
  } else if (fs.existsSync(DB_FILE)) {
    fs.unlinkSync(DB_FILE);
  }
});

describe("POST /api/seller/import", () => {
  it("сохраняет товар через repository с корректными полями и без уведомлений", async () => {
    const response = await request(app)
      .post("/api/seller/import")
      .send({
        csv: csv([
          '"Тестовая ваза",decor_home,1900,10,керамика,"Ручная работа"',
        ]),
      });

    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(true);
    expect(response.body.report.imported).toBe(1);
    expect(response.body.report.rejected).toBe(0);

    expect(upsertProduct).toHaveBeenCalledTimes(1);

    const [product, userId, options] = upsertProduct.mock.calls[0];

    expect(product.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
    expect(product.name).toBe("Тестовая ваза");
    expect(product.category).toBe("decor_home");
    expect(product.price).toBe(1900);
    expect(product.stock).toBe(10);
    expect(product.material).toBe("керамика");
    expect(product.status).toBe("active");
    expect(userId).toBe(UID);
    expect(options).toEqual({ notify: false });
  });

  it("отклоняет дробный остаток и не сохраняет такую строку", async () => {
    const response = await request(app)
      .post("/api/seller/import")
      .send({
        csv: csv([
          '"Товар с дробным остатком",decor_home,100,1.5,дерево,Описание',
        ]),
      });

    expect(response.status).toBe(200);
    expect(response.body.report.imported).toBe(0);
    expect(response.body.report.rejected).toBe(1);
    expect(upsertProduct).not.toHaveBeenCalled();
    expect(response.body.report.rows[0].errors.join(" "))
      .toContain("остаток — целое");
  });

  it("не импортирует товары сверх тарифного лимита", async () => {
    const limit = SELLER_LIMITS.self_employed.legend.maxProducts;

    if (!Number.isFinite(limit)) {
      return;
    }

    const existing = Array.from({ length: limit - 1 }, (_, i) => ({
      id: `existing-${i}`,
      ownerId: UID,
      status: "active",
    }));

    fs.writeFileSync(DB_FILE, JSON.stringify(fixture(existing), null, 2));

    const response = await request(app)
      .post("/api/seller/import")
      .send({
        csv: csv([
          '"Товар в лимите",decor_home,100,1,дерево,Описание',
          '"Товар сверх лимита",decor_home,200,2,металл,Описание',
        ]),
      });

    expect(response.status).toBe(200);
    expect(response.body.report.imported).toBe(1);
    expect(response.body.report.over_limit).toBe(1);
    expect(upsertProduct).toHaveBeenCalledTimes(1);
  });
});
