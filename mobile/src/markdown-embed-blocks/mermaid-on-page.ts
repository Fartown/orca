/** A drawn diagram for a page of another colour: its labels hide the lines under them with it. */
export const mermaidOnPage = (svg: string, page: string): string =>
  svg.replace(/--pele-bg:[^;"]*/, () => `--pele-bg:${page}`)
