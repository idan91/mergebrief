import { ALLOWED_LOGIN_PATTERN } from "contract";
import { z } from "zod/v4";
import { wireIdSchema, wireRevisionSchema } from "../wire-bounds";

export const loginSchema = z.string().regex(ALLOWED_LOGIN_PATTERN);

export const addPersonBodySchema = z.strictObject({
  login: loginSchema,
  githubId: wireIdSchema,
  readRevision: wireRevisionSchema,
});

export const addAccountBodySchema = z.strictObject({
  githubId: wireIdSchema,
  readRevision: wireRevisionSchema,
});
