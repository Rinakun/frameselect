import { describe, expect, it } from "vitest";
import { createGallerySchema, feedbackBatchSchema, pinSchema } from "./index";

describe("gallery contracts", () => {
  it("requires an exact six digit PIN", () => {
    expect(pinSchema.safeParse("482913").success).toBe(true);
    expect(pinSchema.safeParse("48291").success).toBe(false);
    expect(pinSchema.safeParse("secret").success).toBe(false);
  });

  it("caps selections at 300", () => {
    const result = createGallerySchema.safeParse({
      title: "Wisuda Rina",
      clientName: "Rina",
      driveFolderUrl: "https://drive.google.com/drive/folders/abc_DEF-123",
      pin: "482913",
      maxSelections: 301,
    });
    expect(result.success).toBe(false);
  });

  it("accepts comments for an unselected photo", () => {
    const result = feedbackBatchSchema.safeParse({
      feedback: [
        {
          photoId: "6a1e8f30-7bb8-44ba-b876-bddba8e765b0",
          selected: false,
          comment: "Gunakan pose ini sebagai referensi.",
        },
      ],
    });
    expect(result.success).toBe(true);
  });
});
