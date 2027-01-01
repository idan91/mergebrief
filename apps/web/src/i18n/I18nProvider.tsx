// The app's i18next binding. ONE instance per module graph: the server
// renders en only (no per-request locale state), and the client's first render
// does the same. The persisted/browser locale applies after hydration, so a
// future non-en catalog cannot make the server and hydration trees diverge.
import { createI18nFrom } from "i18n";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { I18nextProvider, setI18n } from "react-i18next";
import rootPart from "virtual:catalog-part/root";

import type {
  CatalogPartId,
  CatalogTree,
  ServedCatalogPart,
} from "./catalog-parts/types";
import { persistLocale, renderedLocale, resolveInitialLocale } from "./locale";

const ENGLISH_LOCALE = "en";
const CATALOG_NAMESPACE = "translation";

function buildRootResources(): Record<string, Record<string, CatalogTree>> {
  const resources: Record<string, Record<string, CatalogTree>> = {};
  for (const [locale, text] of Object.entries(rootPart.textByLocale)) {
    resources[locale] = { [CATALOG_NAMESPACE]: text };
  }
  return resources;
}

/**
 * THE instance, exported so tests build expectations from the same catalog
 * the app renders (never a second `createI18n`). Also registered as
 * react-i18next's default so hooks resolve it in bare-rendered subtrees. It
 * starts with the part of the catalog every page reads, in every locale the
 * i18n package holds; a page's part adds itself through `addCatalogPart` as
 * its module loads. A key a locale lacks falls back to English.
 */
export const appI18n = createI18nFrom(buildRootResources(), {
  locale: ENGLISH_LOCALE,
});
setI18n(appI18n);

const addedPartIds = new Set<CatalogPartId>();

/**
 * Adds one page's part of the catalog to THE instance, in every locale the
 * part carries; a part already there is left alone. i18next settles the
 * resolved language when the language is set, never when text arrives, so a
 * part that brings the first text of a locale the reader's choice tries ahead
 * of the settled one sets the language again.
 */
export function addCatalogPart(part: ServedCatalogPart): void {
  if (addedPartIds.has(part.id)) {
    return;
  }
  addedPartIds.add(part.id);
  const settledLocale = appI18n.resolvedLanguage ?? ENGLISH_LOCALE;
  const settledAt = appI18n.languages.indexOf(settledLocale);
  const triedFirst = appI18n.languages.slice(0, Math.max(settledAt, 0));
  const bringsFirstText = triedFirst.some(
    (locale) => Object.keys(part.textByLocale[locale] ?? {}).length > 0,
  );
  for (const [locale, text] of Object.entries(part.textByLocale)) {
    appI18n.addResourceBundle(locale, CATALOG_NAMESPACE, text, true);
  }
  if (bringsFirstText) {
    void applyLocale(appI18n.language);
  }
}

/**
 * English whatever locale the reader picked, over the same catalog: for text
 * that leaves the app, such as a comment posted to GitHub.
 */
export const englishI18n = appI18n.cloneInstance({ lng: ENGLISH_LOCALE });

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
