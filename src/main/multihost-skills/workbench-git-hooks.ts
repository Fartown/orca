import { mkdir, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { errnoCodeOrUnknown } from '../../shared/errors/errno-code'

// Git quotes nontrivial paths identically in ls-tree and diff-tree (including embedded tabs/newlines).
const checkTree = `
check_tree () {
  git -c core.quotePath=true diff-tree --ignore-submodules=none --no-ext-diff --no-commit-id --raw --no-abbrev -r --no-renames "$ORCA_SKILL_TREE" "$1" > "$ORCA_SKILL_GUARD/diff.$$" || return 1
  awk -F '\\t' '
    FILENAME == ARGV[1] { allowed[$0] = 1; next }
    { split($1, h, " "); if (h[1] != ":" h[2] || h[5] != "M" || !((h[2] "\\t" $2) in allowed)) exit 1 }
  ' "$ORCA_SKILL_GUARD/allowed" "$ORCA_SKILL_GUARD/diff.$$" || {
    echo "A Git hook changed a path or file mode outside the reviewed skill files. No skill commit was published." >&2
    return 1
  }
}
`
const verifyIndex = `
tree=$(git write-tree) || exit 1
check_tree "$tree" || exit 1
`
const verifyRef = `
if test "$1" = prepared; then
  while read -r old new ref; do
    if test "$ref" = "$ORCA_SKILL_REF"; then
      tree=$(git rev-parse --verify "$new^{tree}") || exit 1
      check_tree "$tree" || exit 1
    fi
  done < "$ORCA_SKILL_GUARD/refs.$$"
fi
`

export async function workbenchCommitHooks(
  cwd: string,
  dir: string,
  hooks: string,
  approvedTree: string,
  branchRef: string,
  entries: string
) {
  const original = path.resolve(cwd, hooks)
  const guard = path.join(dir, 'hooks')
  await mkdir(guard)
  const allowed = entries
    .split('\n')
    .filter((line) => /^100(?:644|755) blob /.test(line))
    .map((line) => line.slice(0, 6) + line.slice(line.indexOf('\t')))
  await writeFile(path.join(dir, 'allowed'), `${allowed.join('\n')}\n`, { mode: 0o600 })
  let originals: string[] = []
  try {
    originals = await readdir(original)
  } catch (error) {
    if (!['ENOENT', 'ENOTDIR'].includes(errnoCodeOrUnknown(error))) {
      throw error
    }
  }
  const indexGates = ['pre-commit', 'prepare-commit-msg', 'commit-msg']
  for (const name of new Set([...originals, ...indexGates, 'reference-transaction'])) {
    // Scripts are invoked by their original path so relative hook imports and argv[0] still work.
    const dispatch = 'original="$ORCA_SKILL_HOOKS/${0##*/}"\n'
    const run =
      'if test -f "$original" && test -x "$original"; then "$original" "$@" || exit $?; fi\n'
    let script = dispatch + run
    if (name === 'reference-transaction') {
      script = `${dispatch}cat > "$ORCA_SKILL_GUARD/refs.$$" || exit 1\n${run.replace(
        '"$@"',
        '"$@" < "$ORCA_SKILL_GUARD/refs.$$"'
      )}${checkTree}${verifyRef}`
    } else if (indexGates.includes(name)) {
      script = dispatch + run + checkTree + verifyIndex
    }
    await writeFile(path.join(guard, name), `#!/bin/sh\n${script}`, { mode: 0o700 })
  }
  return {
    args: ['-c', `core.hooksPath=${guard}`],
    env: {
      ORCA_SKILL_GUARD: dir,
      ORCA_SKILL_TREE: approvedTree,
      ORCA_SKILL_REF: branchRef,
      ORCA_SKILL_HOOKS: original
    }
  }
}
