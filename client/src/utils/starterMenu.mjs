// A generic nail-salon menu a brand-new salon can start from (Admin → Services →
// "Start from a menu"). Names and descriptions are editable in the form; prices
// are deliberately NOT included — every salon sets its own. Descriptions stay
// under the 300-character service description limit. A category named
// "Add Ons" is picked up as an add-on category automatically (isAddonCategory).

export const STARTER_MENU = [
  // ── Manicure ───────────────────────────────────────────────
  { category: 'Manicure', name: 'Basic Manicure', description: 'Nail shaping, cuticle care and a relaxing hand massage, finished with regular polish.' },
  { category: 'Manicure', name: 'Gel Manicure', description: 'Nail shaping, cuticle care and a long-lasting gel polish that stays glossy and chip-free for up to 3 weeks.' },
  { category: 'Manicure', name: 'Spa Manicure', description: 'Our full manicure with an exfoliating scrub, hydrating mask and extended hand massage.' },
  { category: 'Manicure', name: 'Polish Change (Hands)', description: 'A quick fresh coat of polish on clean, shaped nails.' },
  // ── Pedicure ───────────────────────────────────────────────
  { category: 'Pedicure', name: 'Basic Pedicure', description: 'A warm foot soak, nail shaping, cuticle care, callus smoothing and a foot massage, finished with regular polish.' },
  { category: 'Pedicure', name: 'Gel Pedicure', description: 'Our basic pedicure finished with a long-lasting gel polish.' },
  { category: 'Pedicure', name: 'Spa Pedicure', description: 'A deluxe pedicure with exfoliating scrub, hydrating mask and an extended foot and leg massage.' },
  { category: 'Pedicure', name: 'Polish Change (Toes)', description: 'A quick fresh coat of polish on clean, shaped toenails.' },
  // ── Nail enhancements ──────────────────────────────────────
  { category: 'Enhancements', name: 'Acrylic Full Set', description: 'Durable acrylic extensions shaped to your preferred length and style, finished with polish.' },
  { category: 'Enhancements', name: 'Acrylic Fill', description: 'Maintenance for an existing acrylic set: regrowth is filled in, reshaped and polished.' },
  { category: 'Enhancements', name: 'Gel Extensions Full Set', description: 'Lightweight, flexible gel extensions for a natural look, shaped to your preferred length.' },
  { category: 'Enhancements', name: 'Gel Extensions Fill', description: 'Maintenance for an existing gel extension set: regrowth is filled in, reshaped and polished.' },
  { category: 'Enhancements', name: 'Dip Powder', description: 'A strong, lightweight dip powder overlay that lasts for weeks, in a wide range of colours.' },
  { category: 'Enhancements', name: 'Removal', description: 'Safe removal of gel, acrylic or dip powder, followed by a quick nail clean-up.' },
  // ── Add-ons ────────────────────────────────────────────────
  { category: 'Add Ons', name: 'Nail Art (per nail)', description: 'Hand-painted design or decoration on a single nail.' },
  { category: 'Add Ons', name: 'French Tips', description: 'Classic white or coloured tips for a clean, timeless look.' },
  { category: 'Add Ons', name: 'Chrome / Ombre Effect', description: 'A mirror-chrome powder or soft ombre blend over your colour.' },
  { category: 'Add Ons', name: 'Paraffin Treatment', description: 'A warm paraffin wax dip that deeply moisturizes and softens hands or feet.' },
  { category: 'Add Ons', name: 'Extra Length', description: 'Added length for extension sets.' },
]
