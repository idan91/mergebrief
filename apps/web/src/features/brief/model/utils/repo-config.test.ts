import { describe, expect, it } from "vitest";
import { RepoConfigOutcomes } from "repo-config/consts";
import { appI18n } from "../../../../i18n/I18nProvider";
import {
  attributeDisplayMeta,
  floorFirst,
  getRepoConfigOutcomeLabel,
  type RepoConfigContext,
} from "./repo-config";
import { repoConfigContextFixture as SNAPSHOT } from "../../test-utils/fixtures";

describe("getRepoConfigOutcomeLabel", () => {
  it("reads applied as applied and every other outcome as not applied", () => {
    expect(
      getRepoConfigOutcomeLabel(appI18n.t, RepoConfigOutcomes.APPLIED),
    ).toBe("Applied");
    for (const outcome of [
      RepoConfigOutcomes.ABSENT,
      RepoConfigOutcomes.INVALID,
      RepoConfigOutcomes.OVER_BUDGET,
    ]) {
      expect(getRepoConfigOutcomeLabel(appI18n.t, outcome)).toBe("Not applied");
    }
  });
});

describe("attributeDisplayMeta", () => {
  it("no snapshot / no policy → plain built-in meta", () => {
    expect(attributeDisplayMeta(null, "no-tests", "a.ts", false)).toEqual({
      source: "built-in",
      deEmphasized: false,
    });
    expect(
      attributeDisplayMeta(
        { ...SNAPSHOT, policy: null },
        "no-tests",
        "a.ts",
        false,
      ),
    ).toEqual({ source: "built-in", deEmphasized: false });
  });

  it("marks a fired custom attribute as repo-policy with its text", () => {
    const meta = attributeDisplayMeta(
      SNAPSHOT,
      "touches-billing",
      "services/billing/x.ts",
      false,
    );
    expect(meta.source).toBe("repo-policy");
    expect(meta.criteria).toBe("modifies invoicing code");
    expect(meta.implication).toBe("needs finance review");
    expect(meta.deEmphasized).toBe(false);
  });

  it("quiets everywhere unscoped, and only inside the globs when scoped", () => {
    expect(
      attributeDisplayMeta(
        SNAPSHOT,
        "widens-error-handling",
        "any/file.ts",
        false,
      ).deEmphasized,
    ).toBe(true);
    expect(
      attributeDisplayMeta(SNAPSHOT, "no-tests", "generated/api.ts", false)
        .deEmphasized,
    ).toBe(true);
    expect(
      attributeDisplayMeta(SNAPSHOT, "no-tests", "src/api.ts", false)
        .deEmphasized,
    ).toBe(false);
  });

  it("floor attributes can never be de-emphasized", () => {
    const hostile: RepoConfigContext = {
      ...SNAPSHOT,
      policy: {
        firedCustomAttributes: [],
        // Malformed snapshot, which the writer forbids; display still refuses.
        deEmphasize: [{ attribute: "touches-auth" }],
      },
    };
    expect(
      attributeDisplayMeta(hostile, "touches-auth", "a.ts", true).deEmphasized,
    ).toBe(false);
  });

  it("un-quiets a de-emphasized attribute on its own chunk only", () => {
    expect(
      attributeDisplayMeta(SNAPSHOT, "widens-error-handling", "a.ts", true)
        .deEmphasized,
    ).toBe(false);
  });
});

describe("floorFirst", () => {
  it("pins floor attributes in declared order, then the rest by appearance", () => {
    expect(
      floorFirst([
        "no-tests",
        "relaxes-permissions",
        "hot-path",
        "touches-auth",
      ]),
    ).toEqual(["touches-auth", "relaxes-permissions", "no-tests", "hot-path"]);
  });
});
