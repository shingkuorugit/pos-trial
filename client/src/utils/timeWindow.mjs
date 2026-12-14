// The earliest / latest start time a waitlist client accepts. value = { any, start, end } (minutes after midnight).
export const DEFAULT_WINDOW = { any: true, start: 13 * 60, end: 17 * 60 }
export function windowMinutes(v) { return v.any ? { startMin: 0, endMin: 1440 } : { startMin: v.start, endMin: v.end } }
export function windowError(v) { return !v.any && v.start >= v.end }
