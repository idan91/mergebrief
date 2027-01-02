import { z } from "zod/v4";

/** The machine code a refused response carries. */
export async function readWireCode(res: Response): Promise<string> {
  return z.object({ code: z.string() }).parse(await res.json()).code;
}
