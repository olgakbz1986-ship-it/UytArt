const PUBLIC_PROFILE_FIELDS = [
  "shopLogo",
  "masterAvatar",
  "isMaster",
  "acceptsCustomOrders",
  "masterName",
  "yearsExperience",
  "businessStory",
  "achievements",
  "categories",
  "productionGallery",
  "videoTourUrl",
  "submittedAt",
  "shopGeoMode",
  "shopGeoCities",
  "deliverySettings",
];

const PUBLIC_DELIVERY_SETTINGS_FIELDS = [
  "hasInstallation",
  "installationTimeHours",
  "deliveryCost",
  "nextAvailableDate",
  "blockedDates",
];

function publicDeliverySettingsOf(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }

  const settings = {};

  for (const key of PUBLIC_DELIVERY_SETTINGS_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) {
      settings[key] = raw[key];
    }
  }

  return settings;
}

function publicProfileOf(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const profile = {};

  for (const key of PUBLIC_PROFILE_FIELDS) {
    if (key === "deliverySettings") {
      const settings = publicDeliverySettingsOf(source[key]);
      if (settings !== undefined) profile[key] = settings;
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(source, key)) {
      profile[key] = source[key];
    }
  }

  return profile;
}

function mount(app, { repo }) {
  app.get("/api/seller/public/:slug", async (req, res) => {
    try {
      const slug = String(req.params.slug || "").trim();

      if (!slug) {
        return res.status(404).json({
          ok: false,
          error: "seller_not_found",
        });
      }

      const seller = await repo.getPublicSellerBySlug(slug);

      if (!seller) {
        return res.status(404).json({
          ok: false,
          error: "seller_not_found",
        });
      }

      return res.json({
        ok: true,
        seller: {
          sellerId: String(seller.seller_id),
          ownerId: String(seller.user_id),
          type: seller.type || "shop",
          slug: seller.slug,
          name: seller.name || "",
          city: seller.city || "",
          avatarUrl: seller.avatar_url || null,
          description: seller.description || "",
          legalType: seller.legal_type || null,
          profile: publicProfileOf(seller.seller_profile),
        },
      });
    } catch (e) {
      console.error("[PUBLIC SELLER API ERROR]", e);
      return res.status(500).json({
        ok: false,
        error: "server",
      });
    }
  });
}

module.exports = {
  mount,
  publicProfileOf,
  PUBLIC_PROFILE_FIELDS,
};
