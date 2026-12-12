import {
  LATEST_KNOWN_TIME_MS,
  METHOD_NOT_ALLOWED_STATUS,
  MODEL_LIST_MAX_PAGES,
  MS_PER_SECOND,
  NOT_FOUND_STATUS,
} from "./consts";

/** An SDK list page, as both provider SDKs shape one. */
interface SdkPage<Item> {
  readonly data: Item[];
  hasNextPage(): boolean;
  getNextPage(): Promise<SdkPage<Item>>;
}

/** Every item of a paged SDK list, following pages up to `MODEL_LIST_MAX_PAGES`. */
export async function collectPages<Item>(
  first: SdkPage<Item>,
): Promise<Item[]> {
  const items = [...first.data];
  let page = first;
  for (
    let fetched = 1;
    page.hasNextPage() && fetched < MODEL_LIST_MAX_PAGES;
    fetched += 1
  ) {
    page = await page.getNextPage();
    items.push(...page.data);
  }
  return items;
}

/**
 * Whether an answer is a model: an object that names its id. A host that
 * answers 200 with a page of its own has no such answer, so it proves no key.
 */
export function isIdentifiedModel(value: unknown): value is { id: string } {
  const isObject = typeof value === "object" && value !== null;
  return isObject && typeof Reflect.get(value, "id") === "string";
}

/** Whether a provider answered a lookup by id with 404: the key cannot use that model. */
export function isNotFound(error: unknown): boolean {
  const isObject = typeof error === "object" && error !== null;
  return isObject && Reflect.get(error, "status") === NOT_FOUND_STATUS;
}

/** Whether a host answered its model list with 404 or 405: it has no such list to serve. */
export function isMissingModelList(error: unknown): boolean {
  if (isNotFound(error)) {
    return true;
  }
  const isObject = typeof error === "object" && error !== null;
  return isObject && Reflect.get(error, "status") === METHOD_NOT_ALLOWED_STATUS;
}

/** Run a lookup by id: true when it answers a model, false on a 404, any other failure thrown. */
export async function answersById(
  lookUp: () => Promise<unknown>,
): Promise<boolean> {
  try {
    return isIdentifiedModel(await lookUp());
  } catch (error) {
    if (isNotFound(error)) {
      return false;
    }
    throw error;
  }
}

/**
 * A provider's time as ISO 8601: a date string, or Unix seconds. Absent for
 * a value that names no time, the Unix epoch included, which a provider
 * sends for a release date it does not know.
 */
export function readIsoTime(raw: unknown): string | undefined {
  const isSeconds = typeof raw === "number";
  if (!isSeconds && typeof raw !== "string") {
    return undefined;
  }
  const time = isSeconds ? raw * MS_PER_SECOND : Date.parse(raw);
  const isKnown =
    Number.isFinite(time) && time > 0 && time <= LATEST_KNOWN_TIME_MS;
  return isKnown ? new Date(time).toISOString() : undefined;
}
