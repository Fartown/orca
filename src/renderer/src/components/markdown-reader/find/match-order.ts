/** What a node is in, in the document: a drawing has a tree of its own. */
export function inDocument(node: Node): Node {
  const root = node.getRootNode()
  return root instanceof ShadowRoot ? root.host : node
}

export function isNotBefore(match: Range, other: Range): boolean {
  const [at, from] = [match.startContainer, other.startContainer]
  return at.getRootNode() === from.getRootNode()
    ? match.compareBoundaryPoints(Range.START_TO_START, other) >= 0
    : (inDocument(from).compareDocumentPosition(inDocument(at)) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
        0
}
