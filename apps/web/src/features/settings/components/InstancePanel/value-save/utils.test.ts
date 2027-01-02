import { ApiErrorCodes } from "contract";
import { InstanceConfigKeys } from "types";
import { describe, expect, it } from "vitest";

import { ApiError } from "@web/data/apiFetch";
import type { InstanceConfigReadout } from "../../../types";
import type { ListNotice } from "../allowed-lists/types";
import { DAILY_CAP_CODEC, DAILY_CAP_COPY } from "../DailyCapEditor/consts";
import { DRAFT_WAIT_CODEC, DRAFT_WAIT_COPY } from "../DraftWaitEditor/consts";
import { isSameHosts } from "../JiraLinkHostsEditor/utils";
import { CLEAN_ROW } from "./consts";
import { RowOutcomeKinds, type RowState, type ValueEdit } from "./types";
import {
  clearOutcome,
  editDraft,
  explainValueSaveFailure,
  isDirtyEdit,
  isStaleRefusal,
  markProblem,
  markStale,
  pickLatestReading,
  pickLiveEdit,
  readValueReading,
  settleSaved,
  withSavedValue,
} from "./utils";

const parseWait = DRAFT_WAIT_CODEC.parseDraft;
const READ = { value: 90, revision: "12" };

function stubEdit(draft: string, base = READ): ValueEdit<string, number> {
  return { draft, base };
}

function refuse(code: ApiError["code"], status: number): ApiError {
  return new ApiError(code, status, "/api/instance-settings/daily-cap");
}

describe("isDirtyEdit", () => {
  it("is dirty for a draft that would change the value", () => {
    expect(isDirtyEdit(stubEdit("120"), parseWait)).toBe(true);
    expect(isDirtyEdit(stubEdit(""), parseWait)).toBe(true);
  });

  it("is dirty for a draft that cannot be saved", () => {
    expect(isDirtyEdit(stubEdit("soon"), parseWait)).toBe(true);
  });

  it("is clean for a draft that says the value it started from", () => {
    expect(isDirtyEdit(stubEdit("90"), parseWait)).toBe(false);
    expect(isDirtyEdit(stubEdit("90.0"), parseWait)).toBe(false);
  });

  it("compares the values the way the setting says two are the same", () => {
    const alwaysSame = (): boolean => true;

    expect(isDirtyEdit(stubEdit("120"), parseWait, alwaysSame)).toBe(false);
    expect(isDirtyEdit(stubEdit("soon"), parseWait, alwaysSame)).toBe(true);
  });
});

describe("pickLiveEdit", () => {
  it("keeps a dirty draft when the read moves under it", () => {
    const edit = stubEdit("120");

    expect(pickLiveEdit(edit, { value: 45, revision: "13" }, parseWait)).toBe(
      edit,
    );
  });

  it("keeps a draft that changes nothing while the read holds its base", () => {
    const edit = stubEdit("90.0");

    expect(pickLiveEdit(edit, READ, parseWait)).toBe(edit);
  });

  it("drops a draft that changes nothing once the read moves", () => {
    const moved = { value: 45, revision: "13" };

    expect(pickLiveEdit(stubEdit("90"), moved, parseWait)).toBeUndefined();
  });

  it("has no edit to keep on a row nobody typed in", () => {
    expect(pickLiveEdit(undefined, READ, parseWait)).toBeUndefined();
  });
});

describe("editDraft", () => {
  it("starts an edit on the reading in view", () => {
    expect(editDraft(undefined, "120", READ)).toEqual({
      edit: { draft: "120", base: READ },
      outcome: undefined,
    });
  });

  it("keeps the reading the edit began on when the read has moved", () => {
    const later = { value: 45, revision: "13" };

    const next = editDraft(stubEdit("12"), "120", later);

    expect(next.edit?.base).toBe(READ);
  });
});

describe("the outcome of a save", () => {
  const editing: RowState<string, number> = {
    edit: stubEdit("120"),
    outcome: undefined,
  };

  it("keeps the draft under a problem, and drops the problem for a new try", () => {
    const notice = { key: "instance.valueSave.problem.unconfirmed" } as const;

    const refused = markProblem(editing, notice);

    expect(refused.edit).toBe(editing.edit);
    expect(refused.outcome).toEqual({
      kind: RowOutcomeKinds.PROBLEM,
      notice,
    });
    expect(clearOutcome(refused)).toEqual(editing);
  });

  it("moves a stale draft onto the fresh reading and names the value stored", () => {
    const fresh = { value: 45, revision: "13" };

    expect(markStale(editing, fresh, parseWait)).toEqual({
      edit: { draft: "120", base: fresh },
      outcome: { kind: RowOutcomeKinds.STALE, theirs: 45 },
    });
  });

  it("calls the row clean when the fresh reading already holds the draft", () => {
    const fresh = { value: 120, revision: "13" };

    expect(markStale(editing, fresh, parseWait)).toBe(CLEAN_ROW);
  });

  it("leaves a row with no draft alone", () => {
    const fresh = { value: 45, revision: "13" };

    expect(markStale(CLEAN_ROW, fresh, parseWait)).toBe(CLEAN_ROW);
  });

  it("calls the row clean by the setting's own comparison", () => {
    const fresh = { value: ["b.example", "a.example"], revision: "13" };
    const typed: RowState<string, readonly string[]> = {
      edit: {
        draft: "a.example b.example",
        base: { value: [], revision: "12" },
      },
      outcome: undefined,
    };
    const parseHosts = (draft: string) =>
      ({ ok: true, value: draft.split(" ") }) as const;

    expect(markStale(typed, fresh, parseHosts, isSameHosts)).toBe(CLEAN_ROW);
  });

  it("calls the row saved when the field still holds what was sent", () => {
    const answer = { value: 120, revision: "13" };

    expect(settleSaved(editing, "120", answer)).toEqual({
      edit: undefined,
      outcome: { kind: RowOutcomeKinds.SAVED },
    });
  });

  it("keeps a draft typed while the save was out, on the answer's reading", () => {
    const answer = { value: 110, revision: "13" };

    expect(settleSaved(editing, "110", answer)).toEqual({
      edit: { draft: "120", base: answer },
      outcome: undefined,
    });
  });
});

describe("explainValueSaveFailure", () => {
  it("cannot confirm a save that never answered", () => {
    expect(
      explainValueSaveFailure(new TypeError("offline"), DAILY_CAP_COPY),
    ).toEqual({ key: "instance.valueSave.problem.unconfirmed" });
    expect(
      explainValueSaveFailure(
        refuse(ApiErrorCodes.INTERNAL_ERROR, 500),
        DAILY_CAP_COPY,
      ),
    ).toEqual({ key: "instance.valueSave.problem.unconfirmed" });
  });

  it("says a session ended and that only an Operator saves", () => {
    expect(
      explainValueSaveFailure(
        refuse(ApiErrorCodes.SIGNED_OUT, 401),
        DAILY_CAP_COPY,
      ),
    ).toEqual({ key: "instance.allowed.problem.signedOut" });
    expect(
      explainValueSaveFailure(
        refuse(ApiErrorCodes.OPERATOR_ONLY, 403),
        DAILY_CAP_COPY,
      ),
    ).toEqual({ key: "instance.valueSave.problem.notOperator" });
  });

  it("says each setting's own rule when the server refuses the value", () => {
    expect(
      explainValueSaveFailure(
        refuse(ApiErrorCodes.DAILY_CAP_INVALID, 400),
        DAILY_CAP_COPY,
      ),
    ).toEqual({ key: "pulls.briefError.daily-cap-invalid" });
    expect(
      explainValueSaveFailure(
        refuse(ApiErrorCodes.DRAFT_DEBOUNCE_INVALID, 400),
        DRAFT_WAIT_COPY,
      ),
    ).toEqual({ key: "pulls.briefError.draft-debounce-invalid" });
  });

  it("says each setting's own rule for a body the server could not read", () => {
    const shape = refuse(ApiErrorCodes.INVALID_REQUEST, 400);

    expect(explainValueSaveFailure(shape, DAILY_CAP_COPY)).toEqual({
      key: "pulls.briefError.daily-cap-invalid",
    });
    expect(explainValueSaveFailure(shape, DRAFT_WAIT_COPY)).toEqual({
      key: "pulls.briefError.draft-debounce-invalid",
    });
  });

  it("says raising the cap is locked, and has no lock copy for the wait", () => {
    const locked = refuse(ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED, 429);

    expect(explainValueSaveFailure(locked, DAILY_CAP_COPY)).toEqual({
      key: "instance.dailyCap.problem.passphraseLocked",
      values: { minutes: 15 },
    });
    expect(explainValueSaveFailure(locked, DRAFT_WAIT_COPY)).toEqual({
      key: "instance.valueSave.problem.unconfirmed",
    });
  });

  it("says a setting's own refusal in its words, ahead of the shared ones", () => {
    const notConnected: ListNotice = {
      key: "pulls.briefError.provider-not-connected",
    };
    const copy = {
      ...DAILY_CAP_COPY,
      refusals: { [ApiErrorCodes.PROVIDER_NOT_CONNECTED]: notConnected },
    };

    expect(
      explainValueSaveFailure(
        refuse(ApiErrorCodes.PROVIDER_NOT_CONNECTED, 409),
        copy,
      ),
    ).toEqual(notConnected);
    expect(
      explainValueSaveFailure(refuse(ApiErrorCodes.SIGNED_OUT, 401), copy),
    ).toEqual({ key: "instance.allowed.problem.signedOut" });
  });
});

describe("isStaleRefusal", () => {
  it("is the refusal for a value changed since the read, and no other", () => {
    expect(
      isStaleRefusal(refuse(ApiErrorCodes.SETTING_CHANGED_SINCE_READ, 409)),
    ).toBe(true);
    expect(isStaleRefusal(refuse(ApiErrorCodes.OPERATOR_ONLY, 403))).toBe(
      false,
    );
    expect(isStaleRefusal(new TypeError("offline"))).toBe(false);
  });
});

const READOUT: InstanceConfigReadout = {
  revision: "12",
  keys: [
    {
      key: InstanceConfigKeys.DAILY_CAP,
      livesIn: "database",
      value: { type: "scalar", scalar: 50 },
      leftover: "spend.maxGenerationsPerDay",
    },
    { key: InstanceConfigKeys.DRAFT_DEBOUNCE, livesIn: "database" },
    {
      key: InstanceConfigKeys.OPERATORS,
      livesIn: "file",
      value: { type: "list", items: ["101"] },
    },
  ],
  generatorProviders: [],
};

describe("readValueReading", () => {
  it("reads a setting's value with the read's revision", () => {
    expect(readValueReading(READOUT, DAILY_CAP_CODEC)).toEqual({
      value: 50,
      revision: "12",
    });
    expect(readValueReading(READOUT, DRAFT_WAIT_CODEC)).toEqual({
      value: undefined,
      revision: "12",
    });
  });

  it("reads nothing for a key the read does not hold", () => {
    const keyless = { revision: "12", keys: [], generatorProviders: [] };

    expect(readValueReading(keyless, DAILY_CAP_CODEC)).toBeUndefined();
  });
});

describe("withSavedValue", () => {
  it("writes the saved value and keeps the read's revision and the rest", () => {
    const next = withSavedValue(READOUT, DAILY_CAP_CODEC, {
      value: "unlimited",
    });

    expect(next.revision).toBe("12");
    expect(next.keys[0]).toEqual({
      key: InstanceConfigKeys.DAILY_CAP,
      livesIn: "database",
      value: { type: "scalar", scalar: "unlimited" },
      leftover: "spend.maxGenerationsPerDay",
    });
    expect(next.keys[2]).toBe(READOUT.keys[2]);
  });

  it("gives a wait its value, and takes it away for no wait", () => {
    const waiting = withSavedValue(READOUT, DRAFT_WAIT_CODEC, { value: 90 });
    const off = withSavedValue(waiting, DRAFT_WAIT_CODEC, {
      value: undefined,
    });

    expect(waiting.keys[1]).toEqual({
      key: InstanceConfigKeys.DRAFT_DEBOUNCE,
      livesIn: "database",
      value: { type: "scalar", scalar: 90 },
    });
    expect(off.keys[1]).toEqual({
      key: InstanceConfigKeys.DRAFT_DEBOUNCE,
      livesIn: "database",
    });
  });
});

describe("buildKeyCodec", () => {
  it("writes only its own key, leaving out a value the read sends none for", () => {
    const written = DRAFT_WAIT_CODEC.writeValue(READOUT.keys, undefined);

    expect(written).toEqual([
      READOUT.keys[0],
      { key: InstanceConfigKeys.DRAFT_DEBOUNCE, livesIn: "database" },
      READOUT.keys[2],
    ]);
  });
});

describe("pickLatestReading", () => {
  it("is the config read on a row that saved nothing", () => {
    expect(pickLatestReading(READ, undefined)).toBe(READ);
  });

  it("is the row's own save while the read is older than it", () => {
    const ownSave = { value: 40, revision: "13" };

    expect(pickLatestReading(READ, ownSave)).toBe(ownSave);
  });

  it("is the read once it is at the save's revision or later", () => {
    const ownSave = { value: 40, revision: "12" };
    const later = { value: 70, revision: "100" };

    expect(pickLatestReading(READ, ownSave)).toBe(READ);
    expect(pickLatestReading(later, { value: 40, revision: "99" })).toBe(later);
  });

  it("counts a longer revision as the later one", () => {
    const ownSave = { value: 40, revision: "100" };

    expect(pickLatestReading({ value: 90, revision: "99" }, ownSave)).toBe(
      ownSave,
    );
  });
});
