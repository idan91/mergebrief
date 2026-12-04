// @vitest-environment jsdom
import { I18nextProvider } from "react-i18next";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  readSingleKeyShortcutsOn,
  writeSingleKeyShortcutsOn,
} from "@web/utils/single-key-shortcuts";

import { appI18n } from "../../i18n/I18nProvider";
import { ShortcutsModal, type ShortcutSection } from ".";

const SECTIONS: ShortcutSection[] = [
  {
    id: "list",
    headingKey: "home.shortcuts.sectionList",
    shortcuts: [
      { keys: ["Enter"], descriptionKey: "home.shortcuts.openRow" },
      {
        keys: ["Shift", "?"],
        descriptionKey: "home.shortcuts.toggleShortcuts",
      },
    ],
  },
];

function renderOpenModal(close = vi.fn()) {
  render(
    <I18nextProvider i18n={appI18n}>
      <ShortcutsModal close={close} open sections={SECTIONS} />
    </I18nextProvider>,
  );
  return close;
}

function readSectionKeys(heading: HTMLElement): string[] {
  const section = heading.closest("section");
  const caps = section?.querySelectorAll("kbd") ?? [];
  return [...caps].map((cap) => cap.textContent);
}

describe("ShortcutsModal", () => {
  it("lists the sections it is handed, then the marks", () => {
    renderOpenModal();
    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    expect(dialog.querySelector("h2")?.textContent).toBe("Keyboard shortcuts");
    const headings = screen.getAllByRole("heading", { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      "Briefs",
      "Marks",
    ]);
    expect(
      readSectionKeys(screen.getByRole("heading", { name: "Briefs" })),
    ).toEqual(["Enter", "Shift", "?"]);
  });

  it("closes from the Close button", () => {
    const close = renderOpenModal();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("ShortcutsModal single-key switch", () => {
  afterEach(() => {
    writeSingleKeyShortcutsOn(true);
  });

  it("starts ticked and turns the single-key shortcuts off and on", () => {
    renderOpenModal();
    const toggle = screen.getByRole("checkbox", {
      name: "Letter and symbol shortcuts",
    });
    expect(toggle).toHaveProperty("checked", true);

    fireEvent.click(toggle);
    const offAfterClick = readSingleKeyShortcutsOn();
    fireEvent.click(toggle);

    expect(offAfterClick).toBe(false);
    expect(readSingleKeyShortcutsOn()).toBe(true);
    expect(toggle).toHaveProperty("checked", true);
  });

  it("describes the switch by the hint under it", () => {
    renderOpenModal();
    const toggle = screen.getByRole("checkbox", {
      name: "Letter and symbol shortcuts",
    });

    const hintId = toggle.getAttribute("aria-describedby") ?? "";
    const hint = document.getElementById(hintId);

    const states = [...(hint?.querySelectorAll("dt, dd") ?? [])];

    expect(states.map((state) => state.textContent)).toEqual([
      "On",
      "The keys listed below run their shortcuts.",
      "Off",
      "Only Esc, Enter and the arrow keys respond.",
    ]);
  });

  it("dims a letter or symbol binding while off, never a named key's", () => {
    writeSingleKeyShortcutsOn(false);
    renderOpenModal();

    const enter = screen.getByText("Enter").closest("div");
    const question = screen.getByText("?").closest("div");

    expect(question?.dataset["state"]).toBe("off");
    expect(enter?.hasAttribute("data-state")).toBe(false);
  });

  it("draws an off binding's key caps as off, never a named key's", () => {
    writeSingleKeyShortcutsOn(false);
    renderOpenModal();

    expect(screen.getByText("?").dataset["state"]).toBe("off");
    expect(screen.getByText("Enter").hasAttribute("data-state")).toBe(false);
  });

  it("dims no binding while the switch is on", () => {
    renderOpenModal();

    expect(document.querySelectorAll("[data-state='off']")).toHaveLength(0);
  });

  it("shows a choice made before it opened", () => {
    writeSingleKeyShortcutsOn(false);
    renderOpenModal();

    const toggle = screen.getByRole("checkbox", {
      name: "Letter and symbol shortcuts",
    });
    expect(toggle).toHaveProperty("checked", false);
  });
});
