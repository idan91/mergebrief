# apps/web file placement and imports

## Folders

- Every folder answers at a glance: one visible MAIN entry, everything else in a visible support category. A feature root = `index.tsx` (THE entry: the component's JSX, or a curated re-export when it has co-located support files), plus `types.ts` and `components/` / `hooks/` / `utils/` / topic folders.
- Inside `components/`, every component nests under its owning component, and a consumer reaches its support one segment below the folder (`@web/components/Callout/types`). The stylesheet keeps the component name (`Callout/Callout.module.scss`).
- A loose uncategorized file is a defect unless its placement is argued and recorded (`brief/queries.ts`).

## Imports

- The global `src/components`, `src/hooks`, `src/utils`, `src/data` and `src/test` folders never import `src/features`; `src/routes` may import feature indexes. Wanting a deeper import is the promotion signal: co-locate with the single consumer, and on a second consumer promote to the nearest common ancestor (parent component, feature root, then global). Anything touching a feature's store or queries never sits above that feature.

## Test helpers

- Fixtures no single feature owns live in `src/test`; one typed by a feature's model stays in that feature's `test-utils/`, even when other features' tests use it.
