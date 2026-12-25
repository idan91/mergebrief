// The last step of the web build: compresses `dist/client`, so a start of
// `src/serve.ts` only reads the result.
import { fileURLToPath } from "node:url";

import { writeEncodedFiles } from "../src/server/serve/static-files";

const CLIENT_DIR = fileURLToPath(new URL("../dist/client", import.meta.url));

await writeEncodedFiles(CLIENT_DIR);
