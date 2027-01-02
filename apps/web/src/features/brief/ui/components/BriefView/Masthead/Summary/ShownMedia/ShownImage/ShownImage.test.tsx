// @vitest-environment jsdom
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { render, screen } from "@testing-library/react";
import { buildAddressMediaKey, MediaKinds } from "brief-core/media";
import { expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";
import type { ImageStripEntry } from "../../../MediaStrip/types";
import { ShownImage } from ".";

const SOURCE = "https://cdn.test/shot.png";

function buildEntry(statedSize?: ImageStripEntry["statedSize"]) {
  const key = buildAddressMediaKey(SOURCE);
  if (key === undefined) {
    throw new Error("expected a media key");
  }
  const entry: ImageStripEntry = {
    kind: MediaKinds.IMAGE,
    key,
    source: SOURCE,
    alt: "Login",
  };
  return statedSize === undefined ? entry : { ...entry, statedSize };
}

function renderImage(entry: ImageStripEntry): HTMLElement {
  render(<ShownImage entry={entry} onOpen={() => undefined} />);
  return screen.getByRole("img", { name: "Login" });
}

it("holds the image's place from the size its tag states", () => {
  const image = renderImage(buildEntry({ width: 1512, height: 982 }));

  expect(image.getAttribute("width")).toBe("1512");
  expect(image.getAttribute("height")).toBe("982");
  expect(image.hasAttribute("data-sized")).toBe(true);
  expect(image.style.getPropertyValue("--shown-image-width")).toBe("1512px");
  expect(image.style.getPropertyValue("--shown-image-ratio")).toBe(
    "1512 / 982",
  );
});

it("leaves an image with no stated size to size itself once loaded", () => {
  const image = renderImage(buildEntry());

  expect(image.hasAttribute("width")).toBe(false);
  expect(image.hasAttribute("height")).toBe(false);
  expect(image.hasAttribute("data-sized")).toBe(false);
  expect(image.getAttribute("style")).toBeNull();
});

it("caps a held place at the image's own width and the height cap", () => {
  const path = join(
    dirname(fileURLToPath(import.meta.url)),
    "ShownImage.module.scss",
  );
  const rules = parseCompiledRules(compileStylesheet(path));
  const held = readDeclarations(rules, ".image[data-sized]");

  expect(held.get("inline-size")).toBe(
    "min(var(--shown-image-width) + 2px, var(--shown-media-max-height) * var(--shown-image-ratio))",
  );
  expect(held.get("aspect-ratio")).toBe("auto var(--shown-image-ratio)");
  expect(held.get("block-size")).toBe("auto");
});
