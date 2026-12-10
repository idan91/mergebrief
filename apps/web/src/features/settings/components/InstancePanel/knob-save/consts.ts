export const MS_PER_SECOND = 1000;
/** A timer's field takes seconds to the millisecond, so three decimals at most. */
export const TIMER_DECIMALS = 3;

export const WHOLE_NUMBER = /^\d+$/;
export const PLAIN_DECIMAL = /^(\d+\.?\d*|\.\d+)$/;
/** Seconds as digits, with an optional fraction after a point. */
export const SECONDS_TEXT = /^(\d*)(?:\.(\d*))?$/;
export const NONZERO_DIGIT = /[1-9]/;
