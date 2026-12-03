import type { WorkbenchFile } from '../../../shared/multihost-skills/workbench-contract'

export function sameFile(a: WorkbenchFile | undefined, b: WorkbenchFile | undefined): boolean {
  return a?.encoding === b?.encoding && a?.content === b?.content && a?.executable === b?.executable
}
export function changedPaths(left: WorkbenchFile[], right: WorkbenchFile[]): string[] {
  const a = new Map(left.map((f) => [f.path, f])),
    b = new Map(right.map((f) => [f.path, f]))
  return [...new Set([...a.keys(), ...b.keys()])]
    .filter((path) => !sameFile(a.get(path), b.get(path)))
    .sort()
}
