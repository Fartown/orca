/** The canvas of a drawing, in a file of its own: a document without drawings never loads it. */
export const loadBoard = () => import('./board/Board')
