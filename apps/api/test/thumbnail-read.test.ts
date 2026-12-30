// `?thumbnail=` on both attachment reads over PGlite: the original read whole
// with no `Range`, resized to one of the fixed WebP forms, answered under the
// same sandboxed no-store headers; anything that cannot be resized answers as
// a failed read, and a preview that would not help answers the original.
import {
  CredentialKinds,
  FakeFailures,
  makeFakeGitHub,
  type FakeGitHub,
} from "github/testing";
import {
  createTenantRepository,
  type AppDatabase,
  type KeyProvider,
  type ScopeContext,
} from "persistence";
import sharp from "sharp";
import { PrStates } from "types/pull-requests";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, type ApiApp } from "../src/index";
import { PREVIEW_TURN_LIMITS } from "../src/routes/repos/pr/attachments/consts";
import {
  INSTALLATION_ID,
  PR_NUMBER,
  REPO_SLUG,
  SECRET,
  brandInstallationId,
  brandRepoId,
  createKeyProvider,
  getRequestUrl,
} from "./fixtures";
import { testLogger } from "./logging";
import {
  arrangeFakeGate,
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
  makeFakePullRequestInfo,
} from "./reviewer-github";
import { seedSignIn } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

vi.setConfig({ testTimeout: 10_000 });

const REPO_ID = 424242;
const REPO = { owner: "octo", repo: "hello" };
const ASSET_ID = "3e5dffc4-bd05-4a01-98e8-1c519ba4cf00";
const SIGNED_URL = `https://private-user-images.githubusercontent.com/1/2-${ASSET_ID}.png?jwt=abc`;
const BARE_URL = `https://github.com/user-attachments/assets/${ASSET_ID}`;
const SIGNED_VIDEO_URL = SIGNED_URL.replace(".png", ".mp4");
const MP4_HEAD = [0, 0, 0, 0x20, ...new TextEncoder().encode("ftypisom")];
const PR_PATH = `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}`;
const COMMITTED_SOURCE =
  "https://github.com/octo/hello/raw/main/docs/after.png";
const DOWNLOAD_URL =
  "https://raw.githubusercontent.com/octo/hello/main/docs/after.png?token=RAWTOKEN";
const THUMBNAIL_SOURCE_MAX_BYTES = 20 * 1024 * 1024;
const WEBP_TAG = "WEBP";
/** Past the head a preview is judged on, so its request goes on to the resize. */
const PEEKED_BYTES = 100 * 1024;
/** A PNG signature and the start of its header: past the 12 bytes the read sniffs. */
const PNG_HEAD = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48,
  0x44, 0x52,
]);

const INSTALLATION: ScopeContext = {
  installationId: brandInstallationId(BigInt(INSTALLATION_ID)),
};

interface UpstreamCall {
  readonly url: URL;
  readonly range: string | undefined;
}

type UpstreamAnswer = (url: URL, signal?: AbortSignal | null) => Response;

interface OpenUpstream {
  readonly answer: UpstreamAnswer;
  finish(rest: Uint8Array): void;
  /** GitHub drops the connection mid-body. */
  breakOff(): void;
  isCancelled(): boolean;
  isOpen(): boolean;
}

/** An image whose body stays open after `head`; ending the request that fetched it fails the body, as fetch does. */
function openUpstream(head: Uint8Array): OpenUpstream {
  let cancelled = false;
  let failed = false;
  let finished = false;
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(started) {
      controller = started;
      started.enqueue(head);
    },
    cancel() {
      cancelled = true;
    },
  });
  return {
    answer: (_url, signal) => {
      signal?.addEventListener("abort", () => {
        failed = true;
        controller?.error(signal.reason);
      });
      return new Response(body, { headers: { "content-type": "image/png" } });
    },
    finish: (rest) => {
      if (failed) {
        return;
      }
      finished = true;
      controller?.enqueue(rest);
      controller?.close();
    },
    breakOff: () => {
      failed = true;
      controller?.error(new Error("upstream dropped the connection"));
    },
    isCancelled: () => cancelled,
    isOpen: () => !cancelled && !failed && !finished,
  };
}

function isUpstreamFetch(url: string): boolean {
  return (
    url.startsWith("https://private-user-images.githubusercontent.com/") ||
    url.startsWith("https://raw.githubusercontent.com/") ||
    url.startsWith("https://github.com/user-attachments/") ||
    url.includes("/git/matching-refs/") ||
    url.includes("/contents/")
  );
}

function makeJsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

/** `main` is the only branch; the contents JSON names `DOWNLOAD_URL`; `bytes` answers the rest. */
function answerCommittedFile(bytes: UpstreamAnswer): UpstreamAnswer {
  return (url) => {
    if (url.pathname.includes("/matching-refs/heads/")) {
      return makeJsonResponse([{ ref: "refs/heads/main" }]);
    }
    if (url.pathname.includes("/matching-refs/tags/")) {
      return makeJsonResponse([]);
    }
    if (url.pathname.includes("/contents/")) {
      return makeJsonResponse({ type: "file", download_url: DOWNLOAD_URL });
    }
    return bytes(url);
  };
}

function stubUpstream(
  fake: FakeGitHub,
  answer: UpstreamAnswer,
): UpstreamCall[] {
  arrangeFakeGate(fake, { repoId: REPO_ID });
  const gateFetch = globalThis.fetch;
  const calls: UpstreamCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = getRequestUrl(input);
      if (!isUpstreamFetch(url)) {
        return gateFetch(input, init);
      }
      const range = new Headers(init?.headers).get("range") ?? undefined;
      calls.push({ url: new URL(url), range });
      return answer(new URL(url), init?.signal);
    }),
  );
  return calls;
}

async function makePng(width: number, height: number): Promise<Uint8Array> {
  return sharp({
    create: { width, height, channels: 3, background: "#22aa66" },
  })
    .png()
    .toBuffer();
}

/** Noise, so its PNG is as heavy as a photo's. */
async function makePhoto(width: number, height: number): Promise<Buffer> {
  const noise = { type: "gaussian", mean: 128, sigma: 20 } as const;
  return sharp({
    create: { width, height, channels: 3, background: "#22aa66", noise },
  })
    .png({ compressionLevel: 1 })
    .toBuffer();
}

function answerBytes(bytes: Uint8Array, contentType: string): UpstreamAnswer {
  return () =>
    new Response(bytes, {
      status: 200,
      headers: {
        "content-type": contentType,
        "content-length": String(bytes.byteLength),
      },
    });
}

async function readThumbnail(
  response: Response,
): Promise<{ format: string; width?: number; height?: number }> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  const tag = new TextDecoder().decode(bytes.subarray(8, 12));
  const { width, height } = await sharp(bytes).metadata();
  return { format: tag, width, height };
}

async function seedPullRequest(handle: AppDatabase): Promise<void> {
  const repoId = brandRepoId(BigInt(REPO_ID));
  await createTenantRepository(handle, INSTALLATION).pullRequests.upsert({
    repoId,
    prNumber: PR_NUMBER,
    repoSlug: REPO_SLUG,
    state: PrStates.OPEN,
  });
}

describe("thumbnail reads", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;
  let fake: FakeGitHub;
  let cookie: string;

  beforeEach(async () => {
    kp = createKeyProvider();
    fake = makeFakeGitHub();
    ({ cookie } = await seedSignIn(harness.handle, kp));
    await seedPullRequest(harness.handle);
  });

  function makeApp(): ApiApp {
    return createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      ...buildFakeInstallationDeps(fake),
    });
  }

  function arrangeRenderedSources(imageSources: readonly string[]): void {
    fake.addPullRequest(
      { ...REPO, prNumber: PR_NUMBER },
      { info: makeFakePullRequestInfo({ repoId: REPO_ID }), imageSources },
    );
  }

  async function requestPath(
    path: string,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    return makeApp().request(path, {
      headers: { Cookie: `__Host-mergebrief_session=${cookie}`, ...headers },
    });
  }

  function buildCommittedPath(source: string, thumbnail = "strip"): string {
    const query = new URLSearchParams({ source, thumbnail });
    return `${PR_PATH}/committed-file?${query.toString()}`;
  }

  describe("a pasted asset", () => {
    it("answers a webp fitting 496x156 under the attachment headers", async () => {
      arrangeRenderedSources([SIGNED_URL]);
      const png = await makePng(1600, 800);
      stubUpstream(fake, answerBytes(png, "image/png"));

      const response = await requestPath(
        `${PR_PATH}/attachments/${ASSET_ID}?thumbnail=strip`,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/webp");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("content-disposition")).toBe("inline");
      expect(response.headers.get("content-security-policy")).toBe(
        "default-src 'none'; sandbox",
      );
      expect(response.headers.get("cross-origin-resource-policy")).toBe(
        "same-origin",
      );
      const length = Number(response.headers.get("content-length"));
      expect(await readThumbnail(response)).toEqual({
        format: WEBP_TAG,
        width: 312,
        height: 156,
      });
      expect(length).toBeGreaterThan(0);
    });

    it("answers a head request with the headers and no resize", async () => {
      arrangeRenderedSources([SIGNED_URL]);
      stubUpstream(fake, answerBytes(PNG_HEAD, "image/png"));
      const path = `${PR_PATH}/attachments/${ASSET_ID}?thumbnail=strip`;

      const head = await makeApp().request(path, {
        method: "HEAD",
        headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
      });
      const get = await requestPath(path);

      expect(head.status).toBe(200);
      expect(head.headers.get("content-type")).toBe("image/webp");
      expect(head.headers.get("cache-control")).toBe("no-store");
      expect(await head.arrayBuffer()).toHaveProperty("byteLength", 0);
      expect(get.status).not.toBe(200);
    });

    it("reads the original whole even when the client sent a range", async () => {
      arrangeRenderedSources([SIGNED_URL]);
      const calls = stubUpstream(
        fake,
        answerBytes(await makePng(40, 40), "image/png"),
      );

      const response = await requestPath(
        `${PR_PATH}/attachments/${ASSET_ID}?thumbnail=strip`,
        { range: "bytes=0-1" },
      );

      expect(response.status).toBe(200);
      expect(calls.map((call) => call.range)).toEqual([undefined]);
    });

    it("answers 404 for a pasted video", async () => {
      arrangeRenderedSources([SIGNED_VIDEO_URL]);
      const video = new Uint8Array(4096);
      video.set(MP4_HEAD);
      const calls = stubUpstream(fake, answerBytes(video, "video/mp4"));

      const response = await requestPath(
        `${PR_PATH}/attachments/${ASSET_ID}?thumbnail=strip`,
      );

      expect(response.status).toBe(404);
      expect(calls.map((call) => call.range)).toEqual([undefined]);
    });

    it("answers 404 when the image does not decode", async () => {
      arrangeRenderedSources([SIGNED_URL]);
      const png = await makePng(40, 40);
      stubUpstream(fake, answerBytes(png.subarray(0, 30), "image/png"));

      const response = await requestPath(
        `${PR_PATH}/attachments/${ASSET_ID}?thumbnail=strip`,
      );

      expect(response.status).toBe(404);
    });

    it("answers 400 for an unknown thumbnail form", async () => {
      arrangeRenderedSources([SIGNED_URL]);
      const calls = stubUpstream(
        fake,
        answerBytes(await makePng(40, 40), "image/png"),
      );

      const response = await requestPath(
        `${PR_PATH}/attachments/${ASSET_ID}?thumbnail=1200`,
      );

      expect(response.status).toBe(400);
      expect(calls).toEqual([]);
    });
  });

  describe("a preview", () => {
    const summaryPath = `${PR_PATH}/attachments/${ASSET_ID}?thumbnail=summary`;

    async function requestSummary(upstream: UpstreamAnswer): Promise<Response> {
      arrangeRenderedSources([SIGNED_URL]);
      stubUpstream(fake, upstream);
      return requestPath(summaryPath);
    }

    it("answers a webp a fraction of the original's bytes", async () => {
      const photo = await makePhoto(2880, 1800);

      const response = await requestSummary(answerBytes(photo, "image/png"));

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/webp");
      expect(response.headers.get("cache-control")).toBe("no-store");
      const length = Number(response.headers.get("content-length"));
      expect(length).toBeLessThan(photo.byteLength / 5);
      expect(await readThumbnail(response)).toEqual({
        format: WEBP_TAG,
        width: 1600,
        height: 1000,
      });
    });

    it("answers a narrow original's own bytes from the same one read", async () => {
      const narrow = await makePhoto(1200, 800);
      arrangeRenderedSources([SIGNED_URL]);
      const calls = stubUpstream(fake, answerBytes(narrow, "image/png"));

      const response = await requestPath(summaryPath);

      expect(response.headers.get("content-type")).toBe("image/png");
      expect(response.headers.get("cache-control")).toBe("no-store");
      const served = Buffer.from(await response.arrayBuffer());
      expect(served.equals(narrow)).toBe(true);
      expect(calls).toHaveLength(1);
    });

    it("starts a gif before upstream finishes sending it", async () => {
      const gifHead = new TextEncoder().encode("GIF89a");
      const unfinished = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(gifHead);
        },
      });

      const response = await requestSummary(
        () =>
          new Response(unfinished, {
            headers: { "content-type": "image/gif" },
          }),
      );

      expect(response.headers.get("content-type")).toBe("image/gif");
      const reader = response.body?.getReader();
      const first = await reader?.read();
      expect(first?.value).toEqual(gifHead);
      await reader?.cancel();
    });

    it("answers the original from the same one read when resizes are busy", async () => {
      const photo = await makePhoto(2880, 1800);
      const openReads: ReadableStreamDefaultController<Uint8Array>[] = [];
      const answerUnfinished = (): Response => {
        const unfinished = new ReadableStream<Uint8Array>({
          start(controller) {
            openReads.push(controller);
            controller.enqueue(photo.subarray(0, photo.byteLength / 2));
          },
        });
        return new Response(unfinished, {
          headers: { "content-type": "image/png" },
        });
      };
      // Viewers share the resize of a pasted image, so only committed ones fill the queue.
      stubUpstream(fake, answerCommittedFile(answerUnfinished));
      const app = makeApp();
      const { maxRunning, maxWaiting } = PREVIEW_TURN_LIMITS;
      const requestCount = maxRunning + maxWaiting + 1;

      const requests = Array.from({ length: requestCount }, async () =>
        app.request(buildCommittedPath(COMMITTED_SOURCE, "summary"), {
          headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
        }),
      );
      const past = await Promise.race(requests);

      expect(past.status).toBe(200);
      expect(past.headers.get("content-type")).toBe("image/png");
      for (const openRead of openReads) {
        openRead.error(new Error("socket hang up"));
      }
      await Promise.all(requests);
      expect(openReads).toHaveLength(requestCount);
    });

    it("answers 404 for a corrupt image, so the page asks for the original", async () => {
      const photo = await makePhoto(2880, 1800);
      const corrupt = photo.subarray(0, photo.byteLength / 2);

      const response = await requestSummary(answerBytes(corrupt, "image/png"));

      expect(response.status).toBe(404);
    });

    it.each(["strip", "summary", "inline"])(
      "answers the %s form only where the original is answered",
      async (form) => {
        arrangeRenderedSources([]);
        const calls = stubUpstream(
          fake,
          answerBytes(await makePng(40, 40), "image/png"),
        );
        const path = `${PR_PATH}/attachments/${ASSET_ID}`;

        const signedOut = await makeApp().request(`${path}?thumbnail=${form}`);
        const unrendered = await requestPath(`${path}?thumbnail=${form}`);
        const original = await requestPath(path);

        expect(signedOut.status).toBe(401);
        expect(unrendered.status).toBe(404);
        expect(unrendered.status).toBe(original.status);
        expect(calls).toEqual([]);
      },
    );

    it("answers the inline form of a committed photo", async () => {
      const photo = await makePhoto(2880, 1800);
      stubUpstream(
        fake,
        answerCommittedFile(answerBytes(photo, "application/octet-stream")),
      );

      const response = await requestPath(
        buildCommittedPath(COMMITTED_SOURCE, "inline"),
      );

      expect(await readThumbnail(response)).toEqual({
        format: WEBP_TAG,
        width: 2560,
        height: 1600,
      });
    });
  });

  describe("a kept copy", () => {
    const ANOTHER_REPO_ID = 525252;
    const stripPath = `${PR_PATH}/attachments/${ASSET_ID}?thumbnail=strip`;
    const PAST_EVERY_ACCESS_CACHE_MS = 5 * 60 * 1000;

    afterEach(() => {
      vi.useRealTimers();
    });

    async function readAs(
      app: ApiApp,
      path: string,
      viewerCookie?: string,
      init: RequestInit = {},
    ): Promise<Response> {
      if (viewerCookie === undefined) {
        return app.request(path);
      }
      const headers = { Cookie: `__Host-mergebrief_session=${viewerCookie}` };
      return app.request(path, { ...init, headers });
    }

    /** The bare address answers 404, as GitHub does for an image the viewer may not see. */
    function answerSignedOnly(signed: UpstreamAnswer): UpstreamAnswer {
      return (url, signal) =>
        url.href === BARE_URL
          ? new Response("Not Found", { status: 404 })
          : signed(url, signal);
    }

    /** One app whose store already holds the image, and the upstream reads that took. */
    async function warmApp(): Promise<{ app: ApiApp; calls: UpstreamCall[] }> {
      arrangeRenderedSources([SIGNED_URL]);
      const png = await makePng(1600, 800);
      const calls = stubUpstream(fake, answerBytes(png, "image/png"));
      const app = makeApp();
      const warmed = await readAs(app, stripPath, cookie);
      expect(warmed.status).toBe(200);
      expect(calls).toHaveLength(1);
      return { app, calls };
    }

    it("answers another viewer once their own read of the source succeeds", async () => {
      const { app } = await warmApp();
      const other = await seedSignIn(harness.handle, kp);
      const unfinished = openUpstream(PNG_HEAD);
      const calls = stubUpstream(fake, unfinished.answer);

      const response = await readAs(app, stripPath, other.cookie);

      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("content-security-policy")).toBe(
        "default-src 'none'; sandbox",
      );
      expect((await readThumbnail(response)).format).toBe(WEBP_TAG);
      expect(calls).toHaveLength(1);
      expect(unfinished.isCancelled()).toBe(true);
    });

    it.each(["strip", "summary", "inline"])(
      "never answers the %s form where the viewer's own read is refused",
      async (form) => {
        const path = stripPath.replace("strip", form);
        const photo = await makePhoto(2880, 1800);
        stubUpstream(fake, answerSignedOnly(answerBytes(photo, "image/png")));
        arrangeRenderedSources([SIGNED_URL]);
        const app = makeApp();
        const allowed = await readAs(app, path, cookie);
        arrangeRenderedSources([BARE_URL]);
        const refused = await seedSignIn(harness.handle, kp);

        const response = await readAs(app, path, refused.cookie);

        expect(allowed.headers.get("content-type")).toBe("image/webp");
        expect(response.status).toBe(404);
        expect(response.headers.get("cache-control")).toBe("no-store");
      },
    );

    it.each([
      ["a page", new TextEncoder().encode("<html>sign in</html>"), "text/html"],
      ["a video", new Uint8Array(MP4_HEAD), "video/mp4"],
    ])(
      "never answers a viewer whose source is %s",
      async (_name, bytes, contentType) => {
        const { app } = await warmApp();
        stubUpstream(fake, answerBytes(bytes, contentType));
        const other = await seedSignIn(harness.handle, kp);

        const response = await readAs(app, stripPath, other.cookie);

        expect(response.status).toBe(404);
      },
    );

    it("never shares a running resize with a viewer whose own read is refused", async () => {
      const png = await makePng(1600, 800);
      const upstream = openUpstream(png.subarray(0, 100));
      const calls = stubUpstream(fake, answerSignedOnly(upstream.answer));
      arrangeRenderedSources([SIGNED_URL]);
      const app = makeApp();
      const running = readAs(app, stripPath, cookie);
      await vi.waitFor(() => {
        expect(calls).toHaveLength(1);
      });
      arrangeRenderedSources([BARE_URL]);
      const refused = await seedSignIn(harness.handle, kp);

      const response = await readAs(app, stripPath, refused.cookie);
      upstream.finish(png.subarray(100));
      const allowed = await running;

      expect(response.status).toBe(404);
      expect(allowed.status).toBe(200);
    });

    it("still answers a waiting viewer once the first viewer leaves", async () => {
      const png = await makePng(1600, 800);
      const resized = openUpstream(png.subarray(0, 100));
      const waiting = openUpstream(PNG_HEAD);
      const answers = [resized.answer, waiting.answer];
      const calls = stubUpstream(fake, (url, signal) => {
        const answer = answers.shift() ?? answerBytes(png, "image/png");
        return answer(url, signal);
      });
      arrangeRenderedSources([SIGNED_URL]);
      const app = makeApp();
      const other = await seedSignIn(harness.handle, kp);
      const leaving = new AbortController();
      const { signal } = leaving;

      const first = readAs(app, stripPath, cookie, { signal });
      await vi.waitFor(() => {
        expect(calls).toHaveLength(1);
      });
      const second = readAs(app, stripPath, other.cookie);
      await vi.waitFor(() => {
        expect(waiting.isCancelled()).toBe(true);
      });
      leaving.abort();
      resized.finish(png.subarray(100));
      const [, response] = await Promise.all([first, second]);

      expect(response.status).toBe(200);
      expect((await readThumbnail(response)).format).toBe(WEBP_TAG);
      expect(calls).toHaveLength(2);
    });

    it("answers a waiting viewer when the first viewer's download breaks", async () => {
      const png = await makePng(1600, 800);
      const breaking = openUpstream(png.subarray(0, 100));
      const waiting = openUpstream(PNG_HEAD);
      const answers = [breaking.answer, waiting.answer];
      const calls = stubUpstream(fake, (url, signal) => {
        const answer = answers.shift() ?? answerBytes(png, "image/png");
        return answer(url, signal);
      });
      arrangeRenderedSources([SIGNED_URL]);
      const app = makeApp();
      const other = await seedSignIn(harness.handle, kp);

      const first = readAs(app, stripPath, cookie);
      await vi.waitFor(() => {
        expect(calls).toHaveLength(1);
      });
      const second = readAs(app, stripPath, other.cookie);
      await vi.waitFor(() => {
        expect(waiting.isCancelled()).toBe(true);
      });
      breaking.breakOff();
      const [failed, answered] = await Promise.all([first, second]);

      expect(failed.status).toBe(502);
      expect(answered.status).toBe(200);
      expect((await readThumbnail(answered)).format).toBe(WEBP_TAG);
      expect(calls).toHaveLength(3);
    });

    it.each(["strip", "summary", "inline"])(
      "ends the download of a %s request that ends",
      async (form) => {
        const photo = await makePhoto(2880, 1800);
        const download = openUpstream(photo.subarray(0, PEEKED_BYTES));
        const calls = stubUpstream(fake, download.answer);
        arrangeRenderedSources([SIGNED_URL]);
        const leaving = new AbortController();
        const { signal } = leaving;
        const path = stripPath.replace("strip", form);

        const request = readAs(makeApp(), path, cookie, { signal });
        await vi.waitFor(() => {
          expect(calls).toHaveLength(1);
        });
        leaving.abort();
        await request;

        expect(download.isOpen()).toBe(false);
      },
    );

    it.each(["strip", "summary", "inline"])(
      "holds one download open however many %s requests wait",
      async (form) => {
        const photo = await makePhoto(2880, 1800);
        const downloads = Array.from({ length: 6 }, () =>
          openUpstream(photo.subarray(0, PEEKED_BYTES)),
        );
        const answers = downloads.map(({ answer }) => answer);
        const calls = stubUpstream(fake, (url, signal) => {
          const answer = answers.shift() ?? answerBytes(photo, "image/png");
          return answer(url, signal);
        });
        arrangeRenderedSources([SIGNED_URL]);
        const app = makeApp();
        const path = stripPath.replace("strip", form);

        const requests = downloads.map(() => readAs(app, path, cookie));
        await vi.waitFor(() => {
          expect(calls).toHaveLength(downloads.length);
          const open = downloads.filter((download) => download.isOpen());
          expect(open).toHaveLength(1);
        });
        for (const download of downloads.filter(({ isOpen }) => isOpen())) {
          download.finish(photo.subarray(PEEKED_BYTES));
        }
        const responses = await Promise.all(requests);

        const types = responses.map(({ headers }) =>
          headers.get("content-type"),
        );
        expect(types).toEqual(downloads.map(() => "image/webp"));
      },
    );

    it("reads upstream again for the other form", async () => {
      const { app, calls } = await warmApp();

      await readAs(app, stripPath.replace("strip", "summary"), cookie);

      expect(calls).toHaveLength(2);
    });

    it("never answers a signed-out reader", async () => {
      const { app } = await warmApp();

      const response = await readAs(app, stripPath);

      expect(response.status).toBe(401);
    });

    it("never answers a viewer denied the repository", async () => {
      const { app } = await warmApp();
      fake.failOn(
        "fetchRepositoryById",
        FakeFailures.NOT_FOUND,
        CredentialKinds.REVIEWER,
      );
      const denied = await seedSignIn(harness.handle, kp);

      const response = await readAs(app, stripPath, denied.cookie);

      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).not.toBe("image/webp");
    });

    it("never answers a viewer denied the pull request", async () => {
      const { app } = await warmApp();
      fake.failOn("fetchRenderedMediaSources", FakeFailures.FORBIDDEN);
      const denied = await seedSignIn(harness.handle, kp);

      const response = await readAs(app, stripPath, denied.cookie);

      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).not.toBe("image/webp");
    });

    it("never answers a pull request that does not show the image", async () => {
      const { app } = await warmApp();
      arrangeRenderedSources([]);
      const other = await seedSignIn(harness.handle, kp);

      const response = await readAs(app, stripPath, other.cookie);

      expect(response.status).toBe(404);
    });

    it("stops answering the viewer it was made for once revoked", async () => {
      const { app } = await warmApp();
      fake.failOn("fetchRepositoryById", FakeFailures.NOT_FOUND);
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + PAST_EVERY_ACCESS_CACHE_MS);

      const response = await readAs(app, stripPath, cookie);

      expect(response.status).toBe(404);
    });

    it("never answers the same asset under another repository", async () => {
      const { app, calls } = await warmApp();
      const anotherPath = stripPath.replace(
        String(REPO_ID),
        String(ANOTHER_REPO_ID),
      );

      const response = await readAs(app, anotherPath, cookie);

      expect(response.status).toBe(404);
      expect(calls).toHaveLength(1);
    });

    it("keeps no failed resize", async () => {
      arrangeRenderedSources([SIGNED_URL]);
      const png = await makePng(40, 40);
      const answers = [png.subarray(0, 30), png];
      const calls = stubUpstream(fake, (url) =>
        answerBytes(answers.shift() ?? png, "image/png")(url),
      );
      const app = makeApp();

      const failed = await readAs(app, stripPath, cookie);
      const retried = await readAs(app, stripPath, cookie);

      expect(failed.status).toBe(404);
      expect(retried.status).toBe(200);
      expect(calls).toHaveLength(2);
    });
  });

  describe("a committed file", () => {
    it("answers a webp of a committed png read without a range", async () => {
      const png = await makePng(300, 900);
      const calls = stubUpstream(
        fake,
        answerCommittedFile(answerBytes(png, "application/octet-stream")),
      );

      const response = await requestPath(buildCommittedPath(COMMITTED_SOURCE));

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/webp");
      expect(await readThumbnail(response)).toEqual({
        format: WEBP_TAG,
        width: 52,
        height: 156,
      });
      const raw = calls.filter((call) => call.url.host.startsWith("raw."));
      expect(raw.map((call) => call.range)).toEqual([undefined]);
    });

    it.each(["docs/flow.svg", "docs/demo.mp4"])(
      "answers 404 for %s without calling github",
      async (path) => {
        const calls = stubUpstream(
          fake,
          answerCommittedFile(() => makeJsonResponse({})),
        );
        const source = COMMITTED_SOURCE.replace("docs/after.png", path);

        const response = await requestPath(buildCommittedPath(source));

        expect(response.status).toBe(404);
        expect(calls).toEqual([]);
      },
    );

    it("answers 404 for an original past the thumbnail bound", async () => {
      let cancelled = false;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(PNG_HEAD);
        },
        cancel() {
          cancelled = true;
        },
      });
      stubUpstream(
        fake,
        answerCommittedFile(
          () =>
            new Response(body, {
              headers: {
                "content-length": String(THUMBNAIL_SOURCE_MAX_BYTES + 1),
              },
            }),
        ),
      );

      const response = await requestPath(buildCommittedPath(COMMITTED_SOURCE));

      expect(response.status).toBe(404);
      expect(cancelled).toBe(true);
    });

    it("serves the original when no thumbnail is asked", async () => {
      const png = await makePng(40, 40);
      stubUpstream(
        fake,
        answerCommittedFile(answerBytes(png, "application/octet-stream")),
      );
      const query = new URLSearchParams({ source: COMMITTED_SOURCE });

      const response = await requestPath(
        `${PR_PATH}/committed-file?${query.toString()}`,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/png");
      const served = new Uint8Array(await response.arrayBuffer());
      expect(Array.from(served)).toEqual(Array.from(png));
    });
  });
});
