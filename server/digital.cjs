// Цифровые продукты: API + хранилище (ТЗ Разделы 4, 6, 7, 10, 11, 12, 13)
// Хранение в dev — server/dev-db.json (сегмент digital), в prod — PostgreSQL (таблицы см. schema.sql).
// Приватные файлы — ТОЛЬКО через /api/digital/:id/download с проверкой факта покупки.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const storage = require("./digital-storage.cjs");
const assets = require('./digital-assets.cjs');
const DIGITAL_CATALOG = require("./digital-formats.cjs");
const ALLOWED_FILE_FORMATS = DIGITAL_CATALOG.formats;

const DAY = 24 * 3600 * 1000;

function decodeFilename(value) {
  if (!value) return "";
  try { return decodeURIComponent(value); } catch { return ""; }
}
function previewExtensionsForType(type) {
  const config = DIGITAL_CATALOG.types[type];
  if (!config) return [];
  return [...new Set(config.previewModes.flatMap((mode) => DIGITAL_CATALOG.previewFormats[mode] || []))];
}
function publicDigitalProduct(product) {
  const safe = { ...product };
  delete safe.fileUrl;
  delete safe.systemPrompt;
  delete safe.agentConfig;
  return safe;
}

/* ---------- Quantiform (этап 12B): валидация контейнера, доставки, вариантов цены, медиа ---------- */
function validateQuantiformFields(b, typeConfig) {
  if (b.containerType !== undefined && b.containerType !== typeConfig.containerType) return "bad_container_type";
  if (b.deliveryConfig !== undefined) {
    const dc = b.deliveryConfig;
    if (!dc || typeof dc !== "object" || Array.isArray(dc)) return "bad_delivery_config";
    if (typeof dc.maxDownloads !== "number" || !Number.isInteger(dc.maxDownloads) || (dc.maxDownloads !== -1 && (dc.maxDownloads < 1 || dc.maxDownloads > 100))) return "bad_max_downloads";
    if (!["24h", "7d", "30d", "lifetime"].includes(dc.linkLifetime)) return "bad_link_lifetime";
  }
  if (b.priceVariants !== undefined) {
    const pv = b.priceVariants;
    if (!pv || typeof pv !== "object" || Array.isArray(pv)) return "bad_price_variants";
    for (const key of ["personal", "commercial", "extended"]) {
      if (pv[key] !== undefined && (typeof pv[key] !== "number" || pv[key] < 0 || pv[key] > 1000000)) return "bad_price_variants";
    }
  }
  if (b.gallery !== undefined) {
    if (!Array.isArray(b.gallery) || b.gallery.length > 10) return "bad_gallery";
    for (const url of b.gallery) {
      if (typeof url !== "string" || !storage.hasPublicPreview(url)) return "bad_gallery_item";
    }
  }
  if (b.videoPreviewUrl !== undefined && b.videoPreviewUrl !== "") {
    if (typeof b.videoPreviewUrl !== "string" || !storage.hasPublicPreview(b.videoPreviewUrl)) return "bad_video_preview";
  }
  if (b.outputExamples !== undefined) {
    if (!Array.isArray(b.outputExamples) || b.outputExamples.some((x) => typeof x !== "string")) return "bad_output_examples";
  }
  return null;
}

/* ---------- хранилище записей (JSON-dev) ---------- */
const FILE = path.resolve(process.env.DIGITAL_DB_FILE || path.join(__dirname, "dev-db.json"));
function load() { return fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : {}; }
function save(d) { fs.writeFileSync(FILE, JSON.stringify(d, null, 2)); }
function seg() {
  const d = load();
  if (!d.digital) d.digital = { products: [], purchases: [], versions: [], subscriptions: [], testDrives: {}, securityLogs: [], blockedIps: {} };
  return d.digital;
}
function writeSeg(mutator) {
  const d = load();
  if (!d.digital) d.digital = { products: [], purchases: [], versions: [], subscriptions: [], testDrives: {}, securityLogs: [], blockedIps: {} };
  mutator(d.digital);
  save(d);
}

/* ---------- безопасность (§13): rate limiting и бан по IP ---------- */
function clientIp(req) { return String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "unknown"; }
const SECURITY_ACTIONS = ["ownership_violation", "access_denied", "content_access_denied"]; // исчерпание тест-драйва — не нарушение, а штатный лимит
function logSecurity(ctx, entry) {
  writeSeg((s) => {
    s.securityLogs.push({ timestamp: new Date().toISOString(), ...entry });
    if (s.securityLogs.length > 5000) s.securityLogs = s.securityLogs.slice(-5000);
    // 3+ НАРУШЕНИЙ доступа с одного IP за час → блокировка на 24 часа
    if (!SECURITY_ACTIONS.includes(entry.action)) return;
    const hourAgo = Date.now() - 3600 * 1000;
    const hits = s.securityLogs.filter((l) => l.ipAddress === entry.ipAddress && SECURITY_ACTIONS.includes(l.action) && Date.parse(l.timestamp) > hourAgo).length;
    if (hits >= 3) s.blockedIps[entry.ipAddress] = Date.now() + 24 * HOUR;
  });
}
const HOUR = 3600 * 1000;
function isBlocked(req) {
  const s = seg();
  const until = s.blockedIps[clientIp(req)];
  if (!until) return false;
  if (Date.now() > until) { writeSeg((x) => { delete x.blockedIps[clientIp(req)]; }); return false; }
  return true;
}

/* ---------- hasDigitalAccess (дубликат логики ownership.ts на сервере) ---------- */
function hasPurchase(s, userId, productId) {
  return s.purchases.find((p) => p.userId === userId && p.productId === productId) || null;
}
/* доступ = покупка ИЛИ активная подписка, включающая продукт */
function hasDigitalAccess(s, userId, product) {
  if (hasPurchase(s, userId, product.id)) return { ok: true, via: "purchase", record: hasPurchase(s, userId, product.id) };
  const subs = (s.subscriptions || []).filter((x) => x.userId === userId && x.status === "active" && Date.parse(x.currentPeriodEnd) > Date.now());
  for (const sub of subs) {
    const plan = PLANS.find((p) => p.id === sub.planId);
    if (plan && plan.includedProducts.includes(product.id)) return { ok: true, via: "subscription", record: sub };
  }
  return { ok: false };
}

/* ---------- публичные тарифы подписок (§10) ---------- */
const PLANS = [
  { id: "basic", name: "Базовый", price: 990, billingCycle: "monthly", tier: "basic", includedProducts: ["demo-prompt-1"], features: ["Доступ к базовому каталогу", "1 скачивание в день", "Поддержка в чате"] },
  { id: "pro", name: "Про", price: 2490, billingCycle: "monthly", tier: "pro", includedProducts: ["demo-prompt-1", "demo-agent-1"], features: ["Полный каталог промтов", "Безлимит скачиваний", "Ранний доступ к новинкам", "Коммерческая лицензия"] },
  { id: "enterprise", name: "Энтерпрайз", price: 19900, billingCycle: "yearly", tier: "enterprise", includedProducts: ["demo-prompt-1", "demo-agent-1", "demo-site-1"], features: ["Все продукты каталога", "Выделенный менеджер", "SLA 99.9%", "Resell-лицензия"] },
];

/* ---------- демо-продукты для первого запуска ---------- */
function seedDemo(s) {
  if (s.products.length) return;
}

module.exports = { mount };

function mount(app, { guard, softGuard, db }) {
  writeSeg((s) => seedDemo(s));

  /* ===== список продуктов (витрина / кабинет) ===== */
  app.get("/api/digital/products", softGuard, async (req, res) => {
    try {
      const s = seg();
      let list = s.products;
      if (req.query.ownerId) {
        // кабинет продавца — только свои (canMutate-логика на уровне выдачи)
        if (req.userId !== req.query.ownerId) return res.status(403).json({ error: "forbidden" });
        list = list.filter((p) => p.ownerId === req.userId);
      } else {
        list = list.filter((p) => p.status === "published");
      }
      const safe = req.query.ownerId ? list : list.map(publicDigitalProduct);
      res.json({ products: safe });
    } catch (e) { console.error("[DIGITAL LIST ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== карточка продукта ===== */
  app.get("/api/digital/products/:id", softGuard, async (req, res) => {
    try {
      const s = seg();
      const p = s.products.find((x) => x.id === req.params.id);
      if (!p) return res.status(404).json({ error: "not_found" });
      const isOwner = req.userId === p.ownerId;
      if (p.status !== "published" && !isOwner) return res.status(404).json({ error: "not_found" });
      const access = req.userId ? hasDigitalAccess(s, req.userId, p) : { ok: false };
      const pub = isOwner ? { ...p } : publicDigitalProduct(p);
      const used = req.userId ? (s.testDrives[`${req.userId}:${p.id}`]?.count || 0) : 0;
      res.json({ product: pub, hasAccess: access.ok, accessVia: access.via || null, testDrivesUsed: used, testDrivesLeft: Math.max(0, (p.testDriveLimit || 2) - used) });
    } catch (e) { console.error("[DIGITAL GET ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== создание продукта (мастер, шаг 5) ===== */
  app.post("/api/digital/products", guard, async (req, res) => {
    try {
      if (isBlocked(req)) return res.status(423).json({ error: "ip_blocked" });
      const b = req.body || {};
      if (typeof b.type !== "string" || !Object.prototype.hasOwnProperty.call(DIGITAL_CATALOG.types, b.type)) {
        return res.status(400).json({ error: "bad_type" });
      }
      const typeConfig = DIGITAL_CATALOG.types[b.type];
      const status = b.status === undefined ? "published" : b.status;
      if (!["draft", "published"].includes(status)) return res.status(400).json({ error: "bad_status" });
      const title = typeof b.title === "string" ? b.title.trim() : "";
      const description = typeof b.description === "string" ? b.description.trim() : "";
      if (status === "published") {
        if (title.length < 5 || title.length > 100) return res.status(400).json({ error: "bad_title" });
        if (description.length < 20 || description.length > 2000) return res.status(400).json({ error: "bad_description" });
        if (typeof b.price !== "number" || b.price < 0 || b.price > 1000000) return res.status(400).json({ error: "bad_price" });
        if (!["personal", "commercial", "extended", "editorial"].includes(b.licenseType)) return res.status(400).json({ error: "bad_license" });
        const qErr = validateQuantiformFields(b, typeConfig); if (qErr) return res.status(400).json({ error: qErr });
        for (const field of typeConfig.requiredFields) {
          const value = b[field];
          const present = Array.isArray(value) ? value.length > 0
            : typeof value === "string" ? value.trim().length > 0
              : value && typeof value === "object" ? Object.keys(value).length > 0
                : value !== undefined && value !== null;
          if (!present) return res.status(400).json({ error: `required_${field}` });
        }
        if (typeConfig.fileRequired !== false) {
          if (typeof b.fileUrl !== "string" || !storage.hasDigitalFile(b.fileUrl, typeConfig.allowedExtensions)) {
            return res.status(400).json({ error: "product_file_required" });
          }
        }
        const previewMode = b.previewMode || typeConfig.defaultPreviewMode;
        if (!typeConfig.previewModes.includes(previewMode)) return res.status(400).json({ error: "bad_preview_mode" });
        if (previewMode === "demo") {
          try {
            const demo = new URL(b.demoUrl);
            if (demo.protocol !== "https:" && demo.protocol !== "http:") throw new Error("bad_url");
          } catch {
            return res.status(400).json({ error: "bad_demo_url" });
          }
        } else if (typeof b.previewUrl !== "string" || !storage.hasPublicPreview(b.previewUrl)) {
          return res.status(400).json({ error: "preview_required" });
        }
      }

      const requestedId = typeof b.id === "string" && b.id.length <= 100 ? b.id : "";
      let existing = requestedId ? seg().products.find((item) => item.id === requestedId) : null;
      if (existing && existing.ownerId !== req.userId) {
        return res.status(403).json({ error: "forbidden" });
      }
      const now = new Date().toISOString();
      const id = requestedId || "dp_" + crypto.randomUUID();
      const allowedFields = [
        "techStack", "demoUrl", "includesSourceCode", "systemPrompt", "exampleInputs", "exampleOutputs",
        "targetAI", "skillFormat", "compatibleAgents", "documentation", "agentConfig", "modelProvider",
        "requiresHosting", "monthlyTokenLimit", "billingCycle", "includedProducts", "tier", "features",
        "platform", "gameEngine", "designApplications", "dimensions", "genre", "durationSeconds",
        "language", "author", "pageCount", "level", "duration", "curriculum", "integrations",
        "previewMode", "aiCover", "aiBullets", "step",
        "gallery", "videoPreviewUrl", "outputExamples", "priceVariants",
      ];
      const product = {
        ...(existing || {}),
        id,
        ownerId: existing?.ownerId || req.userId,
        type: b.type,
        title,
        description,
        price: typeof b.price === "number" ? b.price : 0,
        licenseType: b.licenseType || typeConfig.defaultLicense,
        containerType: b.containerType || existing?.containerType || typeConfig.containerType,
        deliveryConfig: b.deliveryConfig || existing?.deliveryConfig || { ...typeConfig.deliveryLimits },
        version: typeof b.version === "string" && b.version ? b.version : existing?.version || "1.0",
        fileUrl: typeof b.fileUrl === "string" ? b.fileUrl : existing?.fileUrl || "",
        previewUrl: typeof b.previewUrl === "string" ? b.previewUrl : existing?.previewUrl || "",
        stats: existing?.stats || { downloads: 0, revenue: 0, rating: 0, salesCount: 0 },
        testDriveLimit: typeof b.testDriveLimit === "number" ? b.testDriveLimit : existing?.testDriveLimit || 2,
        status,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      for (const field of allowedFields) {
        if (b[field] !== undefined) product[field] = b[field];
      }
      writeSeg((s) => {
        const index = s.products.findIndex((item) => item.id === id);
        if (index >= 0) s.products[index] = product;
        else s.products.push(product);
        if (!existing) s.versions.push({ id: crypto.randomUUID(), productId: product.id, version: product.version, fileUrl: product.fileUrl, releasedAt: now });
      });
      res.json({ product });
    } catch (e) { console.error("[DIGITAL CREATE ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== редактирование (только владелец — canMutate) ===== */
  app.patch("/api/digital/products/:id", guard, async (req, res) => {
    try {
      const body = req.body || {};
      let updated = null, denied = false, failure = "";
      writeSeg((s) => {
        const p = s.products.find((x) => x.id === req.params.id);
        if (!p) return;
        if (p.ownerId !== req.userId) { denied = true; return; }   // canMutate: строгое совпадение ownerId
        if (body.type && body.type !== p.type) { failure = "type_immutable"; return; }
        const merged = { ...p, ...body };
        const typeConfig = DIGITAL_CATALOG.types[p.type];
        if (!["draft", "published"].includes(merged.status)) { failure = "bad_status"; return; }
        if (merged.status === "published") {
          if (typeof merged.title !== "string" || merged.title.trim().length < 5 || merged.title.trim().length > 100) { failure = "bad_title"; return; }
          if (typeof merged.description !== "string" || merged.description.trim().length < 20 || merged.description.trim().length > 2000) { failure = "bad_description"; return; }
          if (typeof merged.price !== "number" || merged.price < 0 || merged.price > 1000000) { failure = "bad_price"; return; }
          if (!["personal", "commercial", "extended", "editorial"].includes(merged.licenseType)) { failure = "bad_license"; return; }
          const qErr = validateQuantiformFields(merged, typeConfig); if (qErr) { failure = qErr; return; }
          for (const field of typeConfig.requiredFields) {
            const value = merged[field];
            const present = Array.isArray(value) ? value.length > 0
              : typeof value === "string" ? value.trim().length > 0
                : value && typeof value === "object" ? Object.keys(value).length > 0
                  : value !== undefined && value !== null;
            if (!present) { failure = `required_${field}`; return; }
          }
          if (typeConfig.fileRequired !== false) {
            if (!storage.hasDigitalFile(merged.fileUrl, typeConfig.allowedExtensions)) { failure = "product_file_required"; return; }
          }
          const previewMode = merged.previewMode || typeConfig.defaultPreviewMode;
          if (!typeConfig.previewModes.includes(previewMode)) { failure = "bad_preview_mode"; return; }
          if (previewMode === "demo") {
            try {
              const demo = new URL(merged.demoUrl || merged.previewUrl);
              if (demo.protocol !== "https:" && demo.protocol !== "http:") throw new Error("bad_url");
            } catch { failure = "bad_demo_url"; return; }
          } else if (!storage.hasPublicPreview(merged.previewUrl)) {
            failure = "preview_required";
            return;
          }
        }
        const allowed = [
          "title", "description", "price", "licenseType", "version", "fileUrl", "previewUrl",
          "previewMode", "status", "testDriveLimit", "aiCover", "aiBullets", "step",
          "techStack", "demoUrl", "includesSourceCode", "systemPrompt", "exampleInputs", "exampleOutputs",
          "targetAI", "skillFormat", "compatibleAgents", "documentation", "agentConfig", "modelProvider",
          "requiresHosting", "monthlyTokenLimit", "billingCycle", "includedProducts", "tier", "features",
          "units", "printTechnology", "supportedPlatforms", "platform", "gameEngine", "designApplications",
          "dimensions", "genre", "durationSeconds", "audioSampleUrl", "language", "author", "pageCount",
          "level", "duration", "curriculum", "integrations",
        ];
        for (const key of allowed) if (body[key] !== undefined) p[key] = body[key];
        p.updatedAt = new Date().toISOString();
        updated = p;
      });
      if (denied) { logSecurity(null, { userId: req.userId, endpoint: "PATCH /api/digital/products/" + req.params.id, productId: req.params.id, ipAddress: clientIp(req), action: "ownership_violation" }); return res.status(403).json({ error: "forbidden" }); }
      if (failure) return res.status(400).json({ error: failure });
      if (!updated) return res.status(404).json({ error: "not_found" });
      res.json({ product: { ...updated } });
    } catch (e) { console.error("[DIGITAL PATCH ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== снятие с продажи / удаление (только владелец) ===== */
  app.delete("/api/digital/products/:id", guard, async (req, res) => {
    try {
      let code = 200;
      writeSeg((s) => {
        const i = s.products.findIndex((x) => x.id === req.params.id);
        if (i < 0) { code = 404; return; }
        if (s.products[i].ownerId !== req.userId) { code = 403; return; }
        if (String(req.query.action) === "archive") s.products[i].status = "archived"; // купленные сохраняют доступ
        else s.products.splice(i, 1);
      });
      if (code === 403) logSecurity(null, { userId: req.userId, endpoint: "DELETE /api/digital/products/" + req.params.id, productId: req.params.id, ipAddress: clientIp(req), action: "ownership_violation" });
      res.status(code).json(code === 200 ? { ok: true } : { error: code === 403 ? "forbidden" : "not_found" });
    } catch (e) { console.error("[DIGITAL DELETE ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== загрузка приватного файла (только владелец продукта) ===== */
  app.post("/api/digital/upload", guard, async (req, res) => {
    try {
      const body = Buffer.isBuffer(req.body) ? {} : req.body || {};
      const base64 = body.base64;
      const filename = body.filename || decodeFilename(req.get("x-file-name"));
      const productId = body.productId;
      const productType = req.get("x-product-type") || body.productType || req.query.type;
      if ((!Buffer.isBuffer(req.body) && !base64) || !filename) return res.status(400).json({ error: "no_file" });
      const buf = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(String(base64).replace(/^data:.*?;base64,/, ""), "base64");
      if (!buf.length) return res.status(400).json({ error: "empty_file" });
      if (buf.length > DIGITAL_CATALOG.limits.uploadBytes) return res.status(413).json({ error: "too_large" });

      /* §9: серверная валидация формата файла по типу продукта */
      const ext = path.extname(String(filename)).slice(1).toLowerCase();
      let type = productType;
      if (!type && productId) {
        const product = seg().products.find((item) => item.id === productId);
        if (product) type = product.type;
      }
      if (typeof type !== "string" || !Object.prototype.hasOwnProperty.call(ALLOWED_FILE_FORMATS, type)) {
        return res.status(400).json({ error: "bad_type" });
      }
      const allowed = ALLOWED_FILE_FORMATS[type];
      if (!allowed.includes(ext)) {
        return res.status(400).json({ error: "bad_file_format", allowed, ext });
      }
      if (productId) {
        const product = seg().products.find((item) => item.id === productId);
        if (!product) return res.status(404).json({ error: "not_found" });
        if (product.ownerId !== req.userId) return res.status(403).json({ error: "forbidden" });
      }

      let fileUrl;
      if (productId) {
        const result = assets.processAsset(buf, String(filename), productId, "product");
        fileUrl = result.filepath;
      } else {
        fileUrl = storage.uploadDigitalFile(buf, String(filename)); // fallback для случаев без productId
      }
      if (productId) { // если продукт уже создан — привязка строго владельцем
        writeSeg((s) => {
          const p = s.products.find((x) => x.id === productId);
          if (p && p.ownerId === req.userId) {
            p.fileUrl = fileUrl;
            p.updatedAt = new Date().toISOString();
          }
        });
      }
      res.json({ fileUrl });
    } catch (e) { console.error("[DIGITAL UPLOAD ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== запуск обработки артефакта (симуляция) ===== */
  app.post("/api/digital/assets/process/:productId/:filename", guard, async (req, res) => {
    try {
      const { productId, filename } = req.params;
      const metaPath = path.join(assets.BASE_DIR, productId, "meta", `${filename}.json`);
      
      if (!fs.existsSync(metaPath)) return res.status(404).json({ error: "not_found" });
      
      const product = seg().products.find((p) => p.id === productId);
      if (!product || product.ownerId !== req.userId) return res.status(403).json({ error: "forbidden" });
      
      let meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
      
      if (meta.status === "ready") {
        return res.json({ message: "Уже обработано", meta });
      }
      
      // Симуляция обработки (в реальности здесь был бы вызов ffmpeg, blender или sharp)
      meta.status = "processing";
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
      
      // Имитация задержки обработки
      setTimeout(() => {
        meta.status = "ready";
        meta.processedAt = new Date().toISOString();
        
        // Создание фиктивного результата обработки
        if (meta.ext === "blend" || meta.ext === "fbx") {
          // Симуляция конвертации в glb
          const glbName = filename.replace(/\.[^.]+$/, ".glb");
          fs.writeFileSync(path.join(assets.BASE_DIR, productId, "product", glbName), Buffer.from("dummy glb content"));
          meta.convertedTo = glbName;
        } else if (["mp3", "wav", "ogg", "flac", "m4a"].includes(meta.ext)) {
          // Симуляция генерации waveform
          const waveformName = filename.replace(/\.[^.]+$/, ".waveform.json");
          fs.writeFileSync(path.join(assets.BASE_DIR, productId, "product", waveformName), JSON.stringify({ data: [0.1, 0.5, 0.8, 0.3, 0.1] }));
          meta.waveformFile = waveformName;
        }
        
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
        console.log(`[ASSET PROCESSED] ${productId}/${filename} -> ready`);
      }, 1500); // 1.5 секунды симуляции
      
      res.json({ message: "Обработка запущена", meta });
    } catch (e) { console.error("[DIGITAL ASSET PROCESS ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== получение метаданных артефакта ===== */
  app.get("/api/digital/assets/meta/:productId/:filename", guard, async (req, res) => {
    try {
      const { productId, filename } = req.params;
      const meta = assets.getAssetMeta(productId, filename);
      if (!meta) return res.status(404).json({ error: "not_found" });
      
      // Проверка прав: только владелец продукта или покупатель может видеть метаданные
      const product = seg().products.find((p) => p.id === productId);
      if (!product) return res.status(404).json({ error: "not_found" });
      if (product.ownerId !== req.userId) {
        const isBuyer = seg().purchases.some((p) => p.productId === productId && p.userId === req.userId);
        if (!isBuyer) return res.status(403).json({ error: "forbidden" });
      }
      
      res.json(meta);
    } catch (e) { console.error("[DIGITAL ASSET META ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== загрузка публичного превью ===== */
  app.post("/api/digital/preview", guard, async (req, res) => {
    try {
      const body = Buffer.isBuffer(req.body) ? {} : req.body || {};
      const base64 = body.base64;
      const filename = body.filename || decodeFilename(req.get("x-file-name"));
      const type = req.get("x-product-type") || body.productType || req.query.type;
      if ((!base64 && !Buffer.isBuffer(req.body)) || !filename) return res.status(400).json({ error: "no_file" });
      if (typeof type !== "string" || !Object.prototype.hasOwnProperty.call(DIGITAL_CATALOG.types, type)) {
        return res.status(400).json({ error: "bad_type" });
      }
      const ext = path.extname(String(filename)).slice(1).toLowerCase();
      const previewKind = Object.keys(DIGITAL_CATALOG.previewFormats).find((kind) =>
        DIGITAL_CATALOG.previewFormats[kind].includes(ext)
      );
      if (!previewKind || !DIGITAL_CATALOG.types[type].previewModes.includes(previewKind)) {
        return res.status(400).json({ error: "bad_preview_format", allowed: previewExtensionsForType(type) });
      }
      const buf = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(String(base64).replace(/^data:.*?;base64,/, ""), "base64");
      if (!buf.length) return res.status(400).json({ error: "empty_file" });
      if (buf.length > DIGITAL_CATALOG.limits.uploadBytes) return res.status(413).json({ error: "too_large" });
      res.json({ previewUrl: storage.uploadPreview(buf, String(filename)) });
    } catch (e) { console.error("[DIGITAL PREVIEW ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== скачивание через presigned URL (проверка покупки обязательна) ===== */
  app.get("/api/digital/:id/download", guard, async (req, res) => {
    try {
      const s = seg();
      const p = s.products.find((x) => x.id === req.params.id);
      if (!p) return res.status(404).json({ error: "not_found" });
      const access = hasDigitalAccess(s, req.userId, p);
      if (!access.ok && p.ownerId !== req.userId) { // владелец может скачать свой файл, но это НЕ покупка
        logSecurity(null, { userId: req.userId, endpoint: "GET /api/digital/:id/download", productId: p.id, ipAddress: clientIp(req), action: "access_denied" });
        return res.status(403).json({ error: "no_access" });
      }
      const typeConfig = DIGITAL_CATALOG.types[p.type];
      if (!p.fileUrl || !typeConfig || !storage.hasDigitalFile(p.fileUrl, typeConfig.allowedExtensions)) {
        return res.status(409).json({ error: "file_not_uploaded" });
      }
      let url = "";
      writeSeg((x) => {
        const rec = x.purchases.find((pp) => pp.userId === req.userId && pp.productId === p.id);
        if (rec) rec.downloadCount += 1;
        p.stats.downloads += 1;
        url = storage.generatePresignedUrl(p.fileUrl); // путь вида /uploads/digital/<file> — раздаётся regex-маршрутом ниже
      });
      res.json({ downloadUrl: url, expiresInMinutes: 15 });
    } catch (e) { console.error("[DIGITAL DOWNLOAD ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== раздача файла по presigned ссылке (токен + срок) ===== */
  // Приватная папка server/uploads НЕ отдаётся статикой; единственный путь наружу — этот маршрут.
  // NB: Express 5 не поддерживает параметр с расширением (:filename.txt),
  // поэтому имя файла любого расширения матчится одним regex-маршрутом.
  app.get(/^\/uploads\/digital\/(.+)$/, async (req, res) => {
    try {
      const filename = req.params[0];
      const qs = `token=${req.query.token || ""}&expires=${req.query.expires || ""}`;
      const full = `/uploads/digital/${filename}?${qs}`;
      if (!storage.validatePresignedUrl(full)) return res.status(403).json({ error: "link_expired_or_invalid" });
      const filepath = path.join(__dirname, "uploads", "digital", path.basename(filename));
      if (!fs.existsSync(filepath)) return res.status(404).json({ error: "file_not_found" });
      res.sendFile(filepath);
    } catch (e) { console.error("[DIGITAL SERVE ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== содержимое промта/агента (только после покупки) ===== */
  app.get("/api/digital/:id/content", guard, async (req, res) => {
    try {
      const s = seg();
      const p = s.products.find((x) => x.id === req.params.id);
      if (!p) return res.status(404).json({ error: "not_found" });
      const access = hasDigitalAccess(s, req.userId, p);
      if (!access.ok && p.ownerId !== req.userId) {
        logSecurity(null, { userId: req.userId, endpoint: "GET /api/digital/:id/content", productId: p.id, ipAddress: clientIp(req), action: "content_access_denied" });
        return res.status(403).json({ error: "no_access" });
      }
      res.json({ type: p.type, systemPrompt: p.systemPrompt || null, agentConfig: p.agentConfig || null, documentation: p.documentation || null, version: p.version });
      // фиксируем просмотр контента как скачивание (для статистики продавца)
      if (access.ok) writeSeg((x) => { const rec = x.purchases.find((pp) => pp.userId === req.userId && pp.productId === p.id); if (rec) rec.downloadCount += 1; const pr = x.products.find((pp) => pp.id === p.id); pr.stats.downloads += 1; });
    } catch (e) { console.error("[DIGITAL CONTENT ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== тест-драйв (промты, скиллы и агенты): лимит на товар + rate limit 5/час/IP ===== */
  app.post("/api/digital/:id/test-drive", guard, async (req, res) => {
    try {
      if (isBlocked(req)) return res.status(423).json({ error: "ip_blocked" });
      const s = seg();
      const p = s.products.find((x) => x.id === req.params.id);
      if (!p || !["prompt", "agent", "skill"].includes(p.type)) return res.status(400).json({ error: "test_drive_unavailable" });
      // rate limit: 5 попыток в час с IP
      const key = `${req.userId}:${p.id}`;
      const ipKey = `ip:${clientIp(req)}`;
      writeSeg(() => {}); // гарантируем существование сегмента
      const st = seg();
      const nowHour = new Date().toISOString().slice(0, 13);
      st.testDrives[ipKey] = st.testDrives[ipKey] || { hour: nowHour, count: 0 };
      if (st.testDrives[ipKey].hour !== nowHour) st.testDrives[ipKey] = { hour: nowHour, count: 0 };
      if (st.testDrives[ipKey].count >= 5) return res.status(429).json({ error: "rate_limit" });
      st.testDrives[ipKey].count += 1;
      const td = st.testDrives[key] || { count: 0 };
      if (td.count >= (p.testDriveLimit || 2)) {
        logSecurity(null, { userId: req.userId, endpoint: "POST test-drive", productId: p.id, ipAddress: clientIp(req), action: "test_drive_exhausted" });
        return res.status(403).json({ error: "limit_reached", message: "Лимит бесплатных тестов исчерпан. Купите продукт, чтобы получить полный доступ." });
      }
      td.count += 1;
      writeSeg((x) => { x.testDrives[key] = td; x.testDrives[ipKey] = st.testDrives[ipKey]; });
      // mock-результат: эмулирует работу модели, реальный AI подключается позже
      const input = String(req.body.input || "").slice(0, 500);
      const result = p.type === "prompt"
        ? `[тест-драйв промта · ${p.targetAI}] Пример ответа на «${input}»: тёплая палитра, натуральные материалы, компактная мебель. Полный результат — после покупки.`
        : p.type === "skill"
          ? `[демо скилла · ${p.skillFormat}] Скилл получил «${input}». ${p.documentation || "Полная интеграция и файлы доступны после покупки."}`
          : `[тест-драйв агента · ${p.modelProvider}] Агент получил «${input}» → шаг 1: анализ, шаг 2: подготовка ответа. Полная конфигурация — после покупки.`;
      res.json({ result, attemptsLeft: Math.max(0, (p.testDriveLimit || 2) - td.count) });
    } catch (e) { console.error("[DIGITAL TESTDRIVE ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== покупка (эмуляция успешной оплаты) ===== */
  app.post("/api/digital/:id/purchase", guard, async (req, res) => {
    try {
      if (process.env.NODE_ENV === "production" || process.env.DIGITAL_PAYMENT_MOCK !== "true") {
        return res.status(503).json({ error: "payment_provider_unconfigured" });
      }
      const s = seg();
      const p = s.products.find((x) => x.id === req.params.id);
      if (!p) return res.status(404).json({ error: "not_found" });
      if (p.status !== "published") return res.status(409).json({ error: "not_available" });
      if (p.ownerId === req.userId) return res.status(400).json({ error: "own_product" });
      if (hasPurchase(s, req.userId, p.id)) return res.json({ ok: true, already: true });
      const purchase = { id: "pur_" + crypto.randomUUID(), userId: req.userId, productId: p.id, purchasedAt: new Date().toISOString(), downloadCount: 0, purchasedVersion: p.version };
      writeSeg((x) => {
        x.purchases.push(purchase);
        const pr = x.products.find((pp) => pp.id === p.id);
        pr.stats.salesCount += 1; pr.stats.revenue += p.price;
      });
      const buyer = await db.byId(req.userId);
      notifySeller(p.ownerId, "digital_product_purchased", "Новая продажа цифрового товара", `Куплен продукт «${p.title}» за ${p.price} ₽. Покупатель: ${(buyer && (buyer.name || buyer.email)) || "гость"}.`, `/profile/digital-sales`);
      notifyBuyer(req.userId, "digital_product_purchased", "Покупка подтверждена", `«${p.title}» доступен в разделе «Цифровые покупки». ${p.type === "prompt" || p.type === "agent" ? "Откройте доступ в интерфейсе." : "Скачайте файл в любое время."}`, `/profile/digital-purchases`);
      res.json({ ok: true, purchaseId: purchase.id });
    } catch (e) { console.error("[DIGITAL PURCHASE ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== мои покупки (кабинет покупателя) ===== */
  app.get("/api/digital/my/purchases", guard, async (req, res) => {
    try {
      const s = seg();
      const items = s.purchases.filter((x) => x.userId === req.userId).sort((a, b) => Date.parse(b.purchasedAt) - Date.parse(a.purchasedAt)).map((x) => {
        const p = s.products.find((pp) => pp.id === x.productId);
        if (!p) return { ...x, product: null, note: "Продавец удалил товар. Скачанные файлы остаются у вас." };
        const product = publicDigitalProduct(p);
        return { ...x, product, updateAvailable: product.version !== x.purchasedVersion };
      });
      res.json({ purchases: items });
    } catch (e) { console.error("[DIGITAL MY-PURCHASES ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== история версий ===== */
  app.get("/api/digital/:id/versions", softGuard, async (req, res) => {
    try {
      const s = seg();
      const p = s.products.find((x) => x.id === req.params.id);
      if (!p) return res.status(404).json({ error: "not_found" });
      const access = req.userId ? hasDigitalAccess(s, req.userId, p) : { ok: false };
      if (!access.ok && p.ownerId !== req.userId) return res.status(403).json({ error: "no_access" });
      res.json({ versions: s.versions.filter((v) => v.productId === p.id).sort((a, b) => Date.parse(b.releasedAt) - Date.parse(a.releasedAt)).map((version) => {
        const safe = { ...version };
        delete safe.fileUrl;
        return safe;
      }) });
    } catch (e) { console.error("[DIGITAL VERSIONS ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== новая версия (только владелец) + уведомления всем покупателям ===== */
  app.post("/api/digital/:id/version", guard, async (req, res) => {
    try {
      const { version, base64, filename } = req.body || {};
      if (!/^\d+\.\d+$/.test(String(version || ""))) return res.status(400).json({ error: "bad_version" });
      let err = null, oldVer = "";
      writeSeg((s) => {
        const p = s.products.find((x) => x.id === req.params.id);
        if (!p) { err = 404; return; }
        if (p.ownerId !== req.userId) { err = 403; return; }
        oldVer = p.version;
        if (Date.parse(version) <= 0) { /* noop */ }
        if (parseFloat(version) <= parseFloat(p.version)) { err = 400; return; }
        let fileUrl = p.fileUrl;
        if (base64 && filename) {
          const buf = Buffer.from(String(base64).replace(/^data:.*?;base64,/, ""), "base64");
          const result = assets.processAsset(buf, String(filename), req.params.id, "product");
          fileUrl = result.filepath;
        }
        p.version = version; p.fileUrl = fileUrl; p.updatedAt = new Date().toISOString();
        s.versions.push({ id: crypto.randomUUID(), productId: p.id, version, fileUrl, releasedAt: p.updatedAt });
        const buyers = [...new Set(s.purchases.filter((x) => x.productId === p.id).map((x) => x.userId))];
        for (const b of buyers) queueNotify(b, "digital_product_updated", "Продукт обновлён", `«${p.title}»: доступна версия ${version} (была ${oldVer}). Скачать бесплатно можно в «Моих цифровых покупках».`, `/profile/digital-purchases`);
      });
      if (err) return res.status(err).json({ error: err === 403 ? "forbidden" : err === 404 ? "not_found" : "bad_version" });
      res.json({ ok: true, version });
    } catch (e) { console.error("[DIGITAL VERSION ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== аналитика продавца + CSV ===== */
  app.get("/api/digital/seller/analytics", guard, async (req, res) => {
    try {
      const s = seg();
      const mine = s.products.filter((p) => p.ownerId === req.userId);
      const ids = new Set(mine.map((p) => p.id));
      const myPurchases = s.purchases.filter((x) => ids.has(x.productId));
      const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
      const byDay = {};
      for (const pu of myPurchases) { const d = pu.purchasedAt.slice(0, 10); byDay[d] = (byDay[d] || 0) + 1; }
      if (String(req.query.format) === "csv") {
        const rows = ["product_id,title,type,version,sales,revenue,downloads,rating"];
        for (const p of mine) rows.push([p.id, `"${p.title.replace(/"/g, '""')}"`, p.type, p.version, p.stats.salesCount, p.stats.revenue, p.stats.downloads, p.stats.rating].join(","));
        res.setHeader("Content-Type", "text/csv; charset=utf-8").setHeader("Content-Disposition", "attachment; filename=digital-analytics.csv");
        return res.send("\uFEFF" + rows.join("\n"));
      }
      res.json({
        dashboard: {
          totalRevenue: mine.reduce((a, p) => a + p.stats.revenue, 0),
          salesThisMonth: myPurchases.filter((x) => Date.parse(x.purchasedAt) >= monthStart.getTime()).length,
          totalDownloads: mine.reduce((a, p) => a + p.stats.downloads, 0),
          avgRating: mine.length ? +(mine.reduce((a, p) => a + p.stats.rating, 0) / mine.length).toFixed(2) : 0,
        },
        salesByDay: byDay,
        recentPurchases: myPurchases.slice(-20).reverse(),
        products: mine.map(publicDigitalProduct),
      });
    } catch (e) { console.error("[DIGITAL ANALYTICS ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  /* ===== подписки (§10) ===== */
  app.get("/api/digital/subscriptions/plans", (_q, res) => res.json({ plans: PLANS }));

  app.post("/api/digital/subscriptions/checkout", guard, async (req, res) => {
    try {
      const plan = PLANS.find((p) => p.id === req.body.planId);
      if (!plan) return res.status(400).json({ error: "bad_plan" });
      const start = new Date();
      const end = new Date(start.getTime() + (plan.billingCycle === "yearly" ? 365 : 30) * DAY);
      const sub = { id: "sub_" + crypto.randomUUID(), userId: req.userId, planId: plan.id, status: "active", currentPeriodStart: start.toISOString(), currentPeriodEnd: end.toISOString(), autoRenew: true, paymentMethodId: req.body.paymentMethodId || "pm_mock" };
      writeSeg((s) => { (s.subscriptions = s.subscriptions || []).push(sub); });
      queueNotify(req.userId, "subscription_renewed", "Подписка оформлена", `Тариф «${plan.name}» активен до ${end.toLocaleDateString("ru-RU")}.`, "/profile/subscriptions");
      res.json({ subscription: sub });
    } catch (e) { console.error("[SUB CHECKOUT ERROR]", e); res.status(500).json({ error: "server" }); }
  });

  app.get("/api/digital/my/subscriptions", guard, async (req, res) => {
    try {
      const s = seg();
      const subs = (s.subscriptions || []).filter((x) => x.userId === req.userId).map((x) => ({ ...x, plan: PLANS.find((p) => p.id === x.planId) }));
      res.json({ subscriptions: subs });
    } catch (_e) { res.status(500).json({ error: "server" }); }
  });

  app.post("/api/digital/my/subscriptions/:planId/auto-renew", guard, async (req, res) => {
    try {
      let ok = false;
      writeSeg((s) => {
        const sub = (s.subscriptions || []).find((x) => x.userId === req.userId && x.planId === req.params.planId && x.status === "active");
        if (!sub) return;
        sub.autoRenew = !!req.body.enabled; ok = true;
      });
      if (!ok) return res.status(404).json({ error: "not_found" });
      res.json({ ok: true });
    } catch (_e) { res.status(500).json({ error: "server" }); }
  });

  /* фоновый процесс суточного обслуживания подписок + очистка просроченных presigned */
  setInterval(() => {
    try {
      const now = Date.now();
      writeSeg((s) => {
        for (const sub of s.subscriptions || []) {
          const end = Date.parse(sub.currentPeriodEnd);
          if (sub.status === "active" && end <= now) {
            if (sub.autoRenew) {
              const plan = PLANS.find((p) => p.id === sub.planId);
              sub.currentPeriodStart = new Date(end).toISOString();
              sub.currentPeriodEnd = new Date(end + (plan.billingCycle === "yearly" ? 365 : 30) * DAY).toISOString();
              queueNotify(sub.userId, "subscription_renewed", "Подписка продлена", `Тариф «${plan.name}» продлён на следующий период.`, "/profile/subscriptions");
            } else { sub.status = "expired"; queueNotify(sub.userId, "subscription_expired", "Подписка истекла", "Доступ к каталогу подписки закрыт. Скачанные файлы остались у вас навсегда.", "/profile/subscriptions"); }
          }
          if (sub.status === "active" && !sub.autoRenew && end - now <= 3 * DAY && end - now > 2 * DAY) {
            queueNotify(sub.userId, "subscription_expiring", "Подписка скоро истекает", `Осталось 3 дня. Автопродление выключено.`, "/profile/subscriptions");
          }
        }
      });
    } catch (e) { console.error("[SUB DAEMON ERROR]", e); }
  }, 24 * 3600 * 1000);

  console.log("[digital] routes mounted | приватное хранилище: server/uploads/digital | подписки: " + PLANS.length + " тарифа");
}

/* ---------- уведомления: переиспользуем createNotification из index.cjs, если он проброшен; иначе пишем напрямую ---------- */
let _notifySink = null;
function setNotifySink(fn) { _notifySink = fn; }
function queueNotify(userId, type, title, text, link) {
  if (_notifySink) { _notifySink(userId, type, title, text, link); return; }
  directNotify(userId, type, title, text, link);
}
function directNotify(userId, type, title, text, link) {
  const d = load();
  if (!d.notifications) d.notifications = [];
  d.notifications.push({ id: crypto.randomUUID(), user_id: userId, type, title, text, link: link || "/profile", read: false, created_at: new Date().toISOString() });
  save(d);
  console.log(`[SMTP ЭМУЛЯЦИЯ] Письмо пользователю ${userId}: Тема "[Quantiform] ${title}"`);
}
function notifySeller(ownerId, type, title, text, link) { queueNotify(ownerId, type, title, text, link); }
function notifyBuyer(userId, type, title, text, link) { queueNotify(userId, type, title, text, link); }

module.exports.setNotifySink = setNotifySink;
module.exports.hasDigitalAccess = function (userId, productId) { const s = seg(); const p = s.products.find((x) => x.id === productId); return p ? hasDigitalAccess(s, userId, p).ok : false; };
