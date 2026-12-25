/** A speech bubble that holds how many comments wait; empty when none does. */
export function CommentCount({ count }: { count: number }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={
        count > 0 ? 'markdown-reader-comment-count is-counting' : 'markdown-reader-comment-count'
      }
    >
      <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
      {count > 0 ? (
        <text x="12" y="15.5" textAnchor="middle" fontSize={count > 9 ? 9.5 : 10.5}>
          {Math.min(count, 99)}
        </text>
      ) : null}
    </svg>
  )
}
