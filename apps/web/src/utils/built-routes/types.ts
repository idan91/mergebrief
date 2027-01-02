export interface BuiltRouteFiles {
  readonly preloads?: readonly string[] | undefined;
  readonly css?: readonly string[] | undefined;
}

export interface BuiltRouteManifest {
  readonly routes: Readonly<Record<string, BuiltRouteFiles>>;
}
