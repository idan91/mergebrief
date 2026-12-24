import type en from "./locales/en.json";
import type { Catalog } from "./catalog.generated";

// Typed keys for every consumer: an unknown catalog key fails to compile.
// The barrel's type-only re-export pulls this augmentation into any program
// that imports the package. JSON imports widen values to `string`, so
// Parameterized leaves are literal-preserved by the generated Catalog type,
// so i18next also infers replacement names and formatted value types.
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
