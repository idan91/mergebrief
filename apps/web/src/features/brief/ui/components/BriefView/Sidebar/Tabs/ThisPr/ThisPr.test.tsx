// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChangeGroupCategories } from "types";
import { briefFixture } from "@web/features/brief/test-utils";
import {
  emptySessionPayload,
  ReviewSessionProvider,
  type ReviewSessionPayload,
} from "@web/features/review/session";
import { appI18n } from "@web/i18n/I18nProvider";
import { GroupViewKinds } from "../../../../../../model/utils/remainder";
import {
  buildBriefViewModel,
  type BriefViewModel,
  type GroupView,
} from "../../../../../../model/utils/view-model";
import { ThisPr, type ThisPrProps } from ".";
import { getChunkCountsLabel } from "./GroupRow/utils";

const model = buildBriefViewModel(briefFixture);
const first = model.groups[0];
if (!first || first.kind !== GroupViewKinds.ATTRIBUTED) {
  throw new Error("fixture has no attributed group");
}
const firstName = first.group.title || first.group.summary;
const firstChunks = first.chunks;

function renderThisPr(
  props: Partial<ThisPrProps> = {},
  sessionModel: BriefViewModel = model,
  session?: ReviewSessionPayload,
) {
  return render(
    <ReviewSessionProvider
      briefId="fixture-brief"
      model={sessionModel}
      session={session}
    >
      <ThisPr
        activeGroupId={null}
        groups={model.groups}
        jumpToGroup={() => {}}
        {...props}
      />
    </ReviewSessionProvider>,
  );
}

function makeRemainder(
  overrides: Pick<GroupView, "added" | "deleted"> & Partial<GroupView>,
): GroupView {
  return {
    kind: GroupViewKinds.UNATTRIBUTED_REMAINDER,
    id: "remainder",
    index: 1,
    chunks: firstChunks,
    ...overrides,
  } as GroupView;
}

describe("ThisPr", () => {
  it.each([0, 24, 25])(
    "shows the correct viewed segments for %i chunks",
    (count) => {
      const firstChunk = first.chunks[0]!;
      const chunks = Array.from({ length: count }, (_, index) => ({
        ...firstChunk,
        id: index === 0 ? firstChunk.id : String(index),
      }));
      const { container } = renderThisPr(
        { groups: [{ ...first, chunks }] },
        model,
        { ...emptySessionPayload(), readMarks: [firstChunk.id] },
      );
      const viewed = container.querySelectorAll('[data-viewed="true"]');
      expect(viewed).toHaveLength(count ? 1 : 0);
      const remaining = viewed[0]?.nextElementSibling;
      const growth =
        remaining instanceof HTMLElement ? remaining.style.flexGrow : "";
      expect(viewed[0]?.parentElement?.childElementCount ?? 0).toBe(
        count === 25 ? 2 : count,
      );
      expect(growth).toBe(count === 25 ? "24" : "");
    },
  );

  it("lists every group as a numbered row", () => {
    renderThisPr();
    expect(screen.getAllByRole("listitem")).toHaveLength(model.groups.length);
    const row = screen.getByRole("button", { name: new RegExp(firstName) });
    const chunkCounts = getChunkCountsLabel(appI18n.t, first);
    expect(row.textContent).toContain(chunkCounts);
    expect(row.textContent).toContain(`+${first.coreAdded}`);
    expect(row.textContent).toContain(`−${first.coreDeleted}`);
    expect(row.textContent).toContain("Bug fix");
  });

  it("counts core lines alone where a group has supporting chunks", () => {
    const withSupporting = {
      ...first,
      added: 90,
      deleted: 70,
      coreAdded: 5,
      coreDeleted: 3,
      supportingChunks: [...first.coreChunks],
    };
    renderThisPr({ groups: [withSupporting] });

    const row = screen.getAllByRole("button").at(-1);
    expect(row?.textContent).toContain("+5");
    expect(row?.textContent).toContain("−3 core");
    expect(row?.textContent).not.toContain("+90");
    expect(row?.textContent).not.toContain("−70");
  });

  it("keeps an unattributed group's own total, as it has no core", () => {
    const remainder = makeRemainder({ added: 12, deleted: 8 });
    renderThisPr({ groups: [remainder] });

    const row = screen.getAllByRole("button").at(-1);
    expect(row?.textContent).toContain("+12");
    expect(row?.textContent).toContain("−8");
    expect(row?.textContent).not.toContain("core");
  });

  it("shows no line count on a remainder with no changed line", () => {
    const remainder = makeRemainder({ added: 0, deleted: 0 });
    renderThisPr({ groups: [remainder] });

    const row = screen.getAllByRole("button").at(-1);
    expect(row?.textContent).not.toContain("+0");
    expect(row?.textContent).not.toContain("−0");
  });

  it.each([
    { count: 1, facts: "1 file" },
    { count: 2, facts: "2 files" },
  ])(
    "shows $facts on an unattributed row beside its lines",
    ({ count, facts }) => {
      const chunks = first.chunks.slice(0, count);
      expect(chunks).toHaveLength(count);
      const remainder = makeRemainder({ chunks, added: 5, deleted: 0 });
      renderThisPr({ groups: [remainder] });

      const row = screen.getAllByRole("button").at(-1);
      if (row === undefined) {
        throw new Error("no remainder row");
      }
      expect(within(row).getByText(facts).textContent).toBe(facts);
    },
  );

  it("shows a move-with-edits group as move with edits", () => {
    const movedGroup = {
      ...first.group,
      dominantCategory: ChangeGroupCategories.MOVE_WITH_EDITS,
    };
    const movedBrief = { ...briefFixture, changeGroups: [movedGroup] };
    const movedModel = buildBriefViewModel(movedBrief);

    renderThisPr({ groups: movedModel.groups }, movedModel);

    const row = screen.getByRole("button", { name: new RegExp(firstName) });
    expect(row.textContent).toContain("Move with edits");
    expect(row.textContent).not.toContain("with-edits");
  });

  it("names a reclassified group by the reader's category", () => {
    const session = {
      ...emptySessionPayload(),
      reclassifications: [
        {
          changeGroupId: first.id,
          category: ChangeGroupCategories.LOGIC_REFACTOR,
        },
      ],
    };
    renderThisPr({}, model, session);

    const row = screen.getByRole("button", { name: /Logic refactor/ });
    expect(row.textContent).toContain(firstName);
    expect(row.textContent).not.toContain("Bug fix");
  });

  it("marks the current row and counts the threads a group carries", () => {
    renderThisPr({
      activeGroupId: first.id,
      groupThreadCounts: new Map([[first.id, 12]]),
    });
    const row = screen.getByRole("button", { name: new RegExp(firstName) });
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(row.getAttribute("aria-label")).toBeNull();
    expect(row.textContent).toContain(", 12 threads");
    expect(row.querySelector('[data-icon="chat-fill"]')).toBeTruthy();
  });

  it("draws the thread mark only on rows that carry threads", () => {
    renderThisPr({
      groupThreadCounts: new Map([[first.id, 1]]),
      groups: [first, { ...first, id: "threadless", index: 1 }],
    });
    const [threaded, threadless] = screen.getAllByRole("button", {
      name: new RegExp(firstName),
    });
    expect(threaded?.querySelector('[data-icon="chat-fill"]')).toBeTruthy();
    expect(threaded?.textContent).toContain(", 1 thread");
    expect(threadless?.querySelector('[data-icon="chat-fill"]')).toBeNull();
  });
});
