/** The narrowest a wrapped row's last line is drawn, so the wrap reads as one. */
export const MIN_TAIL_COLUMNS = 6;

/** The narrowest bar split into tokens; a narrower one draws as one. */
export const MIN_TOKENED_COLUMNS = 12;

/** The first token's width: the minimum plus a spread stepped by the row's seed. */
export const MIN_FIRST_TOKEN = 3;
export const FIRST_TOKEN_SPREAD = 4;

/** The second token's share of the bar: the minimum plus up to nine steps by seed. */
export const MIN_SECOND_TOKEN_SHARE = 0.28;
export const SECOND_TOKEN_SHARE_STEP = 0.02;
export const SECOND_TOKEN_STEPS = 10;
export const SECOND_TOKEN_SEED_STRIDE = 7;

/** The narrowest second token, and the fewest columns a third one keeps. */
export const MIN_SECOND_TOKEN = 4;
export const MIN_LAST_TOKEN = 3;
