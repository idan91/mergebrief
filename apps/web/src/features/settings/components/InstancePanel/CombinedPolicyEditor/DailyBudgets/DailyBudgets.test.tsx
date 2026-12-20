// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DISABLED_POLICY } from "../consts";
import type { PolicyDraft } from "../types";
import { DailyBudgets } from ".";

const daily = {
  ...DISABLED_POLICY.daily,
  instance: { runs: 10, tokens: 32000, micros: 1230000 },
  repository: { runs: 8, tokens: 22000, micros: 1 },
  caller: { runs: 5, tokens: 9000, micros: 123456 },
};

function mountBudgets(initial: PolicyDraft["daily"], unpriced = false) {
  const change = vi.fn((next: PolicyDraft["daily"]) => {
    view.rerender(
      <DailyBudgets daily={next} onChange={change} unpriced={unpriced} />,
    );
  });
  const view = render(
    <DailyBudgets daily={initial} onChange={change} unpriced={unpriced} />,
  );
  return change;
}

function getField(scope: string, label: string) {
  const group = screen.getByRole("group", { name: scope });
  return within(group).getByLabelText<HTMLInputElement>(label);
}

it("round-trips decimal costs exactly without changing the other budgets", () => {
  const change = mountBudgets(daily);
  const cost = getField("Whole instance", "Cost");
  expect(cost.value).toBe("1.23");
  expect(cost.inputMode).toBe("decimal");

  fireEvent.change(cost, { target: { value: "9007199254.740991" } });
  expect(change).toHaveBeenLastCalledWith({
    ...daily,
    instance: { ...daily.instance, micros: Number.MAX_SAFE_INTEGER },
  });
  fireEvent.blur(cost);
  expect(cost.value).toBe("9007199254.740991");

  fireEvent.change(cost, { target: { value: "1.23" } });
  expect(change).toHaveBeenLastCalledWith(daily);
});

it("keeps the decimal separator and trailing zeros while typing", () => {
  const change = mountBudgets(daily);
  const cost = getField("Whole instance", "Cost");
  fireEvent.focus(cost);
  for (const value of ["2", "2.", "2.0", "2.01", "2.010"]) {
    fireEvent.change(cost, { target: { value } });
    expect(cost.value).toBe(value);
  }
  expect(change).toHaveBeenLastCalledWith({
    ...daily,
    instance: { ...daily.instance, micros: 2010000 },
  });
  fireEvent.blur(cost);
  expect(cost.value).toBe("2.01");
});

it("keeps invalid amounts in the draft and explains how to fix each field", () => {
  const change = mountBudgets(daily);
  const runs = getField("Whole instance", "Runs");
  const tokens = getField("Whole instance", "Tokens");
  const cost = getField("Whole instance", "Cost");
  fireEvent.change(runs, { target: { value: "-1" } });
  fireEvent.change(tokens, { target: { value: "1.5" } });
  fireEvent.change(cost, { target: { value: "0.0000001" } });
  expect(change).toHaveBeenLastCalledWith({
    ...daily,
    instance: { runs: "-1", tokens: "1.5", micros: "0.0000001" },
  });
  for (const field of [runs, tokens, cost]) {
    expect(field.getAttribute("aria-invalid")).toBe("true");
  }
  expect(screen.getAllByText(/whole number/)).toHaveLength(2);
  expect(screen.getByText(/6 decimal places/)).toBeDefined();
});

it("copies the instance allowance once and leaves later edits independent", () => {
  const change = mountBudgets(daily);
  expect(screen.getAllByRole("textbox")).toHaveLength(3);
  const apply = screen.getByRole("button", {
    name: "Apply to all five budgets",
  });
  apply.focus();
  fireEvent.click(apply);
  expect(document.activeElement).toBe(apply);
  const copied = {
    instance: daily.instance,
    repository: daily.instance,
    caller: daily.instance,
    pullRequest: daily.instance,
    provider: daily.instance,
  };
  expect(change).toHaveBeenCalledExactlyOnceWith(copied);
  expect(screen.getByRole("status").textContent).toContain(
    "All five budgets match",
  );

  fireEvent.change(getField("Whole instance", "Runs"), {
    target: { value: "25" },
  });
  expect(change).toHaveBeenLastCalledWith({
    ...copied,
    instance: { ...daily.instance, runs: 25 },
  });
  fireEvent.change(getField("Whole instance", "Cost"), {
    target: { value: "" },
  });
  expect(apply.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(apply);
  expect(change).toHaveBeenCalledTimes(3);
});

it("identifies zero limits even when advanced limits are collapsed", () => {
  const change = mountBudgets(daily);
  expect(screen.getByText(/00:00 UTC/)).toBeDefined();
  const status = screen.getByRole("status");
  expect(status.textContent).toContain("Each pull request and Each provider");
  const advanced = screen.getByRole("button", { name: "Advanced limits" });
  advanced.focus();
  fireEvent.click(advanced);
  expect(advanced.getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(advanced);
  expect(getField("Each repository", "Cost").value).toBe("0.000001");
  expect(getField("Each caller", "Tokens").value).toBe("9000");
  expect(getField("Each pull request", "Runs").value).toBe("0");
  expect(getField("Each provider", "Cost").value).toBe("0");
  expect(change).not.toHaveBeenCalled();

  fireEvent.change(getField("Each caller", "Cost"), { target: { value: "0" } });
  expect(change).toHaveBeenCalledExactlyOnceWith({
    ...daily,
    caller: { ...daily.caller, micros: 0 },
  });
  fireEvent.click(advanced);
  expect(advanced.getAttribute("aria-expanded")).toBe("false");
  expect(status.textContent).toContain("Each caller");
  expect(status.textContent).not.toContain("Each repository");
});

it("copies only runs and tokens on an unpriced subscription", () => {
  const change = mountBudgets(daily, true);
  fireEvent.click(screen.getByRole("button", { name: "Advanced limits" }));
  expect(screen.queryByLabelText("Cost")).toBeNull();
  const apply = screen.getByRole("button", {
    name: "Apply to all five budgets",
  });
  fireEvent.click(apply);
  expect(change).toHaveBeenLastCalledWith({
    instance: daily.instance,
    repository: { ...daily.instance, micros: 1 },
    caller: { ...daily.instance, micros: 123456 },
    provider: { ...daily.instance, micros: 0 },
    pullRequest: { ...daily.instance, micros: 0 },
  });
  expect(screen.getByRole("status").textContent).toContain(
    "All five budgets match.",
  );
  expect(apply.getAttribute("aria-disabled")).toBe("true");
});

it("points back to unfinished advanced limits after closing them", () => {
  mountBudgets(daily);
  const advanced = screen.getByRole("button", { name: "Advanced limits" });
  fireEvent.click(advanced);
  fireEvent.change(getField("Each caller", "Tokens"), {
    target: { value: "" },
  });
  fireEvent.click(advanced);
  expect(screen.getByRole("status").textContent).toContain(
    "Check advanced limits",
  );
  fireEvent.click(advanced);
  const field = getField("Each caller", "Tokens");
  expect(field.value).toBe("");
  expect(field.getAttribute("aria-invalid")).toBe("true");
});

it("explains overflow without showing a long numeric bound", () => {
  mountBudgets(daily);
  fireEvent.change(getField("Whole instance", "Cost"), {
    target: { value: "9007199254.740992" },
  });
  expect(screen.getByText("Enter a smaller value.")).toBeDefined();
});
