// Calendar display sizes (Text size + Row height), remembered per device. Pure so it can be tested.
export const TEXT_SIZES = ['sm', 'md', 'lg', 'xl']
export const ROW_SIZES = ['compact', 'normal', 'tall', 'xtall']
export const DEFAULT_TEXT = 'sm'      // = the calendar as it always looked
export const DEFAULT_ROW = 'normal'
export const TEXT_KEY = 'cal_text_size'
export const ROW_KEY = 'cal_row_size'

export const cleanText = v => (TEXT_SIZES.includes(v) ? v : DEFAULT_TEXT)
export const cleanRow = v => (ROW_SIZES.includes(v) ? v : DEFAULT_ROW)

// Pixels per hour of the time grid.
const HOUR_PX = { compact: 52, normal: 72, tall: 108, xtall: 144 }
export const hourPx = row => HOUR_PX[cleanRow(row)]

// Everything that scales with the text size (px).
const TEXT = {
  sm: { event: 11, line: 13, badge: 9,  head: 14, sub: 11, gutter: 11, avatar: 32, timeCol: 52, colMin: 160, colMinMany: 128 },
  md: { event: 13, line: 16, badge: 10, head: 16, sub: 12, gutter: 13, avatar: 36, timeCol: 60, colMin: 180, colMinMany: 150 },
  lg: { event: 15, line: 19, badge: 11, head: 18, sub: 13, gutter: 15, avatar: 40, timeCol: 68, colMin: 210, colMinMany: 180 },
  xl: { event: 18, line: 22, badge: 13, head: 21, sub: 15, gutter: 17, avatar: 46, timeCol: 78, colMin: 250, colMinMany: 215 },
}
export const textSizes = size => TEXT[cleanText(size)]

/** How many text lines fit in a booking block of this pixel height (1-3). Same as the old fixed rule at the small size. */
export function linesFor(height, line) {
  return height >= line * 3 + 5 ? 3 : height >= line * 2 + 2 ? 2 : 1
}
