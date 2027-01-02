import { SYNTAX_PALETTE } from "./palette";
import type { RowTokenLine } from "./types";

export function resolvePaletteClassId(token: string): number {
  const index = SYNTAX_PALETTE.findIndex(
    (candidate) => candidate.token === token,
  );
  if (index < 0) {
    throw new Error(`no palette entry named ${token}`);
  }

  return index;
}

export function readClassIdFor(lines: RowTokenLine[], content: string): number {
  const token = lines
    .flat()
    .find((candidate) => candidate.text.trim() === content);
  if (token === undefined) {
    throw new Error(`no token for ${content}`);
  }

  return token.classId;
}
