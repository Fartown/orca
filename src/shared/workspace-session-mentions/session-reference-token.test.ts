import { expect, it } from 'vitest'
import { sessionReferenceToken } from './session-reference-token'

const id = '3f2c9a10-7b44-4c1e-9d55-0a1b2c3d4e5f'

it('names a session by its printable title and Orca session id only', () => {
  expect(sessionReferenceToken('Review notes', id)).toBe(
    `#Review notes (Orca session orca_session_id:${id})`
  )
  expect(sessionReferenceToken(' fix\nlogin\u0007 bug\u2028', id)).toBe(
    `#fix login bug (Orca session orca_session_id:${id})`
  )
  expect(sessionReferenceToken('\n\u0000', id)).toBe(
    `#Session (Orca session orca_session_id:${id})`
  )
})

it('refuses an id that is not an Orca session id', () => {
  expect(sessionReferenceToken('Review notes', '')).toBeNull()
  expect(sessionReferenceToken('Review notes', 'has space')).toBeNull()
  expect(sessionReferenceToken('Review notes', 'term_abcdef123456')).toBeNull()
})
