import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as TokenClientModule from "@web/utils/diffTokens/client";

vi.mock("@web/utils/diffTokens/client", async (importOriginal) => {
  const actual = await importOriginal<typeof TokenClientModule>();
  return { ...actual, primeDiffTokenWorker: vi.fn() };
});

import { Roles, type Role } from "brief-core/types";
import type { Brief, BriefChunk } from "@web/features/brief/model";
import { briefFixture, makeChunk } from "@web/features/brief/test-utils";
import { primeDiffTokenWorker } from "@web/utils/diffTokens/client";
import { GrammarNames } from "@web/utils/diffTokens/types";
import { primeBriefHighlighter } from "./prime-highlighter";

function makeFileChunk(
  file: string,
  changeGroupId = "g1",
  role: Role = Roles.CORE,
): BriefChunk {
  return {
    ...makeChunk(),
    id: `${changeGroupId}-${file}`,
    file,
    changeGroupId,
    role,
    loc: { added: 10, deleted: 0 },
  };
}

function makeBrief(chunks: BriefChunk[], ...groupIds: string[]): Brief {
  const [group] = briefFixture.changeGroups;
  if (group === undefined) {
    throw new Error("the fixture has no change group");
  }

  const brief = { ...briefFixture, chunks };
  delete brief.readingOrder;
  brief.changeGroups = groupIds.map((id) => ({ ...group, id }));
  return brief;
}

function stubDevice(device: Record<string, unknown>): void {
  vi.stubGlobal("navigator", { hardwareConcurrency: 8, ...device });
}

beforeEach(() => {
  stubDevice({});
});

afterEach(() => {
  vi.mocked(primeDiffTokenWorker).mockReset();
  vi.unstubAllGlobals();
});

describe("primeBriefHighlighter", () => {
  it("primes the languages of the group the reader meets first", () => {
    const brief = makeBrief(
      [makeFileChunk("a.py", "g1"), makeFileChunk("b.go", "g2")],
      "g1",
      "g2",
    );
    brief.readingOrder = [
      { groupId: "g2", why: "first" },
      { groupId: "g1", why: "second" },
    ];
    primeBriefHighlighter(brief);

    expect(primeDiffTokenWorker).toHaveBeenCalledWith([GrammarNames.GO]);
  });

  it("primes two languages of the first four cards at most", () => {
    const files = ["a.py", "b.go", "c.rs", "d.java", "e.css"];
    const chunks = files.map((file) => makeFileChunk(file));
    primeBriefHighlighter(makeBrief(chunks, "g1"));

    const [languages] = vi.mocked(primeDiffTokenWorker).mock.calls[0] ?? [];
    expect(languages).toHaveLength(2);
    expect(languages).not.toContain(GrammarNames.CSS);
  });

  it("reads core cards before supporting ones", () => {
    const supporting = ["a.py", "b.py", "c.py", "d.py"].map((file) =>
      makeFileChunk(file, "g1", Roles.SUPPORTING),
    );
    const chunks = [...supporting, makeFileChunk("e.go")];
    primeBriefHighlighter(makeBrief(chunks, "g1"));

    expect(primeDiffTokenWorker).toHaveBeenCalledWith(
      expect.arrayContaining([GrammarNames.GO]),
    );
  });

  it("leaves out a language the whole brief's budget refuses", () => {
    const heavy = {
      ...makeFileChunk("b.php", "g2"),
      loc: { added: 900, deleted: 0 },
    };
    const chunks = [makeFileChunk("a.cpp", "g1"), heavy];
    primeBriefHighlighter(makeBrief(chunks, "g1", "g2"));

    expect(primeDiffTokenWorker).toHaveBeenCalledWith([]);
  });

  it.each([
    ["has under four cores", { hardwareConcurrency: 2 }],
    ["asks to save data", { connection: { saveData: true } }],
  ])("primes nothing on a device that %s", (_reason, device) => {
    stubDevice(device);
    primeBriefHighlighter(makeBrief([makeFileChunk("a.go")], "g1"));

    expect(primeDiffTokenWorker).not.toHaveBeenCalled();
  });

  it("primes on a connection that does not ask to save data", () => {
    stubDevice({ connection: { saveData: false } });
    primeBriefHighlighter(makeBrief([makeFileChunk("a.go")], "g1"));

    expect(primeDiffTokenWorker).toHaveBeenCalledTimes(1);
  });
});
