import type React from 'react'

/**
 * The controls of an embed block, floating over its top edge while the reader points at it. Its
 * parent is the `group/embed` element, marked `data-pointed` while the pointer is over a frame in
 * it. Where nothing can hover they stay in place above the block.
 */
export function EmbedBlockToolbar({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div
      data-orca-export-hide="true"
      // The padding is part of the target, so the pointer can cross to the buttons.
      className="mx-auto w-fit pb-1.5 transition-opacity can-hover:pointer-events-none can-hover:absolute can-hover:bottom-full can-hover:left-1/2 can-hover:z-20 can-hover:-translate-x-1/2 can-hover:opacity-0 can-hover:group-hover/embed:pointer-events-auto can-hover:group-hover/embed:opacity-100 can-hover:group-data-[pointed]/embed:pointer-events-auto can-hover:group-data-[pointed]/embed:opacity-100 can-hover:has-[:focus-visible]:pointer-events-auto can-hover:has-[:focus-visible]:opacity-100"
    >
      <div className="flex items-center gap-0.5 rounded-md border border-border bg-background p-0.5 shadow-xs">
        {children}
      </div>
    </div>
  )
}
