import { InstanceConfigKeys } from "types";
import { describe, expect, it } from "vitest";

import { ConfigRowLayouts } from "../ConfigRow/types";
import { InstanceEditors, type InstanceGroup } from "../types";
import { resolveRowsLayout } from "./utils";

const ATTACHMENTS: InstanceGroup = {
  id: "attachments",
  headingKey: "instance.groups.attachments",
  editor: InstanceEditors.ATTACHMENTS,
  keys: [InstanceConfigKeys.ATTACHMENT_FILES],
};

describe("resolveRowsLayout", () => {
  it("lays the attachment limits out as figures", () => {
    expect(resolveRowsLayout(ATTACHMENTS)).toBe(ConfigRowLayouts.FIGURE);
  });

  it("keeps a group with another editor in lines, whatever its labels say", () => {
    const links: InstanceGroup = {
      ...ATTACHMENTS,
      id: "links",
      editor: InstanceEditors.LINK_FETCH,
    };

    expect(resolveRowsLayout(links)).toBe(ConfigRowLayouts.LINE);
  });

  it("keeps a group with no editor in lines", () => {
    const { editor: _editor, ...plain } = ATTACHMENTS;

    expect(resolveRowsLayout(plain)).toBe(ConfigRowLayouts.LINE);
  });
});
