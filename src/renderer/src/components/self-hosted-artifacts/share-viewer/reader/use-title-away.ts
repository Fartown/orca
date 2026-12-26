import { useEffect, useState } from 'react'

/** What is left of the large title when the small one comes, which is lower in the bar. */
const LEFT = 16

/** Whether the large title went out at the top. A phone has no small one. */
export function useTitleAway(
  isPhone: boolean,
  /** Another one when the text, and the title in it, was drawn anew. */
  drawing: string
): boolean {
  const [isAway, setIsAway] = useState(false)
  useEffect(() => {
    const title = document.querySelector('.share-title h1')
    if (!title || isPhone) {
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => setIsAway(entry !== undefined && !entry.isIntersecting),
      { rootMargin: `-${LEFT}px 0px 0px` }
    )
    observer.observe(title)
    return () => observer.disconnect()
  }, [isPhone, drawing])
  return isAway
}
