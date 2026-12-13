import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import catalog from "../../shared/digital-catalog.json";

type DigitalServer = { mount: (app: express.Express, options: Record<string, unknown>) => void };

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "quantiform-digital-"));
let app: express.Express;
let digitalServer: DigitalServer;
const sellerId = "seller-digital-test";

function requiredFieldsFor(type: string): Record<string, unknown> {
  const values: Record<string, unknown> = {
    techStack: ["TypeScript"],
    systemPrompt: "You are a helpful assistant.",
    targetAI: "gpt4",
    skillFormat: "json",
    agentConfig: { name: "test-agent" },
    modelProvider: "openai",
    billingCycle: "monthly",
    includedProducts: ["sample-product"],
    platform: "Web",
    designApplications: ["Figma"],
    genre: "Ambient",
    language: "ru",
    level: "beginner",
    integrations: ["Telegram"],
  };
  const descriptor = catalog.types[type as keyof typeof catalog.types];
  return Object.fromEntries(descriptor.requiredFields.map((field) => [field, values[field]]));
}

beforeAll(async () => {
  process.env.DIGITAL_DB_FILE = path.join(tempDir, "digital-db.json");
  process.env.DIGITAL_UPLOADS_DIR = path.join(tempDir, "uploads");
  process.env.PUBLIC_PREVIEWS_DIR = path.join(tempDir, "previews");
  process.env.DIGITAL_PAYMENT_MOCK = "false";

  const module = await import("../../server/digital.cjs") as unknown as DigitalServer;
  digitalServer = module.mount ? module : (module as unknown as { default: DigitalServer }).default;
  app = express();
  app.use(express.json());
  const authenticate = (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.userId = req.header("x-user-id") || undefined;
    next();
  };
  digitalServer.mount(app, {
    guard: authenticate,
    softGuard: authenticate,
    db: { byId: async () => null },
  });
});

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("digital product server lifecycle", () => {
  it("creates and idempotently updates published products for all catalog types", async () => {
    const storage = await import("../../server/digital-storage.cjs") as unknown as {
      uploadDigitalFile: (data: Buffer, name: string) => string;
      uploadPreview: (data: Buffer, name: string) => string;
    };

    for (const [type, descriptor] of Object.entries(catalog.types)) {
      const fileUrl = storage.uploadDigitalFile(Buffer.from("product"), `product.${descriptor.allowedExtensions[0]}`);
      const previewUrl = storage.uploadPreview(Buffer.from("preview"), "preview.png");
      const id = `dp-test-${type}`;
      const payload = {
        id,
        type,
        status: "published",
        title: `Test ${type} product`,
        description: `A valid product description for ${type} digital product.`,
        price: 100,
        licenseType: "personal",
        fileUrl,
        previewUrl,
        previewMode: "image",
        ...requiredFieldsFor(type),
      };
      const created = await request(app).post("/api/digital/products").set("x-user-id", sellerId).send(payload);
      expect(created.status, `${type} create`).toBe(200);
      expect(created.body.product).toMatchObject({ id, type, status: "published", ownerId: sellerId });

      const updated = await request(app).post("/api/digital/products").set("x-user-id", sellerId).send({ ...payload, title: `Updated ${type} product` });
      expect(updated.status, `${type} update`).toBe(200);
      expect(updated.body.product.title).toBe(`Updated ${type} product`);
    }

    const list = await request(app).get("/api/digital/products").set("x-user-id", sellerId);
    expect(list.body.products).toHaveLength(Object.keys(catalog.types).length);
  });

  it("keeps drafts private and returns only the authenticated seller's products", async () => {
    const ownerDraft = await request(app).post("/api/digital/products")
      .set("x-user-id", sellerId)
      .send({ id: "dp-owner-draft", type: "3d_model", status: "draft", title: "", description: "" });
    expect(ownerDraft.status).toBe(200);

    const otherDraft = await request(app).post("/api/digital/products")
      .set("x-user-id", "another-seller")
      .send({ id: "dp-other-draft", type: "3d_model", status: "draft", title: "", description: "" });
    expect(otherDraft.status).toBe(200);

    const ownerList = await request(app).get(`/api/digital/products?ownerId=${sellerId}`).set("x-user-id", sellerId);
    expect(ownerList.body.products.some((product: { id: string }) => product.id === "dp-owner-draft")).toBe(true);
    expect(ownerList.body.products.some((product: { id: string }) => product.id === "dp-other-draft")).toBe(false);

    const anonymousRead = await request(app).get("/api/digital/products/dp-owner-draft");
    expect(anonymousRead.status).toBe(404);
    const ownerRead = await request(app).get("/api/digital/products/dp-owner-draft").set("x-user-id", sellerId);
    expect(ownerRead.body.product.id).toBe("dp-owner-draft");
  });

  it("rejects publishing a type without its required type-specific fields", async () => {
    const invalid = await request(app).post("/api/digital/products").set("x-user-id", sellerId).send({
      id: "dp-invalid-prompt",
      type: "prompt",
      status: "published",
      title: "Valid title",
      description: "A valid product description with enough length.",
      price: 10,
      licenseType: "personal",
      fileUrl: "/uploads/digital/missing.txt",
      previewUrl: "/previews/missing.png",
      previewMode: "image",
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toBe("required_systemPrompt");
  });

  it("does not grant download access without a configured payment provider", async () => {
    const checkout = await request(app).post("/api/digital/dp-test-site/purchase").set("x-user-id", "buyer-test");
    expect(checkout.status).toBe(503);
    expect(checkout.body.error).toBe("payment_provider_unconfigured");
    const download = await request(app).get("/api/digital/dp-test-site/download").set("x-user-id", "buyer-test");
    expect(download.status).toBe(403);
    expect(download.body.error).toBe("no_access");
  });
});
