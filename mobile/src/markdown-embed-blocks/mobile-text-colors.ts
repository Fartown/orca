import { processColor } from 'react-native'

/** What the name of a color stands for; empty for one that is not seen. */
export function rgbOfName(name: string): string {
  const value = processColor(name)
  if (typeof value !== 'number') {
    return name
  }
  const channel = (shift: number): number => (value >>> shift) & 255
  return channel(24) === 0 ? '' : `rgb(${channel(16)},${channel(8)},${channel(0)})`
}
