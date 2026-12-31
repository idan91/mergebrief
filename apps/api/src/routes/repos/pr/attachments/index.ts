// A pasted screenshot or a committed image is private to the repo, and the
// browser cannot carry a GitHub login across origins, so the API streams the
// bytes same-origin, where the session cookie rides an <img> or <video>
// request, a video in ranged pieces and never by redirect: a bare id is a
// GitHub asset, found through the URL GitHub rendered for it; `<id>.<ext>` is
// a file on the attachments branch; `committed-file?source=` names any other
// file in the repo by its normalised address. Either read answers a raster's
// thumbnail when asked; the upload commits with the App's token.
import { randomUUID } from "node:crypto";
import {
  ApiErrorCodes,
  ATTACHMENT_EXTENSION_BY_MEDIA_TYPE,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_THUMBNAIL_PARAM,
  AttachmentMediaTypes,
  AttachmentSourceKinds,
  isAttachmentAssetId,
  parseAttachmentFileName,
  ProductActionIds,
  ProductQueryIds,
  type AttachmentAssetId,
  type AttachmentFile,
  type AttachmentMediaType,
  type AttachmentThumbnail,
  type UploadAttachmentResponse,
  type VideoAssetsResponse,
  VIDEO_ASSETS_MISSING_PARAM,
} from "contract";
import {
  isCommittedFileInRepository,
  parseCommittedFileUrl,
  type CommittedFileSource,
} from "brief-core/media-address";
import type { Context, Handler } from "hono";
import { HttpStatuses } from "types/http";
import type { Result } from "types/utils";
import { bindGrantedPullRequestGitHub } from "../../../../access/reviewer-binding";
import type { AuthzEnv } from "../../../../access/types";
import {
  productRouter,
  type ProductRouter,
} from "../../../../product-operations/product-router";
import {
  BadRequest,
  NotFound,
  PayloadTooLarge,
  ServiceUnavailable,
  TooManyRequests,
} from "../../../../shared-errors/api-error";
import { RETRY_AFTER_HEADER } from "../../../../shared-errors/consts";
import { readRawBodyWithinLimit } from "../../../read-body";
import { createTtlCache } from "../../../ttl-cache";
import { prNumberSchema } from "../../../wire-bounds";
import { createRepositoryTargetLayer } from "../../logic/repository-target";
import {
  ACCEPT_RANGES_BYTES,
  ATTACHMENT_RESPONSE_HEADERS,
  COMMITTED_FILE_CACHE_MAX_ENTRIES,
  COMMITTED_LOOKUP_BUDGET_MAX_ENTRIES,
  DEFAULT_COMMITTED_LOOKUP_LIMITS,
  MAX_OPEN_MEDIA_STREAMS,
  MAX_RUNNING_RESIZES,
  MAX_WAITING_RESIZES,
  MEDIA_PIECE_BYTES,
  MEDIA_PIECE_DEADLINE_MS,
  MEDIA_SNIFF_WINDOW_BYTES,
  NO_STORE,
  PREVIEW_TURN_LIMITS,
  RESIZE_TURN_WAIT_MS,
  RESIZED_IMAGES_MAX_BYTES,
  RESIZED_IMAGES_MAX_ENTRIES,
  SOURCES_CACHE_MAX_ENTRIES,
  THUMBNAIL_DEADLINE_MS,
  UPLOAD_QUOTA_MAX_ENTRIES,
  WHOLE_FILE_WINDOW,
} from "./consts";
import {
  clampRequestedRange,
  formatContentRange,
  formatUpstreamRange,
  parseRangeHeader,
} from "./logic/byte-range";
import { readCommittedFileMediaType } from "./logic/committed-media-type";
import { planMediaReply, planWholeReplyDeadline } from "./logic/media-reply";
import {
  isAttachmentMediaType,
  isVideoMediaType,
  readDeclaredMediaType,
} from "./logic/media-type";
import { planThumbnail } from "./logic/plan-thumbnail";
import {
  findThumbnailRefusal,
  renderThumbnail,
} from "./logic/render-thumbnail";
import { isPreviewForm } from "./logic/resize-image";
import { createResizeTurns } from "./logic/resize-turns";
import {
  buildResizedImageKey,
  createResizedImages,
  resizeOnce,
  takeKeptImage,
} from "./logic/resized-images";
import { sliceStream } from "./logic/slice-stream";
import { sniffImageMediaType } from "./logic/sniff-image";
import { createStreamPermits } from "./logic/stream-permits";
import { reserveUpload } from "./logic/upload-quota";
import { createViewerDownload } from "./logic/viewer-download";
import {
  throwMediaReplyRefusal,
  throwReadAttachmentFailure,
  throwThumbnailFailure,
  throwUploadAttachmentFailure,
} from "./logic/wire-failures";
import { listVideoAssets } from "./list-video-assets";
import { readAttachment } from "./read-attachment";
import { readCommittedFile } from "./read-committed-file";
import { committedFileQuerySchema, thumbnailQuerySchema } from "./schemas";
import {
  MediaReplyRefusalKinds,
  ReadAttachmentFailureKinds,
  ThumbnailFailureKinds,
  type AttachmentBytes,
  type AttachmentTarget,
  type AttachmentsRouteDeps,
  type BytesReadOptions,
  type CommittedFileStore,
  type CommittedLookupWindow,
  type MediaStreamBudget,
  type ReadAttachmentLimits,
  type SharedMediaStreams,
  type StreamPermit,
  type ReadAttachmentFailure,
  type RenderedSources,
  type RenderedSourcesStore,
  type StreamWindow,
  type UploadQuota,
  type UploadWindow,
  type ViewerDownload,
  type WantedRange,
} from "./types";
import { uploadAttachment } from "./upload-attachment";

const HEAD_METHOD = "HEAD";

interface ImageBody {
  readonly bytes: Uint8Array;
  readonly mediaType: AttachmentMediaType;
}

interface MediaRequest {
  readonly wanted: WantedRange;
  readonly bytes: BytesReadOptions;
}

/** What a permitted stream carries and how long it may stream. */
interface PermittedSlice {
  readonly window: StreamWindow;
  readonly deadlineMs: number;
}

interface MediaReply {
  readonly request: MediaRequest;
  readonly budget: MediaStreamBudget;
}

interface ThumbnailRequest {
  readonly form: AttachmentThumbnail;
  readonly bytes: BytesReadOptions;
  /** Ends the resize's time limit, so an original answered instead streams at the reader's pace. */
  readonly liftDeadline: () => void;
  /** Undefined for a committed file, whose address may come to name other bytes. */
  readonly sharing: ThumbnailSharing | undefined;
}

/** How a pasted asset's copy is shared between its viewers. */
interface ThumbnailSharing {
  readonly key: string;
  /** Ends when this viewer leaves or the thumbnail's deadline passes. */
  readonly signal: AbortSignal;
  readonly download: ViewerDownload;
}

/** The original as read on the viewer's own access, and another read of it there; undefined when GitHub refused or failed. */
interface ThumbnailSource {
  readonly original: AttachmentBytes;
  readonly readAgain: () => Promise<AttachmentBytes | undefined>;
}

/** A bare id is a GitHub asset; `<id>.<ext>` is a file on the attachments branch. */
function parseAttachmentTarget(
  param: string | undefined,
): AttachmentTarget | undefined {
  if (param === undefined) {
    return undefined;
  }
  if (isAttachmentAssetId(param)) {
    return { kind: AttachmentSourceKinds.ASSET, assetId: param };
  }
  const file = parseAttachmentFileName(param);
  if (!file.ok) {
    return undefined;
  }
  return { kind: AttachmentSourceKinds.BRANCH, file: file.value };
}

function readTargetAssetId(target: AttachmentTarget): string {
  if (target.kind === AttachmentSourceKinds.ASSET) {
    return target.assetId;
  }
  return target.file.assetId;
}

/**
 * The bytes must be the type the request declares: the served type and the
 * file's extension both follow the declaration, so a mismatch is refused
 * rather than trusted either way.
 */
async function readImageBody(c: Context<AuthzEnv>): Promise<ImageBody> {
  const mediaType = readDeclaredMediaType(c.req.header("content-type"));
  if (mediaType === undefined) {
    throw new BadRequest(ApiErrorCodes.ATTACHMENT_UNSUPPORTED_TYPE);
  }
  const body = await readRawBodyWithinLimit(c.req.raw, ATTACHMENT_MAX_BYTES);
  if (!body.ok) {
    throw new PayloadTooLarge(ApiErrorCodes.REQUEST_TOO_LARGE);
  }
  if (sniffImageMediaType(body.value) !== mediaType) {
    throw new BadRequest(ApiErrorCodes.ATTACHMENT_UNSUPPORTED_TYPE);
  }
  return { bytes: body.value, mediaType };
}

function mintAttachmentFile(mediaType: AttachmentMediaType): AttachmentFile {
  const fileName = `${randomUUID()}.${ATTACHMENT_EXTENSION_BY_MEDIA_TYPE[mediaType]}`;
  const file = parseAttachmentFileName(fileName);
  if (!file.ok) {
    throw new Error("minted attachment file name failed its own parser");
  }
  return file.value;
}

/** The client's `Range`, closed to one piece, and how the reads ask upstream for it. */
function readMediaRequest(c: Context<AuthzEnv>): MediaRequest {
  const requested = parseRangeHeader(c.req.header("range"));
  const wanted = clampRequestedRange(requested, MEDIA_PIECE_BYTES);
  const bytes = {
    signal: c.req.raw.signal,
    upstreamRange: formatUpstreamRange(wanted, MEDIA_SNIFF_WINDOW_BYTES),
    rangeRequested: requested !== undefined,
  };
  return { wanted, bytes };
}

/** The fixed thumbnail form the query asks for, or undefined for the original. */
function readThumbnailOption(
  c: Context<AuthzEnv>,
): AttachmentThumbnail | undefined {
  const query = thumbnailQuerySchema.safeParse({
    [ATTACHMENT_THUMBNAIL_PARAM]: c.req.query(ATTACHMENT_THUMBNAIL_PARAM),
  });
  if (!query.success) {
    throw new BadRequest();
  }
  return query.data[ATTACHMENT_THUMBNAIL_PARAM];
}

/**
 * A thumbnail reads its original whole, without `Range`, so a resize never
 * takes a stream permit; one deadline covers the upstream request and the
 * whole body. Undefined when the request asks for the original.
 */
function readThumbnailRequest(
  c: Context<AuthzEnv>,
  media: BytesReadOptions,
  pastedAssetId?: AttachmentAssetId,
): ThumbnailRequest | undefined {
  const form = readThumbnailOption(c);
  if (form === undefined) {
    return undefined;
  }
  const deadline = new AbortController();
  const timer = setTimeout(() => {
    deadline.abort();
  }, THUMBNAIL_DEADLINE_MS);
  timer.unref();

  const client = c.req.raw.signal;
  const signal = AbortSignal.any([client, deadline.signal]);
  const sharing =
    pastedAssetId === undefined
      ? undefined
      : {
          key: buildResizedImageKey(
            c.get("repoAccess").repoId,
            pastedAssetId,
            form,
          ),
          signal,
          download: createViewerDownload(client, deadline.signal),
        };
  const bytes = {
    ...media,
    signal: sharing?.download.signal ?? signal,
    rangeRequested: false,
  };
  return {
    form,
    bytes,
    sharing,
    liftDeadline: () => {
      clearTimeout(timer);
    },
  };
}

/** HEAD names the reply a GET would carry without the resize: the type and size checks, no decode. */
async function answerThumbnailHead(
  c: Context<AuthzEnv>,
  original: AttachmentBytes,
  budget: MediaStreamBudget,
): Promise<Response> {
  const refusal = findThumbnailRefusal(budget, original);
  await original.body.cancel();
  if (refusal !== undefined) {
    throwThumbnailFailure({ kind: refusal });
  }
  return c.body(null, HttpStatuses.OK, {
    ...ATTACHMENT_RESPONSE_HEADERS,
    "content-type": AttachmentMediaTypes.WEBP,
  });
}

function answerResized(
  c: Context<AuthzEnv>,
  webp: Uint8Array<ArrayBuffer>,
): Response {
  return c.body(webp, HttpStatuses.OK, {
    ...ATTACHMENT_RESPONSE_HEADERS,
    "content-length": String(webp.byteLength),
    "content-type": AttachmentMediaTypes.WEBP,
  });
}

/** The asked form as WebP, or the original where a preview would not help, under the same sandboxed no-store headers. */
async function answerThumbnail(
  c: Context<AuthzEnv>,
  source: ThumbnailSource,
  thumbnail: ThumbnailRequest,
  budget: MediaStreamBudget,
): Promise<Response> {
  const { form, bytes, liftDeadline } = thumbnail;
  const isResizable =
    findThumbnailRefusal(budget, source.original) === undefined;
  const sharing = isResizable ? thumbnail.sharing : undefined;
  if (sharing !== undefined) {
    const kept = await takeKeptImage(
      budget.resizedImages,
      sharing.key,
      source.original,
    );
    if (kept !== undefined) {
      return answerResized(c, kept);
    }
  }

  const planned = await planThumbnail(budget, source.original, form);
  if (!planned.ok) {
    throwThumbnailFailure(planned.error);
  }
  const { original, servesOriginal } = planned.value;
  if (servesOriginal) {
    liftDeadline();
    return answerWholeFile(c, original, budget);
  }
  if (c.req.method === HEAD_METHOD) {
    return answerThumbnailHead(c, original, budget);
  }

  const resize = (whole: AttachmentBytes) =>
    renderThumbnail(budget, whole, { form, signal: bytes.signal });
  const { resized: rendered, original: held } =
    sharing === undefined
      ? { resized: await resize(original), original }
      : await resizeOnce(
          budget.resizedImages,
          { ...sharing, form, original, readAgain: source.readAgain },
          resize,
        );
  const isBusy =
    !rendered.ok && rendered.error.kind === ThumbnailFailureKinds.BUSY;
  if (isBusy && isPreviewForm(form)) {
    const whole = held ?? (await source.readAgain());
    if (whole === undefined) {
      throwThumbnailFailure({ kind: ThumbnailFailureKinds.UNREADABLE });
    }
    liftDeadline();
    return answerWholeFile(c, whole, budget);
  }
  if (!rendered.ok) {
    const log = c.get("logger");
    if (isBusy) {
      log.warn("thumbnail resizes at their limit", {
        running: budget.resizeTurns.countRunning(),
        waiting: budget.resizeTurns.countWaiting(),
      });
    } else {
      log.debug("thumbnail not made", { failure: rendered.error });
    }
    throwThumbnailFailure(rendered.error);
  }

  return answerResized(c, rendered.value);
}

/** No body; the file's size when known, as a 416 should carry it. */
function answerRangeNotSatisfiable(
  c: Context<AuthzEnv>,
  total?: number,
): Response {
  const headers: Record<string, string> = { ...ATTACHMENT_RESPONSE_HEADERS };
  if (total !== undefined) {
    headers["content-range"] = `bytes */${total}`;
  }
  return c.body(null, HttpStatuses.RANGE_NOT_SATISFIABLE, headers);
}

/** One piece of a file as a 206, at most `MEDIA_PIECE_BYTES`. */
async function answerMediaPiece(
  c: Context<AuthzEnv>,
  bytes: AttachmentBytes,
  wanted: WantedRange,
  budget: MediaStreamBudget,
): Promise<Response> {
  const plan = planMediaReply(bytes.extent, wanted, budget.maxFileBytes);
  if (!plan.ok) {
    await bytes.body.cancel();
    if (plan.error.kind === MediaReplyRefusalKinds.UNSATISFIABLE) {
      return answerRangeNotSatisfiable(c, plan.error.total);
    }
    throwMediaReplyRefusal(plan.error);
  }

  const headers = {
    ...ATTACHMENT_RESPONSE_HEADERS,
    "accept-ranges": ACCEPT_RANGES_BYTES,
    "content-length": String(plan.value.length),
    "content-range": formatContentRange(plan.value),
    "content-type": bytes.contentType,
  };
  if (c.req.method === HEAD_METHOD) {
    await bytes.body.cancel();
    return c.body(null, HttpStatuses.PARTIAL_CONTENT, headers);
  }
  const body = await openPermittedStream(c, bytes, budget, {
    window: plan.value,
    deadlineMs: MEDIA_PIECE_DEADLINE_MS,
  });
  return c.body(body, HttpStatuses.PARTIAL_CONTENT, headers);
}

function acquireStreamPermit(
  c: Context<AuthzEnv>,
  budget: MediaStreamBudget,
): StreamPermit | undefined {
  const permit = budget.permits.acquire();
  if (permit === undefined) {
    c.get("logger").warn("media streams at their limit", {
      open: budget.permits.countOpen(),
    });
  }
  return permit;
}

/**
 * The body holds one of the process's stream permits from its first byte
 * until it ends, errors, the client leaves or its deadline passes, and
 * releases it exactly once. With none free, upstream is cancelled and the
 * read answers 503.
 */
async function openPermittedStream(
  c: Context<AuthzEnv>,
  bytes: AttachmentBytes,
  budget: MediaStreamBudget,
  slice: PermittedSlice,
): Promise<ReadableStream<Uint8Array>> {
  const permit = acquireStreamPermit(c, budget);
  if (permit === undefined) {
    await bytes.body.cancel();
    throw new ServiceUnavailable(ApiErrorCodes.MEDIA_STREAMS_BUSY);
  }
  return sliceStream(bytes.body, slice.window, {
    signal: c.req.raw.signal,
    onSettled: () => {
      permit.release();
    },
    deadlineMs: slice.deadlineMs,
  });
}

/**
 * An image as a whole 200. It holds an upstream socket as a piece does, so
 * it takes a permit the same way, after the cap check; an img cannot ask for
 * the rest, so its deadline is sized for the whole file.
 */
async function answerWholeFile(
  c: Context<AuthzEnv>,
  bytes: AttachmentBytes,
  budget: MediaStreamBudget,
): Promise<Response> {
  const deadline = planWholeReplyDeadline(bytes.extent, budget.maxFileBytes);
  if (!deadline.ok) {
    await bytes.body.cancel();
    throwMediaReplyRefusal(deadline.error);
  }

  const headers = {
    ...ATTACHMENT_RESPONSE_HEADERS,
    "content-type": bytes.contentType,
  };
  // Hono answers HEAD by running the handler and dropping the body; the
  // upstream stream would otherwise stay open until it timed out.
  if (c.req.method === HEAD_METHOD) {
    await bytes.body.cancel();
    return c.body(null, HttpStatuses.OK, headers);
  }
  const body = await openPermittedStream(c, bytes, budget, {
    window: WHOLE_FILE_WINDOW,
    deadlineMs: deadline.value,
  });
  return c.body(body, HttpStatuses.OK, headers);
}

/**
 * A video always answers in pieces. An image answers a piece only when the
 * client asked a `Range` and upstream named its extent; otherwise the range
 * is ignored, as a server may, and the image keeps its whole 200.
 */
async function answerAttachmentBytes(
  c: Context<AuthzEnv>,
  bytes: AttachmentBytes,
  media: MediaReply,
): Promise<Response> {
  const servesImagePiece =
    media.request.bytes.rangeRequested && bytes.extent !== undefined;
  const answersPiece = servesImagePiece || isVideoMediaType(bytes.contentType);
  if (answersPiece) {
    return answerMediaPiece(c, bytes, media.request.wanted, media.budget);
  }

  return answerWholeFile(c, bytes, media.budget);
}

/** Upstream refusing the range is a 416; every other failure throws its wire error. */
function answerReadFailure(
  c: Context<AuthzEnv>,
  failure: ReadAttachmentFailure,
): Response {
  if (failure.kind === ReadAttachmentFailureKinds.RANGE_NOT_SATISFIABLE) {
    return answerRangeNotSatisfiable(c);
  }
  throwReadAttachmentFailure(failure);
}

function buildThumbnailSource(
  original: AttachmentBytes,
  readOriginal: () => Promise<Result<AttachmentBytes, ReadAttachmentFailure>>,
): ThumbnailSource {
  return {
    original,
    async readAgain() {
      const read = await readOriginal();
      return read.ok ? read.value : undefined;
    },
  };
}

/** The shared streams held to the file limit in effect for this request. */
async function readRequestBudget(
  readLimits: ReadAttachmentLimits,
  streams: SharedMediaStreams,
): Promise<MediaStreamBudget> {
  const { mediaMaxBytes } = await readLimits();
  return { ...streams, maxFileBytes: mediaMaxBytes };
}

function createReadAttachmentHandler(
  deps: AttachmentsRouteDeps,
  sources: RenderedSourcesStore,
  streams: SharedMediaStreams,
): Handler<AuthzEnv> {
  return async (c) => {
    const prNumber = prNumberSchema.safeParse(c.req.param("prNumber"));
    if (!prNumber.success) {
      throw new BadRequest();
    }
    // A malformed id is a 404, not a 400: the shape is not a hint to give.
    const target = parseAttachmentTarget(c.req.param("assetId"));
    if (target === undefined) {
      throw new NotFound();
    }

    const pastedAssetId =
      target.kind === AttachmentSourceKinds.ASSET ? target.assetId : undefined;
    const request = readMediaRequest(c);
    const thumbnail = readThumbnailRequest(c, request.bytes, pastedAssetId);
    const bytes = thumbnail?.bytes ?? request.bytes;

    const log = c.get("logger");
    const repoAccess = c.get("repoAccess");
    const github = await bindGrantedPullRequestGitHub(deps, repoAccess, log);
    // Before the upstream read, so no open body waits on the settings.
    const budget = await readRequestBudget(deps.readAttachmentLimits, streams);
    const readOriginal = () =>
      readAttachment(
        { sources, fetch: globalThis.fetch },
        { ...repoAccess, github },
        { prNumber: prNumber.data, target, bytes },
      );
    const read = await readOriginal();
    if (!read.ok) {
      return answerReadFailure(c, read.error);
    }

    log.debug("attachment proxied", { assetId: readTargetAssetId(target) });
    if (thumbnail !== undefined) {
      const source = buildThumbnailSource(read.value, readOriginal);
      return answerThumbnail(c, source, thumbnail, budget);
    }
    return answerAttachmentBytes(c, read.value, { request, budget });
  };
}

/** The address must name the gated repository; anything else is the same 404 a missing file is. */
function parseRepositorySource(
  rawSource: string | undefined,
  repoFullName: string,
): CommittedFileSource | undefined {
  const query = committedFileQuerySchema.safeParse({ source: rawSource });
  if (!query.success) {
    return undefined;
  }
  const source = parseCommittedFileUrl(query.data.source);
  if (!source.ok || !isCommittedFileInRepository(source.value, repoFullName)) {
    return undefined;
  }
  return source.value;
}

/** An SVG or a video is never thumbnailed, so its thumbnail is refused before any GitHub call. */
function isRasterFileName(source: CommittedFileSource): boolean {
  const declared = readCommittedFileMediaType(source.pathSegments);
  return declared !== undefined && isAttachmentMediaType(declared);
}

function createReadCommittedFileHandler(
  store: CommittedFileStore,
  readLimits: ReadAttachmentLimits,
  streams: SharedMediaStreams,
): Handler<AuthzEnv> {
  return async (c) => {
    const repoAccess = c.get("repoAccess");
    const source = parseRepositorySource(
      c.req.query("source"),
      repoAccess.repoFullName,
    );
    if (source === undefined) {
      throw new NotFound();
    }
    const request = readMediaRequest(c);
    const thumbnail = readThumbnailRequest(c, request.bytes);
    if (thumbnail !== undefined && !isRasterFileName(source)) {
      throw new NotFound();
    }

    const bytes = thumbnail?.bytes ?? request.bytes;
    const budget = await readRequestBudget(readLimits, streams);
    const readOriginal = () =>
      readCommittedFile({ store, fetch: globalThis.fetch }, repoAccess, {
        pathSegments: source.pathSegments,
        bytes,
      });
    const read = await readOriginal();
    if (!read.ok) {
      return answerReadFailure(c, read.error);
    }
    if (thumbnail !== undefined) {
      const thumbnailSource = buildThumbnailSource(read.value, readOriginal);
      return answerThumbnail(c, thumbnailSource, thumbnail, budget);
    }
    return answerAttachmentBytes(c, read.value, { request, budget });
  };
}

/** Not human-only: the CLI attaches with its Bearer token, and the commit is the App's. */
function createUploadAttachmentHandler(
  deps: AttachmentsRouteDeps,
  windows: UploadQuota["windows"],
): Handler<AuthzEnv> {
  return async (c) => {
    const { bytes, mediaType } = await readImageBody(c);
    const { quota: limits } = await deps.readAttachmentLimits();

    // Reserved before the first GitHub call, on bytes the cap already
    // passed: a refusal costs no call, and a rejected file is never charged.
    const access = c.get("repoAccess");
    const reviewerId = String(access.session.reviewerId);
    const reserved = reserveUpload(
      { limits, windows },
      reviewerId,
      bytes.byteLength,
      Date.now(),
    );
    if (!reserved.ok) {
      c.header(RETRY_AFTER_HEADER, String(reserved.error.retryAfterSeconds));
      throw new TooManyRequests(ApiErrorCodes.ATTACHMENT_LIMIT_REACHED);
    }

    const file = mintAttachmentFile(mediaType);
    const uploaded = await uploadAttachment(deps, access, { file, bytes });
    if (!uploaded.ok) {
      throwUploadAttachmentFailure(uploaded.error, access.footing);
    }

    c.get("logger").debug("attachment uploaded", { assetId: file.assetId });
    const body: UploadAttachmentResponse = uploaded.value;
    return c.json(body, HttpStatuses.CREATED, NO_STORE);
  };
}

function createListVideoAssetsHandler(
  deps: AttachmentsRouteDeps,
  sources: RenderedSourcesStore,
): Handler<AuthzEnv> {
  return async (c) => {
    const prNumber = prNumberSchema.safeParse(c.req.param("prNumber"));
    if (!prNumber.success) {
      throw new BadRequest();
    }

    const repoAccess = c.get("repoAccess");
    const github = await bindGrantedPullRequestGitHub(
      deps,
      repoAccess,
      c.get("logger"),
    );
    const missing = c.req.query(VIDEO_ASSETS_MISSING_PARAM) ?? "";
    const missingAssetId = isAttachmentAssetId(missing) ? missing : undefined;
    const listed = await listVideoAssets(
      { sources },
      { ...repoAccess, github },
      { prNumber: prNumber.data, missingAssetId },
    );
    if (!listed.ok) {
      throwReadAttachmentFailure(listed.error);
    }

    const body: VideoAssetsResponse = { assetIds: listed.value };
    return c.json(body, HttpStatuses.OK, NO_STORE);
  };
}

/** One per process: the attachment read and the video list share one GitHub call per viewer and PR. */
export function createRenderedSourcesStore(): RenderedSourcesStore {
  return {
    cache: createTtlCache<RenderedSources>(SOURCES_CACHE_MAX_ENTRIES),
    inFlight: new Map(),
  };
}

/** One per process: both reads count their open streams and running resizes against the same limits, and share one store of resized images. */
export function createSharedMediaStreams(): SharedMediaStreams {
  return {
    permits: createStreamPermits(MAX_OPEN_MEDIA_STREAMS),
    resizeTurns: createResizeTurns(
      MAX_RUNNING_RESIZES,
      RESIZE_TURN_WAIT_MS,
      MAX_WAITING_RESIZES,
      PREVIEW_TURN_LIMITS,
    ),
    resizedImages: createResizedImages({
      maxEntries: RESIZED_IMAGES_MAX_ENTRIES,
      maxBytes: RESIZED_IMAGES_MAX_BYTES,
    }),
  };
}

export function attachmentsRoute(
  deps: AttachmentsRouteDeps,
  streams: SharedMediaStreams,
  sources: RenderedSourcesStore,
): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  // The windows outlive a save: a changed limit judges the window already open.
  const windows = createTtlCache<UploadWindow>(UPLOAD_QUOTA_MAX_ENTRIES);
  // Only the upload is audited; the read carries the stamp unread.
  app.use(createRepositoryTargetLayer());
  app.query(
    {
      id: ProductQueryIds.READ_ATTACHMENT,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: false,
    },
    "/:assetId",
    createReadAttachmentHandler(deps, sources, streams),
  );
  // Installation-only: the branch is written with the installation token.
  app.action(
    {
      id: ProductActionIds.UPLOAD_ATTACHMENT,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: true,
      requiresStoredPullRequest: false,
    },
    "/",
    createUploadAttachmentHandler(deps, windows),
  );
  return app;
}

/** GET .../video-assets: the pasted assets GitHub rendered as a video. */
export function videoAssetsRoute(
  deps: AttachmentsRouteDeps,
  sources: RenderedSourcesStore,
): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  app.use(createRepositoryTargetLayer());
  app.query(
    {
      id: ProductQueryIds.LIST_VIDEO_ASSETS,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: false,
    },
    "/",
    createListVideoAssetsHandler(deps, sources),
  );
  return app;
}

/** GET .../committed-file?source=: an image or video committed to the pull request's own repository. */
export function committedFileRoute(
  deps: Pick<
    AttachmentsRouteDeps,
    "committedLookupBudget" | "readAttachmentLimits"
  >,
  streams: SharedMediaStreams,
): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  const store: CommittedFileStore = {
    refs: {
      cache: createTtlCache<readonly string[]>(
        COMMITTED_FILE_CACHE_MAX_ENTRIES,
      ),
      inFlight: new Map(),
    },
    downloadUrls: createTtlCache<string>(COMMITTED_FILE_CACHE_MAX_ENTRIES),
    lookupBudget: {
      limits: deps.committedLookupBudget ?? DEFAULT_COMMITTED_LOOKUP_LIMITS,
      windows: createTtlCache<CommittedLookupWindow>(
        COMMITTED_LOOKUP_BUDGET_MAX_ENTRIES,
      ),
    },
  };
  app.use(createRepositoryTargetLayer());
  app.query(
    {
      id: ProductQueryIds.READ_COMMITTED_FILE,
      browserSessionOnly: false,
      requiresOperator: false,
      requiresPushAccess: false,
      requiresInstallation: false,
      requiresStoredPullRequest: false,
    },
    "/",
    createReadCommittedFileHandler(store, deps.readAttachmentLimits, streams),
  );
  return app;
}
