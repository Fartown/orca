/** Advance widths of U+0020 to U+007E in Noto Sans SC, which Feishu sets boards in, per 1000 em. */
const REGULAR = [
  224, 323, 475, 555, 555, 921, 680, 279, 338, 338, 467, 555, 278, 347, 278, 392, 555, 555, 555,
  555, 555, 555, 555, 555, 555, 555, 278, 278, 555, 555, 555, 474, 946, 608, 657, 638, 688, 589,
  552, 689, 728, 293, 535, 646, 543, 812, 723, 742, 633, 742, 635, 596, 599, 721, 575, 878, 573,
  531, 603, 338, 392, 338, 555, 559, 606, 563, 618, 510, 620, 554, 325, 564, 607, 275, 275, 552,
  284, 926, 610, 606, 620, 620, 388, 468, 377, 607, 521, 802, 498, 521, 475, 338, 270, 338, 555
]
const BOLD = [
  227, 370, 577, 590, 590, 963, 740, 326, 378, 378, 507, 590, 325, 370, 325, 387, 590, 590, 590,
  590, 590, 590, 590, 590, 590, 590, 325, 325, 590, 590, 590, 514, 1007, 641, 681, 656, 714, 615,
  585, 717, 757, 330, 568, 686, 578, 853, 749, 770, 667, 770, 682, 624, 625, 748, 619, 915, 627,
  580, 613, 378, 387, 378, 590, 567, 626, 591, 644, 527, 644, 581, 372, 597, 640, 304, 306, 604,
  315, 964, 641, 626, 644, 644, 437, 495, 421, 637, 576, 863, 562, 574, 511, 378, 296, 378, 590
]
/** A dash is nearly always one of two, which overlap. */
const OTHER_MARKS = new Map([
  ['—', 850],
  ['–', 540],
  ['°', 370]
])
const OTHER_NARROW = 560
const TAKES_NO_ROOM = /\p{Cf}|\p{Mn}/u

/** Marks this font draws in a full square and most others do not. */
export const BOARD_SQUARE_MARK = /([“”‘’·•×÷±≤≥≠≈§])/

const OTHER_FONTS_DIFFER = /[ -~–—°]/
const HAS_UNKNOWN = /[^ -~°·×÷±§\u2010-\u203b\u2100-\u25ff\u2e80-\ufdff\ufe10-\uffef]/u

/** Both come from the same font, as parts of the font size. */
export const BOARD_LINE_HEIGHT = 1.448
export const BOARD_ASCENT = 1.16

/** Chinese, and the punctuation a Chinese font draws in a full square. */
const isFullWidth = (character: string, code: number): boolean =>
  code >= 0x2e80 ||
  (code >= 0x2010 && code <= 0x203b) ||
  (code >= 0x2100 && code <= 0x27bf) ||
  BOARD_SQUARE_MARK.test(character)

/** How wide `text` is on one line at a font size of 1. */
export function boardTextWidth(text: string, bold: boolean): number {
  const widths = bold ? BOLD : REGULAR
  let total = 0
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0
    total +=
      widths[code - 32] ??
      OTHER_MARKS.get(character) ??
      (TAKES_NO_ROOM.test(character) ? 0 : isFullWidth(character, code) ? 1000 : OTHER_NARROW)
  }
  return total / 1000
}

/** The width of `text` where another font could draw it wider; null when no font would, or unknown. */
export const narrowTextWidth = (text: string, bold: boolean): number | null =>
  (OTHER_FONTS_DIFFER.test(text) || BOARD_SQUARE_MARK.test(text)) && !HAS_UNKNOWN.test(text)
    ? boardTextWidth(text, bold)
    : null
