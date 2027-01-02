import type en from "./locales/en.json";
import type { Catalog } from "./catalog.generated";

// The barrel's type-only re-export pulls this augmentation into every program that
// imports the package. A JSON import widens values to `string`, so the generated
// Catalog keeps parameterized leaves literal and i18next can infer their values.
declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: { translation: Catalog };
    strictKeyChecks: true;
    returnNull: false;
  }
}

type PluralBase<K extends string> = K extends `${infer Base}_one`
  ? Base
  : K extends `${infer Base}_other`
    ? Base
    : K;

// A `_inline` variant is never a `TranslationKey`: a call site names it in full.
type ContextBase<K extends string> = K extends `${infer Base}_inline`
  ? Base
  : K;

type DottedLeaves<Tree, Prefix extends string = ""> = {
  [K in keyof Tree & string]: Tree[K] extends string
    ? `${Prefix}${ContextBase<PluralBase<K>>}`
    : DottedLeaves<Tree[K], `${Prefix}${K}.`>;
}[keyof Tree & string];

/** Every catalog key, dotted, plural and context suffixes collapsed to their base key. */
export type TranslationKey = DottedLeaves<typeof en>;
