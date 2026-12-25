// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Markdown } from "@web/components/Markdown";
import {
  AttachmentScopeProvider,
  VideoAssetsScope,
  type VideoAssets,
} from "@web/components/Markdown/context";
import {
  ATTACHMENT_ASSET_ID as ASSET_ID,
  ATTACHMENT_ASSET_URL as ASSET_URL,
  OUTSIDE_IMAGE_URL as OUTSIDE_URL,
  requireAttachmentAssetId,
  UNSERVED_GITHUB_IMAGE_URL as GITHUB_IMAGE_URL,
} from "@web/test/attachments";
import type { Brief } from "../../../../../../model/types";
import { buildBriefViewModel } from "../../../../../../model/utils/view-model";
import { briefFixture } from "../../../../../../test-utils/fixtures";
import {
  buildDiagramSvg,
  buildSandboxFrameMarkup,
} from "@web/components/MermaidDiagram/test-utils";
import { Masthead } from "../..";

const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(),
}));

vi.mock("mermaid", () => ({ default: mermaid }));

const REPO_ID = "555";
const PR_NUMBER = 7;
const ASSET_READ = `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}/attachments/${ASSET_ID}`;
const ASSET_PREVIEW = `${ASSET_READ}?thumbnail=summary`;
const USER_IMAGES_URL = "https://user-images.githubusercontent.com/1/old.png";
const DIAGRAM_CODE = "sequenceDiagram\n  A->>B: hi\n";
const DESCRIPTION = [
  `![Before](${ASSET_URL})`,
  `![Chart](${GITHUB_IMAGE_URL})`,
  `\`\`\`mermaid\n${DIAGRAM_CODE}\`\`\``,
].join("\n\n");
const NO_VIDEO_ASSETS: VideoAssets = { requestVideoAssets: () => {} };
const VIDEO_DESCRIPTION = `Demo:\n\n${ASSET_URL}\n\n![Chart](${GITHUB_IMAGE_URL})`;
const CONFIRMED_VIDEO: VideoAssets = {
  requestVideoAssets: () => {},
  videoAssetIds: new Set([requireAttachmentAssetId(ASSET_ID)]),
};

function makeBrief(description: string): Brief {
  return { ...briefFixture, pr: { ...briefFixture.pr, description } };
}

function renderMasthead(
  description = DESCRIPTION,
  videoAssets: VideoAssets = NO_VIDEO_ASSETS,
) {
  const brief = makeBrief(description);
  return render(
    <AttachmentScopeProvider
      installed
      prNumber={PR_NUMBER}
      repoId={REPO_ID}
      repoSlug={briefFixture.pr.repo}
    >
      <VideoAssetsScope value={videoAssets}>
        <Masthead
          hasToolbar
          ownDraft={false}
          totals={{
            reviewed: 0,
            chunkTotal: 0,
            flagsResolved: 0,
            flagTotal: 0,
          }}
          brief={brief}
          model={buildBriefViewModel(brief)}
        >
          {null}
        </Masthead>
        <Markdown content={`![Chart](${GITHUB_IMAGE_URL})`} renderHtml />
      </VideoAssetsScope>
    </AttachmentScopeProvider>,
  );
}

function openTile(name: string): HTMLElement {
  const tile = screen.getByRole("button", { name });
  fireEvent.click(tile);
  return tile;
}

function readDialog(): HTMLElement {
  return screen.getByRole("dialog");
}

function readLightboxImage(): HTMLElement {
  return within(readDialog()).getByRole("img");
}

interface RequestedImage {
  readonly src: string;
  settle: (decodes: boolean) => Promise<void>;
}

/** Stands in for `new Image()`: every one made is listed with its source, and settles when told. */
function stubImageRequests(): readonly RequestedImage[] {
  const requested: RequestedImage[] = [];
  class StubImage implements RequestedImage {
    src = "";
    private finishDecode: (decodes: boolean) => void = () => {};

    constructor() {
      requested.push(this);
    }

    decode(): Promise<void> {
      return new Promise((resolve, reject) => {
        this.finishDecode = (decodes) => {
          if (decodes) {
            resolve();
          } else {
            reject(new Error("not decoded"));
          }
        };
      });
    }

    async settle(decodes: boolean): Promise<void> {
      await act(async () => {
        this.finishDecode(decodes);
        await Promise.resolve();
      });
    }
  }
  vi.stubGlobal("Image", StubImage);
  return requested;
}

function loadImage(image: HTMLElement, width: number, height: number): void {
  Object.defineProperty(image, "naturalWidth", {
    configurable: true,
    value: width,
  });
  Object.defineProperty(image, "naturalHeight", {
    configurable: true,
    value: height,
  });
  fireEvent.load(image);
}

function pressKey(key: string): void {
  fireEvent.keyDown(window, { key });
}

function stubStageSize(width: number, height: number): void {
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(width);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(height);
}

function stubPointerCapture(): void {
  Element.prototype.setPointerCapture = vi.fn();
}

function readZoomItem(): HTMLElement {
  return within(readDialog()).getByTestId("lightbox-zoom-item");
}

function readZoomViewport(): HTMLElement {
  const viewport = readZoomItem().parentElement?.parentElement;
  if (viewport === null || viewport === undefined) {
    throw new Error("no zoom viewport");
  }
  return viewport;
}

function clickZoom(name: string): void {
  fireEvent.click(within(readDialog()).getByRole("button", { name }));
}

describe("MediaLightbox", () => {
  afterEach(() => {
    cleanup();
    mermaid.render.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("opens from a tile at its place with caption and counter", () => {
    renderMasthead();

    openTile("Open image: Chart");

    const dialog = readDialog();
    expect(within(dialog).getByRole("heading").textContent).toBe("Chart");
    expect(dialog.textContent).toContain("2 of 3");
    expect(within(dialog).getByRole("img").getAttribute("src")).toBe(
      GITHUB_IMAGE_URL,
    );
  });

  it("titles a caption-less pasted image by its kind, never its id", () => {
    renderMasthead(`![](${ASSET_URL})`);

    openTile("Open image");

    const dialog = readDialog();
    expect(within(dialog).getByRole("heading").textContent).toBe("Image");
    expect(document.body.textContent).not.toContain(ASSET_ID);
  });

  it("links the original on GitHub only for a GitHub link host", () => {
    renderMasthead(`![Before](${ASSET_URL})\n\n![Old](${USER_IMAGES_URL})`);

    openTile("Open image: Old");
    expect(within(readDialog()).queryByRole("link")).toBeNull();
    expect(within(readDialog()).getByRole("img").getAttribute("src")).toBe(
      USER_IMAGES_URL,
    );

    pressKey("ArrowLeft");
    const link = within(readDialog()).getByRole("link", {
      name: /open on github/i,
    });
    expect(link.getAttribute("href")).toBe(ASSET_URL);
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(readLightboxImage().getAttribute("src")).toBe(ASSET_PREVIEW);
  });

  it("holds no item for an image on an outside host", () => {
    renderMasthead(`![Before](${ASSET_URL})\n\n![Shot](${OUTSIDE_URL})`);

    openTile("Open image: Before");

    expect(readDialog().textContent).toContain("1 of 1");
    expect(
      screen.queryByRole("button", { name: "Open image: Shot" }),
    ).toBeNull();
  });

  it("steps with the arrow keys and buttons, wrapping at either end", () => {
    renderMasthead();
    openTile("Open image: Before");

    pressKey("ArrowLeft");
    expect(readDialog().textContent).toContain("3 of 3");
    pressKey("ArrowRight");
    expect(readDialog().textContent).toContain("1 of 3");
    fireEvent.click(within(readDialog()).getByRole("button", { name: "Next" }));
    expect(readDialog().textContent).toContain("2 of 3");
    fireEvent.click(
      within(readDialog()).getByRole("button", { name: "Previous" }),
    );
    expect(readDialog().textContent).toContain("1 of 3");
  });

  it("closes on Escape and returns focus to the tile that opened it", async () => {
    renderMasthead();
    const tile = openTile("Open image: Chart");

    pressKey("Escape");
    await Promise.resolve();

    expect(readDialog().parentElement?.getAttribute("data-state")).toBe(
      "closed",
    );
    expect(document.activeElement).toBe(tile);
  });

  it("opens from an inline description image at its own place", () => {
    renderMasthead();
    fireEvent.click(
      screen.getByRole("button", { name: /original description/i }),
    );

    const [descriptionImage] = screen.getAllByRole("button", {
      name: "Enlarge Chart",
    });
    if (descriptionImage === undefined) {
      throw new Error("no inline opener");
    }
    fireEvent.click(descriptionImage);

    expect(readDialog().textContent).toContain("2 of 3");
  });

  it("leaves an image outside the description as an image", () => {
    renderMasthead();
    fireEvent.click(
      screen.getByRole("button", { name: /original description/i }),
    );

    expect(
      screen.getAllByRole("button", { name: "Enlarge Chart" }),
    ).toHaveLength(1);
    const images = screen.getAllByRole("img", { name: "Chart" });
    const plain = images.filter((image) => image.closest("button") === null);
    expect(plain).toHaveLength(1);
  });

  it("keeps a linked copy of a strip image as the author's link", () => {
    renderMasthead(
      `![Chart](${GITHUB_IMAGE_URL})\n\n[![Chart](${GITHUB_IMAGE_URL})](${GITHUB_IMAGE_URL})`,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /original description/i }),
    );

    const links = screen.getAllByRole("link", { name: "Chart" });
    expect(links).toHaveLength(1);
    expect(links[0]?.querySelector("button")).toBeNull();
    expect(
      screen.getAllByRole("button", { name: "Enlarge Chart" }),
    ).toHaveLength(1);
  });

  it("shows the failed panel and keeps stepping", () => {
    renderMasthead();
    openTile("Open image: Before");

    fireEvent.error(readLightboxImage());
    expect(readLightboxImage().getAttribute("src")).toBe(ASSET_READ);
    fireEvent.error(readLightboxImage());

    const panel = screen.getByTestId("media-failed-panel");
    expect(panel.textContent).toContain("Image could not load");
    expect(within(panel).getByRole("link").getAttribute("href")).toBe(
      ASSET_URL,
    );
    pressKey("ArrowRight");
    expect(screen.queryByTestId("media-failed-panel")).toBeNull();
  });

  it("shows the preview, then the original in its place with zoom", async () => {
    stubStageSize(1200, 800);
    const requested = stubImageRequests();
    renderMasthead();
    openTile("Open image: Before");

    loadImage(readLightboxImage(), 1600, 1000);
    expect(readLightboxImage().getAttribute("src")).toBe(ASSET_PREVIEW);
    expect(
      within(readDialog()).queryByRole("button", { name: "Show actual size" }),
    ).toBeNull();
    expect(requested.map((image) => image.src)).toEqual([ASSET_READ]);

    await requested[0]?.settle(true);
    expect(readLightboxImage().getAttribute("src")).toBe(ASSET_READ);
    loadImage(readLightboxImage(), 2880, 1800);
    clickZoom("Show actual size");
    expect(readZoomItem().style.inlineSize).toBe("2880px");
  });

  it("asks for nothing more when the preview is the original", () => {
    stubStageSize(400, 300);
    const requested = stubImageRequests();
    renderMasthead();
    openTile("Open image: Before");

    loadImage(readLightboxImage(), 900, 600);

    expect(requested).toEqual([]);
    clickZoom("Show actual size");
    expect(readZoomItem().style.inlineSize).toBe("900px");
  });

  it("keeps the preview when the original cannot load", async () => {
    const requested = stubImageRequests();
    renderMasthead();
    openTile("Open image: Before");

    loadImage(readLightboxImage(), 1600, 1000);
    await requested[0]?.settle(false);

    expect(readLightboxImage().getAttribute("src")).toBe(ASSET_PREVIEW);
    expect(screen.queryByTestId("media-failed-panel")).toBeNull();
  });

  it("drops the original's load when the reader steps on", () => {
    const requested = stubImageRequests();
    renderMasthead();
    openTile("Open image: Before");
    loadImage(readLightboxImage(), 1600, 1000);

    pressKey("ArrowRight");

    expect(requested.map((image) => image.src)).toEqual([""]);
  });

  it("shows a diagram's source when it cannot be drawn", async () => {
    mermaid.render.mockRejectedValue(new Error("Parse error"));
    renderMasthead();

    openTile("Open diagram: Sequence diagram");

    const dialog = readDialog();
    const note = await within(dialog).findByText("Diagram could not render");
    expect(note.parentElement?.querySelector("pre code")?.textContent).toBe(
      DIAGRAM_CODE,
    );
    expect(within(dialog).queryByRole("link")).toBeNull();
  });

  it("zooms an image past the stage to its natural pixels and back", () => {
    stubStageSize(1200, 800);
    renderMasthead();
    openTile("Open image: Chart");

    loadImage(within(readDialog()).getByRole("img"), 2880, 1800);
    expect(readZoomItem().style.inlineSize).toBe("1200px");
    clickZoom("Show actual size");

    expect(readZoomItem().style.inlineSize).toBe("2880px");
    expect(readZoomItem().style.blockSize).toBe("1800px");
    clickZoom("Fit to screen");
    expect(readZoomItem().style.inlineSize).toBe("1200px");
  });

  it("draws natural pixels as CSS pixels on a dense screen", () => {
    stubStageSize(1200, 800);
    vi.spyOn(window, "devicePixelRatio", "get").mockReturnValue(2);
    renderMasthead();
    openTile("Open image: Chart");

    loadImage(within(readDialog()).getByRole("img"), 2880, 1800);
    clickZoom("Show actual size");

    expect(readZoomItem().style.inlineSize).toBe("2880px");
  });

  it("offers no zoom for an image that already fits", () => {
    stubStageSize(1200, 800);
    renderMasthead();
    openTile("Open image: Chart");

    loadImage(within(readDialog()).getByRole("img"), 800, 600);

    expect(
      within(readDialog()).queryByRole("button", { name: "Show actual size" }),
    ).toBeNull();
    expect(readZoomItem().style.inlineSize).toBe("800px");
  });

  it("returns to fit on a click, but not on one that ends a drag", () => {
    stubStageSize(1200, 800);
    stubPointerCapture();
    renderMasthead();
    openTile("Open image: Chart");
    loadImage(within(readDialog()).getByRole("img"), 2880, 1800);
    clickZoom("Show actual size");
    const viewport = readZoomViewport();

    const toggle = within(readDialog()).getByRole("button", {
      name: "Fit to screen",
    });

    fireEvent.pointerDown(toggle, { pointerId: 1, button: 0, clientX: 500 });
    fireEvent.pointerMove(toggle, { pointerId: 1, clientX: 400 });
    fireEvent.pointerUp(toggle, { pointerId: 1, clientX: 400 });
    fireEvent.click(toggle, { detail: 1 });

    expect(viewport.scrollLeft).toBe(100);
    expect(readZoomItem().style.inlineSize).toBe("2880px");
    fireEvent.pointerDown(toggle, { pointerId: 2, button: 0, clientX: 500 });
    fireEvent.pointerUp(toggle, { pointerId: 2, clientX: 500 });
    fireEvent.click(toggle, { detail: 1 });
    expect(readZoomItem().style.inlineSize).toBe("1200px");
  });

  it("pans a zoomed image with the arrows instead of stepping", () => {
    stubStageSize(1200, 800);
    const scrollBy = vi.fn();
    const original = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "scrollBy",
    );
    Element.prototype.scrollBy = scrollBy;
    renderMasthead();
    openTile("Open image: Chart");
    loadImage(within(readDialog()).getByRole("img"), 2880, 1800);
    clickZoom("Show actual size");

    pressKey("ArrowRight");

    expect(readDialog().textContent).toContain("2 of 3");
    expect(scrollBy).toHaveBeenCalledWith({ left: 40, top: 0 });
    fireEvent.click(within(readDialog()).getByRole("button", { name: "Next" }));
    expect(readDialog().textContent).toContain("3 of 3");
    if (original === undefined) {
      Reflect.deleteProperty(Element.prototype, "scrollBy");
    } else {
      Object.defineProperty(Element.prototype, "scrollBy", original);
    }
  });

  it("opens the next item at fit after stepping from a zoomed one", () => {
    stubStageSize(1200, 800);
    renderMasthead(
      `![One](${GITHUB_IMAGE_URL})\n\n![Two](${GITHUB_IMAGE_URL}?2)`,
    );
    openTile("Open image: One");
    loadImage(within(readDialog()).getByRole("img"), 2880, 1800);
    clickZoom("Show actual size");

    fireEvent.click(within(readDialog()).getByRole("button", { name: "Next" }));
    loadImage(within(readDialog()).getByRole("img"), 2880, 1800);

    expect(readZoomItem().style.inlineSize).toBe("1200px");
  });

  it("zooms a diagram larger than the stage to its own size", async () => {
    stubStageSize(1200, 800);
    mermaid.render.mockResolvedValue({
      svg: buildSandboxFrameMarkup(buildDiagramSvg("0 0 1600 900")),
    });
    renderMasthead("```mermaid\nsequenceDiagram\n  C->>D: wide\n```");
    openTile("Open diagram: Sequence diagram");

    fireEvent.click(
      await within(readDialog()).findByRole("button", {
        name: "Show actual size",
      }),
    );

    expect(readZoomItem().style.inlineSize).toBe("1600px");
  });

  it("leaves arrows on a focused player to seek, not step", () => {
    renderMasthead(VIDEO_DESCRIPTION, CONFIRMED_VIDEO);
    openTile("Open video: Demo");

    const video = readDialog().querySelector("video");
    if (video === null) {
      throw new Error("no player in the lightbox");
    }
    fireEvent.keyDown(video, { key: "ArrowRight" });

    expect(readDialog().textContent).toContain("1 of 2");
  });

  it("shows a failed video's panel and still steps both ways", () => {
    renderMasthead(VIDEO_DESCRIPTION, CONFIRMED_VIDEO);
    openTile("Open video: Demo");

    const video = readDialog().querySelector("video");
    if (video === null) {
      throw new Error("no player in the lightbox");
    }
    fireEvent.error(video);

    const panel = screen.getByTestId("media-failed-panel");
    expect(panel.textContent).toContain("Video could not load");
    expect(within(panel).getByRole("link").getAttribute("href")).toBe(
      ASSET_URL,
    );
    fireEvent.click(within(readDialog()).getByRole("button", { name: "Next" }));
    expect(readDialog().textContent).toContain("2 of 2");
    fireEvent.click(
      within(readDialog()).getByRole("button", { name: "Previous" }),
    );
    expect(readDialog().textContent).toContain("1 of 2");
  });

  it("shows no arrows when the strip holds one item", () => {
    renderMasthead(`![Chart](${GITHUB_IMAGE_URL})`);
    openTile("Open image: Chart");

    expect(readDialog().textContent).toContain("1 of 1");
    expect(
      within(readDialog()).queryByRole("button", { name: "Next" }),
    ).toBeNull();
  });
});
