// Bundles the workspace's own TypeScript into plain JS under each app's
// `dist/`, so no service compiles source when its container starts. Only the
// image runs the result; a checkout runs the source through tsx.
//
// Usage: node docker/bundle-services.mjs [output root, default the repo root]
//
// Every npm package stays external: it loads from `node_modules` with its
// licence beside it, and tracing can still patch `pg`. An app does not list
// the packages its workspace dependencies import, so each external gets a
// link in `dist/node_modules` to the copy its importer resolves.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
} from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_DIR = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const SPAN_THREAD_DIR = "apps/api/src/routes/repos/pr/reads/logic/span-thread";
const LOCKFILE_SUMMARIES_DIR =
  "apps/worker/src/task/generate/logic/lockfile-summaries";

/** Each app's processes and threads: output name to source file. */
const APP_ENTRIES = {
  "apps/api": {
    main: "apps/api/src/main.ts",
    migrate: "apps/api/src/migrate.ts",
    instrument: "apps/api/src/instrument.ts",
    "span-thread": `${SPAN_THREAD_DIR}/entry.ts`,
  },
  "apps/worker": {
    main: "apps/worker/src/main.ts",
    instrument: "apps/worker/src/instrument.ts",
    "summary-child": `${LOCKFILE_SUMMARIES_DIR}/summary-child.ts`,
  },
  "apps/web": {
    serve: "apps/web/src/serve.ts",
    instrument: "apps/web/src/instrument.ts",
  },
};

/** What a file must contain to depend on where it sits on disk. */
const LOCATION_DEPENDENT =
  /import\.meta\.(?:url|dirname|filename|resolve)|\b__dirname\b|\b__filename\b|\bcreateRequire\b|\btsImport\b/;

/**
 * Every workspace file the bundles hold that depends on its own location, with
 * the edits that make it right in `dist/`. No edits means it already is. A new
 * one fails the build until it is checked and listed here.
 */
const LOCATION_EDITS = {
  [`${SPAN_THREAD_DIR}/index.ts`]: [
    ['new URL("./entry.ts",', 'new URL("./span-thread.js",'],
  ],
  // The thread starts with no node flags, so it turns source maps on itself.
  [`${SPAN_THREAD_DIR}/entry.ts`]: [
    [
      'import { tsImport } from "tsx/esm/api";',
      "process.setSourceMapsEnabled(true);",
    ],
    ['tsImport("./thread-body", import.meta.url)', 'import("./thread-body")'],
  ],
  [`${LOCKFILE_SUMMARIES_DIR}/isolated-summary.ts`]: [
    ['new URL("./summary-child.ts",', 'new URL("./summary-child.js",'],
    ['const TSX_LOADER = createRequire(import.meta.url).resolve("tsx");', ""],
    ['  "--import",\n  TSX_LOADER,\n', ""],
  ],
  // `dist/` is one level under the app, as `src/` is.
  "apps/web/src/serve.ts": [],
  // Resolved by package name, which the link beside the bundle answers.
  "packages/logging/src/tracing/import-hook.ts": [],
  // Falls back to the `persistence` package, whose folder the image ships.
  "packages/persistence/src/db/migrate.ts": [],
};

const PACKAGE_NAME = /^(?:@[^/]+\/)?[^/]+/;
const SOURCE_FILE = /\.ts$/;
const BARE_SPECIFIER = /^[^./]/;
/** Marks the plugin's own `resolve` call, so it does not answer itself. */
const RESOLVING = "resolving";

/** tsx's own esbuild: the image and a checkout compile with one version. */
function loadEsbuild() {
  const requireFromApi = createRequire(join(REPO_DIR, "apps/api/package.json"));
  const requireFromTsx = createRequire(requireFromApi.resolve("tsx"));
  return requireFromTsx("esbuild");
}

function editSource(file, source) {
  const edits = LOCATION_EDITS[file];
  if (edits === undefined) {
    if (LOCATION_DEPENDENT.test(source)) {
      throw new Error(
        `${file} depends on its own location, which the bundle changes; check it and list it in LOCATION_EDITS`,
      );
    }
    return source;
  }

  let edited = source;
  for (const [from, to] of edits) {
    if (edited.split(from).length !== 2) {
      throw new Error(`${file} must hold exactly once: ${from}`);
    }
    edited = edited.replace(from, to);
  }
  return edited;
}

/** The `node_modules` entry an import of `packageName` from `fromDir` reads. */
function findInstalledPackage(packageName, fromDir) {
  let dir = fromDir;
  while (dir !== dirname(dir)) {
    const candidate = join(dir, "node_modules", packageName);
    if (existsSync(candidate)) {
      return candidate;
    }
    dir = dirname(dir);
  }
  return undefined;
}

function createWorkspaceOnlyPlugin(app, externals) {
  // The app's own copy counts too: its link in `dist/` is what the web
  // server bundle beside it would load.
  function addExternal(packageName, importerDir) {
    for (const fromDir of [importerDir, join(REPO_DIR, app)]) {
      const installed = findInstalledPackage(packageName, fromDir);
      const known = externals.get(packageName) ?? installed;
      if (installed === undefined) {
        continue;
      }
      if (realpathSync(known) !== realpathSync(installed)) {
        throw new Error(
          `${app} holds two versions of ${packageName}: ${known} and ${installed}`,
        );
      }
      externals.set(packageName, known);
    }
  }

  return {
    name: "workspace-only",
    setup(build) {
      build.onResolve({ filter: BARE_SPECIFIER }, async (args) => {
        const isOwnCall = args.pluginData === RESOLVING;
        if (isOwnCall || args.kind === "entry-point" || isBuiltin(args.path)) {
          return undefined;
        }
        const { importer, kind, resolveDir } = args;
        const found = await build.resolve(args.path, {
          importer,
          kind,
          resolveDir,
          pluginData: RESOLVING,
        });
        if (!found.path.includes("/node_modules/")) {
          return found;
        }
        addExternal(PACKAGE_NAME.exec(args.path)[0], resolveDir);
        return { path: args.path, external: true };
      });

      build.onLoad({ filter: SOURCE_FILE }, (args) => {
        const source = readFileSync(args.path, "utf8");
        const file = relative(REPO_DIR, args.path);
        return { loader: "ts", contents: editSource(file, source) };
      });
    },
  };
}

function linkExternals(outDir, externals) {
  for (const [packageName, installed] of externals) {
    const link = join(outDir, "node_modules", packageName);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(relative(dirname(link), installed), link);
  }
}

async function bundleApp(esbuild, app, outRoot) {
  const outDir = join(outRoot, app, "dist");
  const externals = new Map();
  // Splitting keeps one copy of each module for the telemetry preload and the
  // service it starts ahead of: tracing's state is a module variable.
  await esbuild.build({
    absWorkingDir: REPO_DIR,
    entryPoints: APP_ENTRIES[app],
    outdir: outDir,
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "node",
    target: `node${process.versions.node}`,
    keepNames: true,
    sourcemap: "linked",
    sourcesContent: false,
    logLevel: "warning",
    plugins: [createWorkspaceOnlyPlugin(app, externals)],
  });
  linkExternals(outDir, externals);
}

const outRoot = resolve(process.argv[2] ?? REPO_DIR);
mkdirSync(outRoot, { recursive: true });
const esbuild = loadEsbuild();
await Promise.all(
  Object.keys(APP_ENTRIES).map((app) =>
    bundleApp(esbuild, app, realpathSync(outRoot)),
  ),
);
