// Preload: prints how many TypeScript files the process loaded, as it exits.
import { registerHooks } from "node:module";

let typescriptLoads = 0;
registerHooks({
  load(url, context, nextLoad) {
    if (/\.ts(?:\?|$)/.test(url)) {
      typescriptLoads += 1;
    }
    return nextLoad(url, context);
  },
});
process.on("exit", () => {
  process.stdout.write(`\ntypescript loads: ${typescriptLoads}\n`);
});
