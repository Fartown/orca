type OkFixture = {
  id: string
  ok: true
  result: unknown
  _meta: { runtimeId: string }
}

export function okFixture(id: string, result: unknown): OkFixture {
  return { id, ok: true, result, _meta: { runtimeId: 'runtime-1' } }
}
