// The browser suite's build step, run by the Playwright config ahead of the
// production process.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { digestWebInputs, digestWebOutput, refreshWebBuild } from "./web-build";

const REPO_ROOT = fileURLToPath(new URL("../../../..", import.meta.url));
const WEB_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const STAMP_PATH = fileURLToPath(
  new URL("../.artifacts/web-build", import.meta.url),
);

refreshWebBuild({
  stampPath: STAMP_PATH,
  digestInputs: () => digestWebInputs(REPO_ROOT, process.env),
  digestOutput: () => digestWebOutput(REPO_ROOT),
  build: () => {
    execFileSync("pnpm", ["build"], { cwd: WEB_ROOT, stdio: "inherit" });
  },
});
