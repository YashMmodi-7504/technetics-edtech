import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUnauthenticatedHandler } from "./client";
import { uploadFile, validateUpload } from "./upload";

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  setUnauthenticatedHandler(() => {});
  document.cookie = "csrf_token=tok-1; path=/";
});

afterEach(() => {
  vi.unstubAllGlobals();
  setUnauthenticatedHandler(null);
  document.cookie = "csrf_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
});

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("uploadFile (3-step upload-intent flow)", () => {
  it("creates an intent, PUTs the bytes with returned headers + CSRF, then completes", async () => {
    const file = new File(["%PDF-1.7 test"], "report.pdf", { type: "application/pdf" });
    const fileOut = {
      id: "f1",
      original_name: "report.pdf",
      content_type: "application/pdf",
      size_bytes: file.size,
      download_url: "/api/v1/files/f1/download",
    };
    fetchMock
      .mockResolvedValueOnce(
        json(201, { file_id: "f1", upload_url: "/api/v1/files/f1/content", method: "PUT", headers: { "Content-Type": "application/pdf" } }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json(200, fileOut));

    await expect(uploadFile(file, "submission")).resolves.toEqual(fileOut);

    const [intentUrl, intentInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(intentUrl).toBe("/api/v1/files/upload-intents");
    expect(JSON.parse(intentInit.body as string)).toEqual({
      filename: "report.pdf",
      content_type: "application/pdf",
      size_bytes: file.size,
      purpose: "submission",
    });

    const [putUrl, putInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(putUrl).toBe("/api/v1/files/f1/content");
    expect(putInit.method).toBe("PUT");
    expect(putInit.body).toBe(file);
    expect((putInit.headers as Record<string, string>)["Content-Type"]).toBe("application/pdf");
    expect((putInit.headers as Record<string, string>)["X-CSRF-Token"]).toBe("tok-1");

    const [completeUrl, completeInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(completeUrl).toBe("/api/v1/files/f1/complete");
    expect(completeInit.method).toBe("POST");
  });

  it("rejects disallowed types and oversized files before calling the API", async () => {
    const exe = new File(["x"], "tool.exe");
    expect(validateUpload(exe)).toMatch(/isn't allowed/);
    await expect(uploadFile(exe, "submission")).rejects.toThrow(/isn't allowed/);

    const big = new File(["x"], "big.zip");
    Object.defineProperty(big, "size", { value: 26 * 1024 * 1024 });
    expect(validateUpload(big)).toMatch(/25 MB/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
