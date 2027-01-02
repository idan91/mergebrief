import { describe, expect, it } from "vitest";
import { extractPathFlag } from "../../src/cli/config";

describe("extractPathFlag", () => {
  it("passes argv through untouched when the flag is absent", () => {
    expect(extractPathFlag(["url-a", "url-b"], "--config")).toEqual({
      path: null,
      rest: ["url-a", "url-b"],
    });
  });

  it("extracts the path and removes the pair from argv", () => {
    expect(
      extractPathFlag(
        ["--config", "conf.yaml", "url", "base", "head"],
        "--config",
      ),
    ).toEqual({
      path: "conf.yaml",
      rest: ["url", "base", "head"],
    });
    expect(
      extractPathFlag(["url", "--config", "conf.yaml"], "--config"),
    ).toEqual({
      path: "conf.yaml",
      rest: ["url"],
    });
  });

  it.each([[["--config"]], [["--config", "-x"]]])(
    "treats a missing or flag-shaped value as a usage error: %j",
    (args) => {
      expect(extractPathFlag(args, "--config")).toBeNull();
    },
  );
});
