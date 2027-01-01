// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { useTranslation } from "react-i18next";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ServedCatalogPart } from "./catalog-parts/types";
import { LOCALE_STORAGE_KEY } from "./locale";
import {
  activeLocale,
  addCatalogPart,
  appI18n,
  changeLocale,
  englishI18n,
  I18nProvider,
} from "./I18nProvider";

function CatalogProbe() {
  const { t } = useTranslation();
  return <span>{t("errors.not-found")}</span>;
}

describe("I18nProvider", () => {
  beforeEach(() => {
    document.documentElement.lang = "";
  });

  afterEach(async () => {
    cleanup();
    window.localStorage.clear();
    await changeLocale("en");
  });

  it("stamps <html lang> with the rendered locale on mount", async () => {
    render(
      <I18nProvider>
        <CatalogProbe />
      </I18nProvider>,
    );
    await waitFor(() => expect(document.documentElement.lang).toBe("en"));
  });

  it("keeps the server render in English when a browser locale is stored", () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "pseudo");
    const html = renderToString(
      <I18nProvider>
        <CatalogProbe />
      </I18nProvider>,
    );
    expect(html).toContain("not found");
    expect(html).not.toContain("ñóŧ fóúñð");
  });

  it("changeLocale switches, persists, and restamps lang", async () => {
    render(
      <I18nProvider>
        <CatalogProbe />
      </I18nProvider>,
    );
    await changeLocale("fr");
    expect(activeLocale()).toBe("fr");
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("fr");
    expect(document.documentElement.lang).toBe("en");
    // No fr catalog ships, so the chain falls back to the en template.
    expect(screen.getByText("not found")).toBeDefined();
  });

  it("applies a stored locale after the provider mounts", async () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "pseudo");
    render(
      <I18nProvider>
        <CatalogProbe />
      </I18nProvider>,
    );
    expect(await screen.findByText(/ñóŧ fóúñð/)).toBeDefined();
    expect(document.documentElement.lang).toBe("en");
  });

  it("adds a page's part of the catalog once, and keeps what is there", () => {
    const part: ServedCatalogPart = {
      id: "catalog-part/probe",
      textByLocale: {
        en: { errors: { "not-found": "gone" }, probe: { added: "Added" } },
      },
    };

    addCatalogPart(part);
    addCatalogPart(part);

    expect(appI18n.getResource("en", "translation", "probe.added")).toBe(
      "Added",
    );
    expect(appI18n.t("errors.not-found")).toBe("not found");
  });

  it("keeps the text that leaves the app in English under another locale", async () => {
    await changeLocale("pseudo");

    expect(appI18n.t("errors.not-found")).not.toBe("not found");
    expect(englishI18n.t("errors.not-found")).toBe("not found");
  });

  it("resolves on the English instance a part added after it was made", async () => {
    const lateEnglish: ServedCatalogPart = {
      id: "catalog-part/late-english",
      textByLocale: { en: { lateProbe: { label: "Late label" } } },
    };

    addCatalogPart(lateEnglish);
    await changeLocale("pseudo");

    expect(englishI18n.language).toBe("en");
    expect(englishI18n.exists("lateProbe.label")).toBe(true);
    expect(
      englishI18n.getResource("en", "translation", "lateProbe.label"),
    ).toBe("Late label");
  });

  it("renders a second locale's part and falls back to English past it", async () => {
    const partlyGerman: ServedCatalogPart = {
      id: "catalog-part/partly-german",
      textByLocale: {
        en: {},
        de: { errors: { "not-found": "nicht gefunden" } },
      },
    };

    addCatalogPart(partlyGerman);
    await changeLocale("de");

    expect(appI18n.t("errors.not-found")).toBe("nicht gefunden");
    expect(appI18n.t("shell.settingsHeading")).toBe(
      englishI18n.t("shell.settingsHeading"),
    );
    expect(englishI18n.t("errors.not-found")).toBe("not found");
  });

  it("settles on a chosen locale once a late part brings its first text", async () => {
    const lateDutch: ServedCatalogPart = {
      id: "catalog-part/late-dutch",
      textByLocale: {
        en: {},
        nl: { errors: { "not-found": "niet gevonden" } },
      },
    };

    await changeLocale("nl");
    expect(appI18n.resolvedLanguage).toBe("en");
    expect(document.documentElement.lang).toBe("en");

    addCatalogPart(lateDutch);

    expect(appI18n.resolvedLanguage).toBe("nl");
    await waitFor(() => expect(document.documentElement.lang).toBe("nl"));
    expect(appI18n.t("errors.not-found")).toBe("niet gevonden");
  });
});
