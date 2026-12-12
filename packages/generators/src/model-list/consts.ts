/** The most pages one list follows: a provider that never ends its list cannot hold a job. */
export const MODEL_LIST_MAX_PAGES = 20;

/** The most models Anthropic answers in one page. */
export const ANTHROPIC_PAGE_LIMIT = 1000;

export const NOT_FOUND_STATUS = 404;

export const METHOD_NOT_ALLOWED_STATUS = 405;

/** How many models lead OpenRouter's stored list: the first of its top-weekly order. */
export const OPENROUTER_LEAD_COUNT = 10;

export const MS_PER_SECOND = 1000;

/** The last millisecond of the year 9999: a time past it is a provider's mistake, such as milliseconds sent as seconds. */
export const LATEST_KNOWN_TIME_MS = 253_402_300_799_999;

/** The most characters of an id, a name or a line the store keeps; a provider's own are far shorter. */
export const STORED_MODEL_TEXT_MAX_LENGTH = 256;

/** The most models stored for one provider: several times the longest real list, so a gateway cannot fill the table. */
export const STORED_MODELS_MAX = 5000;

/**
 * How long one call to a provider may take. The SDKs wait ten minutes by
 * default, and the check runs beside generations, so a host that never
 * answers would hold a slot that long.
 */
export const MODEL_LIST_TIMEOUT_MS = 15_000;
