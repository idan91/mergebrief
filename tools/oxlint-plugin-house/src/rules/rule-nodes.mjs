/**
 * @param {unknown} value
 * @returns {value is import("../types").RuleNode}
 */
export function isRuleNode(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string"
  );
}
