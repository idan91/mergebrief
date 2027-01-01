// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CALLOUT_HOVER_DELAY_MS } from "@web/components/Callout/consts";
import {
  CALLOUT_DISMISSALS,
  focusByKeyboard,
  restMouseOn,
  startColdCalloutTimers,
} from "@web/test/callouts";
import { briefFixture } from "@web/features/brief/test-utils";
import { GroupViewKinds } from "../../../../../model/utils/remainder";
import { buildBriefViewModel } from "../../../../../model/utils/view-model";
import { GroupLines } from ".";

const model = buildBriefViewModel(briefFixture);
const first = model.groups[0];
if (!first || first.kind !== GroupViewKinds.ATTRIBUTED) {
  throw new Error("fixture has no attributed group");
}
const firstName = first.group.title || first.group.summary;

afterEach(() => {
  vi.useRealTimers();
});

describe("GroupLines", () => {
  it("renders one line per change group, named by the group", () => {
    render(
      <GroupLines
        activeGroupId={null}
        groups={model.groups}
        jumpToGroup={() => {}}
      />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(model.groups.length);
    expect(screen.getByRole("button", { name: firstName })).toBeTruthy();
  });

  it("marks the current group and names its thread count", () => {
    render(
      <GroupLines
        activeGroupId={first.id}
        groupThreadCounts={new Map([[first.id, 2]])}
        groups={model.groups}
        jumpToGroup={() => {}}
      />,
    );
    const line = screen.getByRole("button", {
      name: `${firstName}, 2 threads`,
    });
    expect(line.getAttribute("aria-current")).toBe("true");
    expect(line.querySelector('[data-icon="chat-fill"]')).toBeTruthy();
  });

  it("draws no thread mark on a group without threads", () => {
    render(
      <GroupLines
        activeGroupId={null}
        groupThreadCounts={new Map([[first.id, 1]])}
        groups={model.groups}
        jumpToGroup={() => {}}
      />,
    );
    expect(
      screen.getByRole("button", { name: `${firstName}, 1 thread` }),
    ).toBeTruthy();
    expect(document.querySelectorAll('[data-icon="chat-fill"]')).toHaveLength(
      1,
    );
  });

  it("states the thread count in the hover callout", () => {
    render(
      <GroupLines
        activeGroupId={null}
        groupThreadCounts={new Map([[first.id, 2]])}
        groups={model.groups}
        jumpToGroup={() => {}}
      />,
    );
    startColdCalloutTimers();
    restMouseOn(
      screen.getByRole("button", { name: `${firstName}, 2 threads` }),
    );
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip.textContent).toContain("Group 1 · ");
    expect(tooltip.textContent).toContain("2 threads");
    expect(tooltip.hasAttribute("data-compact")).toBe(false);
  });

  it("names the group in a callout on hover and drops it on blur", () => {
    render(
      <GroupLines
        activeGroupId={null}
        groups={model.groups}
        jumpToGroup={() => {}}
      />,
    );
    const line = screen.getByRole("button", { name: firstName });
    startColdCalloutTimers();

    fireEvent.pointerEnter(line, { pointerType: "mouse" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    restMouseOn(line);
    expect(screen.getByRole("tooltip").textContent).toContain(firstName);

    fireEvent.focus(line);
    fireEvent.blur(line);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("opens no callout for a tap that focuses the line", () => {
    const jumpToGroup = vi.fn();
    render(
      <GroupLines
        activeGroupId={null}
        groups={model.groups}
        jumpToGroup={jumpToGroup}
      />,
    );
    const line = screen.getByRole("button", { name: firstName });
    startColdCalloutTimers();

    fireEvent.pointerEnter(line, { pointerType: "touch" });
    fireEvent.pointerDown(line, { pointerType: "touch" });
    fireEvent.focus(line);
    fireEvent.pointerUp(line, { pointerType: "touch" });
    fireEvent.click(line);
    act(() => {
      vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    });

    expect(jumpToGroup).toHaveBeenCalledOnce();
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("names the line a keyboard reader focuses", () => {
    render(
      <GroupLines
        activeGroupId={null}
        groups={model.groups}
        jumpToGroup={() => {}}
      />,
    );

    focusByKeyboard(screen.getByRole("button", { name: firstName }));

    expect(screen.getByRole("tooltip").textContent).toContain(firstName);
  });

  it("keeps the focused line's callout when an earlier hover runs out", () => {
    const next = { ...first, id: "next-group", index: first.index + 1 };
    render(
      <GroupLines
        activeGroupId={null}
        groups={[first, next]}
        jumpToGroup={() => {}}
      />,
    );
    const [line, nextLine] = screen.getAllByRole("button");
    if (line === undefined || nextLine === undefined) {
      throw new Error("expected two lines");
    }
    startColdCalloutTimers();

    fireEvent.pointerEnter(line, { pointerType: "mouse" });
    focusByKeyboard(nextLine);
    act(() => {
      vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    });

    expect(screen.getByRole("tooltip").textContent).toContain("Group 2 · ");
  });

  it.each(CALLOUT_DISMISSALS)(
    "stays closed after %s when an earlier hover runs out",
    (_name, dismiss) => {
      render(
        <GroupLines
          activeGroupId={null}
          groups={model.groups}
          jumpToGroup={() => {}}
        />,
      );
      const line = screen.getByRole("button", { name: firstName });
      startColdCalloutTimers();

      fireEvent.pointerEnter(line, { pointerType: "mouse" });
      focusByKeyboard(line);
      expect(screen.getByRole("tooltip").textContent).toContain(firstName);
      dismiss(line);
      act(() => {
        vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
      });

      expect(screen.queryByRole("tooltip")).toBeNull();
    },
  );

  it("opens nothing when Escape meets a hover still counting", () => {
    render(
      <GroupLines
        activeGroupId={null}
        groups={model.groups}
        jumpToGroup={() => {}}
      />,
    );
    const line = screen.getByRole("button", { name: firstName });
    startColdCalloutTimers();

    fireEvent.pointerEnter(line, { pointerType: "mouse" });
    fireEvent.keyDown(line, { key: "Escape" });
    act(() => {
      vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    });

    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("opens no callout after a click on a line the mouse just reached", () => {
    const jumpToGroup = vi.fn();
    render(
      <GroupLines
        activeGroupId={null}
        groups={model.groups}
        jumpToGroup={jumpToGroup}
      />,
    );
    const line = screen.getByRole("button", { name: firstName });
    startColdCalloutTimers();

    fireEvent.pointerEnter(line, { pointerType: "mouse" });
    fireEvent.click(line);
    act(() => {
      vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
    });

    expect(jumpToGroup).toHaveBeenCalledOnce();
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("names the next line at once while a callout is still up", () => {
    const next = { ...first, id: "next-group", index: first.index + 1 };
    render(
      <GroupLines
        activeGroupId={null}
        groups={[first, next]}
        jumpToGroup={() => {}}
      />,
    );
    const [line, nextLine] = screen.getAllByRole("button");
    if (line === undefined || nextLine === undefined) {
      throw new Error("expected two lines");
    }
    startColdCalloutTimers();
    restMouseOn(line);
    expect(screen.getByRole("tooltip").textContent).toContain("Group 1 · ");

    fireEvent.pointerLeave(line, { pointerType: "mouse" });
    fireEvent.pointerEnter(nextLine, { pointerType: "mouse" });

    expect(screen.getByRole("tooltip").textContent).toContain("Group 2 · ");
  });
});
