import { BOUNDARY_IGNORE_FLAG, BOUNDARY_RECORDS_PATH } from "../consts";
import { FindingKinds, type Finding } from "../types";

/**
 * The unsuppressed boundary graph is the gate. The flag is refused on its own
 * because it accepts any filename, not only the known records file.
 */
export function findBoundaryBypasses(
  hasRecordsFile: boolean,
  lintScript: string,
): readonly Finding[] {
  const findings: Finding[] = [];
  if (hasRecordsFile) {
    findings.push({
      kind: FindingKinds.BOUNDARY_BASELINE_REINTRODUCED,
      subject: BOUNDARY_RECORDS_PATH,
      detail: "the boundary baseline was retired; fix the violation instead",
    });
  }
  if (lintScript.includes(BOUNDARY_IGNORE_FLAG)) {
    findings.push({
      kind: FindingKinds.BOUNDARY_IGNORE_WIRED,
      subject: BOUNDARY_IGNORE_FLAG,
      detail: "the lint command must not skip recorded boundary violations",
    });
  }
  return findings;
}
