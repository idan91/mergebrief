// The baseline gate's composition root: the environment enters here
// and the exit code is the verdict. Everything below takes its inputs as
// parameters.
import { BASE_REF_ENV_VAR, DEFAULT_BASE_REF } from "./consts";
import { checkBaselines } from "./gate";
import { renderGateError, renderVerdict } from "./logic/report";

function readBaseRef(env: NodeJS.ProcessEnv): string {
  const fromEnv = env[BASE_REF_ENV_VAR];
  if (fromEnv !== undefined && fromEnv.length > 0) {
    return fromEnv;
  }
  return DEFAULT_BASE_REF;
}

const result = checkBaselines(process.cwd(), readBaseRef(process.env));

if (!result.ok) {
  process.stderr.write(`${renderGateError(result.error)}\n`);
  process.exitCode = 1;
} else {
  const { baseCommit, verdict } = result.value;
  process.stdout.write(`${renderVerdict(baseCommit, verdict)}\n`);
  process.exitCode = verdict.findings.length === 0 ? 0 : 1;
}
