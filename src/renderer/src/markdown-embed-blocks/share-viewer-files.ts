/** Addresses of the files beside the page script, written in by the share page build. */
declare const __ORCA_SHARE_VIEWER_FILES__: Record<string, string>

// Read while the page script runs; afterwards there is no current script to resolve against.
const pageScript =
  document.currentScript instanceof HTMLScriptElement ? document.currentScript.src : ''

/** The share page has no bundler chunks: what it loads late is a file it fetches itself. */
export const importShareViewerFile = (name: string) =>
  import(/* @vite-ignore */ new URL(__ORCA_SHARE_VIEWER_FILES__[name], pageScript).href)
