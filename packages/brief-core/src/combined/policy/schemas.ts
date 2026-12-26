import { Efforts, Providers } from "types/generator-config";
import { z } from "zod/v4";
import { MAX_REPOSITORIES } from "./consts";
import { CombinedModes } from "./types";

export const combinedRouteSchema = z.strictObject({
  provider: z.enum(Providers),
  model: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/@+[\]-]{0,255}$/),
  effort: z.enum(Efforts),
});

export const combinedPolicySchema = z.strictObject({
  mode: z.enum(CombinedModes),
  /** Every repository with the GitHub App installed, now and later. */
  allRepositories: z.boolean(),
  /** GitHub repository ids. Read only while `allRepositories` is false. */
  repositories: z
    .array(z.string().regex(/^[1-9][0-9]{0,18}$/))
    .max(MAX_REPOSITORIES)
    .refine((ids) => new Set(ids).size === ids.length),
  /** Absent follows the brief generator. */
  route: combinedRouteSchema.exactOptional(),
});
