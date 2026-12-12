import { describe, expect, it } from "vitest";
import { checkAttachmentsBlock } from "./attachment-limits";

describe("checkAttachmentsBlock", () => {
  it("passes a block that sets nothing", () => {
    expect(checkAttachmentsBlock({}).ok).toBe(true);
  });

  it("passes each setting the instance config gives", () => {
    const result = checkAttachmentsBlock({
      quotaFiles: 3,
      quotaMb: 50,
      quotaWindowMinutes: 60,
      mediaMaxMb: 250,
    });
    expect(result.ok).toBe(true);
  });

  it("refuses a megabyte quota under the size limit of one file", () => {
    expect(checkAttachmentsBlock({ quotaMb: 9 })).toEqual({
      ok: false,
      error: {
        code: "invalid",
        issues: [
          "attachments.quotaMb: must be at least 10, the megabyte limit of one file",
        ],
      },
    });
  });

  it("passes a megabyte quota equal to the size limit of one file", () => {
    expect(checkAttachmentsBlock({ quotaMb: 10 }).ok).toBe(true);
  });
});
