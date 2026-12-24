const {
  validate: validateInput,
  SELLER_PROFILE_PATCH,
  SELLER_LEGAL_INFO_PATCH,
  SELLER_PROFILE_COMPLETE_PATCH,
} = require("./validators.cjs");

async function mergeSellerJsonb(db, userId, patch) {
  if (db.pool && typeof db.pool.connect === "function") {
    const client = await db.pool.connect();

    try {
      await client.query("BEGIN");

      const result = await client.query(
        "SELECT seller_profile, legal_info FROM users WHERE id = $1 FOR UPDATE",
        [userId]
      );

      if (!result.rows[0]) {
        await client.query("ROLLBACK");
        return null;
      }

      const current = result.rows[0];
      const hasProfile = Object.prototype.hasOwnProperty.call(patch, "seller_profile");
      const hasLegalInfo = Object.prototype.hasOwnProperty.call(patch, "legal_info");

      const nextProfile = hasProfile
        ? { ...(current.seller_profile || {}), ...patch.seller_profile }
        : current.seller_profile;

      const nextLegalInfo = hasLegalInfo
        ? { ...(current.legal_info || {}), ...patch.legal_info }
        : current.legal_info;

      const updated = await client.query(
        `UPDATE users
         SET seller_profile = CASE WHEN $2 THEN $3::jsonb ELSE seller_profile END,
             legal_info = CASE WHEN $4 THEN $5::jsonb ELSE legal_info END,
             updated_at = now()
         WHERE id = $1
         RETURNING seller_profile, legal_info`,
        [
          userId,
          hasProfile,
          hasProfile ? JSON.stringify(nextProfile) : null,
          hasLegalInfo,
          hasLegalInfo ? JSON.stringify(nextLegalInfo) : null,
        ]
      );

      await client.query("COMMIT");
      return updated.rows[0] || null;
    } catch (e) {
      try {
        await client.query("ROLLBACK");
      } catch {}
      throw e;
    } finally {
      client.release();
    }
  }

  const current = (typeof db.byId === "function" ? await db.byId(userId) : null)
    || await db.update(userId, {});

  if (!current) return null;

  const update = {};

  if (Object.prototype.hasOwnProperty.call(patch, "seller_profile")) {
    update.seller_profile = {
      ...(current.seller_profile || {}),
      ...patch.seller_profile,
    };
  }

  if (Object.prototype.hasOwnProperty.call(patch, "legal_info")) {
    update.legal_info = {
      ...(current.legal_info || {}),
      ...patch.legal_info,
    };
  }

  return db.update(userId, update);
}

function mount(app, { guard, db, tariffs }) {
  app.get("/api/seller/profile", guard, async (req, res) => {
    try {
      const u = (typeof db.byId === "function" ? await db.byId(req.userId) : null)
        || await db.update(req.userId, {});

      res.json({
        ok: true,
        profile: u?.seller_profile || null,
        legal_info: u?.legal_info || null,
      });
    } catch (e) {
      res.status(500).json({
        error: "server",
        message: String(e && e.message || e),
      });
    }
  });

  app.patch("/api/seller/profile/complete", guard, async (req, res) => {
    try {
      const validation = validateInput(SELLER_PROFILE_COMPLETE_PATCH, req.body);

      if (!validation.ok) {
        return res.status(400).json({
          error: "validation",
          message: "Данные профиля продавца не прошли проверку",
          errors: validation.errors,
        });
      }

      const { profile, legalInfo } = validation.data;
      let u;

      if (db.pool && typeof db.pool.connect === "function") {
        const client = await db.pool.connect();

        try {
          await client.query("BEGIN");

          const result = await client.query(
            "SELECT seller_profile, legal_info FROM users WHERE id = $1 FOR UPDATE",
            [req.userId]
          );

          if (!result.rows[0]) {
            await client.query("ROLLBACK");
            return res.status(404).json({ error: "user_not_found" });
          }

          const current = result.rows[0];

          const nextProfile = profile
            ? { ...(current.seller_profile || {}), ...profile }
            : current.seller_profile;

          const nextLegalInfo = legalInfo
            ? { ...(current.legal_info || {}), ...legalInfo }
            : current.legal_info;

          const updated = await client.query(
            `UPDATE users
             SET seller_profile = CASE WHEN $2 THEN $3::jsonb ELSE seller_profile END,
                 legal_info = CASE WHEN $4 THEN $5::jsonb ELSE legal_info END,
                 updated_at = now()
             WHERE id = $1
             RETURNING seller_profile, legal_info`,
            [
              req.userId,
              !!profile,
              profile ? JSON.stringify(nextProfile) : null,
              !!legalInfo,
              legalInfo ? JSON.stringify(nextLegalInfo) : null,
            ]
          );

          await client.query("COMMIT");
          u = updated.rows[0];
        } catch (e) {
          try {
            await client.query("ROLLBACK");
          } catch {}
          throw e;
        } finally {
          client.release();
        }
      } else {
        const cur = (typeof db.byId === "function" ? await db.byId(req.userId) : null)
          || await db.update(req.userId, {});

        const update = {};

        if (profile) {
          update.seller_profile = {
            ...(cur?.seller_profile || {}),
            ...profile,
          };
        }

        if (legalInfo) {
          update.legal_info = {
            ...(cur?.legal_info || {}),
            ...legalInfo,
          };
        }

        u = await db.update(req.userId, update);
      }

      res.json({
        ok: true,
        profile: u?.seller_profile ?? null,
        legal_info: u?.legal_info ?? null,
      });
    } catch (e) {
      res.status(500).json({
        error: "server",
        message: String(e && e.message || e),
      });
    }
  });

  app.patch("/api/seller/profile", guard, async (req, res) => {
    try {
      const validation = validateInput(SELLER_PROFILE_PATCH, req.body);

      if (!validation.ok) {
        return res.status(400).json({
          error: "validation",
          message: "Данные профиля продавца не прошли проверку",
          errors: validation.errors,
        });
      }

      const patch = validation.data;

      if (patch.legalType !== undefined) {
        if (typeof tariffs?.changeSellerLegalType !== "function") {
          return res.status(503).json({
            ok: false,
            error: "tariff_service_unavailable",
            message: "Сервис синхронизации правовой формы недоступен",
          });
        }

        const result = await tariffs.changeSellerLegalType(
          req.userId,
          patch.legalType,
          patch
        );

        return res.json({
          ok: true,
          profile: result.profile,
          tariff: {
            legalType: result.legalType,
            commissionRate: result.commissionRate,
            sellerPlanId: result.sellerPlanId,
            buyerPlanId: result.buyerPlanId,
          },
        });
      }

      const u = await mergeSellerJsonb(db, req.userId, {
        seller_profile: patch,
      });

      if (!u) {
        return res.status(404).json({ error: "user_not_found" });
      }

      res.json({
        ok: true,
        profile: u.seller_profile || {},
      });
    } catch (e) {
      res.status(500).json({
        error: "server",
        message: String(e && e.message || e),
      });
    }
  });

  app.patch("/api/seller/legal-info", guard, async (req, res) => {
    try {
      const validation = validateInput(SELLER_LEGAL_INFO_PATCH, req.body);

      if (!validation.ok) {
        return res.status(400).json({
          error: "validation",
          message: "Юридические реквизиты не прошли проверку",
          errors: validation.errors,
        });
      }

      const patch = validation.data;

      const u = await mergeSellerJsonb(db, req.userId, {
        legal_info: patch,
      });

      if (!u) {
        return res.status(404).json({ error: "user_not_found" });
      }

      res.json({
        ok: true,
        legal_info: u.legal_info || {},
      });
    } catch (e) {
      res.status(500).json({
        error: "server",
        message: String(e && e.message || e),
      });
    }
  });
}

module.exports = { mount };
