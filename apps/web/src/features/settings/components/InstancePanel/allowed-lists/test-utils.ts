import { fireEvent, screen, within } from "@testing-library/react";
import { SETTINGS_PASSPHRASE_HEADER } from "contract";
import { expect } from "vitest";

import { readRequestUrl } from "@web/test/requests";
import { InstanceSectionIds } from "../../../types";
import { mountInstance } from "../value-save/test-utils";

export interface SentRequest {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
  /** The passphrase header as sent; absent when the request carried none. */
  readonly passphrase?: string | undefined;
}

export function readSentRequest(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): SentRequest {
  return {
    method: init?.method ?? "GET",
    url: readRequestUrl(input),
    body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    passphrase:
      new Headers(init?.headers).get(SETTINGS_PASSPHRASE_HEADER) ?? undefined,
  };
}

export function mountAccess(signedInMinutesAgo = 5): void {
  mountInstance(InstanceSectionIds.ACCESS, signedInMinutesAgo);
}

export async function enterPassphrase(
  passphrase: string,
): Promise<HTMLElement> {
  const dialog = await screen.findByRole("dialog", {
    name: "Enter the host passphrase to save",
  });
  const field = within(dialog).getByLabelText(/^Host passphrase$/);
  fireEvent.change(field, { target: { value: passphrase } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  return dialog;
}

/** A saved change is said in a status region a sighted Operator reads too. */
export function expectShown(line: HTMLElement): void {
  expect(line.getAttribute("role")).toBe("status");
  expect(line.classList.contains("sr-only")).toBe(false);
}

/** Presses a row's trash control and confirms the removal its dialog names. */
export function confirmRemoval(trash: HTMLElement): void {
  fireEvent.click(trash);
  const dialog = screen.getByRole("dialog", {
    name: /from the access list\?$/,
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: /^Remove (person|account)$/ }),
  );
}
