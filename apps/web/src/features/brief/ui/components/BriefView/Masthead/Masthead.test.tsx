// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  buildAddressMediaKey,
  buildMermaidMediaKey,
  type MediaKey,
} from "brief-core/media";
import { SummaryMediaPositions, type SummaryMedia } from "brief-core/types";
import { LocalBriefKinds } from "contract";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "@web/components/Button";
import {
  AttachmentScopeProvider,
  VideoAssetsScope,
  type VideoAssets,
} from "@web/components/Markdown/context";
import {
  buildDiagramSvg,
  buildSandboxFrameMarkup,
} from "@web/components/MermaidDiagram/test-utils";
import {
  ATTACHMENT_ASSET_ID,
  ATTACHMENT_ASSET_URL,
  buildUnservedGitHubImageUrl,
  OUTSIDE_IMAGE_URL,
} from "@web/test/attachments";
import { readDescription } from "@web/test/descriptions";
import { CollapsibleBar } from "@web/components/CollapsibleBar";
import { BarHeadingLevels } from "@web/components/CollapsibleBar/types";
import {
  ExplanationStates,
  type ExplanationState,
} from "../../../../explanation/types";
import type { Brief } from "../../../../model/types";
import { briefFixture } from "@web/features/brief/test-utils";
import { summarizeProgress } from "@web/features/brief/ui/utils/progress";
import { buildBriefViewModel } from "../../../../model/utils/view-model";
import { CHANGELOG_HEIGHT_PROPERTY, PANEL_HEIGHT_PROPERTY } from "./consts";
import { Masthead } from ".";

const fixtureModel = buildBriefViewModel(briefFixture);
const fixtureTotals = summarizeProgress(fixtureModel, new Set(), {});
const initialSummary = "Summary.\n\n## Changelog\n\n- First item";

function overview(text: string) {
  return (
    <Masthead
      hasToolbar
      brief={{ ...briefFixture, summary: text }}
      model={fixtureModel}
      totals={fixtureTotals}
      ownDraft={false}
    >
      <CollapsibleBar
        headingLevel={BarHeadingLevels.H2}
        title="Outer"
        open
        onToggle={() => {}}
      >
        <CollapsibleBar
          headingLevel={BarHeadingLevels.H3}
          title="Nested"
          open
          onToggle={() => {}}
        >
          Inner
        </CollapsibleBar>
      </CollapsibleBar>
      <CollapsibleBar
        headingLevel={BarHeadingLevels.H2}
        title="Closed"
        open={false}
        onToggle={() => {}}
      >
        <CollapsibleBar
          headingLevel={BarHeadingLevels.H3}
          title="Hidden"
          open
          onToggle={() => {}}
        >
          Hidden content
        </CollapsibleBar>
      </CollapsibleBar>
    </Masthead>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("measures initially open folds once and releases all observed elements", () => {
  const observed = new Map<Element, () => void>();
  class Observer extends ResizeObserver {
    private readonly callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      super(callback);
      this.callback = callback;
    }
    override observe(target: Element) {
      observed.set(target, () => this.callback([], this));
      this.targets.add(target);
    }
    private readonly targets = new Set<Element>();
    override disconnect() {
      for (const target of this.targets) {
        observed.delete(target);
      }
      this.targets.clear();
    }
  }
  vi.stubGlobal("ResizeObserver", Observer);
  const bounds = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(0, 0, 100, 120));
  const { rerender, unmount } = render(overview(initialSummary));
  const grid = screen.getByTestId("masthead");
  const stack = screen.getByTestId("masthead-folds").parentElement!;
  const measure = observed.get(stack)!;
  measure();
  expect(grid.style.getPropertyValue(PANEL_HEIGHT_PROPERTY)).toBe("120px");
  fireEvent.click(screen.getByRole("button", { name: "Show changelog" }));
  const details = screen.getByTestId("stats-card").parentElement!;
  const changelogHeight = () =>
    details.style.getPropertyValue(CHANGELOG_HEIGHT_PROPERTY);
  expect(changelogHeight()).toBe("120px");
  bounds.mockReturnValue(new DOMRect(0, 0, 100, 200));
  rerender(overview(initialSummary + "\n- Second item"));
  expect(changelogHeight()).toBe("200px");
  rerender(overview("No changelog"));
  expect(changelogHeight()).toBe("");
  unmount();
  expect(observed.size).toBe(0);
});

const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(),
}));

vi.mock("mermaid", () => ({ default: mermaid }));

const AFTER_URL = buildUnservedGitHubImageUrl("after.png");
const THIRD_URL = buildUnservedGitHubImageUrl("third.png");
const VIDEO_URL = "https://github.com/acme/widgets/raw/main/demo.mp4";
const STALE_URL = "https://example.com/gone.png";
const DIAGRAM_CODE = "sequenceDiagram\n  A->>B: hi\n";
const DESCRIPTION = [
  `![Before](${ATTACHMENT_ASSET_URL})`,
  `![After](${AFTER_URL})`,
  `![Third](${THIRD_URL})`,
  `<video src="${VIDEO_URL}"></video>`,
  `\`\`\`mermaid\n${DIAGRAM_CODE}\`\`\``,
].join("\n\n");
const BEFORE = readAddressKey(ATTACHMENT_ASSET_URL);
const AFTER = readAddressKey(AFTER_URL);
const THIRD = readAddressKey(THIRD_URL);
const VIDEO = readAddressKey(VIDEO_URL);
const STALE = readAddressKey(STALE_URL);
const DIAGRAM = buildMermaidMediaKey(DIAGRAM_CODE);
const LEDE = "Adds a retry to the upload.";
const WITH_CHANGELOG = `${LEDE}\n\n## Changelog\n\n- Retries twice`;
const POINTER_NAME = "Before and after, in Media below";
const NO_VIDEO_ASSETS: VideoAssets = { requestVideoAssets: () => {} };

function readAddressKey(address: string): MediaKey {
  const key = buildAddressMediaKey(address);
  if (key === undefined) {
    throw new Error(`no key for ${address}`);
  }
  return key;
}

function makeBrief(
  summary: string,
  summaryMedia?: SummaryMedia,
  description = DESCRIPTION,
): Brief {
  const brief: Brief = {
    ...briefFixture,
    summary,
    pr: { ...briefFixture.pr, description },
  };
  if (summaryMedia !== undefined) {
    brief.summaryMedia = summaryMedia;
  }
  return brief;
}

function drawMasthead(brief: Brief, explanation: ExplanationState) {
  const model = buildBriefViewModel(brief);
  const totals = summarizeProgress(model, new Set(), {});
  return (
    <AttachmentScopeProvider
      installed
      prNumber={7}
      repoId="555"
      repoSlug={briefFixture.pr.repo}
    >
      <VideoAssetsScope value={NO_VIDEO_ASSETS}>
        <Masthead
          explanation={explanation}
          hasToolbar
          brief={brief}
          model={model}
          totals={totals}
          ownDraft={false}
        >
          <Button>One intent</Button>
        </Masthead>
      </VideoAssetsScope>
    </AttachmentScopeProvider>
  );
}

function renderMasthead(
  brief: Brief,
  explanation: ExplanationState = ExplanationStates.NONE,
) {
  return render(drawMasthead(brief, explanation));
}

function expectInDocumentOrder(elements: readonly HTMLElement[]): void {
  elements.slice(1).forEach((element, index) => {
    const before = elements[index];
    const position = before?.compareDocumentPosition(element) ?? 0;
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
}

function readPointer(): HTMLElement {
  return screen.getByRole("button", { name: POINTER_NAME });
}

const BEFORE_AND_AFTER: SummaryMedia = {
  shown: [
    { key: BEFORE, position: SummaryMediaPositions.BEFORE_LEDE },
    { key: AFTER, position: SummaryMediaPositions.AFTER_LEDE },
  ],
  pointer: { label: "Before and after", items: [THIRD] },
};

describe("Masthead media", () => {
  afterEach(() => {
    cleanup();
    mermaid.render.mockReset();
  });

  it("names a Delta summary above its lede and a full brief not at all", () => {
    renderMasthead(makeBrief(LEDE, BEFORE_AND_AFTER));
    expect(screen.queryByText("Delta brief")).toBeNull();
    cleanup();

    renderMasthead({
      ...makeBrief(LEDE, BEFORE_AND_AFTER),
      artifactKind: LocalBriefKinds.DELTA,
    });
    expect(screen.getByText("Delta brief")).toBeTruthy();
  });

  it("keeps the gallery when only one of several images is featured", () => {
    renderMasthead(
      makeBrief(LEDE, {
        shown: [{ key: AFTER, position: SummaryMediaPositions.AFTER_LEDE }],
      }),
    );

    expectInDocumentOrder([
      screen.getByRole("button", { name: "Enlarge After" }),
      screen.getByTestId("masthead-folds"),
      screen.getByTestId("media-strip"),
    ]);
  });

  it("opens a single image after the lede without a duplicate tile", () => {
    renderMasthead(
      makeBrief(
        LEDE,
        {
          shown: [{ key: AFTER, position: SummaryMediaPositions.AFTER_LEDE }],
        },
        `![After](${AFTER_URL})`,
      ),
    );
    const image = screen.getByRole("button", { name: "Enlarge After" });
    expectInDocumentOrder([screen.getByText(LEDE), image]);
    expect(screen.queryByTestId("media-strip")).toBeNull();
    fireEvent.click(image);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("keeps a leading image before the lede even when it is the only one", () => {
    renderMasthead(
      makeBrief(
        LEDE,
        {
          shown: [{ key: BEFORE, position: SummaryMediaPositions.BEFORE_LEDE }],
        },
        `![Before](${ATTACHMENT_ASSET_URL})`,
      ),
    );
    expectInDocumentOrder([
      screen.getByRole("button", { name: "Enlarge Before" }),
      screen.getByText(LEDE),
    ]);
  });

  it("orders shown Media, lede, changelog, pointer line, then the strip", () => {
    renderMasthead(makeBrief(WITH_CHANGELOG, BEFORE_AND_AFTER));

    fireEvent.click(screen.getByRole("button", { name: "Show changelog" }));
    expectInDocumentOrder([
      screen.getByRole("button", { name: "Enlarge Before" }),
      screen.getByText(LEDE),
      screen.getByRole("button", { name: "Enlarge After" }),
      screen.getByRole("heading", { name: "Changelog" }),
      readPointer(),
      screen.getByTestId("masthead-folds"),
      screen.getByTestId("media-strip"),
    ]);
  });

  it("ends the summary with the after-lede items when it has no changelog", () => {
    renderMasthead(makeBrief(LEDE, BEFORE_AND_AFTER));

    expectInDocumentOrder([
      screen.getByText(LEDE),
      screen.getByRole("button", { name: "Enlarge After" }),
      readPointer(),
      screen.getByTestId("masthead-folds"),
      screen.getByTestId("media-strip"),
    ]);
  });

  it("sets two items of one position together in one row", () => {
    renderMasthead(
      makeBrief(WITH_CHANGELOG, {
        shown: [
          { key: BEFORE, position: SummaryMediaPositions.AFTER_LEDE },
          { key: AFTER, position: SummaryMediaPositions.AFTER_LEDE },
        ],
      }),
    );

    const row = screen.getByTestId("summary-media-after-lede");
    expect(
      within(row).getAllByRole("button", { name: /^Enlarge/ }),
    ).toHaveLength(2);
    expect(screen.queryByTestId("summary-media-before-lede")).toBeNull();
  });

  it("swaps a shown image that fails for the failed row", () => {
    renderMasthead(makeBrief(LEDE, BEFORE_AND_AFTER));

    const row = screen.getByTestId("summary-media-before-lede");
    const image = within(row).getByRole("img", { name: "Before" });
    fireEvent.error(image);
    expect(within(row).queryByTestId("media-failed-row")).toBeNull();
    fireEvent.error(image);

    const failed = within(row).getByTestId("media-failed-row");
    expect(failed.textContent).toContain("Before");
    expect(
      within(failed)
        .getByRole("link", { name: /open on github/i })
        .getAttribute("href"),
    ).toBe(ATTACHMENT_ASSET_URL);
  });

  it("never shows an outside image the stored keys name", () => {
    const outside = readAddressKey(OUTSIDE_IMAGE_URL);
    const description = `${DESCRIPTION}\n\n![Chart](${OUTSIDE_IMAGE_URL})`;
    const shown = [
      { key: outside, position: SummaryMediaPositions.AFTER_LEDE },
    ];

    const { container } = renderMasthead(
      makeBrief(LEDE, { shown }, description),
    );

    expect(screen.queryByTestId("summary-media-after-lede")).toBeNull();
    expect(
      container.querySelector(`img[src="${OUTSIDE_IMAGE_URL}"]`),
    ).toBeNull();
  });

  it("drops stored keys the strip lacks and a pointer left empty", () => {
    renderMasthead(
      makeBrief(LEDE, {
        shown: [{ key: STALE, position: SummaryMediaPositions.AFTER_LEDE }],
        pointer: { label: "Before and after", items: [STALE] },
      }),
    );

    expect(screen.queryByTestId("summary-media-after-lede")).toBeNull();
    expect(screen.queryByRole("button", { name: POINTER_NAME })).toBeNull();
    expect(screen.getByTestId("media-strip")).toBeTruthy();
  });

  it("opens the lightbox at the pointer set's first item", () => {
    renderMasthead(
      makeBrief(LEDE, {
        shown: [],
        pointer: { label: "Before and after", items: [STALE, THIRD, AFTER] },
      }),
    );

    fireEvent.click(readPointer());

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe("Third");
    expect(dialog.textContent).toContain("3 of 5");
  });

  it("opens the lightbox at a shown image", () => {
    renderMasthead(makeBrief(LEDE, BEFORE_AND_AFTER));

    fireEvent.click(screen.getByRole("button", { name: "Enlarge After" }));

    expect(screen.getByRole("dialog").textContent).toContain("2 of 5");
  });

  it("renders the pointer label as text, never as markup", () => {
    const label = "<b>Before</b> **and** after";
    renderMasthead(
      makeBrief(LEDE, { shown: [], pointer: { label, items: [THIRD] } }),
    );

    const pointer = screen.getByRole("button", {
      name: `${label}, in Media below`,
    });
    expect(pointer.querySelector("b, strong")).toBeNull();
  });

  it("plays a shown video with controls and only its metadata", () => {
    renderMasthead(
      makeBrief(LEDE, {
        shown: [{ key: VIDEO, position: SummaryMediaPositions.AFTER_LEDE }],
      }),
    );

    const row = screen.getByTestId("summary-media-after-lede");
    const video = row.querySelector("video");
    expect(video?.hasAttribute("controls")).toBe(true);
    expect(video?.getAttribute("preload")).toBe("metadata");
    expect(video?.hasAttribute("autoplay")).toBe(false);
  });

  it("draws a shown diagram in place", () => {
    renderMasthead(
      makeBrief(LEDE, {
        shown: [{ key: DIAGRAM, position: SummaryMediaPositions.BEFORE_LEDE }],
      }),
    );

    const row = screen.getByTestId("summary-media-before-lede");
    expect(within(row).getByTestId("mermaid-diagram")).toBeTruthy();
  });

  it("caps a tall shown diagram and opens it in the lightbox", async () => {
    const code = "sequenceDiagram\n  C->>D: tall\n";
    mermaid.render.mockResolvedValue({
      svg: buildSandboxFrameMarkup(buildDiagramSvg("0 0 900 2400")),
    });
    renderMasthead(
      makeBrief(
        LEDE,
        {
          shown: [
            {
              key: buildMermaidMediaKey(code),
              position: SummaryMediaPositions.BEFORE_LEDE,
            },
          ],
        },
        `\`\`\`mermaid\n${code}\`\`\``,
      ),
    );

    const row = screen.getByTestId("summary-media-before-lede");
    const opener = await within(row).findByRole("button", {
      name: "Open diagram: Sequence diagram",
    });
    expect(row.querySelector("iframe")?.style.maxInlineSize).toBe("120px");
    expect(within(row).getByText("Show source")).toBeTruthy();

    fireEvent.click(opener);

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe(
      "Sequence diagram",
    );
  });

  it("names a caption-less shown image by its kind, never its id", () => {
    renderMasthead(
      makeBrief(
        LEDE,
        {
          shown: [{ key: BEFORE, position: SummaryMediaPositions.AFTER_LEDE }],
        },
        `![](${ATTACHMENT_ASSET_URL})`,
      ),
    );

    const row = screen.getByTestId("summary-media-after-lede");
    expect(
      within(row).getByRole("button", { name: "Enlarge image" }),
    ).toBeTruthy();
    expect(row.textContent).not.toContain(ATTACHMENT_ASSET_ID);
  });

  it("leaves the Delta summary without Summary Media", () => {
    const delta: Brief = {
      ...makeBrief(WITH_CHANGELOG, BEFORE_AND_AFTER),
      artifactKind: LocalBriefKinds.DELTA,
    };
    renderMasthead(delta);

    expect(screen.queryByTestId("summary-media-before-lede")).toBeNull();
    expect(screen.queryByTestId("summary-media-after-lede")).toBeNull();
    expect(screen.queryByRole("button", { name: POINTER_NAME })).toBeNull();
    expect(screen.getByRole("button", { name: "Show changelog" })).toBeTruthy();
  });
});

const MEDIA_ROW = /^Media/;

function getMediaRow(): HTMLElement {
  return screen.getByRole("button", { name: MEDIA_ROW });
}

function describeImages(count: number): string {
  return Array.from({ length: count }, (_, index) => {
    const name = `shot-${String(index + 1)}`;
    return `![${name}](${buildUnservedGitHubImageUrl(`${name}.png`)})`;
  }).join("\n\n");
}

describe("Masthead media beside an explanation", () => {
  it("lists the Media as the first row, closed, in place of the strip", () => {
    renderMasthead(
      makeBrief(LEDE, BEFORE_AND_AFTER),
      ExplanationStates.CURRENT,
    );

    const row = getMediaRow();
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expectInDocumentOrder([
      screen.getByTestId("stats-card"),
      row,
      screen.getByText("One intent"),
    ]);
    expect(screen.queryByTestId("media-strip")).toBeNull();
    const [tile] = screen.getAllByTestId("media-tile");
    expect(tile?.closest("[hidden]")).toBeTruthy();
  });

  it.each`
    held                               | description           | counts                            | tiles
    ${"one image"}                     | ${describeImages(1)}  | ${"1 image"}                      | ${1}
    ${"thirty images"}                 | ${describeImages(30)} | ${"30 images"}                    | ${30}
    ${"images, a video and a diagram"} | ${DESCRIPTION}        | ${"3 images, 1 video, 1 diagram"} | ${5}
  `("counts and opens $held", ({ description, counts, tiles }) => {
    renderMasthead(
      makeBrief(LEDE, undefined, description),
      ExplanationStates.CURRENT,
    );

    const row = getMediaRow();
    expect(row.textContent).toBe("Media");
    expect(readDescription(row)).toBe(String(counts));
    fireEvent.click(row);

    const shown = screen.getAllByTestId("media-tile");
    expect(shown).toHaveLength(tiles);
    expect(shown[0]?.closest("[hidden]")).toBeNull();
    expect(screen.getAllByText("Media")).toHaveLength(1);
  });

  it("shows no row when the description holds no Media", () => {
    renderMasthead(
      makeBrief(LEDE, undefined, "Just words."),
      ExplanationStates.CURRENT,
    );

    expect(screen.queryByRole("button", { name: MEDIA_ROW })).toBeNull();
  });

  it("opens the viewer at a tile and returns the focus to it", async () => {
    renderMasthead(makeBrief(LEDE), ExplanationStates.CURRENT);
    fireEvent.click(getMediaRow());
    const tile = screen.getByRole("button", { name: "Open image: After" });

    fireEvent.click(tile);
    expect(screen.getByRole("dialog").textContent).toContain("2 of 5");

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(tile));
  });

  it("says how long the folded Overview is", () => {
    renderMasthead(makeBrief(LEDE), ExplanationStates.CURRENT);

    const row = screen.getByRole("button", { name: "Brief overview" });
    expect(readDescription(row)).toBe("6 words, the brief’s own summary");
  });

  it("opens the viewer from the Overview while the row is closed", () => {
    renderMasthead(
      makeBrief(LEDE, BEFORE_AND_AFTER),
      ExplanationStates.CURRENT,
    );
    fireEvent.click(screen.getByRole("button", { name: "Brief overview" }));

    fireEvent.click(
      screen.getByRole("button", { name: "Before and after, in Media" }),
    );

    expect(screen.getByRole("dialog").textContent).toContain("3 of 5");
    expect(getMediaRow().getAttribute("aria-expanded")).toBe("false");
  });

  it("opens the viewer from the description while the row is closed", () => {
    renderMasthead(makeBrief(LEDE), ExplanationStates.CURRENT);
    fireEvent.click(
      screen.getByRole("button", { name: /Original description/ }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Enlarge After" }));

    expect(screen.getByRole("dialog").textContent).toContain("2 of 5");
    expect(getMediaRow().getAttribute("aria-expanded")).toBe("false");
  });

  it("moves focus from a tile of the strip to the row", () => {
    const brief = makeBrief(LEDE);
    const { rerender } = render(drawMasthead(brief, ExplanationStates.NONE));
    screen.getByRole("button", { name: "Open image: After" }).focus();

    rerender(drawMasthead(brief, ExplanationStates.CURRENT));

    expect(document.activeElement).toBe(getMediaRow());
  });

  it("keeps the viewer open when an explanation arrives", () => {
    const brief = makeBrief(LEDE);
    const { rerender } = render(drawMasthead(brief, ExplanationStates.NONE));
    fireEvent.click(screen.getByRole("button", { name: "Open image: After" }));
    const dialog = screen.getByRole("dialog");

    rerender(drawMasthead(brief, ExplanationStates.CURRENT));

    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(dialog.textContent).toContain("2 of 5");
  });

  it("shows no strip and no row without Media or an explanation", () => {
    renderMasthead(makeBrief(LEDE, undefined, "Just words."));

    expect(screen.queryByTestId("media-strip")).toBeNull();
    expect(screen.queryByRole("button", { name: MEDIA_ROW })).toBeNull();
  });
});

function renderPage(
  explanation: ExplanationState,
  overrides: Partial<Brief> = {},
) {
  const brief: Brief = {
    ...briefFixture,
    summary: initialSummary,
    ...overrides,
  };
  return (
    <Masthead
      explanation={explanation}
      hasToolbar
      brief={brief}
      model={fixtureModel}
      totals={fixtureTotals}
      ownDraft={false}
    >
      <Button>One intent</Button>
    </Masthead>
  );
}

const REVIEW_TITLE = { name: "Code review" };
const OVERVIEW_ROW = { name: "Brief overview" };

describe("Masthead layout", () => {
  it("stands the stats beside the Overview without an explanation", () => {
    render(renderPage(ExplanationStates.NONE));

    const panel = screen.getByTestId("masthead-folds");
    const stats = screen.getByTestId("stats-card");
    expect(panel.contains(stats)).toBe(false);
    expect(screen.queryByRole("heading", REVIEW_TITLE)).toBeNull();
    expectInDocumentOrder([
      screen.getByRole("heading", { name: "Overview" }),
      stats,
      screen.getByTestId("masthead-facts"),
      within(panel).getByText("One intent"),
      within(panel).getByRole("button", { name: /Original description/ }),
    ]);
  });

  it.each([ExplanationStates.OUTDATED, ExplanationStates.CURRENT])(
    "puts the stats and rows under Code review when it is %s",
    (explanation) => {
      render(renderPage(explanation));

      const panel = screen.getByTestId("masthead-folds");
      const stats = within(panel).getByTestId("stats-card");
      expect(panel.firstElementChild).toBe(stats);
      expect(screen.queryByTestId("masthead-facts")).toBeNull();
      expectInDocumentOrder([
        screen.getByRole("heading", REVIEW_TITLE),
        stats,
        within(panel).getByText("One intent"),
        within(panel).getByRole("button", { name: /Original description/ }),
      ]);
    },
  );

  it("folds the Overview only once the explanation takes its place", () => {
    const { rerender } = render(renderPage(ExplanationStates.NONE));
    const row = screen.getByText("One intent");
    const summary = screen.getByTestId("brief-summary");

    rerender(renderPage(ExplanationStates.OUTDATED));
    const review = screen.getByRole("heading", REVIEW_TITLE);
    const stats = screen.getByTestId("stats-card");
    expect(screen.getByTestId("brief-summary")).toBe(summary);
    expect(screen.getByRole("heading", { name: "Overview" })).toBeTruthy();
    expect(screen.queryByRole("button", OVERVIEW_ROW)).toBeNull();

    rerender(renderPage(ExplanationStates.CURRENT));
    const fold = screen.getByRole("button", {
      ...OVERVIEW_ROW,
      expanded: false,
    });
    const folded = screen.getByTestId("brief-summary");
    expect(folded.closest("[hidden]")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Overview" })).toBeNull();
    expect(screen.getByRole("heading", REVIEW_TITLE)).toBe(review);
    expect(screen.getByTestId("stats-card")).toBe(stats);
    expect(screen.getByText("One intent")).toBe(row);

    fireEvent.click(fold);
    expect(folded.closest("[hidden]")).toBeNull();
  });

  it("keeps a Delta summary at the head beside an explanation", () => {
    render(
      renderPage(ExplanationStates.CURRENT, {
        artifactKind: LocalBriefKinds.DELTA,
      }),
    );

    expectInDocumentOrder([
      screen.getByTestId("brief-summary"),
      screen.getByRole("heading", REVIEW_TITLE),
    ]);
    expect(screen.queryByRole("button", OVERVIEW_ROW)).toBeNull();
  });

  it("moves focus from the Overview to the row that replaces it", () => {
    const { rerender } = render(renderPage(ExplanationStates.NONE));
    screen.getByRole("button", { name: "Show changelog" }).focus();

    rerender(renderPage(ExplanationStates.CURRENT));

    expect(document.activeElement).toBe(
      screen.getByRole("button", OVERVIEW_ROW),
    );
  });

  it("leaves focus outside the Overview where it is", () => {
    const { rerender } = render(renderPage(ExplanationStates.NONE));
    const row = screen.getByText("One intent");
    row.focus();

    rerender(renderPage(ExplanationStates.CURRENT));

    expect(document.activeElement).toBe(row);
  });
});
