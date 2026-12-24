// `@plantuml/core` ships no types; these cover what the phone page loads.
declare module '@plantuml/core' {
  export function renderToString(
    lines: string[],
    onSuccess: (svg: string) => void,
    onError: (message: string) => void,
    options?: { dark?: boolean; maxSvgSize?: number }
  ): void
}

declare module '@plantuml/core/themes.js'
declare module '@plantuml/core/openiconic.js'
