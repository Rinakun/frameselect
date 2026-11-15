import { describe, expect, it } from "vitest";
import {
  extractDriveFolderId,
  extractDriveResourceKey,
  mediaObjectKey,
  signMediaCookie,
  verifyMediaCookie,
} from "./index";

describe("Drive folder URL", () => {
  it.each([
    ["https://drive.google.com/drive/folders/abc_DEF-123", "abc_DEF-123"],
    ["https://drive.google.com/drive/u/0/folders/abc_DEF-123?usp=sharing", "abc_DEF-123"],
    ["https://drive.google.com/open?id=abc_DEF-123", "abc_DEF-123"],
  ])("parses %s", (url, expected) => expect(extractDriveFolderId(url)).toBe(expected));

  it("rejects another host", () => {
    expect(() => extractDriveFolderId("https://example.com/drive/folders/abc_DEF-123")).toThrow();
  });

  it("extracts an optional resource key", () => {
    expect(
      extractDriveResourceKey(
        "https://drive.google.com/drive/folders/abc_DEF-123?resourcekey=0-demo_key",
      ),
    ).toBe("0-demo_key");
  });
});

describe("media authorization", () => {
  it("round trips a signed cookie", () => {
    const value = signMediaCookie(
      { galleryId: "gallery-id", expiresAt: Math.floor(Date.now() / 1000) + 60 },
      "a-secret-long-enough-for-the-test",
    );
    expect(verifyMediaCookie(value, "a-secret-long-enough-for-the-test")?.galleryId).toBe(
      "gallery-id",
    );
  });

  it("uses immutable tenant-scoped keys", () => {
    expect(
      mediaObjectKey({
        tenantId: "tenant",
        galleryId: "gallery",
        photoId: "photo",
        checksum: "abc/..",
        variant: "thumb",
      }),
    ).toBe("tenant/tenant/gallery/gallery/photo/abc/thumb.webp");
  });
});
