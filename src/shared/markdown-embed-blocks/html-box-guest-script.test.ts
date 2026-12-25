import { Script } from 'node:vm'
import { expect, it } from 'vitest'
import { HTML_BOX_GUEST_SCRIPT } from './html-box-guest-script'

// Its parts share one scope and nothing checks them together: a name used twice leaves every page
// without storage, links and a height.
it('is a script that browsers take', () => {
  expect(() => new Script(HTML_BOX_GUEST_SCRIPT)).not.toThrow()
})
