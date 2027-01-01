/** The files the built route manifest lists for one route. */
export interface BuiltRouteFiles {
  readonly preloads?: readonly string[] | undefined;
  readonly css?: readonly string[] | undefined;
}

/** What the web build wrote down for every route, keyed by route id. */
export interface BuiltRouteManifest {
  readonly routes: Readonly<Record<string, BuiltRouteFiles>>;
}
