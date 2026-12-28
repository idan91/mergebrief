import type { Mutable } from "types/utils";
import { z } from "zod/v4";
import { EXPLANATION_LIMITS, SPLIT_EXPLANATION_LIMITS } from "../answer/consts";
import {
  buildListSchema,
  keepOpening,
  openingShape,
  rowId,
} from "../answer/schemas";
import { buildTextSchema } from "../answer/text";
import type { ParsedJoinReply } from "./types";

const MAX_POINTS =
  SPLIT_EXPLANATION_LIMITS.PARTS *
  (EXPLANATION_LIMITS.OUTCOMES + EXPLANATION_LIMITS.SMALLER_CHANGES);

const pointId = z.preprocess((value) => {
  const decimal = typeof value === "string" && /^[1-9]\d*$/u.test(value);
  const valid = typeof value === "number" || decimal;
  return valid ? value : undefined;
}, rowId);

const section = z.object({
  title: buildTextSchema(EXPLANATION_LIMITS.TITLE),
  text: buildTextSchema(EXPLANATION_LIMITS.SENTENCE),
  points: buildListSchema(pointId, MAX_POINTS),
});

const check = z
  .object({
    text: buildTextSchema(EXPLANATION_LIMITS.SENTENCE),
    point: pointId.optional().catch(undefined),
  })
  .optional()
  .catch(undefined);

export const JoinReplySchema = z
  .object({
    ...openingShape,
    check,
    sections: buildListSchema(section, SPLIT_EXPLANATION_LIMITS.SECTIONS),
  })
  .transform((reply): ParsedJoinReply => {
    const parsed: Mutable<ParsedJoinReply> = {
      ...keepOpening(reply),
      sections: reply.sections,
    };
    if (reply.check) {
      const { text, point } = reply.check;
      parsed.check = point ? { text, point } : { text };
    }
    return parsed;
  });
