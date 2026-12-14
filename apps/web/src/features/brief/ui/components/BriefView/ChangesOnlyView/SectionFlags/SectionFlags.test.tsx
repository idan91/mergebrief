// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { it, expect, vi } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import { briefFixture } from "@web/features/brief/test-utils";
import {
  buildBriefViewModel,
  isAttributedGroupView,
} from "@web/features/brief/model/utils/view-model";
import { SectionFlags } from ".";

const posture = vi.hoisted(() => ({
  flagsReadOnly: true,
  flagsReadOnlyReason: "",
  dispositions: {},
  selectedFlagSet: new Set<string>(),
  toggleRiskGroup: vi.fn(),
  reopenFlag: vi.fn(),
}));
vi.mock("@web/features/brief/ui/hooks/useFlagSurface", () => ({
  useFlagSurface: () => posture,
}));

it.each(["author", "lock"])(
  "keeps the %s reason on disabled flags in Changes only",
  (which) => {
    const model = buildBriefViewModel(briefFixture);
    const group = model.groups.find(isAttributedGroupView);
    if (!group) {
      throw new Error("Expected an attributed group");
    }

    const reason =
      which === "author"
        ? appI18n.t("brief.group.draftFlags")
        : "Select the current revision first.";
    posture.flagsReadOnlyReason = reason;
    render(
      <SectionFlags
        group={group}
        flags={model.flags}
        regions={briefFixture.chunks}
        chunks={briefFixture.chunks}
        jumpToChunk={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("region", { name: /risk surface/i }).textContent,
    ).toContain(reason);
    expect(screen.getByRole("checkbox").hasAttribute("disabled")).toBe(true);
  },
);
