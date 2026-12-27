/** Lights `element` up for a moment: this is where one is. */
export function flash(element: Element | null | undefined): void {
  const [from, to] = ['rgb(0 202 224 / 0.16)', 'rgb(0 202 224 / 0)']
  element?.animate(
    {
      backgroundColor: [from, to],
      boxShadow: [`0 0 0 6px ${from}`, `0 0 0 6px ${to}`],
      borderRadius: ['4px', '4px']
    },
    { duration: 1600, easing: 'ease-in' }
  )
}
