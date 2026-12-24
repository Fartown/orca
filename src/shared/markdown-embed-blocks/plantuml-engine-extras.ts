type EngineGlobals = typeof globalThis & {
  PLANTUML_STDLIB_LOADER?: (url: string, ok: () => void, err: (message: string) => void) => boolean
  PLANTUML_EMOJI?: Record<string, string>
  PLANTUML_EMOJI_SHORTCUT?: Record<string, string>
}

/**
 * The engine fetches what a diagram asks for beyond its core (themes, emoji sprites, the C4 or AWS
 * libraries) by appending script tags that resolve against the page. This answers instead: with
 * the parts the surface bundles, each registering itself globally when it runs, and with a refusal
 * for the rest, so the diagram reports what it lacked.
 */
export function providePlantUmlExtras(
  surface: string,
  bundled: Record<string, () => Promise<unknown>>
): void {
  const globals: EngineGlobals = globalThis
  globals.PLANTUML_STDLIB_LOADER = (url, ok, err) => {
    const load = bundled[url]
    if (load) {
      load().then(ok, (error: unknown) => err(String(error)))
    } else {
      err(`${url} is not part of ${surface}`)
    }
    return true
  }
}

/** For a surface without the 1.9 MB of emoji: the diagram draws, with each emoji's name in its place. */
export async function registerNoEmojiSprites(): Promise<void> {
  const globals: EngineGlobals = globalThis
  globals.PLANTUML_EMOJI ??= {}
  globals.PLANTUML_EMOJI_SHORTCUT ??= {}
}
