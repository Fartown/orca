// The engine as the phone page ships it, one deferred chunk with the colour themes and the icon
// set, which register themselves when they run. Graphviz stays out: the engine then lays out on
// its own.
import '@plantuml/core/themes.js'
import '@plantuml/core/openiconic.js'

export { renderToString } from '@plantuml/core'
