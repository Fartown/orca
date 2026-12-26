import process from 'node:process'

// Ids for the upstream changed-code Oxlint scans, keyed by label so upstream's list stays verbatim.
const SCAN_IDS = new Map([
  ['code quality', 'quality'],
  ['JS plugins', 'js-plugins'],
  ['casting code quality', 'casting'],
  ['side-effect imports', 'side-effect-imports'],
  ['focused plugins', 'focused-plugins'],
  ['type-aware code quality', 'type-aware'],
  ['React Doctor', 'react-doctor'],
  ['design system', 'design-system']
])

export function oxlintScanId(scan) {
  return SCAN_IDS.get(scan.label)
}

function selectedIds(selection) {
  return selection
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

/**
 * Which scans to run, as a comma-separated list of ids; all of them when unset.
 *
 * Why this exists: a caller may audit a wider range than one pull request — the fork compares its
 * whole delta against merged upstream — so a rule upstream adds later lands retroactively on code
 * written before it. Selecting scans lets that caller keep the wide sweep for the rules it wants
 * while running a newly tightened one over added lines only.
 */
export function selectOxlintScans(scans, selection = process.env.ORCA_CODE_QUALITY_SCANS) {
  if (!selection) {
    return scans
  }
  const wanted = selectedIds(selection)
  const known = scans.map(oxlintScanId).filter(Boolean)
  const unknown = wanted.filter((entry) => !known.includes(entry))
  if (unknown.length > 0) {
    throw new Error(
      `Unknown code-quality scan id(s): ${unknown.join(', ')}. Known ids: ${known.join(', ')}.`
    )
  }
  return scans.filter((scan) => wanted.includes(oxlintScanId(scan)))
}

/**
 * The non-Oxlint scans to run, as [label, scan] pairs. ast-grep must not land retroactively on code
 * written before its rules, so a selection drops it; the SAFETY check polices suppressions of the
 * casting rule, so it runs only with that scan.
 */
export function selectOtherScans(scans, selection = process.env.ORCA_CODE_QUALITY_SCANS) {
  const entries = Object.entries(scans)
  if (!selection) {
    return entries
  }
  const runsCasting = selectedIds(selection).includes('casting')
  return entries.filter(([label]) => runsCasting && label.startsWith('casting'))
}

/** Growth compares a pull request with its base; a selection means a wider range, where it says nothing. */
export function selectGrowthScans(scan, selection = process.env.ORCA_CODE_QUALITY_SCANS) {
  return selection ? [] : scan()
}
