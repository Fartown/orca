// `@plantuml/core` ships no types; these cover the parts the diagram block loads.
declare module '@plantuml/core' {
  export function renderToString(
    lines: string[],
    onSuccess: (svg: string) => void,
    onError: (message: string) => void,
    options?: { dark?: boolean; maxSvgSize?: number }
  ): void
}

declare module '@plantuml/core/viz-global.js' {
  const viz: Record<string, unknown>
  export default viz
}

declare module '@plantuml/core/themes.js'
declare module '@plantuml/core/emoji.js'
declare module '@plantuml/core/openiconic.js'
