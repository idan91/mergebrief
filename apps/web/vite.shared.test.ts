import { resolveConfig } from "vite";
import { describe, expect, it } from "vitest";

import { buildSharedViteConfig } from "./vite.shared";

const PNPM_DIR = "/repo/node_modules/.pnpm";

interface ClientFileGroup {
  readonly name: string;
  readonly test: RegExp;
}

async function resolveFileGroups(
  environment: "client" | "ssr",
): Promise<ClientFileGroup[] | undefined> {
  const config = await resolveConfig(
    { ...buildSharedViteConfig(), configFile: false },
    "build",
  );
  const output =
    config.environments[environment]?.build.rolldownOptions.output ?? {};
  const splitting = Array.isArray(output) ? undefined : output.codeSplitting;
  return typeof splitting === "object"
    ? (splitting.groups as ClientFileGroup[])
    : undefined;
}

async function findFileGroupName(
  packageDir: string,
): Promise<string | undefined> {
  const groups = await resolveFileGroups("client");
  const moduleId = `${PNPM_DIR}/${packageDir}/index.js`;
  return groups?.find((group) => group.test.test(moduleId))?.name;
}

describe("library files of the web build", () => {
  it.each([
    ["react-dom@19.2.0_react@19.2.0/node_modules/react-dom", "vendor-react"],
    ["zod@4.6.6/node_modules/zod", "vendor-zod"],
    ["@floating-ui+dom@1.7.0/node_modules/@floating-ui/dom", "vendor-floating"],
    ["remark-gfm@4.0.1/node_modules/remark-gfm", "vendor-markdown"],
  ])("puts %s in %s", async (packageDir, groupName) => {
    expect(await findFileGroupName(packageDir)).toBe(groupName);
  });

  it("leaves a package that only has react in its path ungrouped", async () => {
    const packageDir =
      "react-i18next@16.2.4_react@19.2.0/node_modules/react-i18next";

    expect(await findFileGroupName(packageDir)).toBeUndefined();
  });

  it("leaves the server build ungrouped", async () => {
    expect(await resolveFileGroups("ssr")).toBeUndefined();
  });
});
