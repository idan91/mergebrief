// The built client files, read once at boot with the encodings the web build
// wrote for them. srvx's own static middleware recompresses every asset at
// brotli's maximum quality per request and sends no validator; this serves the
// same bytes from memory instead.
import { createHash } from "node:crypto";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { extname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import { FastResponse, type ServerMiddleware } from "srvx";
import {
  BUILD_BROTLI_QUALITY,
  COMPRESSIBLE_TYPES,
  CONTENT_TYPES,
  ETAG_HASH_LENGTH,
  FALLBACK_CONTENT_TYPE,
  HASHED_ASSET_PREFIX,
  HASHED_ASSET_CACHE_CONTROL,
  NOT_MODIFIED_STATUS,
  PREPARE_BATCH_SIZE,
  REVALIDATE_CACHE_CONTROL,
  START_BROTLI_QUALITY,
} from "./consts";
import { readAcceptedCodings } from "../accept-encoding";
import { MIN_COMPRESSED_BYTES } from "../consts";
import { type ReplyCoding, ReplyCodings } from "../types";

const compressBrotli = promisify(brotliCompress);
const compressGzip = promisify(gzip);
const SERVED_METHODS = new Set(["GET", "HEAD"]);

/** Bytes a Response takes as they are, with no per-request copy. */
type FileBytes = Uint8Array<ArrayBuffer>;

interface EncodedBodies {
  readonly brotli: FileBytes;
  readonly gzip: FileBytes;
}

/**
 * One representation of a file. Its validator is strong and comes from these
 * bytes, so two encodings of one file never share it unless they are the same
 * bytes, whichever brotli setting wrote them.
 */
interface StaticFileBody {
  readonly body: FileBytes;
  readonly etag: string;
}

export interface StaticFile extends StaticFileBody {
  readonly contentType: string;
  readonly cacheControl: string;
  readonly brotli?: StaticFileBody;
  readonly gzip?: StaticFileBody;
}

/** Served pathname, `/assets/app-abc123.js`, to its prepared bytes. */
export type StaticFiles = ReadonlyMap<string, StaticFile>;

/** Beside the client folder, never inside it: nothing here is a public path. */
function resolveEncodedDir(clientDir: string): string {
  return `${resolve(clientDir)}-encoded`;
}

/**
 * Named by the content hash in the source file's ETag, so an encoding left by
 * another build matches no file here.
 */
function resolveEncodedPath(
  encodedDir: string,
  etag: string,
  coding: ReplyCoding,
): string {
  return join(encodedDir, `${etag.slice(1, -1)}.${coding}`);
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/** Undefined when the build wrote no encodings for this content. */
async function readEncodedBodies(
  encodedDir: string,
  etag: string,
): Promise<EncodedBodies | undefined> {
  try {
    const [brotli, gzipped] = await Promise.all([
      readFile(resolveEncodedPath(encodedDir, etag, ReplyCodings.BROTLI)),
      readFile(resolveEncodedPath(encodedDir, etag, ReplyCodings.GZIP)),
    ]);
    return { brotli: new Uint8Array(brotli), gzip: new Uint8Array(gzipped) };
  } catch (error) {
    if (!isMissingFile(error)) {
      throw error;
    }
    return undefined;
  }
}

async function compressBody(
  body: FileBytes,
  brotliQuality: number,
): Promise<EncodedBodies> {
  const [brotli, gzipped] = await Promise.all([
    compressBrotli(body, {
      params: { [constants.BROTLI_PARAM_QUALITY]: brotliQuality },
    }),
    compressGzip(body),
  ]);
  return { brotli: new Uint8Array(brotli), gzip: new Uint8Array(gzipped) };
}

function prepareBody(body: FileBytes): StaticFileBody {
  const hash = createHash("sha256").update(body);
  const digest = hash.digest("base64url");
  const etag = `"${digest.slice(0, ETAG_HASH_LENGTH)}"`;
  return { body, etag };
}

async function prepareFile(
  pathname: string,
  read: Buffer,
  encodedDir: string,
  brotliQuality: number,
): Promise<StaticFile> {
  const { body, etag } = prepareBody(new Uint8Array(read));
  const extension = extname(pathname);
  const contentType = CONTENT_TYPES.get(extension) ?? FALLBACK_CONTENT_TYPE;
  const isHashedAsset = pathname.startsWith(HASHED_ASSET_PREFIX);
  const cacheControl = isHashedAsset
    ? HASHED_ASSET_CACHE_CONTROL
    : REVALIDATE_CACHE_CONTROL;
  const file: StaticFile = { body, etag, contentType, cacheControl };

  const worthCompressing =
    COMPRESSIBLE_TYPES.has(extension) && body.length >= MIN_COMPRESSED_BYTES;
  if (!worthCompressing) {
    return file;
  }
  const built = await readEncodedBodies(encodedDir, etag);
  const encoded = built ?? (await compressBody(body, brotliQuality));
  return {
    ...file,
    brotli: prepareBody(encoded.brotli),
    gzip: prepareBody(encoded.gzip),
  };
}

export async function indexStaticFiles(
  dir: string,
  brotliQuality: number = START_BROTLI_QUALITY,
): Promise<StaticFiles> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile());
  const encodedDir = resolveEncodedDir(dir);

  const prepared = new Map<string, StaticFile>();
  for (let start = 0; start < files.length; start += PREPARE_BATCH_SIZE) {
    const batch = files.slice(start, start + PREPARE_BATCH_SIZE);
    const settled = await Promise.all(
      batch.map(async (entry) => {
        const absolute = join(entry.parentPath, entry.name);
        const segments = relative(dir, absolute).split(sep);
        const pathname = `/${segments.join("/")}`;
        const read = await readFile(absolute);
        const file = await prepareFile(
          pathname,
          read,
          encodedDir,
          brotliQuality,
        );
        return [pathname, file] as const;
      }),
    );
    for (const [pathname, file] of settled) {
      prepared.set(pathname, file);
    }
  }
  return prepared;
}

/**
 * The build step: compress every client file now, so no start has to. The
 * folder appears by rename, so a build cut short leaves none, never half a file.
 */
export async function writeEncodedFiles(dir: string): Promise<void> {
  const encodedDir = resolveEncodedDir(dir);
  const partialDir = `${encodedDir}.partial`;
  await rm(encodedDir, { recursive: true, force: true });
  await rm(partialDir, { recursive: true, force: true });
  await mkdir(partialDir);

  const files = await indexStaticFiles(dir, BUILD_BROTLI_QUALITY);
  for (const { etag, brotli, gzip: gzipped } of files.values()) {
    if (brotli === undefined || gzipped === undefined) {
      continue;
    }
    const brotliPath = resolveEncodedPath(
      partialDir,
      etag,
      ReplyCodings.BROTLI,
    );
    const gzipPath = resolveEncodedPath(partialDir, etag, ReplyCodings.GZIP);
    await writeFile(brotliPath, brotli.body);
    await writeFile(gzipPath, gzipped.body);
  }
  await rename(partialDir, encodedDir);
}

interface ChosenBody extends StaticFileBody {
  readonly encoding?: ReplyCoding;
}

function pickEncoding(file: StaticFile, acceptEncoding: string): ChosenBody {
  const accepted = readAcceptedCodings(acceptEncoding);
  const { brotli, gzip: gzipped } = file;
  const sendsBrotli = brotli !== undefined && accepted.has(ReplyCodings.BROTLI);
  if (sendsBrotli) {
    return {
      body: brotli.body,
      etag: brotli.etag,
      encoding: ReplyCodings.BROTLI,
    };
  }
  const sendsGzip = gzipped !== undefined && accepted.has(ReplyCodings.GZIP);
  if (sendsGzip) {
    return {
      body: gzipped.body,
      etag: gzipped.etag,
      encoding: ReplyCodings.GZIP,
    };
  }
  return { body: file.body, etag: file.etag };
}

function matchesValidator(ifNoneMatch: string | null, etag: string): boolean {
  if (ifNoneMatch === null) {
    return false;
  }
  const candidates = ifNoneMatch.split(",").map((entry) => entry.trim());
  return candidates.some((candidate) => candidate.replace(/^W\//, "") === etag);
}

export function serveStaticFiles(files: StaticFiles): ServerMiddleware {
  return (request, next) => {
    if (!SERVED_METHODS.has(request.method)) {
      return next();
    }
    const { pathname } = new URL(request.url);
    const file = files.get(pathname);
    if (file === undefined) {
      return next();
    }

    const acceptEncoding = request.headers.get("accept-encoding") ?? "";
    const chosen = pickEncoding(file, acceptEncoding);
    const headers: Record<string, string> = {
      "content-type": file.contentType,
      "cache-control": file.cacheControl,
      etag: chosen.etag,
    };
    if (file.brotli !== undefined) {
      headers["vary"] = "accept-encoding";
    }
    const ifNoneMatch = request.headers.get("if-none-match");
    if (matchesValidator(ifNoneMatch, chosen.etag)) {
      return new FastResponse(null, { status: NOT_MODIFIED_STATUS, headers });
    }

    if (chosen.encoding !== undefined) {
      headers["content-encoding"] = chosen.encoding;
    }
    headers["content-length"] = String(chosen.body.length);
    // FastResponse hands the stored bytes to the socket as they are; a plain
    // Response would copy them twice and stream them chunk by chunk.
    const body = request.method === "HEAD" ? null : chosen.body;
    return new FastResponse(body, { headers });
  };
}
