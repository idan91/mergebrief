// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ExplanationVisualKinds, type PicturesVisual } from "types/explanation";
import { describe, expect, it } from "vitest";

import { AttachmentScopeProvider } from "@web/components/Markdown/context";
import {
  ATTACHMENT_ASSET_URL,
  ATTACHMENT_SCOPE,
  COMMITTED_IMAGE_NORMALISED_URL,
  COMMITTED_IMAGE_URL,
} from "@web/test/attachments";
import { briefFixture } from "../../../../test-utils/fixtures";
import { OutcomePictures } from ".";

const OLD = ATTACHMENT_ASSET_URL;
const NEW = COMMITTED_IMAGE_URL;
const REPO = "octo/hello";
const BRIEF = {
  ...briefFixture,
  pr: {
    ...briefFixture.pr,
    repo: REPO,
    description: `![Old header](${OLD})\n\n![New header](${NEW})`,
  },
};
const CHANGED: PicturesVisual = {
  kind: ExplanationVisualKinds.PICTURES,
  caption: "The header",
  after: COMMITTED_IMAGE_NORMALISED_URL,
};
const PAIR = { ...CHANGED, before: OLD };

function renderPictures(visual: PicturesVisual) {
  return render(
    <AttachmentScopeProvider
      installed
      prNumber={ATTACHMENT_SCOPE.prNumber}
      repoId={ATTACHMENT_SCOPE.repoId}
      repoSlug={REPO}
    >
      <OutcomePictures brief={BRIEF} visual={visual} />
    </AttachmentScopeProvider>,
  );
}

function readShown() {
  const figure = screen.getByRole("figure", { name: "The header" });
  const names = within(figure).getAllByRole("img");
  return names.map((image) => image.getAttribute("alt"));
}

describe("OutcomePictures", () => {
  it("sets the screen before the change beside the screen after it", () => {
    renderPictures(PAIR);
    expect(readShown()).toEqual(["Old header", "New header"]);
    expect(screen.getByText("Before PR")).toBeTruthy();
    expect(screen.getByText("In this PR")).toBeTruthy();
  });

  it("opens the picture in the description's viewer", () => {
    renderPictures(PAIR);
    fireEvent.click(screen.getByRole("button", { name: /New header/ }));
    const viewer = screen.getByRole("dialog");
    expect(viewer.textContent).toContain("New header");
  });

  it("shows the changed screen alone when no earlier one is known", () => {
    renderPictures({ ...PAIR, before: "asset:gone" });
    expect(readShown()).toEqual(["New header"]);
    expect(screen.queryByText("Before PR")).toBeNull();
  });

  it("shows nothing when the description lost the changed screen", () => {
    renderPictures({ ...PAIR, after: "asset:gone" });
    expect(screen.queryByRole("figure")).toBeNull();
  });
});
