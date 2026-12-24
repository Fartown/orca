import layoutStyles from './layout-blocks.css?raw'

/** A copy of a document made for export has none of the app's styles, so its callouts and columns bring theirs. */
export function styleLayoutsForPaper(copy: Element): void {
  if (copy.querySelector('.orca-callout, .orca-grid')) {
    const styles = document.createElement('style')
    styles.textContent = layoutStyles
    copy.prepend(styles)
  }
}
