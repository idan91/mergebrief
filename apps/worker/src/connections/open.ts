// Opening one sealed row, the same way for the claim reading, boot and the
// check: under the host in effect now, never the row's own column, so a
// secret saved for another host is not sent to this one.
import type { GeneratorConfig } from "generators";
import {
  openConnectionSecret,
  type KeyProvider,
  type SealedConnection,
} from "persistence";
import type { Result } from "types/utils";
import { resolveOpenHost } from "./host";
import { UnopenableReasons, type UnopenableReason } from "./types";

/** A row's secret, opened, and the origin it opened under. */
export interface OpenedSecret {
  readonly host: string;
  readonly secret: string;
}

export async function openSealedRow(
  row: SealedConnection,
  keyProvider: KeyProvider,
  fileGenerator: GeneratorConfig,
): Promise<Result<OpenedSecret, UnopenableReason>> {
  const host = resolveOpenHost(row, fileGenerator);
  if (host === undefined || row.host !== host) {
    return { ok: false, error: UnopenableReasons.HOST_CHANGED };
  }
  const secret = await openConnectionSecret(keyProvider, { ...row, host });
  if (!secret.ok) {
    return { ok: false, error: UnopenableReasons.SEAL };
  }
  return { ok: true, value: { host, secret: secret.value } };
}
