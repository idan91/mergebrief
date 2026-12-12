import { CONNECTION_LAST_FOUR_LENGTH } from "../../schema/connection";

/** The shortest secret that shows its last characters: a shorter one would be mostly shown. */
const SHOWN_SECRET_MIN_LENGTH = 16;

/** The characters of `secret` a row may show, counted in code points; none for a short secret. */
export function deriveLastFour(secret: string): string {
  const characters = Array.from(secret);
  if (characters.length < SHOWN_SECRET_MIN_LENGTH) {
    return "";
  }
  return characters.slice(-CONNECTION_LAST_FOUR_LENGTH).join("");
}
