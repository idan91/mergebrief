import type { Result } from "types";

/** A `SERVER_VERSION` value, or why it cannot ride a response header. */
export type ServerVersionResult = Result<string, string>;
