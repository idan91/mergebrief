// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";
import { clearPreferenceCookie } from "@web/utils/preference-cookie";
import {
  briefFixture,
  largeFirstChunkBriefFixture,
  mountBriefView,
} from "@web/features/brief/test-utils";
import { PHONE_CODE_COOKIE } from "./reading/consts";
import {
  readPhoneCodeShown,
  writePhoneCodeShown,
} from "./reading/phone-code-storage";

const [firstChunk] = briefFixture.chunks;
if (firstChunk === undefined) {
  throw new Error("the brief fixture has no chunk");
}

async function findChunkToggles(): Promise<HTMLElement[]> {
  return await screen.findAllByTestId("chunk-toggle");
}

function readExpanded(toggles: readonly HTMLElement[]): (string | null)[] {
  return toggles.map((toggle) => toggle.getAttribute("aria-expanded"));
}

/** Closes the first chunk as its reader: one the page closed is opened first, so the closing is the reader's own. */
async function closeFirstChunkAsReader(): Promise<void> {
  const [toggle] = await findChunkToggles();
  if (toggle === undefined) {
    throw new Error("no chunk toggle");
  }
  if (toggle.getAttribute("aria-expanded") === "false") {
    fireEvent.click(toggle);
  }
  fireEvent.click(toggle);
}

async function waitForFocusOnChunk(chunkId: string): Promise<void> {
  await waitFor(() => expect(document.activeElement?.id).toBe(chunkId));
}

function getCodeSwitch(): HTMLElement {
  return screen.getByRole("switch", { name: "Show all code" });
}

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  resetMediaQueries();
  clearPreferenceCookie(PHONE_CODE_COOKIE);
  window.sessionStorage.clear();
});

describe("chunk code on a phone", () => {
  beforeEach(() => {
    setMediaQueryMatches(MOBILE_QUERY, true);
  });

  it("starts every chunk as its header row with a Show code control", async () => {
    await mountBriefView();

    const toggles = await findChunkToggles();
    expect(readExpanded(toggles)).toEqual(["false", "false"]);
    expect(screen.getAllByRole("button", { name: /^Show code/ })).toHaveLength(
      toggles.length,
    );
    expect(screen.queryByText("validate(a);")).toBeNull();
  });

  it("opens one chunk in place and hands focus to its file name", async () => {
    await mountBriefView();
    const [toggle] = await findChunkToggles();

    const [showCode] = screen.getAllByRole("button", { name: /^Show code/ });
    if (showCode === undefined) {
      throw new Error("no Show code control");
    }
    expect(showCode.textContent).toBe(`Show code ${firstChunk.file}`);

    fireEvent.click(showCode);

    await waitFor(() =>
      expect(toggle?.getAttribute("aria-expanded")).toBe("true"),
    );
    expect(document.activeElement).toBe(toggle);
    expect(readExpanded(await findChunkToggles())).toEqual(["true", "false"]);
  });

  it("opens and closes every chunk from the switch and stores the choice", async () => {
    await mountBriefView();
    await findChunkToggles();
    const codeSwitch = getCodeSwitch();
    expect(codeSwitch.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(codeSwitch);

    expect(readExpanded(await findChunkToggles())).toEqual(["true", "true"]);
    expect(codeSwitch.getAttribute("aria-checked")).toBe("true");
    expect(readPhoneCodeShown()).toBe(true);

    fireEvent.click(codeSwitch);

    expect(readExpanded(await findChunkToggles())).toEqual(["false", "false"]);
    expect(readPhoneCodeShown()).toBe(false);
  });

  it("starts with the code showing once the reader chose that", async () => {
    writePhoneCodeShown(true);

    await mountBriefView();

    expect(readExpanded(await findChunkToggles())).toEqual(["true", "true"]);
    expect(getCodeSwitch().getAttribute("aria-checked")).toBe("true");
  });

  it("opens a large chunk too when the reader shows all code", async () => {
    await mountBriefView({ brief: largeFirstChunkBriefFixture });
    await findChunkToggles();

    fireEvent.click(getCodeSwitch());

    expect(readExpanded(await findChunkToggles())).toEqual(["true", "true"]);
  });

  it("leaves a large chunk behind its notice when code starts showing", async () => {
    writePhoneCodeShown(true);

    await mountBriefView({ brief: largeFirstChunkBriefFixture });

    expect(readExpanded(await findChunkToggles())).toEqual(["false", "true"]);
    expect(screen.getAllByTestId("large-chunk-notice")).toHaveLength(1);
    expect(getCodeSwitch().getAttribute("aria-checked")).toBe("true");
  });

  it("opens the chunk a line link names before it scrolls there", async () => {
    await mountBriefView({ link: `${firstChunk.id}.R10` });

    await waitFor(async () =>
      expect(readExpanded(await findChunkToggles())).toEqual(["true", "false"]),
    );
  });

  it("keeps a chunk the reader closed shut when a link names it", async () => {
    const { rerender } = await mountBriefView();
    await closeFirstChunkAsReader();

    rerender({ link: firstChunk.id });

    await waitForFocusOnChunk(firstChunk.id);
    expect(readExpanded(await findChunkToggles())).toEqual(["false", "false"]);
  });

  it("leaves the switch out of focus mode, where one chunk shows", async () => {
    await mountBriefView({ searchParams: { focus: true } });

    await findChunkToggles();
    expect(screen.queryByRole("switch", { name: "Show all code" })).toBeNull();
  });
});

describe("chunk code on a wide screen", () => {
  it("starts every chunk open, whatever a phone stored", async () => {
    await mountBriefView();

    expect(readExpanded(await findChunkToggles())).toEqual(["true", "true"]);
  });

  it("opens a chunk the reader closed when a link names it", async () => {
    const { rerender } = await mountBriefView();
    await closeFirstChunkAsReader();
    expect(readExpanded(await findChunkToggles())).toEqual(["false", "true"]);

    rerender({ link: firstChunk.id });

    await waitForFocusOnChunk(firstChunk.id);
    expect(readExpanded(await findChunkToggles())).toEqual(["true", "true"]);
  });

  it("keeps a large chunk closed though a phone stored show all code", async () => {
    writePhoneCodeShown(true);

    await mountBriefView({ brief: largeFirstChunkBriefFixture });

    expect(readExpanded(await findChunkToggles())).toEqual(["false", "true"]);
  });
});
