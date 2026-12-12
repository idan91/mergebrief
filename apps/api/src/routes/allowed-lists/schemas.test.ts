import { describe, expect, it } from "vitest";
import {
  addAccountBodySchema,
  addPersonBodySchema,
  loginSchema,
} from "./schemas";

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
