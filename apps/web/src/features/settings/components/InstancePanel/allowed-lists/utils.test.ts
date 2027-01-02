import { ApiErrorCodes, type AllowedListsView } from "contract";
import { describe, expect, it } from "vitest";
import { InstanceConfigKeys } from "types";

import { ApiError } from "@web/data/apiFetch";
import {
  explainSaveFailure,
  findListBlock,
  pickFocusAfterRemoval,
  readListEntries,
  withEntryAdded,
  withEntryRemoved,
} from "./utils";

const PEOPLE = InstanceConfigKeys.ALLOWED_USERS;
const ACCOUNTS = InstanceConfigKeys.ALLOWED_ACCOUNTS;

const LISTS: AllowedListsView = {
  revision: "7",
  users: [
    { id: "1", githubId: "4100", login: "cara" },
    { id: "2", githubId: "4200" },
    { id: "3", githubId: "4300", login: "dev" },
  ],
  accounts: [
    { id: "9", githubId: "900", login: "acme" },
    { id: "10", githubId: "910" },
  ],
};

const PERSON = { githubId: "5000", login: "octocat" };

function refuse(code: ApiError["code"], status: number): ApiError {
  return new ApiError(code, status, "/api/instance-settings/allowed/users");
}

function makeFullList() {
  return Array.from({ length: 1000 }, (_, index) => ({
    id: String(index + 1),
    githubId: String(index + 10_000),
  }));
}

describe("readListEntries", () => {
  it("reads the list the key names", () => {
    expect(readListEntries(LISTS, PEOPLE)).toBe(LISTS.users);
    expect(readListEntries(LISTS, ACCOUNTS)).toBe(LISTS.accounts);
  });
});

describe("findListBlock", () => {
  it("lets an add through while the list has room", () => {
    expect(findListBlock(PEOPLE, LISTS.users)).toBeUndefined();
    expect(findListBlock(PEOPLE, LISTS.users, PERSON)).toBeUndefined();
  });

  it("holds the add of an entry the list already has, by id", () => {
    const renamed = { githubId: "4200", login: "new-name" };

    expect(findListBlock(PEOPLE, LISTS.users, renamed)).toEqual({
      key: "instance.allowed.problem.alreadyListed",
      values: { login: "new-name" },
    });
  });

  it("holds every add once the list is full, in the list's own words", () => {
    expect(findListBlock(PEOPLE, makeFullList())).toEqual({
      key: "instance.people.problem.listFull",
      values: { max: 1000 },
    });
    expect(findListBlock(ACCOUNTS, makeFullList())).toEqual({
      key: "instance.accounts.problem.listFull",
      values: { max: 1000 },
    });
  });
});

describe("explainSaveFailure", () => {
  const named = { listKey: PEOPLE, name: "cara" };

  it.each([
    [ApiErrorCodes.SETTING_CHANGED_SINCE_READ, 409, "changed"],
    [ApiErrorCodes.OPERATOR_ONLY, 403, "notOperator"],
    [ApiErrorCodes.HUMAN_ONLY, 403, "notOperator"],
    [ApiErrorCodes.UNAUTHORIZED, 401, "signedOut"],
    [ApiErrorCodes.SIGNED_OUT, 401, "signedOut"],
    [ApiErrorCodes.GITHUB_UNAVAILABLE, 502, "githubUnavailable"],
  ] as const)("reads %s as its own line", (code, status, leaf) => {
    expect(explainSaveFailure(refuse(code, status), named).key).toBe(
      `instance.allowed.problem.${leaf}`,
    );
  });

  it("says how long adds stay locked after too many wrong passphrases", () => {
    const locked = refuse(ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED, 429);

    expect(explainSaveFailure(locked, named)).toEqual({
      key: "instance.allowed.problem.passphraseLocked",
      values: { minutes: 15 },
    });
  });

  it("names the entry a refused add already lists or cannot fit", () => {
    const exists = refuse(ApiErrorCodes.SETTING_ENTRY_EXISTS, 409);
    const full = refuse(ApiErrorCodes.SETTING_LIST_FULL, 409);

    expect(explainSaveFailure(exists, named)).toEqual({
      key: "instance.allowed.problem.alreadyListed",
      values: { login: "cara" },
    });
    expect(explainSaveFailure(full, named)).toEqual({
      key: "instance.people.problem.listFull",
      values: { max: 1000 },
    });
  });

  it("reads a 404 add in the list's words and a 404 removal as gone", () => {
    const missing = refuse(ApiErrorCodes.NOT_FOUND, 404);
    const account = { listKey: ACCOUNTS, name: "acme" };

    expect(explainSaveFailure(missing, named)).toEqual({
      key: "instance.people.problem.moved",
      values: { login: "cara" },
    });
    expect(explainSaveFailure(missing, account)).toEqual({
      key: "instance.accounts.problem.notCandidate",
      values: { login: "acme" },
    });
    expect(explainSaveFailure(missing, { ...account, removal: true })).toEqual({
      key: "instance.allowed.problem.alreadyRemoved",
      values: { name: "acme" },
    });
  });

  it("cannot confirm a save the network dropped", () => {
    expect(explainSaveFailure(new TypeError("network"), named)).toEqual({
      key: "instance.allowed.problem.unconfirmed",
    });
  });
});

describe("the lists as a save leaves them", () => {
  it("adds the saved entry to its own list and moves the revision", () => {
    const entry = { id: "11", githubId: "920", login: "octo-org" };

    const next = withEntryAdded(LISTS, ACCOUNTS, { revision: "8", entry });

    expect(next.revision).toBe("8");
    expect(next.accounts.map((account) => account.id)).toEqual([
      "9",
      "10",
      "11",
    ]);
    expect(next.users).toBe(LISTS.users);
  });

  it("keeps lists that already hold the saved entry", () => {
    const entry = { id: "10", githubId: "910" };

    const next = withEntryAdded(LISTS, ACCOUNTS, { revision: "6", entry });

    expect(next).toBe(LISTS);
  });

  it("drops the removed entry from its own list and moves the revision", () => {
    const people = withEntryRemoved(LISTS, PEOPLE, "2", "8");
    const accounts = withEntryRemoved(LISTS, ACCOUNTS, "9", "8");

    expect(people.revision).toBe("8");
    expect(people.users.map((user) => user.id)).toEqual(["1", "3"]);
    expect(people.accounts).toBe(LISTS.accounts);
    expect(accounts.accounts.map((account) => account.id)).toEqual(["10"]);
    expect(accounts.users).toBe(LISTS.users);
  });
});

describe("pickFocusAfterRemoval", () => {
  it("lands on the next row, else the one before, else nowhere", () => {
    expect(pickFocusAfterRemoval(LISTS.users, "1")).toBe("2");
    expect(pickFocusAfterRemoval(LISTS.users, "3")).toBe("2");
    expect(pickFocusAfterRemoval([LISTS.users[0]!], "1")).toBeUndefined();
    expect(pickFocusAfterRemoval(LISTS.users, "404")).toBeUndefined();
  });
});
