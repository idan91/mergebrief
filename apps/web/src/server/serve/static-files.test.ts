import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as zlibModule from "node:zlib";
import {
  brotliDecompressSync,
  type BrotliOptions,
  type CompressCallback,
  constants,
  gunzipSync,
  type InputType,
} from "node:zlib";
import type { ServerRequest } from "srvx";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BUILD_BROTLI_QUALITY,
  ETAG_HASH_LENGTH,
  PREPARE_BATCH_SIZE,
  START_BROTLI_QUALITY,
} from "./consts";
import {
  indexStaticFiles,
  serveStaticFiles,
  type StaticFiles,
  writeEncodedFiles,
} from "./static-files";

/** Every encoder the module creates, the most that were open together, and each brotli level asked for. */
const encoders = vi.hoisted(() => ({
  created: 0,
  open: 0,
  mostOpen: 0,
  brotliQualities: new Set<number | boolean | undefined>(),
}));

vi.mock("node:zlib", async (importOriginal) => {
  const zlib = await importOriginal<typeof zlibModule>();
  function countEncoder(done: CompressCallback): CompressCallback {
    encoders.created += 1;
    encoders.open += 1;
    encoders.mostOpen = Math.max(encoders.mostOpen, encoders.open);
    return (error, result) => {
      encoders.open -= 1;
      done(error, result);
    };
  }
  return {
    ...zlib,
    brotliCompress: (
      body: InputType,
      options: BrotliOptions,
      done: CompressCallback,
    ) => {
      encoders.brotliQualities.add(
        options.params?.[zlib.constants.BROTLI_PARAM_QUALITY],
      );
      zlib.brotliCompress(body, options, countEncoder(done));
    },
    gzip: (body: InputType, done: CompressCallback) =>
      zlib.gzip(body, countEncoder(done)),
  };
});

/** Past the compression floor, so the file is stored compressed. */
const LARGE_FILE_BYTES = 4096;
const SCRIPT = `export const answer = "${"x".repeat(LARGE_FILE_BYTES)}";`;
const STRONG_ETAG = new RegExp(`^"[\\w-]{${ETAG_HASH_LENGTH}}"$`);

let files: StaticFiles;

beforeAll(async () => {
  const prefix = join(tmpdir(), "static-files-");
  const dir = mkdtempSync(prefix);
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "assets", "app-abc123.js"), SCRIPT);
  writeFileSync(
    join(dir, "assets", "font-abc123.woff2"),
    Buffer.alloc(LARGE_FILE_BYTES, 1),
  );
  writeFileSync(join(dir, "favicon.svg"), "<svg/>");
  files = await indexStaticFiles(dir);
});

/** The middleware's answer, or undefined when it passed the request on. */
async function requestFile(
  path: string,
  init: RequestInit = {},
): Promise<Response | undefined> {
  const request = new Request(`http://localhost${path}`, init);
  let passed = false;
  const middleware = serveStaticFiles(files);
  const response = await middleware(request as ServerRequest, () => {
    passed = true;
    return new Response(null);
  });
  if (passed) {
    return undefined;
  }
  return response;
}

/** The middleware's answer for a file it must serve. */
async function requireFile(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const response = await requestFile(path, init);
  if (response === undefined) {
    throw new Error(`${path} passed to the next handler`);
  }
  return response;
}

describe("indexStaticFiles", () => {
  it("keys each file by the pathname a browser asks for", () => {
    const pathnames = [...files.keys()].toSorted();
    expect(pathnames).toEqual([
      "/assets/app-abc123.js",
      "/assets/font-abc123.woff2",
      "/favicon.svg",
    ]);
  });
});

describe("writeEncodedFiles", () => {
  const ENCODERS_PER_FILE = 2;
  const SCRIPT_COUNT = PREPARE_BATCH_SIZE * 3;
  let dir: string;
  let encodedDir: string;

  function writeScript(name: string, content: string): void {
    const path = join(dir, "assets", name);
    writeFileSync(path, content);
  }

  beforeEach(() => {
    const prefix = join(tmpdir(), "encoded-files-");
    dir = join(mkdtempSync(prefix), "client");
    encodedDir = `${dir}-encoded`;
    mkdirSync(join(dir, "assets"), { recursive: true });
    for (let index = 0; index < SCRIPT_COUNT; index += 1) {
      writeScript(`chunk-${index}.js`, `${SCRIPT}// ${index}`);
    }
    Object.assign(encoders, { created: 0, open: 0, mostOpen: 0 });
    encoders.brotliQualities.clear();
  });

  it("leaves a start nothing to compress and the same files to serve", async () => {
    const compressedAtStart = await indexStaticFiles(dir);
    await writeEncodedFiles(dir);
    encoders.created = 0;

    const loaded = await indexStaticFiles(dir);

    expect(encoders.created).toBe(0);
    expect([...loaded.keys()]).toEqual([...compressedAtStart.keys()]);
    for (const [pathname, file] of loaded) {
      const atStart = compressedAtStart.get(pathname);
      expect(file.etag).toBe(atStart?.etag);
      expect(file.gzip).toEqual(atStart?.gzip);
      expect(brotliDecompressSync(file.brotli ?? "")).toEqual(
        Buffer.from(file.body),
      );
    }
  });

  it("compresses slowest in the build and quicker at a start", async () => {
    await writeEncodedFiles(dir);
    const atBuild = [...encoders.brotliQualities];
    rmSync(encodedDir, { recursive: true });
    encoders.brotliQualities.clear();

    await indexStaticFiles(dir);

    expect(atBuild).toEqual([BUILD_BROTLI_QUALITY]);
    expect([...encoders.brotliQualities]).toEqual([START_BROTLI_QUALITY]);
    expect(BUILD_BROTLI_QUALITY).toBe(constants.BROTLI_MAX_QUALITY);
  });

  it("compresses a few files at a time when the build wrote no encodings", async () => {
    await indexStaticFiles(dir);

    expect(encoders.created).toBe(SCRIPT_COUNT * ENCODERS_PER_FILE);
    expect(encoders.mostOpen).toBeLessThanOrEqual(
      PREPARE_BATCH_SIZE * ENCODERS_PER_FILE,
    );
  });

  it("never serves an encoding written for other content", async () => {
    await writeEncodedFiles(dir);
    const changed = `${SCRIPT}// changed since the build`;
    writeScript("chunk-0.js", changed);
    encoders.created = 0;

    const loaded = await indexStaticFiles(dir);

    const file = loaded.get("/assets/chunk-0.js");
    expect(encoders.created).toBe(ENCODERS_PER_FILE);
    expect(brotliDecompressSync(file?.brotli ?? "").toString()).toBe(changed);
    expect(gunzipSync(file?.gzip ?? "").toString()).toBe(changed);
  });

  it("compresses a file whose encodings are incomplete", async () => {
    await writeEncodedFiles(dir);
    const names = readdirSync(encodedDir);
    const gzipName = names.find((name) => name.endsWith(".gzip")) ?? "";
    rmSync(join(encodedDir, gzipName));
    encoders.created = 0;

    const loaded = await indexStaticFiles(dir);

    expect(encoders.created).toBe(ENCODERS_PER_FILE);
    expect([...loaded.values()].every((file) => file.gzip)).toBe(true);
  });

  it("fails the start when an encoding exists and cannot be read", async () => {
    await writeEncodedFiles(dir);
    const [name = ""] = readdirSync(encodedDir);
    const path = join(encodedDir, name);
    rmSync(path);
    mkdirSync(path);

    const loaded = indexStaticFiles(dir);

    await expect(loaded).rejects.toMatchObject({ code: "EISDIR" });
  });

  it("replaces what an earlier build or a cut-short one left", async () => {
    await writeEncodedFiles(dir);
    const firstBuild = readdirSync(encodedDir);
    renameSync(encodedDir, `${encodedDir}.partial`);
    writeScript("chunk-0.js", `${SCRIPT}// second build`);

    await writeEncodedFiles(dir);

    const secondBuild = readdirSync(encodedDir);
    expect(secondBuild).toHaveLength(firstBuild.length);
    expect(secondBuild).not.toEqual(firstBuild);
    expect(existsSync(`${encodedDir}.partial`)).toBe(false);
  });

  it("indexes no encoding, and keeps an asset ending in .br or .gz", async () => {
    const archive = Buffer.alloc(LARGE_FILE_BYTES, 1);
    writeFileSync(join(dir, "assets", "chunk-0.js.br"), archive);
    writeFileSync(join(dir, "assets", "data.gz"), archive);
    await writeEncodedFiles(dir);

    const loaded = await indexStaticFiles(dir);

    const pathnames = [...loaded.keys()];
    const encodedPaths = pathnames.filter((path) => path.includes("encoded"));
    expect(loaded.size).toBe(SCRIPT_COUNT + 2);
    expect(encodedPaths).toEqual([]);
    for (const path of ["/assets/chunk-0.js.br", "/assets/data.gz"]) {
      const file = loaded.get(path);
      expect(file?.contentType).toBe("application/octet-stream");
      expect(file?.brotli).toBeUndefined();
      expect(Buffer.from(file?.body ?? [])).toEqual(archive);
    }
  });
});

describe("serveStaticFiles", () => {
  it("serves a hashed asset as immutable with a strong validator", async () => {
    const reply = await requireFile("/assets/app-abc123.js");

    expect(reply.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(reply.headers.get("etag")).toMatch(STRONG_ETAG);
    expect(await reply.text()).toBe(SCRIPT);
  });

  it("revalidates a file outside the hashed assets", async () => {
    const reply = await requireFile("/favicon.svg");

    expect(reply.headers.get("cache-control")).toBe("no-cache");
  });

  it("sends the gzip bytes", async () => {
    const reply = await requireFile("/assets/app-abc123.js", {
      headers: { "accept-encoding": "gzip" },
    });

    expect(reply.headers.get("content-encoding")).toBe("gzip");
    const body = Buffer.from(await reply.arrayBuffer());
    const unzipped = gunzipSync(body).toString();
    expect(unzipped).toBe(SCRIPT);
  });

  it("prefers brotli when the browser takes it", async () => {
    const reply = await requireFile("/assets/app-abc123.js", {
      headers: { "accept-encoding": "gzip, deflate, br" },
    });

    expect(reply.headers.get("content-encoding")).toBe("br");
    expect(reply.headers.get("vary")).toBe("accept-encoding");
    expect(reply.headers.get("etag")).toMatch(/-br"$/);
  });

  it("leaves a font uncompressed", async () => {
    const reply = await requireFile("/assets/font-abc123.woff2", {
      headers: { "accept-encoding": "br" },
    });

    expect(reply.headers.get("content-encoding")).toBeNull();
    expect(reply.headers.get("content-type")).toBe("font/woff2");
  });

  it("answers a matching validator with 304 and no body", async () => {
    const first = await requireFile("/assets/app-abc123.js");
    const etag = first.headers.get("etag") ?? "";

    const reply = await requireFile("/assets/app-abc123.js", {
      headers: { "if-none-match": etag },
    });

    expect(reply.status).toBe(304);
    expect(await reply.text()).toBe("");
  });

  it("matches a validator inside a list or weakened by a proxy", async () => {
    const first = await requireFile("/assets/app-abc123.js");
    const etag = first.headers.get("etag") ?? "";

    const reply = await requireFile("/assets/app-abc123.js", {
      headers: { "if-none-match": `"other", W/${etag}` },
    });

    expect(reply.status).toBe(304);
  });

  it("passes an unknown path and a non-GET method to the next handler", async () => {
    const unknownPath = await requestFile("/repos/1/pulls/2");
    const posted = await requestFile("/assets/app-abc123.js", {
      method: "POST",
      body: "x",
    });

    expect(unknownPath).toBeUndefined();
    expect(posted).toBeUndefined();
  });
});
