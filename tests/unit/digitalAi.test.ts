import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DigitalProduct } from "../../src/types/digital";
import { useAppStore } from "../../src/lib/store";
import { useDigitalStore } from "../../src/lib/digital";

const sellerId = "seller-digital-ai-test";

const product: DigitalProduct = {
  id: "dp-digital-ai-test",
  ownerId: sellerId,
  type: "3d_model",
  title: "Test model",
  description: "Test description",
  price: 0,
  licenseType: "personal",
  version: "1.0",
  fileUrl: "",
  previewUrl: "",
  stats: { downloads: 0, revenue: 0, rating: 0, salesCount: 0 },
  testDriveLimit: 2,
  status: "draft",
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:00:00.000Z",
};

beforeEach(() => {
  vi.useFakeTimers();
  useAppStore.setState({ session: { userId: sellerId, role: "seller", name: "Test seller", email: "seller@test.invalid" } });
  useDigitalStore.setState({ products: [product] });
});

afterEach(() => {
  useDigitalStore.setState({ products: [] });
  useAppStore.setState({ session: null });
  localStorage.removeItem("quantiform-digital-v1");
  localStorage.removeItem("uyutart-app-v3");
  vi.useRealTimers();
});

describe("digital AI card generation", () => {
  it("generates ten slides and a video for an owned dp product", async () => {
    expect(useDigitalStore.getState().triggerAIGeneration(product.id)).toBe(true);
    expect(useDigitalStore.getState().products[0].ai_status).toBe("processing");

    await vi.advanceTimersByTimeAsync(5000);

    const generated = useDigitalStore.getState().products[0];
    expect(generated.ai_status).toBe("ready");
    expect(generated.ai_assets?.info_slides).toHaveLength(10);
    expect(generated.ai_assets?.video_15s).toMatch(/^https:\/\//);
  });

  it("rejects generation for a product owned by another seller", () => {
    useAppStore.setState({
      session: { userId: "another-seller", role: "seller", name: "Other seller", email: "other@test.invalid" },
    });

    expect(useDigitalStore.getState().triggerAIGeneration(product.id)).toBe(false);
    expect(useDigitalStore.getState().products[0].ai_status).toBeUndefined();
  });
});
