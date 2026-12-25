import { isHistoryTransaction } from '@tiptap/pm/history'
import { Fragment, type Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'

/** Where the blocks are that somebody else has put among those of the reader. */
type Places = readonly number[]
const othersBlocks = new PluginKey<Places>('othersBlocks')

/** Has the editor know the blocks that a transaction puts into its document for somebody else. */
export class OthersBlocks {
  private readonly put: { at: number; steps: number }[] = []
  constructor(private readonly tr: Transaction) {}

  add(at: number): void {
    this.put.push({ at, steps: this.tr.steps.length })
  }

  tell(): Transaction {
    const places = this.put.map(({ at, steps }) => this.tr.mapping.slice(steps).map(at))
    return this.tr.setMeta(othersBlocks, places)
  }
}

/** Where `nodes` can go at `pos` or behind the block there, or in front of it when it starts there. */
function placeFor(doc: Node, pos: number, nodes: readonly Node[]): number | null {
  const $pos = doc.resolve(pos)
  const isStart = $pos.parentOffset === 0 && $pos.parent.content.size > 0
  for (let depth = $pos.depth; depth >= 0; depth -= 1) {
    const index = isStart ? $pos.index(depth) : $pos.indexAfter(depth)
    if ($pos.node(depth).canReplace(index, index, Fragment.from(nodes))) {
      return depth === $pos.depth ? pos : isStart ? $pos.before(depth + 1) : $pos.after(depth + 1)
    }
  }
  return null
}

/** The blocks that `changes` have put into `doc` whole, by their places. */
function blocksPutBy(changes: Mapping, doc: Node): Map<number, Node> {
  const blocks = new Map<number, Node>()
  changes.maps.forEach((map, index) => {
    const rest = changes.slice(index + 1)
    map.forEach((_from, _to, start, end) => {
      const [from, to] = [rest.map(start, 1), rest.map(end, -1)]
      if (from < to) {
        doc.nodesBetween(from, to, (node, pos) => {
          if (pos >= from && pos + node.nodeSize <= to) {
            blocks.set(pos, node)
          }
          return !node.isTextblock
        })
      }
    })
  })
  return blocks
}

/**
 * To undo a new line the editor takes out all there is between it and the line above, and with that
 * the blocks that somebody else has put there since. This puts them back.
 */
export const keepOthersBlocks = (): Plugin<Places> =>
  new Plugin<Places>({
    key: othersBlocks,
    state: {
      init: () => [],
      apply(tr, places) {
        const added: Places | undefined = tr.getMeta(othersBlocks)
        const kept = places.flatMap((place) => {
          const { pos, deletedAfter } = tr.mapping.mapResult(place)
          return deletedAfter ? [] : [pos]
        })
        return added ? [...kept, ...added].toSorted((one, other) => one - other) : kept
      }
    },
    appendTransaction(transactions, before, { tr, doc }) {
      const places = othersBlocks.getState(before) ?? []
      if (places.length === 0 || !transactions.some(isHistoryTransaction)) {
        return null
      }
      const changes = new Mapping(transactions.flatMap(({ mapping }) => mapping.maps))
      const others = new OthersBlocks(tr)
      const lost = new Map<number, Node[]>()
      let returned: Map<number, Node> | undefined
      let end = 0
      for (const place of places) {
        const { pos, deletedAfter } = changes.mapResult(place)
        const node = before.doc.nodeAt(place)
        if (!deletedAfter || !node || place < end) {
          continue
        }
        end = place + node.nodeSize
        // Redoing brings back itself what was there between the two lines.
        returned ??= blocksPutBy(changes, doc)
        const [again] = Array.from(returned).find(([, block]) => block.eq(node)) ?? []
        if (again === undefined) {
          lost.set(pos, [...(lost.get(pos) ?? []), node])
        } else {
          returned.delete(again)
          others.add(again)
        }
      }
      for (const [pos, nodes] of lost) {
        let at = placeFor(tr.doc, tr.mapping.map(pos), nodes)
        if (at !== null) {
          tr.insert(at, nodes)
          for (const { nodeSize } of nodes) {
            others.add(at)
            at += nodeSize
          }
        }
      }
      return end > 0 ? others.tell() : null
    }
  })
