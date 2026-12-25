import { formatDisplayPath } from "brief-core/hidden-chars";
import { z } from "zod/v4";

/** Server text with every character that could drive the terminal spelled out. */
export const displayText = z.string().transform(formatDisplayPath);
