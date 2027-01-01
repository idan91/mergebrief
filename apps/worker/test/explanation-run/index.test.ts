import { expect, it, vi } from "vitest";
import { runExplanation } from "../../src/task/explanation-run";
import {
  ID,
  RUN,
  connection,
  makeResponse,
  ANSWER,
  UNVERIFIED,
  usage,
  inputs,
  makeDeps,
  makePrepared,
  packet,
} from "./helpers";

it("stands down on redelivery without opening a Connection", async () => {
  const deps = makeDeps();
  deps.readQueued.mockResolvedValue(undefined);

  await runExplanation(ID, deps);

  expect(deps.readQueued).toHaveBeenCalledWith(ID);
  expect(deps.reprepare).not.toHaveBeenCalled();
  expect(deps.dispatch).not.toHaveBeenCalled();
  expect(deps.openConnection).not.toHaveBeenCalled();
});

it("stops a changed source version before reserving a run", async () => {
  const deps = makeDeps();
  const sources = inputs.sources.map((source) => ({ ...source, version: "3" }));
  deps.reprepare.mockResolvedValue(
    makePrepared({ inputs: { ...inputs, sources } }),
  );

  await runExplanation(ID, deps);

  expect(deps.stop).toHaveBeenCalledWith(ID, "superseded");
  expect(deps.dispatch).not.toHaveBeenCalled();
});

it.each([
  { packet: packet.packet + "changed" },
  { baseSha: packet.headSha },
  { mergeBaseSha: packet.baseSha },
  { headSha: packet.baseSha },
  { digest: inputs.briefDigest },
])(
  "rejects a rebuilt packet inconsistent with the quote %#",
  async (changes) => {
    const deps = makeDeps();
    deps.reprepare.mockResolvedValue(
      makePrepared({ packets: [{ ...packet, ...changes }] }),
    );

    await runExplanation(ID, deps);

    expect(deps.stop).toHaveBeenCalledWith(ID, "superseded");
    expect(deps.dispatch).not.toHaveBeenCalled();
  },
);

it.each([
  { ok: false, error: "revoked" },
  { ok: true, value: { current: false } },
] as const)("stops on a lost grant or stale revision %#", async (access) => {
  const deps = makeDeps();
  deps.checkAccess.mockResolvedValue(access);

  await runExplanation(ID, deps);

  expect(deps.stop).toHaveBeenCalledOnce();
  expect(deps.dispatch).not.toHaveBeenCalled();
  expect(deps.fetch).not.toHaveBeenCalled();
});

it("leaves a refused reservation without credentials or a provider call", async () => {
  const deps = makeDeps();
  deps.dispatch.mockResolvedValue({ ok: false, error: "limited" });

  await runExplanation(ID, deps);

  expect(deps.dispatch).toHaveBeenCalledWith(ID, inputs, [packet.packet]);
  expect(deps.stop).toHaveBeenCalledWith(ID, "unavailable");
  expect(deps.openConnection).not.toHaveBeenCalled();
  expect(deps.fetch).not.toHaveBeenCalled();
  expect(deps.settle).not.toHaveBeenCalled();
});

it("retains one uncertain run after a transport loss and a redelivery", async () => {
  const deps = makeDeps();
  deps.dispatch.mockImplementation(async () => {
    deps.readQueued.mockResolvedValue(undefined);
    return { ok: true, value: { runId: RUN } };
  });
  deps.fetch.mockRejectedValue(new Error("synthetic-api-key"));

  await runExplanation(ID, deps);
  await runExplanation(ID, deps);

  expect(deps.dispatch).toHaveBeenCalledOnce();
  expect(deps.openConnection).toHaveBeenCalledOnce();
  expect(deps.fetch).toHaveBeenCalledOnce();
  expect(deps.settle.mock.calls).toEqual([
    [ID, RUN, { dispatch: "uncertain", reason: "transport" }],
  ]);
});

it("reads cited files at pinned refs and settles inclusive usage", async () => {
  const deps = makeDeps();

  await runExplanation(ID, deps);

  expect(deps.fetch).toHaveBeenCalledOnce();
  const body = JSON.parse(deps.fetch.mock.calls[0]?.[1].body);
  expect(body).toMatchObject({
    store: false,
    input: packet.packet,
    max_output_tokens: 900,
  });
  const reads = deps.readFile.mock.calls.map(([, file]) => [
    file.ref,
    file.path,
  ]);
  expect(reads).toEqual([
    [inputs.headSha, "name.ts"],
    [inputs.mergeBaseSha, "name.ts"],
  ]);
  const outcome = deps.settle.mock.calls[0]?.[2];
  expect(outcome).toMatchObject({
    dispatch: "terminal",
    usage,
    historical: false,
    answer: {
      outcomes: [
        {
          first: { ref: inputs.headSha, startId: 7 },
          related: [{ startId: 8 }],
        },
        { first: { ref: inputs.mergeBaseSha, startId: 6 } },
      ],
    },
  });
});

it("keeps a late answer historical when the head returns", async () => {
  const deps = makeDeps();
  deps.checkAccess
    .mockResolvedValueOnce({ ok: true, value: { current: true } })
    .mockResolvedValueOnce({ ok: true, value: { current: false } });

  await runExplanation(ID, deps);

  expect(deps.settle).toHaveBeenCalledWith(
    ID,
    RUN,
    expect.objectContaining({ historical: true, usage }),
  );
});

it.each(["before", "during"])(
  "withholds evidence on revocation %s file reads",
  async (when) => {
    const deps = makeDeps();
    const revoke = () =>
      deps.checkAccess.mockResolvedValue({ ok: false, error: "revoked" });
    if (when === "before") {
      deps.checkAccess.mockResolvedValueOnce({
        ok: true,
        value: { current: true },
      });
      revoke();
    } else {
      deps.readFile.mockImplementationOnce(async () => {
        revoke();
        return { ok: true, value: 'export const name = "after";\nkeep();\n' };
      });
    }

    await runExplanation(ID, deps);

    expect(deps.readFile).toHaveBeenCalledTimes(when === "before" ? 0 : 2);
    expect(deps.settle.mock.calls).toEqual([
      [ID, RUN, { dispatch: "terminal", reason: "unavailable", usage }],
    ]);
  },
);

it.each([
  "synthetic-guard-value",
  Buffer.from("synthetic-api-key").toString("base64"),
])("blocks protected provider text before reading files %#", async (secret) => {
  const deps = makeDeps();
  deps.fetch.mockResolvedValue(makeResponse(secret + ANSWER));

  await runExplanation(ID, deps);

  expect(deps.readFile).not.toHaveBeenCalled();
  expect(deps.settle.mock.calls).toEqual([
    [ID, RUN, { dispatch: "terminal", reason: "output-secret", usage }],
  ]);
});

it("screens the excerpts added by the evidence reader", async () => {
  const deps = makeDeps();
  const secrets = [
    { envVar: "OTHER_KEY", value: 'export const name = "after";' },
  ];
  deps.openConnection.mockResolvedValue({
    ok: true,
    value: { ...connection, secrets },
  });

  await runExplanation(ID, deps);

  expect(deps.settle.mock.calls).toEqual([
    [ID, RUN, { dispatch: "terminal", reason: "output-secret", usage }],
  ]);
});

it.each(["dispatch", "settle"] as const)(
  "never resends after a crash at %s",
  async (stage) => {
    const deps = makeDeps();
    const crash = new Error("sensitive database detail");
    deps.dispatch.mockImplementation(async () => {
      deps.readQueued.mockResolvedValue(undefined);
      if (stage === "dispatch") {
        throw crash;
      }
      return { ok: true, value: { runId: RUN } };
    });
    deps.settle.mockRejectedValue(crash);

    await expect(runExplanation(ID, deps)).rejects.toMatchObject({
      message: "Explanation storage failed",
      cause: crash,
    });
    await runExplanation(ID, deps);

    expect(deps.dispatch).toHaveBeenCalledOnce();
    expect(deps.fetch).toHaveBeenCalledTimes(stage === "dispatch" ? 0 : 1);
    expect(deps.settle).toHaveBeenCalledTimes(stage === "dispatch" ? 0 : 1);
    expect(deps.stop).not.toHaveBeenCalled();
  },
);

it("reads the file a smaller change cites", async () => {
  const deps = makeDeps();
  const passage = { side: "new", start: 15, end: 15 };
  const smaller = [{ title: "Later call", text: "It runs last.", passage }];
  const reply: object = JSON.parse(ANSWER);
  const response = makeResponse(JSON.stringify({ ...reply, smaller }));
  deps.fetch.mockResolvedValue(response);
  const readName = deps.readFile.getMockImplementation();
  deps.readFile.mockImplementation(async (id, file) =>
    file.path === "other.ts" || !readName
      ? { ok: true, value: "after();\n" }
      : readName(id, file),
  );

  await runExplanation(ID, deps);

  expect(deps.settle.mock.calls[0]?.[2]).toMatchObject({
    answer: {
      smaller: [
        { title: "Later call", passage: { path: "other.ts", startId: 15 } },
      ],
    },
  });
});

it.each(["openConnection", "readFile", "denied"] as const)(
  "records the send boundary on %s failure",
  async (stage) => {
    const deps = makeDeps();
    if (stage === "denied") {
      deps.readFile.mockResolvedValue({ ok: false, error: "revoked" });
    } else {
      deps[stage].mockRejectedValue(new Error("synthetic-api-key"));
    }

    await runExplanation(ID, deps);

    const expected =
      stage === "openConnection"
        ? { dispatch: "not-sent" }
        : { dispatch: "terminal", usage };
    expect(deps.settle.mock.calls).toEqual([
      [ID, RUN, { ...expected, reason: "unavailable" }],
    ]);
  },
);

it("stops a shutdown before reservation", async () => {
  const deps = makeDeps();

  await runExplanation(ID, { ...deps, signal: AbortSignal.abort() });

  expect(deps.stop).toHaveBeenCalledWith(ID, "unavailable");
  expect(deps.dispatch).not.toHaveBeenCalled();
});

it("preserves absent usage on a valid answer", async () => {
  const deps = makeDeps();
  deps.fetch.mockResolvedValue(makeResponse(ANSWER, false));

  await runExplanation(ID, deps);

  const outcome = deps.settle.mock.calls[0]?.[2];
  expect(outcome).toHaveProperty("answer");
  expect(outcome).not.toHaveProperty("usage");
});

it("retains an uncertain charge on deadline without another send", async () => {
  const deps = makeDeps();
  const bounded = { ...inputs, timeoutMs: 10 };
  deps.readQueued.mockResolvedValue(bounded);
  deps.reprepare.mockResolvedValue(makePrepared({ inputs: bounded }));
  deps.fetch.mockReturnValue(new Promise(() => undefined));

  await runExplanation(ID, deps);

  expect(deps.fetch).toHaveBeenCalledOnce();
  expect(deps.settle.mock.calls).toEqual([
    [ID, RUN, { dispatch: "uncertain", reason: "timeout" }],
  ]);
});

it.each([
  ["invalid", "no-json"],
  [UNVERIFIED, "no-verified-passage"],
])("rejects malformed evidence before file reads %#", async (text, reason) => {
  const deps = makeDeps();
  deps.fetch.mockResolvedValue(makeResponse(text));

  await runExplanation(ID, deps);

  expect(deps.readFile).not.toHaveBeenCalled();
  expect(deps.settle.mock.calls).toEqual([
    [ID, RUN, { dispatch: "terminal", reason, usage }],
  ]);
  expect(deps.keepRejected.mock.calls).toEqual([
    [ID, { raw: text, error: reason }],
  ]);
});

it.each([
  ["a unicode escape", String.raw`s\u0079nthetic-guard-value`],
  ["an escaped slash", String.raw`synthetic\/guard\/path`],
])("never keeps a rejected reply hiding a secret in %s", async (_, hidden) => {
  const deps = makeDeps();
  const secrets = [
    ...connection.secrets,
    { envVar: "PATH_KEY", value: "synthetic/guard/path" },
  ];
  deps.openConnection.mockResolvedValue({
    ok: true,
    value: { ...connection, secrets },
  });
  deps.fetch.mockResolvedValue(makeResponse(`{"headline":"${hidden}"`));

  await runExplanation(ID, deps);

  expect(deps.keepRejected).not.toHaveBeenCalled();
  expect(deps.settle.mock.calls[0]?.[2]).toMatchObject({
    reason: "output-secret",
  });
});

it("reads the files of the passages it can locate", async () => {
  const deps = makeDeps();
  const reply = ANSWER.replace('"start":7,"end":7', '"start":2,"end":2');
  deps.fetch.mockResolvedValue(makeResponse(reply));

  await runExplanation(ID, deps);

  expect(deps.readFile).toHaveBeenCalledTimes(2);
  expect(deps.settle.mock.calls[0]?.[2]).toMatchObject({
    answer: {
      outcomes: [{ first: { startId: 8 }, related: [] }, { id: "2" }],
    },
  });
});

it("bounds a stalled source read and preserves known usage", async () => {
  const deps = makeDeps();
  const bounded = { ...inputs, timeoutMs: 100 };
  deps.readQueued.mockResolvedValue(bounded);
  deps.reprepare.mockResolvedValue(makePrepared({ inputs: bounded }));
  deps.readFile.mockReturnValue(new Promise(() => undefined));

  await runExplanation(ID, deps);

  expect(deps.readFile).toHaveBeenCalledOnce();
  expect(deps.settle.mock.calls).toEqual([
    [ID, RUN, { dispatch: "terminal", reason: "timeout", usage }],
  ]);
}, 1500);

it("stops before source reads if validation no longer owns the run", async () => {
  const deps = makeDeps();
  deps.validating.mockResolvedValue(false);
  await runExplanation(ID, deps);
  expect(deps.validating).toHaveBeenCalledWith(ID, RUN);
  expect(deps.readFile).not.toHaveBeenCalled();
  expect(deps.settle).toHaveBeenCalledWith(ID, RUN, {
    dispatch: "terminal",
    reason: "unavailable",
    usage,
  });
});

it.each([
  ["reprepare", "prepare"],
  ["openConnection", "answer"],
  ["validating", "answer"],
  ["readFile", "answer"],
] as const)("reports the error %s threw", async (stage, step) => {
  const deps = makeDeps();
  const error = new Error("connection terminated");
  deps[stage].mockRejectedValue(error);

  await runExplanation(ID, deps);

  expect(deps.reportError.mock.calls).toEqual([[ID, step, error]]);
});

it("reports an access check that threw before a call goes out again", async () => {
  const deps = makeDeps();
  const error = new Error("connection terminated");
  deps.checkAccess
    .mockResolvedValueOnce({ ok: true, value: { current: true } })
    .mockRejectedValueOnce(error);
  const gate: typeof deps.fetch = vi.fn(
    (send: typeof fetch): typeof fetch =>
      async (address, init) => {
        await send(address, init);
        return send(address, init);
      },
  );

  await runExplanation(ID, { ...deps, gate });

  expect(deps.reportError.mock.calls).toEqual([[ID, "access-check", error]]);
});
