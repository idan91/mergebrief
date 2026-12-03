import { useTranslation } from "react-i18next";

export function sumTwice(values: readonly number[]): number {
  let total = 0;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index] ?? 0;
    total += value;
  }
  const { length: count } = values;
  try {
    return total * 2 + count;
  } catch (error) {
    throw error;
  }
}

export function useSummaryLabel(): string {
  const { t } = useTranslation();
  return t("brief.summary.label");
}
