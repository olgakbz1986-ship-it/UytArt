const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");


(async () => {
  const previousDbUrl = process.env.DATABASE_URL;
  const previousDbFile = process.env.UYART_DB_FILE;

  try {
    // Файловый режим: отдельное временное хранилище.
    delete process.env.DATABASE_URL;
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "uyart-public-seller-"));
    process.env.UYART_DB_FILE = path.join(tempDir, "dev-db.json");

    const createRepo = require("../server/repo.cjs");

    const ownerId = "owner-001";
    const sellerId = "seller-001";

    const db = {
      users: [
        {
          id: ownerId,
          email: "private@example.test",
          legal_type: "self_employed",
          seller_profile: {
            shopName: "Лавка Резьба",
            businessStory: "Изделия ручной работы",
            categories: ["Дерево"],
          },
          legal_info: { inn: "PRIVATE-INN" },
        },
      ],
      sellers: [
        {
          id: sellerId,
          user_id: ownerId,
          type: "shop",
          slug: "rezba",
          name: "Лавка Резьба",
          city: "Казань",
          avatar_url: "/avatar.png",
          description: "Мастерская",
          is_active: true,
        },
        {
          id: "inactive-001",
          user_id: ownerId,
          slug: "inactive",
          is_active: false,
        },
        {
          id: "orphan-001",
          user_id: "missing-user",
          slug: "orphan",
          is_active: true,
        },
      ],
      shops: [],
      masters: [],
      products: [],
      subscriptions: [],
      notifications: [],
    };

    fs.writeFileSync(process.env.UYART_DB_FILE, JSON.stringify(db, null, 2));

    const fileRepo = createRepo({});
    assert.equal(fileRepo.mode, "file");

    assert.equal(await fileRepo.getPublicSellerBySlug(""), null);
    assert.equal(await fileRepo.getPublicSellerBySlug("unknown"), null);
    assert.equal(await fileRepo.getPublicSellerBySlug("inactive"), null);
    assert.equal(await fileRepo.getPublicSellerBySlug("orphan"), null);

    const profile = await fileRepo.getPublicSellerBySlug("rezba");
    assert.equal(profile.seller_id, sellerId);
    assert.equal(profile.user_id, ownerId);
    assert.equal(profile.legal_type, "self_employed");
    assert.equal(profile.slug, "rezba");
    assert.equal(profile.name, "Лавка Резьба");
    assert.equal(profile.city, "Казань");
    assert.equal(profile.seller_profile.shopName, "Лавка Резьба");
    assert.equal(profile.seller_profile.businessStory, "Изделия ручной работы");
    assert.equal("email" in profile, false);
    assert.equal("legal_info" in profile, false);
    assert.equal("inn" in profile, false);

    // PostgreSQL: mock pool, реального подключения нет.
    const pgRow = {
      seller_id: sellerId,
      user_id: ownerId,
      type: "shop",
      slug: "rezba",
      name: "Лавка Резьба",
      city: "Казань",
      avatar_url: "/avatar.png",
      description: "Мастерская",
      legal_type: "ip",
      seller_profile: { shopName: "Лавка Резьба" },
    };

    const calls = [];
    const mockPool = {
      async query(sql, params) {
        calls.push({ sql, params });
        return { rows: [pgRow] };
      },
    };

    process.env.DATABASE_URL = "postgres://mock.invalid/test";
    const pgRepo = createRepo({ pool: mockPool });
    assert.equal(pgRepo.mode, "postgres");

    assert.equal(await pgRepo.getPublicSellerBySlug(""), null);
    assert.equal(calls.length, 0, "пустой slug не должен обращаться к БД");

    const pgProfile = await pgRepo.getPublicSellerBySlug("rezba");
    assert.equal(pgProfile.seller_id, sellerId);
    assert.equal(pgProfile.user_id, ownerId);
    assert.equal(pgProfile.legal_type, "ip");
    assert.equal(pgProfile.seller_profile.shopName, "Лавка Резьба");
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].params, ["rezba"]);
    assert.match(calls[0].sql, /JOIN\s+users\s+u\s+ON\s+u\.id\s*=\s*s\.user_id/i);
    assert.match(calls[0].sql, /u\.seller_profile/i);
    assert.match(calls[0].sql, /u\.legal_type/i);
    assert.doesNotMatch(calls[0].sql, /legal_info|password_hash|email/i);

    console.log("OK: public seller repository tests passed");
  } finally {
    if (previousDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDbUrl;

    if (previousDbFile === undefined) delete process.env.UYART_DB_FILE;
    else process.env.UYART_DB_FILE = previousDbFile;
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
