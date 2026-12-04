// A generic nail-salon menu a brand-new salon can start from. It feeds both
// Admin → Services → "Start from a menu" and the downloadable import template
// (utils/serviceImport.mjs). Names, Vietnamese names and descriptions are
// editable by the owner; prices are deliberately NOT included — every salon sets
// its own. Descriptions stay under the 300-character limit. A category named
// "Add Ons" is an add-on category (isAddonCategory).
//
// Fields: category, name, name_vi (draft Vietnamese — have a native speaker check),
//         description, duration (minutes), group (optional pick-one group:
//         services sharing a group can't be booked together).

export const STARTER_CATEGORIES = [
  { name: 'Manicure', type: 'main', offers: ['Add Ons'] },
  { name: 'Pedicure', type: 'main', offers: ['Add Ons'] },
  { name: 'Enhancements', type: 'main', offers: ['Add Ons'] },
  { name: 'Add Ons', type: 'addon', offers: [] },
]

export const STARTER_MENU = [
  // ── Manicure ───────────────────────────────────────────────
  { category: 'Manicure', name: 'Basic Manicure', name_vi: 'Làm móng tay cơ bản', duration: 30, description: 'Nail shaping, cuticle care and a relaxing hand massage, finished with regular polish.' },
  { category: 'Manicure', name: 'Gel Manicure', name_vi: 'Sơn gel móng tay', duration: 45, description: 'Nail shaping, cuticle care and a long-lasting gel polish that stays glossy and chip-free for up to 3 weeks.' },
  { category: 'Manicure', name: 'Spa Manicure', name_vi: 'Làm móng tay spa', duration: 45, description: 'Our full manicure with an exfoliating scrub, hydrating mask and extended hand massage.' },
  { category: 'Manicure', name: 'Polish Change (Hands)', name_vi: 'Thay nước sơn móng tay', duration: 15, description: 'A quick fresh coat of polish on clean, shaped nails.' },
  // ── Pedicure ───────────────────────────────────────────────
  { category: 'Pedicure', name: 'Basic Pedicure', name_vi: 'Làm móng chân cơ bản', duration: 40, description: 'A warm foot soak, nail shaping, cuticle care, callus smoothing and a foot massage, finished with regular polish.' },
  { category: 'Pedicure', name: 'Gel Pedicure', name_vi: 'Sơn gel móng chân', duration: 50, description: 'Our basic pedicure finished with a long-lasting gel polish.' },
  { category: 'Pedicure', name: 'Spa Pedicure', name_vi: 'Làm móng chân spa', duration: 60, description: 'A deluxe pedicure with exfoliating scrub, hydrating mask and an extended foot and leg massage.' },
  { category: 'Pedicure', name: 'Polish Change (Toes)', name_vi: 'Thay nước sơn móng chân', duration: 15, description: 'A quick fresh coat of polish on clean, shaped toenails.' },
  // ── Nail enhancements ──────────────────────────────────────
  { category: 'Enhancements', name: 'Acrylic Full Set', name_vi: 'Đắp bột móng nguyên bộ', duration: 75, group: 'Nail set', description: 'Durable acrylic extensions shaped to your preferred length and style, finished with polish.' },
  { category: 'Enhancements', name: 'Acrylic Fill', name_vi: 'Đắp bột dặm móng', duration: 60, group: 'Nail set', description: 'Maintenance for an existing acrylic set: regrowth is filled in, reshaped and polished.' },
  { category: 'Enhancements', name: 'Gel Extensions Full Set', name_vi: 'Nối móng gel nguyên bộ', duration: 75, group: 'Nail set', description: 'Lightweight, flexible gel extensions for a natural look, shaped to your preferred length.' },
  { category: 'Enhancements', name: 'Gel Extensions Fill', name_vi: 'Nối móng gel dặm', duration: 60, group: 'Nail set', description: 'Maintenance for an existing gel extension set: regrowth is filled in, reshaped and polished.' },
  { category: 'Enhancements', name: 'Dip Powder', name_vi: 'Móng nhúng bột', duration: 60, group: 'Nail set', description: 'A strong, lightweight dip powder overlay that lasts for weeks, in a wide range of colours.' },
  { category: 'Enhancements', name: 'Removal', name_vi: 'Tháo móng', duration: 20, description: 'Safe removal of gel, acrylic or dip powder, followed by a quick nail clean-up.' },
  // ── Add-ons ────────────────────────────────────────────────
  { category: 'Add Ons', name: 'Nail Art (per nail)', name_vi: 'Vẽ móng (mỗi móng)', duration: 15, description: 'Hand-painted design or decoration on a single nail.' },
  { category: 'Add Ons', name: 'French Tips', name_vi: 'Đầu móng kiểu Pháp', duration: 15, description: 'Classic white or coloured tips for a clean, timeless look.' },
  { category: 'Add Ons', name: 'Chrome / Ombre Effect', name_vi: 'Tráng gương / Ombre', duration: 15, description: 'A mirror-chrome powder or soft ombre blend over your colour.' },
  { category: 'Add Ons', name: 'Paraffin Treatment', name_vi: 'Ngâm sáp paraffin', duration: 10, description: 'A warm paraffin wax dip that deeply moisturizes and softens hands or feet.' },
  { category: 'Add Ons', name: 'Extra Length', name_vi: 'Nối dài thêm', duration: 15, description: 'Added length for extension sets.' },
]
