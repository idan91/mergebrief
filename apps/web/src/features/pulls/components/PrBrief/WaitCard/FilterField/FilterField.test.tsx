// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { I18nProvider } from "../../../../../../i18n/I18nProvider";
import { FilterField } from ".";

afterEach(cleanup);

function renderField(disabled: boolean) {
  const onChange = vi.fn<(text: string) => void>();
  const fieldRef = createRef<HTMLInputElement>();
  render(
    <I18nProvider>
      <FilterField
        disabled={disabled}
        fieldRef={fieldRef}
        onChange={onChange}
        value="src/"
      />
    </I18nProvider>,
  );
  const field = screen.getByRole("searchbox", { name: "Filter files" });
  field.focus();
  return { field, onChange };
}

describe("FilterField", () => {
  it("empties on Escape and keeps focus", () => {
    const { field, onChange } = renderField(false);

    fireEvent.keyDown(field, { key: "Escape" });

    expect(onChange).toHaveBeenCalledWith("");
    expect(document.activeElement).toBe(field);
  });

  it("keeps its text on Escape while unavailable, and lets focus go", () => {
    const { field, onChange } = renderField(true);

    fireEvent.keyDown(field, { key: "Escape" });

    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });
});
