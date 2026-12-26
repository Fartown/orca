import { COMMENT_BUBBLE } from './CommentIcon'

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
      <path d={COMMENT_BUBBLE} />
      {count > 0 ? (
        <text x="12" y="15.5" textAnchor="middle" fontSize={count > 9 ? 9.5 : 10.5}>
          {Math.min(count, 99)}
        </text>
      ) : null}
    </svg>
  )
}
