/**
 * On a read, the caller asks again by itself, so the api may give up on
 * GitHub early. On the answer, the api did and asking again soon is of use.
 */
export const QUICK_ANSWER_HEADER = "mergebrief-quick-answer";
