// The Connection seal: AES-256-GCM (`auth/aead.ts`) under the key a row's
// `key_ref` names, written `v1.<iv>.<ct>.<tag>`. The AAD binds the secret to
// its row id, type, host and key ref, so a copy into another row, a changed
// host or a read under another ref fails the tag. It is a JSON array, which
// keeps any host text apart from its neighbours. Every failure is a `Result`
// that says nothing of the secret, the key or the sealed text.
import type { Result } from "types/utils";
import { openSealedParts, parseSealedText, sealText } from "../../auth/aead";
import {
  CryptoErrorCodes,
  resolveSealKey,
  type CryptoError,
  type KeyProvider,
} from "../../auth/crypto";
import type { ConnectionSealBinding, SealedConnection } from "./types";

/** The only format version this module writes or opens. A grant's token is `v2`. */
const VERSION = "v1";
/** The table every sealed secret lives in, as the AAD names it. */
const SEALED_TABLE = "connection";

function buildAad(keyRef: string, binding: ConnectionSealBinding): Buffer {
  const fields = [
    VERSION,
    SEALED_TABLE,
    binding.id,
    binding.type,
    binding.host,
    keyRef,
  ];
  return Buffer.from(JSON.stringify(fields), "utf8");
}

/** Seal `plaintext` under the key `keyRef` names, bound to the row it will be stored in. */
export async function sealConnectionSecret(
  provider: KeyProvider,
  keyRef: string,
  plaintext: string,
  binding: ConnectionSealBinding,
): Promise<Result<string, CryptoError>> {
  if (plaintext.length === 0) {
    return {
      ok: false,
      error: {
        code: CryptoErrorCodes.EMPTY_PLAINTEXT,
        message: "a Connection holds no empty secret",
      },
    };
  }
  const key = await resolveSealKey(provider, keyRef);
  if (!key.ok) {
    return key;
  }

  const sealed = sealText({
    version: VERSION,
    key: key.value,
    aad: buildAad(keyRef, binding),
    plaintext,
  });
  return { ok: true, value: sealed };
}

/** Open a row's secret under its own key ref and binding, as the row reads now. */
export async function openConnectionSecret(
  provider: KeyProvider,
  sealed: SealedConnection,
): Promise<Result<string, CryptoError>> {
  const parts = parseSealedText(VERSION, sealed.sealedSecret);
  if (!parts.ok) {
    return parts;
  }
  const key = await resolveSealKey(provider, sealed.keyRef);
  if (!key.ok) {
    return key;
  }
  return openSealedParts(
    key.value,
    buildAad(sealed.keyRef, sealed),
    parts.value,
  );
}
