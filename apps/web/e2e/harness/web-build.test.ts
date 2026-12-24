import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  digestFiles,
  digestWebInputs,
  digestWebOutput,
  refreshWebBuild,
} from "./web-build";

let root: string;

function writeRepoFile(path: string, content: string): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "web-build-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  writeRepoFile(".gitignore", ".env*\ndist/\n");
  writeRepoFile("apps/web/src/a.ts", "a");
  writeRepoFile("packages/types/src/b.ts", "b");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("digestFiles", () => {
  it("tells a missing file from an empty one", () => {
    const missing = digestFiles(root, ["gone.ts"]);
    writeRepoFile("gone.ts", "");

    expect(digestFiles(root, ["gone.ts"])).not.toBe(missing);
  });

  it("ignores the order the paths arrive in", () => {
    const paths = ["apps/web/src/a.ts", "packages/types/src/b.ts"];
    const reversed = paths.toReversed();

    expect(digestFiles(root, reversed)).toBe(digestFiles(root, paths));
  });
});

describe("digestWebInputs", () => {
  it.each([
    ["an app source file", "apps/web/src/a.ts"],
    ["a workspace package's source file", "packages/types/src/b.ts"],
    ["a new file", "apps/web/src/new.ts"],
    ["the lockfile", "pnpm-lock.yaml"],
    ["an ignored env file", "apps/web/.env.local"],
  ])("changes with %s", (_label, path) => {
    const before = digestWebInputs(root, {});
    writeRepoFile(path, "changed");

    expect(digestWebInputs(root, {})).not.toBe(before);
  });

  it.each([
    ["a browser spec", "apps/web/e2e/specs/a.e2e.ts"],
    ["a unit test", "apps/web/src/a.test.ts"],
    ["the api", "apps/api/src/main.ts"],
  ])("stays the same with %s", (_label, path) => {
    const before = digestWebInputs(root, {});
    writeRepoFile(path, "changed");

    expect(digestWebInputs(root, {})).toBe(before);
  });

  it("changes with a variable the client bundle inlines, and no other", () => {
    const before = digestWebInputs(root, {});

    expect(digestWebInputs(root, { ENABLE_DEMO: "true" })).not.toBe(before);
    expect(digestWebInputs(root, { LOG_LEVEL: "debug" })).toBe(before);
  });
});

describe("refreshWebBuild", () => {
  function makeWebBuild() {
    const build = vi.fn(() => {
      const source = readFileSync(join(root, "apps/web/src/a.ts"), "utf8");
      writeRepoFile("apps/web/dist/server/server.js", `built ${source}`);
    });
    return {
      stampPath: join(root, "apps/web/e2e/.artifacts/web-build"),
      digestInputs: () => digestWebInputs(root, {}),
      digestOutput: () => digestWebOutput(root),
      build,
    };
  }

  it("builds once and reuses the output while nothing changes", () => {
    const webBuild = makeWebBuild();

    expect(refreshWebBuild(webBuild)).toBe("built");
    expect(refreshWebBuild(webBuild)).toBe("reused");
    expect(webBuild.build).toHaveBeenCalledTimes(1);
  });

  it("builds again after a source edit", () => {
    const webBuild = makeWebBuild();
    refreshWebBuild(webBuild);
    writeRepoFile("apps/web/src/a.ts", "edited");

    expect(refreshWebBuild(webBuild)).toBe("built");
  });

  it("builds again when another command replaced or removed the output", () => {
    const webBuild = makeWebBuild();
    refreshWebBuild(webBuild);
    writeRepoFile("apps/web/dist/server/server.js", "another branch");

    expect(refreshWebBuild(webBuild)).toBe("built");
    rmSync(join(root, "apps/web/dist"), { recursive: true });
    expect(refreshWebBuild(webBuild)).toBe("built");
  });

  it("leaves no stamp behind a failed build", () => {
    const webBuild = makeWebBuild();
    refreshWebBuild(webBuild);
    writeRepoFile("apps/web/src/a.ts", "broken");
    webBuild.build.mockImplementationOnce(() => {
      throw new Error("build failed");
    });

    expect(() => refreshWebBuild(webBuild)).toThrow("build failed");
    expect(refreshWebBuild(webBuild)).toBe("built");
  });
});
