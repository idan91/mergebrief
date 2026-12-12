import type { ValueOf } from "types";

/** The kinds of text a Connection's form asks for, as the input's type. */
export const ConnectionFieldInputs = {
  PASSWORD: "password",
  EMAIL: "email",
  TEXT: "text",
} as const;
export type ConnectionFieldInput = ValueOf<typeof ConnectionFieldInputs>;
