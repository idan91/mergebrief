import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, type Options } from "tsup";
import { describe, expect, it } from "vitest";

import cliBuild from "../tsup.config";

const SCRATCH_PREFIX = join(tmpdir(), "mb-build-");

const cliOptions = cliBuild as Options;

const UNLICENSED_PACKAGE = "unlicensed-pkg";

/** What reading a file shipped beside the bundle has to name. */
const MODULE_RELATIVE_PATH =
  /import\.meta\.(?:url|dirname|filename)|__dirname|__filename/;
const COMMENT_LINE = /^\s*(?:\*|\/\/)/;

function readBannerScript(): string {
  const banner = cliOptions.banner;
  if (typeof banner !== "object" || banner.js === undefined) {
    throw new Error("the CLI build has no js banner");
  }
  return banner.js;
}

/** An entry that imports one installed package shipping no license file. */
function makeUnlicensedEntry(): string {
  const root = mkdtempSync(SCRATCH_PREFIX);
  const packageDir = join(root, "node_modules", UNLICENSED_PACKAGE);
  mkdirSync(packageDir, { recursive: true });
  const manifest = {
    name: UNLICENSED_PACKAGE,
    version: "1.0.0",
    license: "MIT",
    type: "module",
    main: "index.js",
  };
  writeFileSync(join(packageDir, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(packageDir, "index.js"), 'export const name = "x";\n');

  const entry = join(root, "entry.js");
  writeFileSync(
    entry,
    `import { name } from "${UNLICENSED_PACKAGE}";\nconsole.log(name);\n`,
  );
  return entry;
}

describe("the CLI build", () => {
  it("writes the bundled packages' notices beside the bundle", async () => {
    const outDir = mkdtempSync(SCRATCH_PREFIX);

    await build({ ...cliOptions, outDir, config: false, silent: true });

    const noticesPath = join(outDir, "THIRD_PARTY_LICENSES");
    const notices = readFileSync(noticesPath, "utf8");
    for (const bundled of ["commander", "zod", "i18next"]) {
      expect(notices).toMatch(new RegExp(`^${bundled} \\d`, "m"));
    }
    expect(notices).not.toMatch(/^(?:i18n|contract|types) /m);
  });

  it("resolves no path beside itself but the banner's require", async () => {
    const outDir = mkdtempSync(SCRATCH_PREFIX);

    await build({ ...cliOptions, outDir, config: false, silent: true });

    const bundle = readFileSync(join(outDir, "mergebrief.js"), "utf8");
    const modulePathLines = bundle
      .split("\n")
      .filter((line) => MODULE_RELATIVE_PATH.test(line))
      .filter((line) => !COMMENT_LINE.test(line));
    expect(modulePathLines).toEqual([readBannerScript()]);
  });

  it("fails when a bundled package ships no license file", async () => {
    const outDir = mkdtempSync(SCRATCH_PREFIX);
    const entry = { mergebrief: makeUnlicensedEntry() };

    const built = build({
      ...cliOptions,
      entry,
      outDir,
      config: false,
      silent: true,
    });

    await expect(built).rejects.toThrow(
      `${UNLICENSED_PACKAGE}@1.0.0 ships no license file`,
    );
    expect(existsSync(join(outDir, "THIRD_PARTY_LICENSES"))).toBe(false);
  });
});
