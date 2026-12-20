import { z } from "zod/v4";

const objectIdSchema = z.string().regex(/^(?!0{40})[0-9a-f]{40}$/u);

export const repoTreeInputSchema = z.object({
  owner: z.string().regex(/^[A-Za-z0-9_-]+$/u),
  repo: z.string().regex(/^(?!\.{1,2}$)[A-Za-z0-9_.-]+$/u),
  ref: objectIdSchema,
});

export const commitSchema = z.object({
  sha: objectIdSchema,
  tree: z.object({ sha: objectIdSchema }),
});

function isSafePath(path: string) {
  const ambiguous = /[\\\p{Cc}]|%[0-9a-f]{2}/iu.test(path);
  if (ambiguous) {
    return false;
  }
  const parts = path.split("/");
  return parts.every(
    (part) =>
      part !== "" &&
      part !== "." &&
      part !== ".." &&
      part.toLowerCase() !== ".git",
  );
}

const pathSchema = z.string().refine(isSafePath);
export const entrySchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("blob"),
    mode: z.literal(["100644", "100755", "120000"]),
    path: pathSchema,
  }),
  z.object({
    type: z.literal("tree"),
    mode: z.literal("040000"),
    path: pathSchema,
  }),
  z.object({
    type: z.literal("commit"),
    mode: z.literal("160000"),
    path: pathSchema,
  }),
]);

export const treeSchema = z.object({
  sha: objectIdSchema,
  tree: z.custom<unknown[]>(Array.isArray),
  truncated: z.boolean(),
});
