export const COST_PRECISION = 6;

export function formatCost(micros: number): string {
  const digits = String(micros).padStart(COST_PRECISION + 1, "0");
  const whole = digits.slice(0, -COST_PRECISION);
  const fraction = digits.slice(-COST_PRECISION).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}
