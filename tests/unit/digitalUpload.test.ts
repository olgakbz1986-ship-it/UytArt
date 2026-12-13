import { afterEach, describe, expect, it, vi } from "vitest";
import { DIGITAL_UPLOAD_LIMIT_BYTES } from "../../src/types/digital";
import { DigitalUploadError, uploadDigitalAsset, uploadErrorMessage } from "../../src/lib/digitalUpload";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("digital upload client", () => {
  it("sends the original binary file with the product type and returns an absolute URL", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ previewUrl: "/previews/model.stl" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ));
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["stl"], "model.stl");

    await expect(uploadDigitalAsset("preview", file, "3d_model"))
      .resolves.toBe(new URL("/previews/model.stl", window.location.origin).toString());
    expect(fetchMock).toHaveBeenCalledWith("/api/digital/preview", expect.objectContaining({
      method: "POST",
      credentials: "include",
      body: file,
      headers: {
        "Content-Type": "application/octet-stream",
        "X-File-Name": "model.stl",
        "X-Product-Type": "3d_model",
      },
    }));
  });

  it("rejects oversized files before making a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const file = new File([], "large.stl");
    Object.defineProperty(file, "size", { value: DIGITAL_UPLOAD_LIMIT_BYTES + 1 });

    await expect(uploadDigitalAsset("product", file, "3d_model"))
      .rejects.toMatchObject({ status: 413, code: "too_large" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps actionable server error codes", () => {
    expect(uploadErrorMessage(401, "no_session")).toContain("Сессия истекла");
    expect(uploadErrorMessage(400, "bad_file_format", ["stl", "obj"])).toContain("stl, obj");
  });

  it("represents upload errors with structured HTTP details", () => {
    const error = new DigitalUploadError("bad type", 400, "bad_type");
    expect(error).toMatchObject({ status: 400, code: "bad_type" });
  });
});
