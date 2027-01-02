import {
  createGenerator,
  loadGeneratorConfig,
  loadGeneratorConfigFile,
  type Generator,
  type LoadedGeneratorConfig,
} from "generators";
import type { Result } from "types/utils";

/** Load tools/categorizer/.env if present; otherwise rely on the ambient env. */
export function loadEnv(): void {
  try {
    process.loadEnvFile(".env");
  } catch {
    // no .env file, the key may still be set in the ambient environment
  }
}

/** A CLI's config and the generator built from it. */
export interface StartedGenerator {
  readonly config: LoadedGeneratorConfig;
  readonly generator: Generator;
}

/** The generator `--config` names, or the zero-config default when `configPath` is null. */
export async function startGenerator(
  configPath: string | null,
  env: Record<string, string | undefined>,
  failureDir: string,
): Promise<Result<StartedGenerator, string>> {
  const loaded =
    configPath === null
      ? loadGeneratorConfig({})
      : loadGeneratorConfigFile(configPath);
  if (!loaded.ok) {
    return { ok: false, error: loaded.error.issues.join("; ") };
  }

  const constructed = await createGenerator(loaded.value.generator, {
    env,
    failureDir,
  });
  if (!constructed.ok) {
    const issues = constructed.error.issues.join("; ");
    return {
      ok: false,
      error: `${issues} — add it to tools/categorizer/.env (see .env.example).`,
    };
  }

  return {
    ok: true,
    value: { config: loaded.value, generator: constructed.value },
  };
}
