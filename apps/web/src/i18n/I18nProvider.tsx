// The app's i18next binding. ONE instance per module graph: the server
// renders en only (no per-request locale state), and the client's first render
// does the same. The persisted/browser locale applies after hydration, so a
// future non-en catalog cannot make the server and hydration trees diverge.
import { createI18nFrom } from "i18n";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { I18nextProvider, setI18n } from "react-i18next";
import rootPart from "virtual:catalog-part/root";

import type { CatalogPartId, ServedCatalogPart } from "./catalog-parts/types";
import { persistLocale, renderedLocale, resolveInitialLocale } from "./locale";

const CATALOG_LOCALE = "en";
const CATALOG_NAMESPACE = "translation";

/**
 * THE instance, exported so tests build expectations from the same catalog
 * the app renders (never a second `createI18n`). Also registered as
 * react-i18next's default so hooks resolve it in bare-rendered subtrees. It
 * starts with the part of the catalog every page reads; a page adds its own
 * through `addCatalogPart` before it renders.
 */
export const appI18n = createI18nFrom(
  { [CATALOG_LOCALE]: { [CATALOG_NAMESPACE]: rootPart.text } },
  { locale: CATALOG_LOCALE },
);
setI18n(appI18n);

const addedPartIds = new Set<CatalogPartId>();

/** Adds one page's part of the English catalog to THE instance; a part already there is left alone. */
export function addCatalogPart(part: ServedCatalogPart): void {
  if (addedPartIds.has(part.id)) {
    return;
  }
  addedPartIds.add(part.id);
  appI18n.addResourceBundle(CATALOG_LOCALE, CATALOG_NAMESPACE, part.text, true);
}

/**
 * English whatever locale the reader picked, over the same catalog: for text
 * that leaves the app, such as a comment posted to GitHub.
 */
export const englishI18n = appI18n.cloneInstance({ lng: CATALOG_LOCALE });

export interface I18nProviderProps {
  readonly children: ReactNode;
}

export function I18nProvider({ children }: I18nProviderProps) {
  useEffect(() => {
    void applyLocale(resolveInitialLocale());
  }, []);
  return <I18nextProvider i18n={appI18n}>{children}</I18nextProvider>;
}

async function applyLocale(locale: string): Promise<void> {
  await appI18n.changeLanguage(locale);
  if (typeof document !== "undefined") {
    document.documentElement.lang = renderedLocale(appI18n.resolvedLanguage);
  }
}

/** The picker's one entry point: switch, persist, and stamp <html lang>. */
export async function changeLocale(locale: string): Promise<void> {
  await applyLocale(locale);
  persistLocale(locale);
}

/**
 * The active locale (the fallback chain may render a broader one).
 * NON-REACTIVE: a component rendering it must subscribe via
 * `useTranslation().i18n.language` instead.
 */
export function activeLocale(): string {
  return appI18n.language;
}
