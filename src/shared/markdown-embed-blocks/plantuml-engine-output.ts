/** What the engine calls a success: a drawing, or its own picture of what it could not parse. */
export type PlantUmlEngineOutput =
  | { markup: string }
  /** `line` counts the lines given to the engine, from 1. */
  | { error: string; line: number | null }

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }

function decodeXmlText(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    if (name[0] !== '#') {
      return ENTITIES[name.toLowerCase()] ?? entity
    }
    const code =
      name[1].toLowerCase() === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
    return Number.isFinite(code) ? String.fromCodePoint(code) : entity
  })
}

/**
 * The engine reports a syntax error by drawing it: a version banner, the lines up to the bad one,
 * and the reason in red. Read back as a message, it shows like any other fence that cannot draw.
 */
function readErrorPicture(svg: string): { error: string; line: number | null } | null {
  if (!/<text\b[^>]*>PlantUML version [^<]*<\/text>/.test(svg)) {
    return null
  }
  const reasons = [...svg.matchAll(/<text\b[^>]*\bfill="#FF0000"[^>]*>([^<]*)<\/text>/g)]
    .map((match) => decodeXmlText(match[1]).trim())
    .filter(Boolean)
  if (reasons.length === 0) {
    return null
  }
  const line = /\(line (\d+)\)/.exec(svg)
  return { error: reasons.join(' '), line: line ? Number(line[1]) : null }
}

// In its dark scheme the engine paints diagrams it lays out with Graphviz on an opaque canvas of
// this colour and leaves the others transparent.
const DARK_CANVAS =
  /^(<svg\b[^>]*?) style="background-color:#1B1B1B;"([^>]*>(?:<defs\/>)?)<rect x="0" y="0" width="[\d.]+" height="[\d.]+" fill="#1B1B1B" stroke="none"\/>/

// The dark scheme leaves out the bars of active lifelines: still white, they hide the white labels
// that cross them. A bar cut by a delay has a white outline too, with its sides drawn over it.
const WHITE_BAR =
  /(<rect x="[\d.]+" y="[\d.]+" width="10" height="[\d.]+" )fill="#FFFFFF" stroke="(#E7E7E7|#FFFFFF)"(?= stroke-width="1"\/>)/g
/** What the dark scheme fills other shapes with. */
const DARK_FILL = '#313139'

const darkenBars = (svg: string): string =>
  svg.replace(
    WHITE_BAR,
    (_bar, position: string, outline: string) =>
      `${position}fill="${DARK_FILL}" stroke="${outline === '#FFFFFF' ? DARK_FILL : outline}"`
  )

export function readPlantUmlEngineOutput(svg: string, dark: boolean): PlantUmlEngineOutput {
  // Why: without its canvas every diagram sits on the document's own surface, as Mermaid's do.
  return (
    readErrorPicture(svg) ?? { markup: dark ? darkenBars(svg.replace(DARK_CANVAS, '$1$2')) : svg }
  )
}
