import { fileURLToPath } from "node:url";

import stylelint from "stylelint";

const APP_ROOT = new URL("../../", import.meta.url);
const MODULE_FILE = "src/probe.module.scss";

/** The names of the `rules` that `code` breaks under the app's stylelint config, one per warning. */
export async function lintScssProbe(
  code: string,
  rules: readonly string[],
  file = MODULE_FILE,
): Promise<string[]> {
  const { results } = await stylelint.lint({
    code,
    codeFilename: fileURLToPath(new URL(file, APP_ROOT)),
    configFile: fileURLToPath(new URL(".stylelintrc.json", APP_ROOT)),
  });
  return results
    .flatMap((result) => result.warnings.map((warning) => warning.rule))
    .filter((rule) => rules.includes(rule));
}
