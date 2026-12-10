import { z } from "zod/v4";

import { dropInvalidKeys } from "@web/utils/drop-keys";
import { parseWithSchema } from "@web/utils/parse-with-schema";
import type { Mutable } from "types/utils";

import {
  ViewerStates,
  type SignedInViewer,
  type ViewerState,
} from "./types";

export const viewerSchema = dropInvalidKeys(
  z.object({
    id: z.string().exactOptional(),
    login: z.string().exactOptional(),
    avatarUrl: z.string(),
  }),
  ["id", "login"],
);

export const sessionBodySchema = dropInvalidKeys(
  z.object({
    viewer: viewerSchema,
    operator: z.boolean().catch(false),
    signedInAt: z.iso.datetime().exactOptional(),
  }),
  ["signedInAt"],
);

/** The `viewer` of the session response; anything else is unknown, never a throw. */
export function parseViewer(body: unknown): ViewerState {
  const parsed = parseWithSchema(sessionBodySchema, body);
  if (!parsed.ok) {
    return { kind: ViewerStates.UNKNOWN };
  }
  const { viewer, operator, signedInAt } = parsed.value;
  const state: Mutable<SignedInViewer> = {
    kind: ViewerStates.SIGNED_IN,
    ...viewer,
    operator,
  };
  if (signedInAt !== undefined) {
    state.signedInAt = signedInAt;
  }
  return state;
}
