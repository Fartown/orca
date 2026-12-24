import layoutStyles from './layout-blocks.css?raw'

/** A copy of a document made for export has none of the app's styles, so what looks as in Feishu brings its own. */
export function styleLayoutsForPaper(copy: Element): void {
  if (
    copy.querySelector(
      '.orca-callout, .orca-grid, .orca-text-ink, .orca-text-fill, [style*="--cell-fill"]'
    )
  ) {
    const styles = document.createElement('style')
    styles.textContent = layoutStyles
    copy.prepend(styles)
  }
}
