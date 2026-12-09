// Tile size choices for the walk-in checkout (List / Small / Medium / Large),
// remembered per device. Pure so it can be tested.
export const VIEWS = ['list', 'small', 'medium', 'large']
export const DEFAULT_VIEW = 'medium'
export const VIEW_KEY = 'checkout_view'

export const cleanView = v => (VIEWS.includes(v) ? v : DEFAULT_VIEW)

// Width of the checkout window (cart) beside the tiles: smaller for List, bigger for Large.
export function cartColsClass(view) {
  switch (cleanView(view)) {
    case 'list': return 'lg:grid-cols-[1fr_18rem] xl:grid-cols-[1fr_20rem]'
    case 'small': return 'lg:grid-cols-[1fr_20rem] xl:grid-cols-[1fr_22rem]'
    case 'large': return 'lg:grid-cols-[1fr_26rem] xl:grid-cols-[1fr_29rem]'
    default: return 'lg:grid-cols-[1fr_22rem] xl:grid-cols-[1fr_25rem]'
  }
}

// Tailwind grid classes for a tile grid (written out in full so Tailwind sees them).
export function gridClass(view) {
  switch (cleanView(view)) {
    case 'list': return 'grid gap-2 grid-cols-1'
    case 'small': return 'grid gap-3 grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]'
    case 'large': return 'grid gap-5 grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]'
    default: return 'grid gap-4 grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))]'
  }
}

// Sizes for the pop-up style steps (discount, name, phone, code, price) so they follow the tile size too.
const STEP = {
  list:   { wrap: 'max-w-xs', gap: 'gap-2', title: 'text-xl', btn: 'min-h-11 text-lg', disp: 'min-h-12 text-3xl', input: 'min-h-12 text-xl', pad: 'min-h-10 text-lg' },
  small:  { wrap: 'max-w-sm', gap: 'gap-2', title: 'text-2xl', btn: 'min-h-12 text-xl', disp: 'min-h-12 text-3xl', input: 'min-h-12 text-xl', pad: 'min-h-11 text-lg' },
  medium: { wrap: 'max-w-sm', gap: 'gap-3 short:gap-2', title: 'text-2xl short:text-xl', btn: 'min-h-14 short:min-h-12 text-2xl short:text-xl', disp: 'min-h-16 short:min-h-12 text-4xl short:text-3xl', input: 'min-h-14 text-2xl', pad: 'min-h-14 short:min-h-11 text-xl' },
  large:  { wrap: 'max-w-md', gap: 'gap-4 short:gap-3', title: 'text-3xl short:text-2xl', btn: 'min-h-16 short:min-h-14 text-2xl', disp: 'min-h-20 short:min-h-16 text-5xl short:text-4xl', input: 'min-h-16 text-3xl', pad: 'min-h-16 short:min-h-14 text-2xl' },
}
export const stepSizes = view => STEP[cleanView(view)]

// Sizes for the Pay screen, the In progress list, "pick a line" and the Undo screen.
const BIG = {
  list: {
    icon: 48, saveTitle: 'text-2xl', changeLbl: 'text-lg', changeNum: 'text-4xl', due: 'text-3xl', dueLbl: 'text-lg',
    card: 'px-4 py-3', lines: 'text-base px-4 py-2', tileGrid: 'grid gap-2 grid-cols-1',
    tile: 'min-h-14 flex-row justify-start gap-3 px-4', tileIcon: 24, tileText: 'text-xl', tileSub: 'text-base',
    finish: 'min-h-14', tip: 'min-h-12', pct: 'text-xl', hint: 'text-base', note: 'text-lg',
    progGrid: 'grid gap-2 grid-cols-1', progCard: '', progMain: 'min-h-16 p-3 gap-0.5', progName: 'text-xl', progSub: 'text-base', progCancel: 'min-h-11 text-base',
    lineTile: 'min-h-16 p-3', lineName: 'text-lg', lineSub: 'text-base',
  },
  small: {
    icon: 64, saveTitle: 'text-3xl', changeLbl: 'text-xl', changeNum: 'text-5xl', due: 'text-4xl', dueLbl: 'text-xl',
    card: 'px-5 py-4', lines: 'text-lg px-5 py-3', tileGrid: 'grid gap-3 grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]',
    tile: 'min-h-24 flex-col gap-1', tileIcon: 30, tileText: 'text-xl', tileSub: 'text-base',
    finish: 'min-h-16', tip: 'min-h-14', pct: 'text-2xl', hint: 'text-lg', note: 'text-xl',
    progGrid: 'flex flex-wrap gap-3', progCard: 'grow basis-[12rem] min-w-fit', progMain: 'min-h-28 p-3 gap-1', progName: 'text-2xl', progSub: 'text-base', progCancel: 'min-h-12 text-lg',
    lineTile: 'min-h-24 p-3', lineName: 'text-xl', lineSub: 'text-base',
  },
  medium: {
    icon: 80, saveTitle: 'text-4xl', changeLbl: 'text-2xl', changeNum: 'text-6xl', due: 'text-5xl', dueLbl: 'text-2xl',
    card: 'px-6 py-5', lines: 'text-xl px-6 py-3', tileGrid: 'grid gap-4 grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]',
    tile: 'min-h-32 flex-col gap-2', tileIcon: 36, tileText: 'text-2xl', tileSub: 'text-lg',
    finish: 'min-h-20', tip: 'min-h-16', pct: 'text-3xl', hint: 'text-xl', note: 'text-2xl',
    progGrid: 'flex flex-wrap gap-4', progCard: 'grow basis-[15rem] min-w-fit', progMain: 'min-h-36 p-4 gap-2', progName: 'text-3xl', progSub: 'text-lg', progCancel: 'min-h-14 text-xl',
    lineTile: 'min-h-32 p-4', lineName: 'text-2xl', lineSub: 'text-lg',
  },
  large: {
    icon: 96, saveTitle: 'text-4xl', changeLbl: 'text-2xl', changeNum: 'text-7xl', due: 'text-6xl', dueLbl: 'text-2xl',
    card: 'px-8 py-6', lines: 'text-2xl px-8 py-4', tileGrid: 'grid gap-5 grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]',
    tile: 'min-h-40 flex-col gap-2', tileIcon: 40, tileText: 'text-3xl', tileSub: 'text-xl',
    finish: 'min-h-24', tip: 'min-h-20', pct: 'text-3xl', hint: 'text-2xl', note: 'text-3xl',
    progGrid: 'flex flex-wrap gap-5', progCard: 'grow basis-[18rem] min-w-fit', progMain: 'min-h-44 p-5 gap-2', progName: 'text-3xl', progSub: 'text-xl', progCancel: 'min-h-16 text-2xl',
    lineTile: 'min-h-36 p-5', lineName: 'text-2xl', lineSub: 'text-lg',
  },
}
export const bigSizes = view => BIG[cleanView(view)]
