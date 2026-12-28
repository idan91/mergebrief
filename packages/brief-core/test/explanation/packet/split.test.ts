import { makeInput, writeFile } from "./split-helpers";
import { describe, expect, it, vi } from "vitest";
import {
  EXPLANATION_PROMPT,
  EXPLANATION_PROMPT_SHA256,
  SPLIT_EXPLANATION_LIMITS,
} from "../../../src/explanation/answer";
import { indexPacket } from "../../../src/explanation/evidence/packet";
import {
  buildExplanationPacket,
  buildExplanationPackets,
  createWireMeter,
  PacketFailures,
  type ExplanationInputMeter,
  type ExplanationPacketInput,
  type ExplanationPacket,
} from "../../../src/explanation/packet";
import {
  COMPACT_OPENING,
  PART_NOTE,
} from "../../../src/explanation/packet/render";
import { planParts } from "../../../src/explanation/packet/plan-parts";
import { redactDiffSecrets } from "../../../src/generation/redaction";

vi.mock("../../../src/generation/redaction", { spy: true });

const meter: ExplanationInputMeter = {
  framingTokens: 0,
  enforcesInputLimit: true,
  measurePacket: (packet) => Buffer.byteLength(packet),
};

/** The prompt and what each part keeps free leave about 65,000 for rows. */
const MAX_TOKENS = 85_000;
/** Holds the characters of every row, so only their number is over. */
const ROOMY_TOKENS = 400_000;
/** More than fit once every group that shares the file is listed too. */
const ROWS_BESIDE_ONE_GROUP = 660;
/** Two such files fill a part, with too little left to name forty others. */
const HALF_PART_ROWS = 320;

function writeMove(name: string): string {
  return `diff --git a/old/${name} b/new/${name}
similarity index 100%
rename from old/${name}
rename to new/${name}
`;
}

function checkRows(built: ExplanationPacket) {
  const { packet, digest, baseSha, headSha, sourceMap } = built;
  const rows = indexPacket({
    packet,
    packetSha256: digest,
    base: baseSha,
    head: headSha,
    files: [],
    pictures: [],
    response: "",
  });
  expect([...(rows?.keys() ?? [])]).toEqual([...sourceMap.keys()]);
}

async function buildPackets(input: ExplanationPacketInput) {
  const built = await buildExplanationPackets(
    input,
    EXPLANATION_PROMPT_SHA256,
    meter,
    MAX_TOKENS,
  );
  expect.assert(built.ok, built.ok ? "" : built.error);
  return built.value;
}

describe("buildExplanationPackets", () => {
  it("reports groups that cannot be listed beside a shared file", async () => {
    const groups = Array.from({ length: 25 }, (_, index) => ({
      title: `Topic ${index + 1}`,
      summary: "",
      files: ["pay.ts"],
    }));
    const files = [writeFile("pay.ts", 440), writeFile("refund.ts", 440)];
    const { packets, unread } = await buildPackets(
      makeInput(files, { groups }),
    );
    expect(packets).toHaveLength(2);
    expect(packets.flatMap(({ covers }) => covers.groups)).toEqual(groups);
    expect(packets[0]?.packet).toContain("Topic 10");
    expect(packets[0]?.packet).not.toContain("Topic 11");
    expect(unread).toEqual([{ groups: groups.slice(10), files: [] }]);
  });

  it.each([true, false])(
    "keeps overlapping groups together, smaller first %s",
    async (smallFirst) => {
      const paths = ["pay.ts", "refund.ts", "email.ts"];
      const files = paths.map((path, index) =>
        writeFile(path, index === 0 ? 440 : 305, "x".repeat(1_000)),
      );
      const unrelated = { title: "Unrelated", summary: "", files: ["pay.ts"] };
      const small = { title: "Refunds", summary: "", files: ["refund.ts"] };
      const both = {
        title: "Refund notices",
        summary: "",
        files: paths.slice(1),
      };
      const groups = smallFirst
        ? [unrelated, small, both]
        : [unrelated, both, small];
      const wire = createWireMeter(16_000, {
        framingTokens: 0,
        enforcesInputLimit: true,
      });
      const made = await buildExplanationPackets(
        makeInput(files, { groups }),
        EXPLANATION_PROMPT_SHA256,
        wire,
        ROOMY_TOKENS,
      );
      expect.assert(made.ok);
      expect(made.value.packets.map(({ covers }) => covers.files)).toEqual([
        ["pay.ts"],
        paths.slice(1),
      ]);
    },
  );

  it("keeps the one packet of a pull request that fits", async () => {
    const input = makeInput([writeFile("a.ts", 10)]);
    const whole = buildExplanationPacket(
      input,
      EXPLANATION_PROMPT_SHA256,
      meter,
    );
    expect.assert(whole.ok);
    const { packets, unread, isSplit } = await buildPackets(input);
    expect(packets).toEqual([whole.value]);
    expect(unread).toEqual([]);
    expect(isSplit).toBe(false);
  });

  it("covers every file once, within the limit, in reading order", async () => {
    const files = ["a", "b", "c", "d", "e", "f"].map((name) =>
      writeFile(`${name}.ts`, 260),
    );
    const groups = [
      { title: "Second file first", summary: "", files: ["b.ts", "d.ts"] },
      { title: "Then the rest", summary: "", files: ["a.ts", "b.ts"] },
    ];
    const { packets } = await buildPackets(makeInput(files, { groups }));
    const shown = packets.map(({ sourceMap }) => [
      ...new Set([...sourceMap.values()].map(({ newPath }) => newPath)),
    ]);
    expect(shown).toEqual([
      ["b.ts", "d.ts"],
      ["a.ts", "c.ts"],
      ["e.ts", "f.ts"],
    ]);
    const sharedPaths = new Set(["b.ts"]);
    expect(packets.map(({ covers }) => covers)).toEqual([
      { groups: [groups[0]], files: ["b.ts", "d.ts"], sharedPaths },
      { groups: [groups[1]], files: ["a.ts", "c.ts"], sharedPaths },
      { groups: [], files: ["e.ts", "f.ts"], sharedPaths },
    ]);
    for (const { inputTokens } of packets) {
      expect(inputTokens).toBeLessThanOrEqual(MAX_TOKENS);
    }
  });

  it("numbers each part on its own, so its passages can be checked", async () => {
    const files = ["a.ts", "b.ts"].map((path) => writeFile(path, 350));
    const { packets } = await buildPackets(makeInput(files));
    expect(packets).toHaveLength(2);
    for (const built of packets) {
      expect(built.packet).toContain("holds one part of the pull request");
      checkRows(built);
    }
  });

  it.each([
    ["one too large for any part", writeFile("big.ts", 700)],
    ["one with an endless line", writeFile("big.ts", 1, "a".repeat(70_000))],
    ["one with more rows than a scan takes", writeFile("big.ts", 100_001, "")],
  ])("names %s and reads the rest in one", async (_name, big) => {
    const input = makeInput([big, writeFile("a.ts", 10)]);
    const { packets, isSplit } = await buildPackets(input);
    expect(packets).toHaveLength(1);
    expect(isSplit).toBe(true);
    expect(packets[0]).toMatchObject({ shortened: ["big.ts"] });
    expect(packets[0]?.packet).not.toContain('Shortened: [{"file":"big.ts"');
    expect(packets[0]?.packet).toContain("not read");
    expect(packets[0]?.packet).not.toContain("of the pull request. Other");
  });

  it("reads a file whole when only its own part can hold it", async () => {
    const files = ["a.ts", "b.ts"].map((path) => writeFile(path, 440));
    const groups = [{ title: "Both", summary: "", files: ["a.ts", "b.ts"] }];
    const { packets } = await buildPackets(makeInput(files, { groups }));
    expect(packets.map(({ shortened }) => shortened)).toEqual([[], []]);
    for (const { inputTokens } of packets) {
      expect(inputTokens).toBeLessThanOrEqual(MAX_TOKENS);
    }
  });

  it("reads a file whole beside the groups its own part lists", async () => {
    const own = { title: "Own", summary: "", files: ["a.ts"] };
    const sharing = Array.from({ length: 20 }, (_, index) => ({
      title: `Group ${index}`,
      summary: "s".repeat(300),
      files: ["a.ts", `${index}.ts`],
    }));
    const others = sharing.map((_, index) => writeFile(`${index}.ts`, 1));
    const files = [writeFile("a.ts", ROWS_BESIDE_ONE_GROUP), ...others];
    const groups = [own, ...sharing];
    const { packets } = await buildPackets(makeInput(files, { groups }));
    expect(packets.flatMap(({ shortened }) => shortened)).toEqual([]);
  });

  it("sends one packet when the rest fits without a file too large to read", async () => {
    const files = [
      writeFile("a.ts", 240),
      writeFile("b.ts", 240),
      writeFile("large.ts", 900),
    ];
    const { packets, isSplit } = await buildPackets(makeInput(files));
    expect(packets.map(({ shortened }) => shortened)).toEqual([["large.ts"]]);
    expect(isSplit).toBe(true);
  });

  it.each([
    ["two files", ["a.ts", "b.ts"]],
    ["one file", ["a.ts"]],
  ])(
    "sends one packet when %s fill it beside a file too large",
    async (_name, paths) => {
      const rows = 100;
      const write = (length: number) =>
        makeInput([
          ...paths.map((path) => writeFile(path, rows, "a".repeat(length))),
          writeFile("large.ts", 900),
        ]);
      const count = async (length: number) => {
        const { packets } = await buildPackets(write(length));
        return packets[0]?.inputTokens ?? 0;
      };
      const step = rows * paths.length;
      const shorter = 100;
      const left = MAX_TOKENS - (await count(shorter));
      const longest = shorter + Math.floor(left / step);

      const { packets } = await buildPackets(write(longest));

      expect(packets.map(({ shortened }) => shortened)).toEqual([["large.ts"]]);
      expect(packets[0]?.inputTokens).toBeGreaterThan(MAX_TOKENS - step);
    },
  );

  describe("with a file that fills a packet of its own", () => {
    const rows = 100;
    const NOTE = "holds one part of the pull request";
    async function writeLongest(): Promise<string> {
      const write = (length: number) =>
        writeFile("a.ts", rows, "a".repeat(length));
      const { packets } = await buildPackets(makeInput([write(100)]));
      const saved =
        Buffer.byteLength(`${EXPLANATION_PROMPT}\n`) -
        Buffer.byteLength(COMPACT_OPENING);
      const left = MAX_TOKENS + saved - (packets[0]?.inputTokens ?? 0);
      return write(100 + Math.floor(left / rows));
    }

    it("keeps the part instructions even when a file fills the packet", async () => {
      const rest = ["b.ts", "c.ts"].map((path) => writeFile(path, 400));
      const files = [await writeLongest(), ...rest];

      const { packets, unread } = await buildPackets(makeInput(files));

      expect(unread).toEqual([]);
      expect(packets.map(({ shortened }) => shortened)).toEqual([[], [], []]);
      const noted = packets.map(({ packet }) => packet.includes(NOTE));
      expect(noted).toEqual([true, true, true]);
      for (const { inputTokens } of packets) {
        expect(inputTokens).toBeLessThanOrEqual(MAX_TOKENS);
      }
    });

    it("reads it when naming the others leaves it no room", async () => {
      const files = [await writeLongest(), writeFile("large.ts", 900)];

      const { packets, unread } = await buildPackets(makeInput(files));

      expect(packets.map(({ covers }) => covers.files)).toEqual([["a.ts"]]);
      expect(unread.map((coverage) => coverage.files)).toEqual([["large.ts"]]);
    });
  });

  it("reports the files of a part with nothing to quote", async () => {
    const moves = Array.from({ length: 450 }, (_, index) =>
      writeMove(`${index}.ts`),
    );
    const files = [writeFile("a.ts", 340), ...moves];
    const { packets, unread } = await buildPackets(makeInput(files));
    expect(packets).toHaveLength(1);
    const left = unread.flatMap((coverage) => coverage.files);
    const kept = packets.flatMap(({ covers }) => covers.files);
    expect(new Set([...left, ...kept]).size).toBe(files.length);
    expect(left.length).toBeGreaterThan(0);
  });

  it.each([
    ["a file is missing", { expectedFileCount: 9 }, "invalid-comparison"],
    ["a line is missing", { additions: 9 }, "invalid-comparison"],
    ["the prompt changed", { prompt: "Explain.\n" }, "prompt-mismatch"],
  ])("refuses when %s", async (_name, change, error) => {
    const files = ["a.ts", "b.ts"].map((path) => writeFile(path, 350));
    const built = await buildExplanationPackets(
      makeInput(files, change),
      EXPLANATION_PROMPT_SHA256,
      meter,
      MAX_TOKENS,
    );
    expect(built).toEqual({ ok: false, error });
  });

  it.each([
    ["alone", []],
    ["beside a rename", [writeMove("b.ts")]],
  ])("says a change is too large when its one file is, %s", async (_, rest) => {
    const input = makeInput([writeFile("huge.ts", 900), ...rest]);
    const built = await buildExplanationPackets(
      input,
      EXPLANATION_PROMPT_SHA256,
      meter,
      MAX_TOKENS,
    );
    expect(built).toEqual({ ok: false, error: PacketFailures.TOO_LARGE });
  });

  it.each([
    ["in parts", [writeFile("a.ts", 400), writeFile("b.ts", 400)]],
    ["in the one packet left without a large file", [writeFile("a.ts", 900)]],
  ])("hides a secret in the diff %s", async (_, files) => {
    const token = `ghp_${"Ab1".repeat(12)}`;
    const leak = writeFile("leak.ts", 1, `const token = "${token}";`);
    const { packets, isSplit } = await buildPackets(
      makeInput([...files, leak]),
    );
    const texts = packets.map(({ packet }) => packet);
    expect(isSplit).toBe(true);
    expect(texts.some((text) => text.includes("+++ b/leak.ts"))).toBe(true);
    expect(texts.filter((text) => text.includes(token))).toEqual([]);
  });

  it("never scans a file for secrets that no packet could hold", async () => {
    const scan = vi.mocked(redactDiffSecrets).mockClear();
    const big = writeFile("big.ts", 100_001, "");
    const { packets } = await buildPackets(
      makeInput([big, writeFile("a.ts", 10)]),
    );
    expect(scan).toHaveBeenCalled();
    const longest = Math.max(...scan.mock.calls.map(([text]) => text.length));
    expect(packets.map(({ shortened }) => shortened)).toEqual([["big.ts"]]);
    expect(longest).toBeLessThan(big.length);
  });

  it("refuses more rows than all parts together could hold", async () => {
    const { PARTS } = SPLIT_EXPLANATION_LIMITS;
    const files = Array.from({ length: PARTS + 1 }, (_, index) =>
      writeFile(`${index}.ts`, 100_000, ""),
    );
    const built = await buildExplanationPackets(
      makeInput(files),
      EXPLANATION_PROMPT_SHA256,
      meter,
      ROOMY_TOKENS,
    );
    expect(built).toEqual({ ok: false, error: PacketFailures.TOO_LARGE });
  });

  it.each([false, true])(
    "masks a secret in a cut path when generated is %s",
    async (generated) => {
      const token = `ghp_${"Ab1".repeat(12)}`;
      const path = `${token}.ts`;
      const added = 900;
      const shortened = generated ? [{ path, added, removed: 0 }] : [];
      const files = [writeFile(path, added), writeFile("read.ts", 1)];
      const title = "Prepare monthly invoices";
      const groups = [{ title, summary: "", files: [path] }];
      const { packets } = await buildPackets(
        makeInput(files, { shortened, title, groups }),
      );
      const [packet] = packets;
      expect(packet?.shortened).toHaveLength(1);
      expect(packet?.shortened[0]).not.toContain(token);
      expect(packet?.titleChanges).toEqual([]);
      expect(packet?.packet).not.toContain(token);
    },
  );

  it.each([3, SPLIT_EXPLANATION_LIMITS.PARTS + 1])(
    "packs %i files to the exact last token of each pair",
    async (count) => {
      const wire = createWireMeter(1_000, {
        framingTokens: 17,
        enforcesInputLimit: true,
      });
      const paths = Array.from(
        { length: count },
        (_, index) => `${String(index).padStart(2, "0")}.ts`,
      );
      const files = paths.map((path) => writeFile(path, 120, 'é"'.repeat(30)));
      const groups = paths.map((path) => ({
        title: path,
        summary: "text",
        files: [path],
      }));
      const pair = makeInput(files.slice(0, 2), { groups: groups.slice(0, 2) });
      const built = buildExplanationPacket(
        pair,
        EXPLANATION_PROMPT_SHA256,
        wire,
      );
      expect.assert(built.ok);
      const noted = built.value.packet.replace(
        EXPLANATION_PROMPT,
        () => `${EXPLANATION_PROMPT}\n${PART_NOTE}`,
      );
      const limit = wire.measurePacket(noted)! + wire.framingTokens;
      const result = await buildExplanationPackets(
        makeInput(files, { groups }),
        EXPLANATION_PROMPT_SHA256,
        wire,
        limit,
      );
      expect.assert(result.ok, result.ok ? "" : result.error);
      expect(result.value.packets).toHaveLength(Math.ceil(count / 2));
      expect(result.value.packets[0]?.inputTokens).toBe(limit);
    },
  );

  it("fills each part when its lists are short", async () => {
    const { PARTS } = SPLIT_EXPLANATION_LIMITS;
    const files = Array.from({ length: PARTS + 1 }, (_, index) =>
      writeFile(`${index}.ts`, 250),
    );
    const { packets } = await buildPackets(makeInput(files));
    expect(packets).toHaveLength(Math.ceil(files.length / 2));
  });

  it.each([
    ["no file is left out", []],
    ["one part names a file it leaves out", [`${"long/".repeat(50)}big.ts`]],
  ])("pairs files that fill half a part when %s", async (_, large) => {
    const { PARTS } = SPLIT_EXPLANATION_LIMITS;
    const halves = Array.from({ length: PARTS + 1 }, (_half, index) =>
      writeFile(`${"folder/".repeat(20)}${index}.ts`, HALF_PART_ROWS),
    );
    const others = large.map((path) => writeFile(path, 1_000));
    const { packets } = await buildPackets(makeInput([...halves, ...others]));
    expect(packets).toHaveLength(Math.ceil(halves.length / 2));
  });

  it("cuts groups before it refuses for too many parts", async () => {
    const { PARTS } = SPLIT_EXPLANATION_LIMITS;
    const paths = Array.from({ length: PARTS + 1 }, (_, index) => [
      `first/${index}.ts`,
      `second/${index}.ts`,
    ]);
    const files = paths.flat().map((path) => writeFile(path, 175));
    const groups = paths.map((names, index) => ({
      title: `Group ${index}`,
      summary: "",
      files: names,
    }));
    const { packets } = await buildPackets(makeInput(files, { groups }));
    const shown = packets.flatMap(({ covers }) => covers.files);
    expect(shown.toSorted()).toEqual(paths.flat().toSorted());
    expect(packets.length).toBeLessThanOrEqual(PARTS);
  });

  it("refuses a pull request that needs more parts than it may have", async () => {
    const { PARTS } = SPLIT_EXPLANATION_LIMITS;
    const files = Array.from({ length: PARTS + 1 }, (_, index) =>
      writeFile(`${index}.ts`, 400),
    );
    const built = await buildExplanationPackets(
      makeInput(files),
      EXPLANATION_PROMPT_SHA256,
      meter,
      MAX_TOKENS,
    );
    expect(built).toEqual({ ok: false, error: PacketFailures.TOO_LARGE });
  });
});

describe("planParts", () => {
  const makeFiles = (count: number, bytes: number) =>
    Array.from({ length: count }, (_, index) => ({
      path: `${index}`,
      bytes,
      rows: 0,
      named: [],
    }));
  const makeRoom = (capacity: number, most = 40) => ({
    capacity,
    most,
    lists: {
      groups: [] as number[],
      fileLabel: 0,
      groupLabel: 0,
      measureFiles: () => [],
    },
  });
  const makeGroup = (title: string, files: string[]) => ({
    title,
    summary: "",
    files,
  });

  it("starts a new part before it cuts a group", () => {
    const groups = [makeGroup("A", ["0", "1"]), makeGroup("B", ["2", "3"])];
    const parts = planParts(makeFiles(4, 3), groups, makeRoom(9));
    expect(parts.map(({ files }) => files.map(({ path }) => path))).toEqual([
      ["0", "1"],
      ["2", "3"],
    ]);
  });

  it.each([40, 1])(
    "leaves room for what a part lists, with %i parts at most",
    (most) => {
      const groups = [makeGroup("A", ["0"]), makeGroup("B", ["1", "2"])];
      const files = makeFiles(3, 3).map((file) => ({ ...file, named: [1] }));
      const lists = { ...makeRoom(0).lists, groups: [2, 2] };
      const pack = (capacity: number) =>
        planParts(files, groups, { capacity, most, lists });
      expect(pack(16)).toHaveLength(1);
      expect(pack(15)).toHaveLength(2);
    },
  );

  it("names a group in every part that holds its files", () => {
    const groups = [makeGroup("A", ["0", "1", "2"])];
    const parts = planParts(makeFiles(3, 5), groups, makeRoom(10));
    expect(parts.map((part) => part.groups)).toEqual([groups, groups]);
  });

  it("keeps reading order when it fills the gaps", () => {
    const files = [3, 8, 7, 2, 9, 1].map((bytes, index) => ({
      path: `${index}`,
      bytes,
      rows: 0,
      named: [],
    }));
    const parts = planParts(files, [], makeRoom(10, 3));
    expect(parts.map((part) => part.files.map(({ path }) => path))).toEqual([
      ["0", "2"],
      ["1", "3"],
      ["4", "5"],
    ]);
  });

  it("fills gaps with whole groups before breaking them into files", () => {
    const files = [58, 48, 29, 19, 19, 19].map((bytes, index) => ({
      path: String(index),
      bytes,
      rows: 0,
      named: [],
    }));
    const groups = [["0"], ["1", "2"], ["3", "4"], ["5"]].map((paths, index) =>
      makeGroup(String(index), paths),
    );
    const parts = planParts(files, groups, makeRoom(100, 2));
    expect(parts.map((part) => part.files.map(({ path }) => path))).toEqual([
      ["0", "3", "4"],
      ["1", "2", "5"],
    ]);
  });

  it("lists a group that shares all of its files once", () => {
    const groups = [makeGroup("A", ["0", "1"]), makeGroup("B", ["1", "0"])];
    const parts = planParts(makeFiles(2, 5), groups, makeRoom(5));
    const titles = parts.map((part) => part.groups.map(({ title }) => title));
    expect(titles.flat().filter((title) => title === "B")).toHaveLength(1);
  });

  it("lists no more groups than a reply can explain", () => {
    const groups = Array.from({ length: 21 }, (_, index) =>
      makeGroup(`Group ${index}`, [`${index}`]),
    );
    const parts = planParts(makeFiles(21, 1), groups, makeRoom(1_000));
    expect(parts.map((part) => part.groups.length)).toEqual([10, 10, 1]);
  });
});

it("accounts for a group with no matching file in the split", async () => {
  const groups = [{ title: "Retired name", summary: "", files: ["old.ts"] }];
  const files = [writeFile("a.ts", 440), writeFile("b.ts", 440)];
  const { unread } = await buildPackets(makeInput(files, { groups }));
  expect(unread).toEqual([{ groups, files: [] }]);
});

it("names overflow groups when the entire change fits a single call", async () => {
  const groups = Array.from({ length: 25 }, (_, index) => ({
    title: `Topic ${index + 1}`,
    summary: "",
    files: ["one.ts"],
  }));
  const input = makeInput([writeFile("one.ts", 1)], { groups });
  const { packets, unread, isSplit } = await buildPackets(input);
  expect(isSplit).toBe(false);
  expect(packets).toHaveLength(1);
  expect(packets[0]?.packet).not.toContain("Topic 25");
  expect(unread).toEqual([{ groups: groups.slice(24), files: [] }]);
});

it.each([0, 100])(
  "keeps a group whole with %i bytes over the full prompt budget",
  async (over) => {
    const pair = [writeFile("first.ts", 200), writeFile("second.ts", 200)];
    const group = {
      title: "Both",
      summary: "",
      files: ["first.ts", "second.ts"],
    };
    const title = "Update last.ts";
    const built = buildExplanationPacket(
      makeInput(pair, { title, groups: [group] }),
      EXPLANATION_PROMPT_SHA256,
      meter,
    );
    expect.assert(built.ok);
    const input = makeInput([...pair, writeFile("last.ts", 260)], {
      title,
      groups: [group],
    });
    const result = await buildExplanationPackets(
      input,
      EXPLANATION_PROMPT_SHA256,
      meter,
      built.value.inputTokens - over,
    );
    expect.assert(result.ok);
    expect(result.value.packets.map(({ covers }) => covers.files)).toEqual([
      group.files,
      ["last.ts"],
    ]);
    for (const part of result.value.packets) {
      checkRows(part);
      const { packet, inputTokens } = part;
      expect(packet).toContain(PART_NOTE);
      expect(packet.indexOf(PART_NOTE)).toBeLessThan(packet.indexOf(title));
      expect(inputTokens).toBeLessThanOrEqual(built.value.inputTokens - over);
    }
  },
);

it("retains shared paths when their groups land in separate packets", async () => {
  const groups = [
    { title: "One", summary: "", files: ["x.ts"] },
    { title: "Both", summary: "", files: ["y.ts", "x.ts"] },
  ];
  const input = makeInput([writeFile("x.ts", 440), writeFile("y.ts", 440)], {
    groups,
  });
  const { packets } = await buildPackets(input);
  expect(packets[0]?.covers.sharedPaths?.has("x.ts")).toBe(true);
  expect(packets[1]?.covers.sharedPaths?.has("y.ts")).toBe(false);
});

it("keeps the rows of a file only the shorter instructions leave room for", async () => {
  const input = makeInput([writeFile("only.ts", 400)]);
  const whole = buildExplanationPacket(input, EXPLANATION_PROMPT_SHA256, meter);
  expect.assert(whole.ok);
  const limit = whole.value.inputTokens - 1;
  const result = await buildExplanationPackets(
    input,
    EXPLANATION_PROMPT_SHA256,
    meter,
    limit,
  );
  expect.assert(result.ok);
  expect(result.value.packets).toHaveLength(1);
  const [part] = result.value.packets;
  expect.assert(part);
  expect(part.shortened).toEqual([]);
  expect(part.inputTokens).toBeLessThanOrEqual(limit);
  checkRows(part);
});
