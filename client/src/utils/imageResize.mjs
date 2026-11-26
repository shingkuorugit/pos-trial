// Client-side photo resize before upload, so a phone photo (often several MB)
// doesn't cost customers mobile data on /book. Browser-only (uses Canvas), so
// this is never imported by server code.

const MAX_DIM = 1280   // long edge, px — plenty for a service card, even on retina
const QUALITY = 0.82   // JPEG quality

export const MAX_SOURCE_BYTES = 8 * 1024 * 1024 // 8MB — reject before trying to decode
export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp']

/** Load a File into an <img>, for canvas drawing. */
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => { resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image file.')) }
    img.src = url
  })
}

/**
 * Resize `file` to at most MAX_DIM (or opts.maxDim) on its long edge and
 * re-encode as JPEG — or PNG with opts.keepTransparency for a PNG/WEBP source
 * (logos), since JPEG would turn transparent areas black.
 * Returns a Blob. Throws a friendly Error on an unsupported type, an oversized
 * file, or a file that isn't actually a readable image.
 */
export async function resizeImageForUpload(file, opts = {}) {
  if (!file) throw new Error('Choose a photo first.')
  if (!ACCEPTED_TYPES.includes(file.type)) throw new Error('Photos must be a JPEG, PNG or WEBP file.')
  if (file.size > MAX_SOURCE_BYTES) throw new Error('That photo is too large (max 8MB). Try a smaller one.')

  const img = await loadImage(file)
  try {
    const scale = Math.min(1, (opts.maxDim ?? MAX_DIM) / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.max(1, Math.round(img.naturalWidth * scale))
    const h = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, w, h)
    const png = opts.keepTransparency && file.type !== 'image/jpeg'
    const blob = await new Promise(resolve => canvas.toBlob(resolve, png ? 'image/png' : 'image/jpeg', QUALITY))
    if (!blob) throw new Error('Could not process that photo. Try a different file.')
    return blob
  } finally {
    URL.revokeObjectURL(img.src)
  }
}
