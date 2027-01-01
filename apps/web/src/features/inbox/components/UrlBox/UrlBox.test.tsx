// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import { RequestBounds } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeSingleKeyShortcutsOn } from "@web/utils/single-key-shortcuts";
import { renderInRouter } from "../../../../test/router";
import { UrlBox } from ".";

const fetchMock = vi.fn<typeof fetch>();
const BRIEF_PATH = "/repos/$repoId/pulls/$prNumber";

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  writeSingleKeyShortcutsOn(true);
});

describe("UrlBox", () => {
  it("opens on U and keeps the unfinished URL across Escape", async () => {
    await renderInRouter(<UrlBox toolbar />);
    const trigger = screen.getByRole("button", { name: "New brief" });
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.keyDown(window, { key: "u" });
    const field = await screen.findByRole("textbox", {
      name: "Pull request URL",
    });
    await waitFor(() => expect(document.activeElement).toBe(field));
    const url = "https://github.com/o/r/pull/7";
    fireEvent.change(field, { target: { value: url } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    fireEvent.click(trigger);
    const reopened = await screen.findByRole("textbox", {
      name: "Pull request URL",
    });
    expect((reopened as HTMLInputElement).value).toBe(url);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(document.activeElement).toBe(trigger);
  });

  it("announces a refusal after dismissal without stealing focus", async () => {
    let refuse: (response: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        refuse = resolve;
      }),
    );
    await renderInRouter(<UrlBox toolbar />);
    const trigger = screen.getByRole("button", { name: "New brief" });
    fireEvent.click(trigger);
    const field = await screen.findByRole("textbox", {
      name: "Pull request URL",
    });
    fireEvent.change(field, { target: { value: "https://example.com/x" } });
    fireEvent.submit(field.closest("form")!);
    fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    await act(async () => {
      refuse(
        new Response(JSON.stringify({ code: "not-a-pr-url" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        }),
      );
    });
    expect(
      (
        await screen.findByText(/look like a GitHub pull request URL/)
      ).getAttribute("role"),
    ).toBe("status");
    expect(document.activeElement).toBe(trigger);
  });

  it("the U key focuses the field unless the viewer is typing", async () => {
    await renderInRouter(
      <>
        <UrlBox />
        <textarea aria-label="Other" />
      </>,
    );
    const field = screen.getByRole("textbox", { name: "Pull request URL" });

    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).not.toBe(field);
    fireEvent.keyDown(window, { key: "u" });
    expect(document.activeElement).toBe(field);

    const other = screen.getByRole("textbox", { name: "Other" });
    other.focus();
    fireEvent.keyDown(other, { key: "u" });
    expect(document.activeElement).toBe(other);
  });

  it("the U key focuses the field with Caps Lock on", async () => {
    await renderInRouter(<UrlBox />);
    const field = screen.getByRole("textbox", { name: "Pull request URL" });

    fireEvent.keyDown(window, { key: "U" });

    expect(document.activeElement).toBe(field);
  });

  it("leaves Alt+U to the browser", async () => {
    await renderInRouter(<UrlBox />);
    const field = screen.getByRole("textbox", { name: "Pull request URL" });

    const unhandled = fireEvent.keyDown(window, { key: "u", altKey: true });

    expect(unhandled).toBe(true);
    expect(document.activeElement).not.toBe(field);
  });

  it("leaves the U key alone with single-key shortcuts off", async () => {
    writeSingleKeyShortcutsOn(false);
    await renderInRouter(<UrlBox />);
    const field = screen.getByRole("textbox", { name: "Pull request URL" });

    fireEvent.keyDown(window, { key: "u" });

    expect(document.activeElement).not.toBe(field);
  });

  it("an empty field submits nothing on Enter", async () => {
    await renderInRouter(<UrlBox />);
    const field = screen.getByRole("textbox", { name: "Pull request URL" });

    await act(async () => {
      fireEvent.submit(field.closest("form")!);
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a refused URL lands in the alert line and the field comes back", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ code: "invalid-url" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    );
    await renderInRouter(<UrlBox />);
    const field = screen.getByRole("textbox", { name: "Pull request URL" });

    fireEvent.change(field, { target: { value: "https://example.com/x" } });
    await act(async () => {
      fireEvent.submit(field.closest("form")!);
    });

    expect(screen.getByRole("alert").textContent).not.toBe("");
    expect((field as HTMLInputElement).readOnly).toBe(false);
    expect((field as HTMLInputElement).value).toBe("https://example.com/x");
    expect(document.activeElement).toBe(field);
  });

  it("an accepted URL holds the field busy until the brief page takes over", async () => {
    let accept: (response: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        accept = resolve;
      }),
    );
    const { router } = await renderInRouter(<UrlBox />, undefined, [
      BRIEF_PATH,
    ]);
    const field = screen.getByRole("textbox", { name: "Pull request URL" });

    fireEvent.change(field, {
      target: { value: "https://github.com/o/r/pull/7" },
    });
    await act(async () => {
      fireEvent.submit(field.closest("form")!);
    });
    expect((field as HTMLInputElement).readOnly).toBe(true);
    expect(router.state.location.pathname).toBe("/");

    await act(async () => {
      accept(
        new Response(JSON.stringify({ repoId: "424242", prNumber: 7 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    });

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/repos/424242/pulls/7");
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.queryByRole("textbox", { name: "Pull request URL" }),
    ).toBeNull();
  });

  it("ties a refusal to the field it is about", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "invalid-url" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    );
    await renderInRouter(<UrlBox />);
    const field = screen.getByRole("textbox", { name: "Pull request URL" });
    expect(field.getAttribute("aria-invalid")).toBeNull();
    expect(field.getAttribute("aria-describedby")).toBeNull();

    fireEvent.change(field, { target: { value: "https://example.com/x" } });
    await act(async () => {
      fireEvent.submit(field.closest("form")!);
    });

    const alert = screen.getByRole("alert");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("aria-describedby")).toBe(alert.id);
    expect(alert.id).not.toBe("");
  });

  it("drops the refusal's tie to the field once a new submit starts", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "invalid-url" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockReturnValueOnce(new Promise<Response>(() => {}));
    await renderInRouter(<UrlBox />);
    const field = screen.getByRole("textbox", { name: "Pull request URL" });
    fireEvent.change(field, { target: { value: "https://example.com/x" } });
    await act(async () => {
      fireEvent.submit(field.closest("form")!);
    });
    expect(field.getAttribute("aria-invalid")).toBe("true");

    fireEvent.change(field, {
      target: { value: "https://github.com/o/r/pull/7" },
    });
    await act(async () => {
      fireEvent.submit(field.closest("form")!);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(field.getAttribute("aria-invalid")).toBeNull();
    expect(field.getAttribute("aria-describedby")).toBeNull();
  });

  it("refuses a URL past the server's bound before sending it", async () => {
    await renderInRouter(<UrlBox />);
    const field = screen.getByRole("textbox", { name: "Pull request URL" });
    const padding = "x".repeat(RequestBounds.GENERATE_URL_LENGTH);

    fireEvent.change(field, {
      target: { value: `https://github.com/o/r/pull/7?${padding}` },
    });
    await act(async () => {
      fireEvent.submit(field.closest("form")!);
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(
      "That URL is too long to be a pull request link. Paste the link from the pull request page.",
    );
    expect(document.activeElement).toBe(field);
  });
});
