// Settings search: ONE list of every owner setting and where it lives (page + tab). The search box in the Settings
// sidebar reads this list, so it works across pages. WHEN YOU ADD, RENAME OR MOVE A SETTING, UPDATE THIS LIST.
// walkin: true = only offered while the big-button walk-in checkout is switched on.
// k = extra words people might type. en + vi for label and page.

/** Every page the sidebar's Settings area links to, with its tabs (the test checks each entry against this). */
export const SETTINGS_PAGES = {
  '/admin/settings': { en: 'Salon information', vi: 'Thông tin tiệm' },
  '/admin/branding': { en: 'Branding', vi: 'Thương hiệu' },
  '/admin/techs': { en: 'Nail techs', vi: 'Thợ nail' },
  '/admin/services': { en: 'Services', vi: 'Dịch vụ' },
  '/admin/rotation': { en: 'Turn rotation', vi: 'Xoay vòng' },
  '/admin/checkout': { en: 'Checkout & payments', vi: 'Thanh toán', tabs: ['payments', 'discounts', 'screen'] },
  '/admin/loyalty': { en: 'Loyalty', vi: 'Tích điểm' },
  '/admin/appointments': { en: 'Online booking', vi: 'Đặt lịch online' },
  '/admin/emails': { en: 'Email', vi: 'Email', tabs: ['notify', 'client', 'accounts'] },
  '/admin/legal': { en: 'Privacy & terms', vi: 'Quyền riêng tư & điều khoản' },
  '/admin/logins': { en: 'Logins & Security', vi: 'Tài khoản & Bảo mật' },
  '/activity': { en: 'Activity log', vi: 'Nhật ký hoạt động' },
  '/clients/reviews': { en: 'Reviews', vi: 'Đánh giá' },
  '/clients/rebook': { en: 'Rebook emails', vi: 'Email mời quay lại' },
  '/staff-hours': { en: 'Staff hours', vi: 'Giờ làm' },
}

const S = (id, to, en, vi, k = '', extra = {}) => ({ id, to, en, vi, k, ...extra })

export const SETTINGS_INDEX = [
  // ── Salon information
  S('salon-name', '/admin/settings', 'Salon name', 'Tên tiệm', 'business name shop'),
  S('salon-address', '/admin/settings', 'Salon address', 'Địa chỉ tiệm', 'location street'),
  S('salon-maps', '/admin/settings', 'Google Maps link', 'Liên kết Google Maps', 'directions map'),
  S('salon-phone', '/admin/settings', 'Salon phone number', 'Số điện thoại tiệm', 'call contact'),
  S('setup-checklist', '/admin/settings', 'Setup checklist', 'Danh sách thiết lập', 'getting started steps'),
  S('walkin-switch', '/admin/settings', 'Big-button walk-in checkout on/off', 'Bật/tắt thanh toán nút lớn', 'walk in kiosk ipad touch'),
  S('data-reset', '/admin/settings', 'Reset salon data request', 'Yêu cầu xóa dữ liệu', 'wipe delete clear'),
  // ── Branding
  S('brand-color', '/admin/branding', 'Brand colour', 'Màu thương hiệu', 'color theme pink'),
  S('brand-font', '/admin/branding', 'Font', 'Phông chữ', 'typeface text'),
  S('brand-logo', '/admin/branding', 'Logo', 'Logo', 'image picture'),
  S('brand-headline', '/admin/branding', 'Booking page headline and welcome text', 'Tiêu đề và lời chào trang đặt lịch', 'greeting title'),
  S('brand-style', '/admin/branding', 'Booking page style, buttons and shape', 'Kiểu trang đặt lịch', 'design look theme button'),
  S('brand-site', '/admin/branding', 'Get my website\'s look', 'Lấy giao diện từ website', 'copy colours site'),
  // ── Nail techs
  S('tech-add', '/admin/techs', 'Add a nail tech', 'Thêm thợ nail', 'staff employee new'),
  S('tech-commission', '/admin/techs', 'Commission rate per tech', 'Tỷ lệ hoa hồng của thợ', 'percent pay'),
  S('commission-basis', '/admin/techs', 'Commission before or after discounts', 'Hoa hồng trước hoặc sau giảm giá', 'discount rule'),
  S('tech-inactive', '/admin/techs', 'Make a tech inactive', 'Cho thợ nghỉ việc', 'archive deactivate remove'),
  S('tech-order', '/admin/techs', 'Order of techs (calendar columns)', 'Thứ tự thợ', 'sort drag'),
  S('tech-photo', '/admin/techs', 'Tech photo', 'Ảnh thợ', 'picture avatar'),
  S('tech-services', '/admin/techs', 'Which services a tech does', 'Thợ làm dịch vụ nào', 'profile skills'),
  S('tech-hours', '/admin/techs', 'Tech regular hours and time off', 'Giờ làm cố định và ngày nghỉ của thợ', 'schedule shift vacation'),
  S('staff-hours', '/staff-hours', 'Staff hours (shifts)', 'Giờ làm nhân viên', 'schedule shift roster'),
  // ── Services
  S('svc-add', '/admin/services', 'Add a service', 'Thêm dịch vụ', 'menu price new'),
  S('svc-price', '/admin/services', 'Service prices', 'Giá dịch vụ', 'cost amount'),
  S('svc-length', '/admin/services', 'Service length (minutes)', 'Thời lượng dịch vụ', 'duration time'),
  S('svc-categories', '/admin/services', 'Categories and add-ons', 'Nhóm dịch vụ và dịch vụ thêm', 'group addon extras'),
  S('svc-pickone', '/admin/services', 'Can\'t be combined with (pick-one groups)', 'Không thể kết hợp', 'exclusive conflict'),
  S('svc-online', '/admin/services', 'Bookable online', 'Cho đặt online', 'hide show website'),
  S('svc-photo', '/admin/services', 'Service photo and description', 'Ảnh và mô tả dịch vụ', 'picture image'),
  S('svc-who', '/admin/services', 'Who can do each service', 'Ai làm được dịch vụ', 'tech assign'),
  S('svc-import', '/admin/services', 'Import or export the service menu (Excel)', 'Nhập hoặc xuất menu dịch vụ', 'spreadsheet backup template starter'),
  S('svc-bulk', '/admin/services', 'Change several services at once', 'Sửa nhiều dịch vụ cùng lúc', 'bulk price increase'),
  S('svc-quick', '/admin/services', 'Quick price buttons for custom-price services', 'Nút giá nhanh', 'tbd ask price'),
  // ── Turn rotation
  S('turn-switch', '/admin/rotation', 'Turn system on/off', 'Bật/tắt hệ thống xoay vòng', 'turns who is next'),
  S('turn-mode', '/admin/rotation', 'Recommend by fair share or wait time', 'Gợi ý theo công bằng hoặc thời gian chờ', 'suggest staff'),
  // ── Checkout & payments
  S('till-float', '/admin/checkout', 'Till float', 'Tiền lẻ đầu ca', 'cash drawer register', { tab: 'payments' }),
  S('tax-rate', '/admin/checkout', 'Tax rate', 'Thuế', 'hst gst vat percent', { tab: 'payments' }),
  S('close-flag', '/admin/checkout', 'Daily close difference flag', 'Ngưỡng cảnh báo chênh lệch chốt ngày', 'variance over short', { tab: 'payments' }),
  S('currency', '/admin/checkout', 'Currency', 'Tiền tệ', 'cad usd dollar', { tab: 'payments' }),
  S('card-surcharge', '/admin/checkout', 'Credit card surcharge', 'Phụ phí thẻ tín dụng', 'fee credit', { tab: 'payments' }),
  S('cash-discount', '/admin/checkout', 'Cash discount', 'Giảm giá tiền mặt', 'percent off pay cash', { tab: 'discounts' }),
  S('commission-basis-2', '/admin/checkout', 'Commission before or after discounts', 'Hoa hồng trước hoặc sau giảm giá', 'discount rule tech pay', { tab: 'discounts' }),
  S('discount-presets', '/admin/checkout', 'Discount buttons (presets)', 'Nút giảm giá có sẵn', 'coupon quick', { tab: 'discounts' }),
  S('access-code', '/admin/checkout', 'Access code (price change and discount)', 'Mã truy cập', 'passcode 1234', { tab: 'screen', walkin: true }),
  S('void-code', '/admin/checkout', 'Owner void code', 'Mã hủy của chủ tiệm', 'cancel undo', { tab: 'screen', walkin: true }),
  S('tech-pins', '/admin/checkout', 'Tech PINs', 'Mã PIN của thợ', 'pin code', { tab: 'screen', walkin: true }),
  S('skip-name', '/admin/checkout', 'Skip button for name and phone', 'Nút bỏ qua tên và số điện thoại', 'walk-in customer', { tab: 'screen', walkin: true }),
  S('undo-window', '/admin/checkout', 'Undo last sale time', 'Thời gian hoàn tác bán hàng', 'void', { tab: 'screen', walkin: true }),
  // ── Loyalty
  S('close-cash-mode', '/admin/checkout', 'Daily close: count the envelope or the whole drawer', 'Đóng ngày: đếm phong bì hay cả ngăn kéo', 'daily close float till drawer envelope count', { tab: 'payments' }),
  S('gift-cards', '/admin/checkout', 'Gift cards on/off', 'Bật/tắt thẻ quà tặng', 'gift card certificate sell', { tab: 'payments' }),
  S('gift-card-digits', '/admin/checkout', 'Gift card number length (7 or 8 digits)', 'Độ dài số thẻ quà tặng (7 hoặc 8 số)', 'gift card serial number digits', { tab: 'payments' }),
  S('loyalty-switch', '/admin/loyalty', 'Loyalty program on/off', 'Bật/tắt tích điểm', 'rewards points credits'),
  S('loyalty-rules', '/admin/loyalty', 'Spend needed per credit and credit value', 'Số tiền cho mỗi điểm và giá trị điểm', 'earn redeem'),
  S('loyalty-referral', '/admin/loyalty', 'Referral bonus (credits for referring a new client)', 'Điểm thưởng giới thiệu khách mới', 'refer referred by friend'),
  S('loyalty-goal', '/admin/loyalty', 'Reward goal', 'Mục tiêu thưởng', 'bar progress'),
  S('loyalty-reset', '/admin/loyalty', 'Reset all credits', 'Đặt lại toàn bộ điểm', 'zero clear'),
  // ── Online booking
  S('book-checkin', '/admin/appointments', 'Self check-in QR code (I\'m here)', 'Khách tự check-in bằng mã QR', 'arrived kiosk tablet door'),
  S('book-waitlist', '/admin/appointments', 'Waitlist: notify clients when a time opens', 'Danh sách chờ: báo khách khi có giờ trống', 'cancellation earlier appointment offer email'),
  S('book-waitlist-limits', '/admin/appointments', 'Waitlist offer length and people offered at once', 'Thời hạn lời mời và số người được mời', 'waitlist minutes expire'),
  S('book-link', '/admin/appointments', 'Online booking on/off and link', 'Bật/tắt đặt lịch online và liên kết', 'website enable'),
  S('book-interval', '/admin/appointments', 'Time slot interval', 'Khoảng cách giờ hẹn', 'minutes grid'),
  S('book-notice', '/admin/appointments', 'Minimum notice before booking', 'Báo trước tối thiểu', 'lead time hours'),
  S('book-advance', '/admin/appointments', 'How far ahead clients can book', 'Đặt trước tối đa bao lâu', 'days future'),
  S('book-cancel', '/admin/appointments', 'Cancellation cutoff hours', 'Hạn hủy lịch', 'policy notice'),
  S('book-cancel-any', '/admin/appointments', 'Always allow cancelling online', 'Luôn cho hủy online', 'anytime'),
  S('book-approval', '/admin/appointments', 'Ask me to approve bookings over $', 'Cần duyệt lịch trên $', 'threshold pending'),
  S('book-group', '/admin/appointments', 'Maximum group size', 'Số khách tối đa mỗi nhóm', 'party guests'),
  S('book-cleanup', '/admin/appointments', 'Time between clients (cleanup)', 'Thời gian giữa các khách', 'buffer'),
  S('book-closed', '/admin/appointments', 'Closed dates and holidays', 'Ngày nghỉ lễ', 'vacation closure'),
  S('book-flex', '/admin/appointments', 'Any professional = any free tech', 'Bất kỳ thợ nào', 'flexible'),
  S('book-split', '/admin/appointments', 'Split service offer at check-in', 'Đề nghị chia dịch vụ', 'second tech faster'),
  S('book-tracking', '/admin/appointments', 'Google Analytics / Tag Manager tracking', 'Theo dõi Google Analytics', 'gtm conversion ads'),
  S('book-lunch', '/admin/appointments', 'Lunch break length', 'Thời gian nghỉ trưa', 'blocked time'),
  // ── Email
  S('mail-notify', '/admin/emails', 'Notification emails (who gets booking alerts)', 'Email nhận thông báo', 'owner staff alerts', { tab: 'notify' }),
  S('mail-client', '/admin/emails', 'Client confirmation emails on/off', 'Bật/tắt email xác nhận cho khách', 'booking confirmation', { tab: 'client' }),
  S('mail-which', '/admin/emails', 'Which emails to send', 'Gửi những email nào', 'reschedule cancel', { tab: 'client' }),
  S('mail-details', '/admin/emails', 'Email details (address, logo, website, more info)', 'Chi tiết email', 'footer directions', { tab: 'client' }),
  S('mail-security', '/admin/emails', 'Online account security emails', 'Email bảo mật tài khoản online', 'verify reset password', { tab: 'accounts' }),
  S('mail-google', '/admin/emails', 'Continue with Google sign-in', 'Đăng nhập bằng Google', 'login oauth', { tab: 'accounts' }),
  // ── Privacy & terms
  S('legal-contact', '/admin/legal', 'Privacy & terms contact details', 'Liên hệ quyền riêng tư & điều khoản', 'policy email phone'),
  S('legal-text', '/admin/legal', 'Edit privacy policy and terms', 'Chỉnh chính sách và điều khoản', 'salon policies'),
  // ── Logins & Security
  S('login-add', '/admin/logins', 'Add a login (invite by email)', 'Thêm tài khoản (mời qua email)', 'user staff invite'),
  S('login-roles', '/admin/logins', 'Roles and permissions', 'Vai trò và quyền', 'owner manager receptionist'),
  S('login-reset', '/admin/logins', 'Send a password reset link', 'Gửi liên kết đặt lại mật khẩu', 'forgot'),
  S('login-deactivate', '/admin/logins', 'Deactivate or remove a login', 'Vô hiệu hóa tài khoản', 'disable delete'),
  S('sec-idle', '/admin/logins', 'Sign out after inactivity', 'Tự đăng xuất khi không dùng', 'timeout lock'),
  S('sec-hide', '/admin/logins', 'Hide client phone and email', 'Ẩn số điện thoại và email khách', 'privacy mask'),
  S('sec-track', '/admin/logins', 'Record staff sign-ins', 'Ghi lại đăng nhập của nhân viên', 'devices'),
  S('sec-review', '/admin/logins', 'Staff money review', 'Xem xét tiền của nhân viên', 'discounts audit'),
  // ── Reviews (Clients tab)
  S('rebook-on', '/clients/rebook', 'Automatic rebook emails on/off', 'Bật/tắt email mời quay lại tự động', 'next visit reminder marketing'),
  S('rebook-days', '/clients/rebook', 'Days after last visit for rebook emails', 'Số ngày sau lần làm cuối', 'weeks reminder'),
  S('rebook-implied', '/clients/rebook', 'Rebook emails to clients who did not tick promotions', 'Gửi cả khách chưa tick khuyến mãi', 'implied consent casl'),
  S('rebook-wording', '/clients/rebook', 'Rebook email wording', 'Nội dung email mời quay lại', 'subject message'),
  S('review-link', '/clients/reviews', 'Google review link', 'Liên kết đánh giá Google', 'reviews url'),
  S('review-message', '/clients/reviews', 'Review request email wording', 'Nội dung email xin đánh giá', 'message text'),
  // ── Activity
  S('activity', '/activity', 'Staff activity log', 'Nhật ký hoạt động nhân viên', 'history flags cancel void audit'),
]

const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

/** Where a result goes: the page, plus ?tab= when the setting sits on a tab. */
export const settingsLink = e => (e.tab ? `${e.to}?tab=${e.tab}` : e.to)

/** Matching entries (all words must match label, page, or keywords). lang 'en' | 'vi'; walkinOn hides walk-in-only entries when false. */
export function searchSettings(query, { lang = 'en', walkinOn = true, index = SETTINGS_INDEX } = {}) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return index.filter(e => (!e.walkin || walkinOn)).map(e => {
    const page = SETTINGS_PAGES[e.to]
    const label = fold(`${e.en} ${e.vi}`)
    const hay = `${label} ${fold(page?.en)} ${fold(page?.vi)} ${fold(e.k)}`
    if (!words.every(w => hay.includes(w))) return null
    // label hits rank above page / keyword hits
    return { e, score: words.every(w => label.includes(w)) ? 0 : 1 }
  }).filter(Boolean).sort((a, b) => a.score - b.score).map(x => ({ ...x.e, label: lang === 'vi' ? x.e.vi : x.e.en, page: SETTINGS_PAGES[x.e.to]?.[lang === 'vi' ? 'vi' : 'en'] ?? '', link: settingsLink(x.e) }))
}
