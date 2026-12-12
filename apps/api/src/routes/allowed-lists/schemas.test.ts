import { describe, expect, it } from "vitest";
import {
  addAccountBodySchema,
  addPersonBodySchema,
  loginSchema,
  wireIdSchema,
  wireRevisionSchema,
} from "./schemas";

describe("wireIdSchema", () => {
  it("reads decimal digits as a bigint", () => {
    expect(wireIdSchema.parse("4100")).toBe(4100n);
  });

  it("takes the largest id a row can hold and refuses the next", () => {
    expect(wireIdSchema.parse("9223372036854775807")).toBe(
      9_223_372_036_854_775_807n,
    );
    expect(wireIdSchema.safeParse("9223372036854775808").success).toBe(false);
  });

  it.each(["0", "007", "-1", "1.5", "1e3", " 12", "", "0x10"])(
    "refuses %j",
    (raw) => {
      expect(wireIdSchema.safeParse(raw).success).toBe(false);
    },
  );

  it("refuses a number, so a large id never loses digits in JSON", () => {
    expect(wireIdSchema.safeParse(4100).success).toBe(false);
  });
});

describe("wireRevisionSchema", () => {
  it("reads a fresh instance's revision 0", () => {
    expect(wireRevisionSchema.parse("0")).toBe(0n);
  });

  it("reads a later revision", () => {
    expect(wireRevisionSchema.parse("12")).toBe(12n);
  });

  it("refuses a missing revision", () => {
    expect(wireRevisionSchema.safeParse(undefined).success).toBe(false);
  });
});

describe("loginSchema", () => {
  it.each(["cara", "Cara-Diaz", "a", "bot_user1"])("takes %j", (login) => {
    expect(loginSchema.safeParse(login).success).toBe(true);
  });

  it.each(["", "-cara", "ca ra", "cara/x", "cara?x=1", "a".repeat(101)])(
    "refuses %j",
    (login) => {
      expect(loginSchema.safeParse(login).success).toBe(false);
    },
  );
});

describe("the add bodies", () => {
  it("reads a person add", () => {
    const body = { login: "cara", githubId: "4100", readRevision: "3" };

    expect(addPersonBodySchema.parse(body)).toEqual({
      login: "cara",
      githubId: 4100n,
      readRevision: 3n,
    });
  });

  it("refuses a person add with no confirmed id", () => {
    const body = { login: "cara", readRevision: "3" };

    expect(addPersonBodySchema.safeParse(body).success).toBe(false);
  });

  it("refuses an account add that names a login", () => {
    const body = { githubId: "9001", readRevision: "0", login: "acme" };

    expect(addAccountBodySchema.safeParse(body).success).toBe(false);
  });
});
