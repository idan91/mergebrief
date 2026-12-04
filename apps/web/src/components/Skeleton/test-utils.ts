import {
  FORCED_COLORS_MEDIA,
  readDeclarations,
  type CompiledRule,
} from "@web/test/compiled-css";

const BAR_SELECTOR = /(::after|::before|\.wrap)$/;

/** The rules that paint a bar: a pseudo-element or a wrapped line drawn by `background` alone. */
export function readBarSelectors(rules: readonly CompiledRule[]): string[] {
  return rules
    .filter(
      (rule) =>
        rule.media === undefined &&
        rule.container === undefined &&
        rule.declarations.has("background"),
    )
    .map((rule) => rule.selectors.join(", "))
    .filter((selector) => BAR_SELECTOR.test(selector));
}

/** What a bar's rule paints once forced colours drop its own fill. */
export function readForcedInk(
  rules: readonly CompiledRule[],
  selector: string,
): string | undefined {
  const forced = readDeclarations(rules, selector, FORCED_COLORS_MEDIA);
  return forced.get("background");
}
