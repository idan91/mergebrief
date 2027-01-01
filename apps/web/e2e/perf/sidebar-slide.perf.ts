// The sidebar's pointer push on the generated large fixture: frame gaps while
// the panel opens and closes, unthrottled and at a 4x slower CPU. The push
// animates the panel's width and the reading column's padding, so every frame
// of it lays the page out again.
//   pnpm perf:fixture --groups 40 --chunks-per-group 10 --line-scale 10
//   pnpm perf:measure e2e/perf/sidebar-slide.perf.ts
import { expect, test, type Locator, type Page } from "@playwright/test";

import { SIDEBAR_OVERLAY_QUERY } from "../../src/features/brief/ui/components/BriefView/Sidebar/consts";
import { gotoBrief } from "../support/page";
import { PERF_ROUTE_REV1 } from "./ids";
import { p95, report } from "./report";
import { FRAME_MS } from "./resize-trace";

const RUNS = 5;
/** Past the width up to which an open panel overlays the story, so it pushes the reading column. */
const PUSH_VIEWPORT = { width: 1920, height: 1080 } as const;
/** Past the 260ms opening and the 180ms closing, with room for late frames. */
const OBSERVE_WINDOW_MS = 600;
const CPU_THROTTLES = [1, 4];
const UNTHROTTLED_RATE = 1;

const SLIDES = [
  {
    name: "in",
    toggleLabel: "Expand sidebar",
    expanded: "true",
    pushesColumn: true,
  },
  {
    name: "out",
    toggleLabel: "Collapse sidebar",
    expanded: "false",
    pushesColumn: false,
  },
] as const;

interface SidebarSlideSamples {
  worstGapsMs: number[];
  p95GapsMs: number[];
  droppedFrames: number[];
}

function makeSlideSamples(): SidebarSlideSamples {
  return { worstGapsMs: [], p95GapsMs: [], droppedFrames: [] };
}

/** Clicks the toggle in the page and returns the gap before each frame that follows. */
async function sampleFrameGaps(
  page: Page,
  toggleLabel: string,
): Promise<number[]> {
  return page.getByRole("button", { name: toggleLabel }).evaluate(
    async (toggle, observeMs) =>
      new Promise<number[]>((resolve) => {
        const gaps: number[] = [];
        const startedAt = performance.now();
        let previousFrameAt = startedAt;
        const recordFrame = (frameAt: number) => {
          gaps.push(frameAt - previousFrameAt);
          previousFrameAt = frameAt;
          if (frameAt - startedAt >= observeMs) {
            resolve(gaps);
          } else {
            requestAnimationFrame(recordFrame);
          }
        };
        if (toggle instanceof HTMLElement) {
          toggle.click();
        }
        requestAnimationFrame(recordFrame);
      }),
    OBSERVE_WINDOW_MS,
  );
}

/** The room the reading column keeps clear for the sidebar, in px. */
async function readSidebarReservePx(column: Locator): Promise<number> {
  return column.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).paddingInlineEnd),
  );
}

/** Frames the display showed twice because the next one was not ready. */
function countDroppedFrames(gaps: readonly number[]): number {
  let dropped = 0;
  for (const gap of gaps) {
    dropped += Math.max(0, Math.round(gap / FRAME_MS) - 1);
  }
  return dropped;
}

test("the sidebar push holds its frames on a long brief", async ({ page }) => {
  await page.setViewportSize(PUSH_VIEWPORT);
  await gotoBrief(page, PERF_ROUTE_REV1);
  const panelOverlays = await page.evaluate(
    (query) => window.matchMedia(query).matches,
    SIDEBAR_OVERLAY_QUERY,
  );
  expect(panelOverlays).toBe(false);
  const client = await page.context().newCDPSession(page);
  const toggle = page
    .getByTestId("sidebar")
    .getByRole("button", { name: /^(Expand|Collapse) sidebar$/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const column = page.locator("#main-content");
  const collapsedReservePx = await readSidebarReservePx(column);

  for (const rate of CPU_THROTTLES) {
    await client.send("Emulation.setCPUThrottlingRate", { rate });
    const samples = { in: makeSlideSamples(), out: makeSlideSamples() };

    for (let run = 0; run < RUNS; run += 1) {
      for (const slide of SLIDES) {
        const gaps = await sampleFrameGaps(page, slide.toggleLabel);
        await expect(toggle).toHaveAttribute("aria-expanded", slide.expanded);
        await expect
          .poll(async () => {
            const reservePx = await readSidebarReservePx(column);
            return reservePx > collapsedReservePx;
          })
          .toBe(slide.pushesColumn);
        samples[slide.name].worstGapsMs.push(Math.max(...gaps));
        samples[slide.name].p95GapsMs.push(p95(gaps));
        samples[slide.name].droppedFrames.push(countDroppedFrames(gaps));
      }
    }

    for (const slide of SLIDES) {
      const scenario = `sidebar-slide-${slide.name}-cpu${String(rate)}x`;
      report(`${scenario}-worst-frame-gap-ms`, samples[slide.name].worstGapsMs);
      report(`${scenario}-p95-frame-gap-ms`, samples[slide.name].p95GapsMs);
      report(`${scenario}-dropped-frames`, samples[slide.name].droppedFrames);
    }
  }

  await client.send("Emulation.setCPUThrottlingRate", {
    rate: UNTHROTTLED_RATE,
  });
});
