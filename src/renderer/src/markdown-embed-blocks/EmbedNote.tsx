import type React from 'react'

/** Stands in for a block that has nothing to show, and says why. */
export function EmbedNote({
  icon,
  children,
  detail,
  action
}: {
  icon: React.ReactNode
  children: React.ReactNode
  detail?: string
  action?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="my-3 flex min-h-9 items-center gap-2 rounded-md border border-border px-3 py-1.5 font-sans text-sm text-muted-foreground">
      <span className="shrink-0 [&_svg]:size-4">{icon}</span>
      <span className="shrink-0">{children}</span>
      {detail ? (
        <span className="min-w-0 flex-1 truncate opacity-70" title={detail}>
          {detail}
        </span>
      ) : null}
      {action}
    </div>
  )
}
