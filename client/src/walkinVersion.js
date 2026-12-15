// ─────────────────────────────────────────────────────────────────────────────
// Walk-in version + what has been updated so far — shown at the bottom of
// Admin → Settings (Salon & payments), so you can tell which walk-in build a
// salon's portal runs. (The booking core has its own number in src/version.js.)
//
// WHEN YOU SHIP A WALK-IN CHANGE: add an entry to the TOP of WALKIN_CHANGELOG and
// set WALKIN_VERSION to the same number.
//   0.6.0 → 0.7.0  new feature        0.6.0 → 0.6.1  fix / small tweak
// ─────────────────────────────────────────────────────────────────────────────
export const WALKIN_VERSION = '0.38.0'

// Filled in at build time by vite.config.js (commit + build time).
export const BUILD_SHA = import.meta.env.VITE_BUILD_SHA || ''
export const BUILD_TIME = import.meta.env.VITE_BUILD_TIME || ''

// Newest first. en + vi for each note (owners read this).
export const WALKIN_CHANGELOG = [
  { version: '0.38.0', notes: [
    { en: 'Gift cards: Sell gift card on the first screen (amount, buyer name and phone, staff PIN, payment). The system makes the number and shows it to write on the card. At payment, type the number and press Find to use a card. Turn on under Checkout & payments.', vi: 'Thẻ quà tặng: nút Bán thẻ quà tặng ở màn hình đầu (số tiền, tên và số điện thoại người mua, PIN nhân viên, thanh toán). Hệ thống tạo số thẻ để ghi lên thẻ. Khi thanh toán, gõ số thẻ rồi bấm Tìm để dùng. Bật trong Thanh toán.' },
  ] },
  { version: '0.37.4', notes: [
    { en: 'In progress cards no longer repeat the status (Waiting / Being worked on): the column already says it.', vi: 'Thẻ Đang phục vụ không còn lặp lại trạng thái (Đang chờ / Đang làm): cột đã cho biết rồi.' },
  ] },
  { version: '0.37.3', notes: [
    { en: 'Calendar → Checkout now goes straight to payment (or the PIN step first), as if Pay was tapped on the In progress card.', vi: 'Từ Lịch bấm Thanh toán nay đi thẳng đến màn hình thanh toán (hoặc nhập mã PIN trước), như khi bấm Thanh toán trên thẻ Đang phục vụ.' },
  ] },
  { version: '0.37.2', notes: [
    { en: 'In progress is now its own menu item instead of being indented under New booking.', vi: 'Đang phục vụ nay là mục menu riêng, không còn thụt vào dưới Đặt lịch mới.' },
  ] },
  { version: '0.37.1', notes: [
    { en: 'In service cards show a progress bar and "12 of ~35 min", counted from when the service started.', vi: 'Thẻ Đang làm có thanh tiến độ và "12 trên ~35 phút", tính từ lúc bắt đầu dịch vụ.' },
  ] },
  { version: '0.37.0', notes: [
    { en: 'In progress cards now show ONE big button for the next step (Arrived, then Start, then Finish, then Pay). Edit, View client, No-show and Cancel service moved under the ... menu, and Pay only appears once the earlier steps are done.', vi: 'Thẻ Đang phục vụ nay chỉ có MỘT nút lớn cho bước tiếp theo (Đã đến, rồi Bắt đầu, rồi Xong, rồi Thanh toán). Sửa, Xem khách, Không đến và Hủy dịch vụ nằm trong menu ..., và nút Thanh toán chỉ hiện khi các bước trước đã xong.' },
  ] },
  { version: '0.36.7', notes: [
    { en: 'Calendar → Checkout now always opens In progress with that customer highlighted, even when the booking starts more than 20 minutes from now.', vi: 'Từ Lịch bấm Thanh toán nay luôn mở Đang phục vụ và chọn đúng khách, kể cả khi lịch hẹn còn hơn 20 phút nữa mới bắt đầu.' },
  ] },
  { version: '0.36.6', notes: [
    { en: 'In progress cards no longer get cut off: the card is now a plain block that grows to fit its name, services and buttons.', vi: 'Thẻ Đang phục vụ không còn bị cắt: thẻ nay tự giãn cao vừa đủ tên, dịch vụ và các nút.' },
  ] },
  { version: '0.36.5', notes: [
    { en: 'A client already on file with no phone number can now get one at checkout: the client card has an Add phone number button.', vi: 'Khách đã có trong danh sách nhưng chưa có số điện thoại nay có thể thêm số ngay khi thanh toán: thẻ khách có nút Thêm số điện thoại.' },
  ] },
  { version: '0.36.4', notes: [
    { en: 'Fixed In progress cards still being cut off: the card body now always keeps its full height, so the name, services and every button show.', vi: 'Đã sửa thẻ Đang phục vụ vẫn bị cắt: phần thân thẻ nay luôn giữ đủ chiều cao nên hiện đầy đủ tên, dịch vụ và mọi nút.' },
  ] },
  { version: '0.36.3', notes: [
    { en: 'The Referred by and Email buttons now also show on the calendar booking screen (next to Add name and Add phone number) once the customer is added.', vi: 'Nút Người giới thiệu và Email nay cũng hiện trên màn hình đặt lịch từ lịch (cạnh Thêm tên và Thêm số điện thoại) sau khi đã thêm khách.' },
  ] },
  { version: '0.36.2', notes: [
    { en: 'Fixed In progress cards being cut off inside the stage columns: they now keep their full height, so every button shows.', vi: 'Đã sửa thẻ Đang làm bị cắt trong các cột giai đoạn: thẻ giữ đủ chiều cao nên mọi nút đều hiện.' },
  ] },
  { version: '0.36.1', notes: [
    { en: 'In progress is now a board: one vertical column per stage (Expected, Arrived waiting, In service, Ready to pay) side by side, with the customers stacked under each. Columns wrap on a narrow screen.', vi: 'Màn hình Đang làm nay là một bảng: mỗi giai đoạn (Sắp đến, Đã đến đang chờ, Đang làm, Sẵn sàng thanh toán) là một cột dọc đặt cạnh nhau, khách xếp dọc bên dưới. Các cột tự xuống hàng trên màn hình hẹp.' },
  ] },
  { version: '0.36.0', notes: [
    { en: 'In progress is now grouped by stage: Expected (not here yet), Arrived waiting, In service and Ready to pay, each with a colour dot and a count, so you can see everyone\'s status without reading each card.', vi: 'Màn hình Đang làm nay được nhóm theo giai đoạn: Sắp đến (chưa có mặt), Đã đến đang chờ, Đang làm và Sẵn sàng thanh toán, mỗi nhóm có chấm màu và số lượng, để bạn thấy trạng thái của mọi người mà không cần đọc từng thẻ.' },
  ] },
  { version: '0.35.0', notes: [
    { en: 'New Email button at checkout. When an email is typed in, a verification email (sign-up link) goes out automatically once the sale is paid. Referral credits are now paid only when the new client has paid a first visit AND verified their email (first and last name, phone and verified email).', vi: 'Nút Email mới ở màn hình thanh toán. Khi nhập email, một email xác minh (liên kết đăng ký) sẽ tự động được gửi sau khi thanh toán. Điểm giới thiệu chỉ được trả khi khách mới đã thanh toán lần đến đầu tiên VÀ đã xác minh email (đủ họ tên, số điện thoại và email đã xác minh).' },
  ] },
  { version: '0.34.0', notes: [
    { en: 'Referral bonus: after the client\'s phone number, press "Referred by" and type the phone number of the client who sent them. When the new client\'s first visit is paid, the referring client gets the loyalty credits set in Loyalty settings (0 = off). Undoing or voiding that visit takes the credits back.', vi: 'Thưởng giới thiệu: sau số điện thoại của khách, bấm "Người giới thiệu" và nhập số điện thoại của khách đã giới thiệu. Khi lần đến đầu tiên của khách mới được thanh toán, khách giới thiệu nhận số điểm đặt trong cài đặt Tích điểm (0 = tắt). Hoàn tác hoặc hủy lần đến đó sẽ thu hồi điểm.' },
  ] },
  { version: '0.33.1', notes: [
    { en: 'The name question has a Walk-In button instead of Skip. A walk-in can get a name and phone number at any time (even after Start service); the appointment then follows the new customer profile.', vi: 'Câu hỏi tên có nút Khách vãng lai thay cho Bỏ qua. Khách vãng lai có thể được thêm tên và số điện thoại bất cứ lúc nào (kể cả sau khi bấm Bắt đầu); lịch hẹn sẽ theo hồ sơ khách mới.' },
  ] },
  { version: '0.33.0', notes: [
    { en: 'Search box on the services screen: type part of a name, group or a price ("bio" finds Biogel, Bionail, Tribio; "40" finds everything that costs $40 or has 40 in its name). Tapping a result works like tapping it in the menu, so the add-ons still appear.', vi: 'Ô tìm kiếm trên màn hình dịch vụ: gõ một phần tên, nhóm hoặc giá ("bio" ra Biogel, Bionail, Tribio; "40" ra mọi dịch vụ giá $40 hoặc có 40 trong tên). Chạm vào kết quả giống như chọn trong menu nên vẫn hiện phần dịch vụ thêm.' },
  ] },
  { version: '0.32.0', notes: [
    { en: 'Online promos: a booking made with an emailed promo link arrives at checkout with its discount already applied (and loyalty credits blocked unless the owner allowed stacking). If the owner allowed it, an "Online promo" button on the sale applies a client\'s unused promo at the front desk.', vi: 'Khuyến mãi online: lịch đặt bằng liên kết khuyến mãi trong email sẽ có sẵn giảm giá khi thanh toán (điểm thưởng bị chặn trừ khi chủ tiệm cho phép cộng dồn). Nếu chủ tiệm cho phép, nút "Khuyến mãi online" trên hóa đơn áp dụng khuyến mãi chưa dùng của khách tại quầy.' },
  ] },
  { version: '0.31.0', notes: [
    { en: 'Settings menu regrouped (Salon, Selling, Online, Admin). "Checkout & payments" is always available and has tabs: Payments (tax, till float, close flag, currency, card surcharge, cash discount, saved with the Save bar), Discounts, and Checkout screen (codes, PINs, skip button, undo; only while the walk-in checkout is on). Loyalty and Privacy & terms are their own menu items again; Email has tabs (Your notifications, Client emails, Online accounts).', vi: 'Menu cài đặt xếp lại thành các nhóm (Tiệm, Bán hàng, Trực tuyến, Quản trị). "Tính tiền & thanh toán" luôn có và có các thẻ: Thanh toán (thuế, tiền đầu quầy, mức cảnh báo chốt ngày, tiền tệ, phụ phí thẻ, giảm giá tiền mặt, lưu bằng thanh Lưu), Giảm giá, và Màn hình tính tiền (mã, PIN, nút bỏ qua, hoàn tác; chỉ khi bật tính tiền nút lớn). Tích điểm và Quyền riêng tư & điều khoản lại là mục riêng; Email có các thẻ (Thông báo cho bạn, Email gửi khách, Tài khoản trực tuyến).' },
  ] },
  { version: '0.30.1', notes: [
    { en: 'Loyalty settings now sit at the bottom of the "Checkout/Payments/Loyalty" page (the separate Loyalty menu item is hidden while the walk-in checkout is on).', vi: 'Cài đặt tích điểm giờ nằm cuối trang "Tính tiền/Thanh toán/Tích điểm" (mục Tích điểm riêng được ẩn khi bật tính tiền nút lớn).' },
  ] },
  { version: '0.30.0', notes: [
    { en: 'Admin → "Checkout and Payments" now holds the money settings: till float, tax rate, daily close flag, currency, credit card surcharge, cash discount and discount buttons (each saves as soon as you leave the box). "Salon & payments" is now "Salon information", and the settings menu lists it first, then Checkout and Payments, Nail techs, Services.', vi: 'Quản trị → "Tính tiền và thanh toán" giờ chứa các cài đặt tiền: tiền đầu quầy, thuế, mức cảnh báo chốt ngày, tiền tệ, phụ phí thẻ, giảm giá tiền mặt và nút giảm giá (mỗi ô tự lưu khi bạn rời khỏi). "Tiệm & thanh toán" nay là "Thông tin tiệm"; menu cài đặt xếp: Thông tin tiệm, Tính tiền và thanh toán, Thợ, Dịch vụ.' },
  ] },
  { version: '0.29.1', notes: [
    { en: 'New booking now always starts empty, even when you come to it from another page (Reports, Calendar…) while a customer was still on the sale. Before, the old customer could still show on the right.', vi: 'Nút Lịch hẹn mới giờ luôn bắt đầu trống, kể cả khi bạn vào từ trang khác (Báo cáo, Lịch…) lúc đang có khách trong giỏ. Trước đây khách cũ vẫn có thể hiện bên phải.' },
  ] },
  { version: '0.29.0', notes: [
    { en: 'Calendar → open a booking: the same Arrived / Start / Finish / No-show buttons as the In progress list (with Now or a typed time), for today’s visits. A walk-in or "no name" booking can now be renamed with the pencil by its name.', vi: 'Lịch → mở một lịch hẹn: có các nút Đã đến / Bắt đầu / Xong / Không đến giống danh sách Đang làm (chọn Ngay bây giờ hoặc nhập giờ), cho các lượt hôm nay. Lịch của khách vãng lai hoặc "không tên" giờ có thể đổi tên bằng biểu tượng bút chì cạnh tên.' },
  ] },
  { version: '0.28.1', notes: [
    { en: 'Calendar → Checkout now opens the In progress list with that client selected (card highlighted, their sale in the cart). A booking that is not on the list yet opens on its services as before', vi: 'Từ Lịch bấm Tính tiền nay mở danh sách Đang làm với đúng khách đó được chọn (thẻ sáng, đơn nằm trong giỏ). Lịch hẹn chưa nằm trong danh sách vẫn mở ở phần dịch vụ như trước' },
  ] },
  { version: '0.28.0', notes: [
    { en: 'New switch in Admin → Checkout: Allow staff to skip the name and phone number (on by default). Turn it off and starting a service or booking a time always asks for a name, then a phone number, with no Skip button. If a customer refuses, staff pick the Walk-In client from the client list', vi: 'Công tắc mới ở Quản trị → Tính tiền: Cho phép bỏ qua tên và số điện thoại (mặc định bật). Tắt đi thì khi bắt đầu làm hoặc đặt giờ luôn hỏi tên rồi số điện thoại, không có nút Bỏ qua. Nếu khách từ chối, nhân viên chọn khách Walk-In trong danh sách khách' },
  ] },
  { version: '0.27.2', notes: [
    { en: 'The big-button booking window (from a calendar slot) and the calendar picker (from the tech list) are now windows about three quarters of the screen, so the menu and the page behind stay visible', vi: 'Cửa sổ đặt lịch nút lớn (từ ô trên lịch) và cửa sổ chọn lịch (từ danh sách thợ) nay chỉ chiếm khoảng ba phần tư màn hình, vẫn thấy menu và trang phía sau' },
  ] },
  { version: '0.27.1', notes: [
    { en: 'Fix: booking a time asked for a phone number even when an existing client (who already has one on file) was picked. It now only asks for a number when the name was just typed or the client is new', vi: 'Sửa lỗi: khi đặt giờ, hệ thống vẫn hỏi số điện thoại dù đã chọn khách cũ có sẵn số. Giờ chỉ hỏi khi chỉ gõ tên hoặc khách mới' },
  ] },
  { version: '0.27.0', notes: [
    { en: 'On the "Who is doing the service?" screen there is now a Pick on the calendar button: the calendar opens in a window showing only the team members who can do the service, and one click chooses the tech and the time together, then the Book it? window appears', vi: 'Ở màn hình "Ai làm dịch vụ?" có thêm nút Chọn trên lịch: lịch mở ra chỉ hiện những thợ làm được dịch vụ đó, bấm một lần là chọn cả thợ và giờ, rồi hiện cửa sổ Đặt lịch?' },
  ] },
  { version: '0.26.0', notes: [
    { en: 'Calendar: clicking a free slot and choosing New appointment now opens the big-button menu as a full-screen window. Pick the services (the clicked tech does them), press Book appointment, and the booking fills the slot that was clicked. The detailed form is still one click away in the slot menu', vi: 'Lịch: bấm vào một ô trống rồi chọn Lịch hẹn mới sẽ mở menu nút lớn dạng cửa sổ toàn màn hình. Chọn dịch vụ (thợ ở cột đã bấm sẽ làm), bấm Đặt lịch hẹn, lịch sẽ vào đúng ô đã bấm. Biểu mẫu chi tiết vẫn có trong menu của ô' },
  ] },
  { version: '0.25.3', notes: [
    { en: 'Loyalty credits now show on their own line in the cart while paying (and the tax shown matches), instead of looking like part of the cash discount', vi: 'Điểm thưởng nay hiện thành một dòng riêng trong giỏ hàng khi thanh toán (và thuế hiển thị khớp), không còn trông như một phần giảm giá tiền mặt' },
  ] },
  { version: '0.25.2', notes: [
    { en: '"Any professional" at the checkout now skips techs who are not working or not free right now: it picks someone free (the Next tag first), otherwise whoever is working and frees up soonest', vi: '"Chuyên viên bất kỳ" ở màn hình thanh toán nay bỏ qua thợ không đi làm hoặc đang bận: chọn người đang rảnh (ưu tiên thẻ Kế tiếp), nếu không thì người đang làm việc và rảnh sớm nhất' },
  ] },
  { version: '0.25.1', notes: [
    { en: 'Fix: pressing Start service always asked "Add the customer\'s name?" even when a client was already picked. It now only asks when there really is no name or client', vi: 'Sửa lỗi: bấm Bắt đầu dịch vụ luôn hỏi "Thêm tên khách?" dù đã chọn khách. Nay chỉ hỏi khi thật sự chưa có tên hoặc khách' },
  ] },
  { version: '0.25.0', notes: [
    { en: 'Loyalty credits can now be spent at the new checkout: on the Pay screen, "Use loyalty credits" opens a keypad to type how many credits (any number up to the client\'s balance and the bill), shown as a discount before tax. The slip form\'s + / − is now a text box too. Undoing a sale gives the credits back', vi: 'Nay có thể dùng điểm thưởng ở màn hình thanh toán mới: bấm "Dùng điểm thưởng" rồi nhập số điểm bằng bàn phím (tối đa bằng số điểm của khách và hóa đơn), được tính là giảm giá trước thuế. Phiếu cũ cũng có ô nhập thay cho nút + / −. Hoàn tác đơn hàng sẽ trả điểm lại' },
  ] },
  { version: '0.24.0', notes: [
    { en: 'In progress now reaches back 7 days. Today has the customers of the day; the new Previous days tab holds visits from earlier days that were never cleared, and turns yellow (with a count) while anything is left there. Clear each one with Pay, No-show or Cancel service. Visits cleared a day or more late are flagged in the activity log for the owner (needs migration 063)', vi: 'Đang làm nay xem lại được 7 ngày. Thẻ Hôm nay có khách hôm nay; thẻ Các ngày trước mới chứa các lượt từ ngày trước chưa được xử lý, và chuyển màu vàng (kèm số lượng) khi còn lượt nào. Xử lý từng lượt bằng Thanh toán, Không đến hoặc Huỷ dịch vụ. Lượt xử lý trễ một ngày trở lên được ghi dấu trong nhật ký hoạt động cho chủ tiệm (cần chạy migration 063)' },
  ] },
  { version: '0.23.3', notes: [
    { en: 'After a payment, Next customer now opens the In progress list instead of a blank new customer', vi: 'Sau khi thanh toán, nút Khách kế tiếp nay mở danh sách Đang làm thay vì khách mới trống' },
  ] },
  { version: '0.23.2', notes: [
    { en: 'On the Pay screen the cart total now follows the payment method you pick: choosing Cash shows the cash discount and the new total, choosing Credit shows the card fee', vi: 'Trên màn hình Thanh toán, tổng trong giỏ hàng nay thay đổi theo hình thức thanh toán đã chọn: chọn Tiền mặt sẽ hiện giảm giá tiền mặt và tổng mới, chọn Thẻ tín dụng sẽ hiện phí thẻ' },
  ] },
  { version: '0.23.1', notes: [
    { en: 'On the Pay screen the Change price, Discount, Add name and Add phone number buttons are available again. After the change you land back on the payment with the updated total', vi: 'Trên màn hình Thanh toán, các nút Đổi giá, Giảm giá, Thêm tên và Thêm số điện thoại nay dùng được trở lại. Sau khi thay đổi, bạn quay lại phần thanh toán với tổng mới' },
  ] },
  { version: '0.23.0', notes: [
    { en: 'Once Finish was pressed for everyone, the In progress card says "Client finished, awaiting payment" instead of "Being worked on". Every card also has a green Pay button that opens the payment for that customer straight away (the PIN first if your salon uses PINs)', vi: 'Khi đã bấm Xong cho tất cả thợ, thẻ Đang làm hiển thị "Khách đã xong, chờ thanh toán" thay cho "Đang làm". Mỗi thẻ cũng có nút Thanh toán màu xanh để mở thanh toán cho khách đó ngay (nhập mã PIN trước nếu tiệm dùng PIN)' },
  ] },
  { version: '0.22.6', notes: [
    { en: 'The Finish confirmation is now a short question (Mark the service of the tech as finished now?) without the extra explanation', vi: 'Hộp xác nhận nút Xong nay chỉ là một câu hỏi ngắn (Đánh dấu dịch vụ của thợ đã xong ngay bây giờ?), không còn phần giải thích thêm' },
  ] },
  { version: '0.22.5', notes: [
    { en: 'Finish and No-show on the In progress list now ask in the same big-button window as the rest of the checkout instead of the small pop-up of the web browser', vi: 'Nút Xong và Không đến trên danh sách Đang làm nay hỏi bằng cửa sổ nút lớn như phần còn lại của màn hình thanh toán thay cho hộp thoại nhỏ của trình duyệt' },
  ] },
  { version: '0.22.4', notes: [
    { en: 'The Finish button now replaces No-show as soon as the customer is marked Arrived (or started), and it also shows when the service is already past its booked time (before, it only showed while time was left, so it was missing on services running late). It then just records when the tech finished. It disappears once pressed. Needs migration 062', vi: 'Nút Xong nay thay cho nút Không đến ngay khi khách được đánh dấu Đã đến (hoặc bắt đầu), và cũng hiện khi dịch vụ đã quá giờ đã hẹn (trước đây chỉ hiện khi còn thời gian nên bị mất ở các dịch vụ làm trễ). Khi đó nút chỉ ghi lại giờ thợ làm xong và biến mất sau khi bấm. Cần chạy migration 062' },
  ] },
  { version: '0.22.3', notes: [
    { en: 'The payment method buttons (Cash, Credit card, Debit card, …) are no longer stretched to the full height of the screen when they fit on one row; they stay a normal button size and only shrink when the screen is short', vi: 'Các nút phương thức thanh toán (Tiền mặt, Thẻ tín dụng, Thẻ ghi nợ, …) không còn bị kéo dài hết chiều cao màn hình khi nằm trên một hàng; chúng giữ kích thước nút bình thường và chỉ thu nhỏ khi màn hình thấp' },
  ] },
  { version: '0.22.2', notes: [
    { en: 'The In progress list now also shows who is about to walk in: customers booked to start within the next 20 minutes ("Starts 2:30pm"), so staff can see them coming and an early arrival can be marked Arrived. They have no No-show button yet; that appears once their time has passed', vi: 'Danh sách Đang làm nay cũng cho thấy ai sắp đến: khách có lịch hẹn bắt đầu trong 20 phút tới ("Bắt đầu lúc 2:30pm"), để nhân viên biết trước và khách đến sớm có thể được đánh dấu Đã đến. Chưa có nút Không đến; nút này chỉ hiện khi đã quá giờ hẹn' },
  ] },
  { version: '0.22.1', notes: [
    { en: 'The phone number screen now has a Skip button when it comes up during Start service or Book a time, so you can carry on without a phone number. Back still cancels', vi: 'Màn hình số điện thoại nay có nút Bỏ qua khi hiện ra lúc Bắt đầu làm hoặc Đặt giờ, để tiếp tục mà không cần số điện thoại. Nút Quay lại vẫn là hủy' },
  ] },
  { version: '0.22.0', notes: [
    { en: 'Each In progress customer now has the visit stages: Arrived (the customer is waiting), Start (the tech began work), Finish (the tech is done, usually pressed only to squeeze another customer in) and then Paid at checkout. Arrived and Start take Now or a typed time. Anything nobody pressed is filled in at checkout (Start = the scheduled time, Finish = checkout). They only track times and change nothing on the calendar. Reports → Service times (owner only) shows waiting times, late starts and visits that run over, to spot problems with onboarding customers and the customer experience. Needs migration 061', vi: 'Mỗi khách Đang làm nay có các bước: Đã đến (khách đang chờ), Bắt đầu (thợ bắt đầu làm), Xong (thợ làm xong, thường chỉ bấm khi cần xếp thêm khách) rồi Đã thanh toán. Đã đến và Bắt đầu chọn Ngay bây giờ hoặc nhập giờ. Bước nào không ai bấm sẽ được điền khi thanh toán (Bắt đầu = giờ đã hẹn, Xong = lúc thanh toán). Chỉ theo dõi giờ, không thay đổi lịch. Báo cáo → Thời gian dịch vụ (chỉ chủ tiệm) cho thấy thời gian chờ, bắt đầu trễ và lịch hẹn bị quá giờ, để phát hiện vấn đề khi đón khách và trải nghiệm khách hàng. Cần chạy migration 061' },
  ] },
  { version: '0.21.1', notes: [
    { en: 'Buttons in the checkout no longer split a word across two lines (for example "profil / e" on View client profile). The text now wraps only between words and the button grows a little wider instead', vi: 'Các nút trong màn hình thanh toán không còn tách một từ sang hai dòng (ví dụ "profil / e" ở nút Xem hồ sơ khách). Chữ chỉ xuống dòng giữa các từ và nút sẽ rộng hơn một chút' },
  ] },
  { version: '0.21.0', notes: [
    { en: 'New Arrived button on each In progress customer: choose Start now or type a time to record when the service really started. It only tracks appointment lengths and changes nothing else. If it is not marked by checkout, the scheduled start time is used, and checkout records the end time. Needs migration 060', vi: 'Nút mới Đã đến trên mỗi khách Đang làm: chọn Bắt đầu ngay hoặc nhập giờ để ghi lại lúc dịch vụ thật sự bắt đầu. Chỉ dùng để theo dõi thời gian mỗi lịch hẹn, không thay đổi gì khác. Nếu chưa đánh dấu khi thanh toán, sẽ dùng giờ đã hẹn, và lúc thanh toán được ghi là giờ kết thúc. Cần chạy migration 060' },
  ] },
  { version: '0.20.0', notes: [
    { en: 'New "<tech> finished" button on each In progress customer: it ends the running service of that tech now, so their time opens up straight away (a walk-in or online customer may fit in). If nobody presses it, checkout is used as the finish time. Finishing early does not earn extra turn priority (the turn still counts the booked length). New Reports → Early finishes shows, per team member, how often and by how many minutes services end early, so you can spot rushing. Needs migration 059', vi: 'Nút mới "<thợ> đã xong" trên mỗi khách Đang làm: kết thúc dịch vụ đang làm của thợ ngay bây giờ, nên thời gian của thợ mở ngay (có thể nhận thêm khách vãng lai hoặc đặt online). Nếu không ai bấm, giờ thanh toán được dùng làm giờ xong. Xong sớm không được cộng ưu tiên lượt (lượt vẫn tính theo thời lượng đã đặt). Báo cáo → Xong sớm mới cho thấy từng thợ xong sớm bao nhiêu lần và bao nhiêu phút, để phát hiện làm vội. Cần chạy migration 059' },
  ] },
  { version: '0.19.4', notes: [
    { en: 'Start service now asks for the customer\'s name and then their phone number every time (when they are not already on file), each with a Skip button. Customers who already have a client record, and bookings started from the calendar, start straight away', vi: 'Bắt đầu làm nay luôn hỏi tên rồi số điện thoại của khách (khi chưa có trong hồ sơ), mỗi bước đều có nút Bỏ qua. Khách đã có hồ sơ và lịch hẹn bắt đầu từ lịch sẽ bắt đầu ngay' },
  ] },
  { version: '0.19.3', notes: [
    { en: 'Book a time with no name yet: after you pick a time, the name is asked, then the phone number, then the "Yes, book it" window opens. The time you picked is remembered, so you no longer have to pick it again. Skipping the phone number still books', vi: 'Đặt giờ khi chưa có tên: sau khi chọn giờ, hệ thống hỏi tên, rồi số điện thoại, rồi mở cửa sổ "Đồng ý đặt". Giờ đã chọn được nhớ nên không cần chọn lại. Bỏ qua số điện thoại vẫn đặt được' },
  ] },
  { version: '0.19.2', notes: [
    { en: '"Who is doing the service?" now has an "Any professional" button (when "Any professional = any free tech" is on in Online booking). The service goes on the cart with the tech who would take it right now; with Book a time the system then picks the techs and the booking stays movable (ANY) until the customer checks in', vi: '"Ai làm dịch vụ?" nay có nút "Bất kỳ thợ nào" (khi bật "Bất kỳ thợ nào = thợ rảnh" trong Đặt lịch online). Dịch vụ được thêm vào giỏ với thợ có thể nhận ngay lúc này; với Đặt giờ, hệ thống sẽ chọn thợ và lịch hẹn vẫn có thể đổi thợ (ANY) cho đến khi khách check-in' },
  ] },
  { version: '0.19.1', notes: [
    { en: 'Start service now also warns when the service would run past a tech\'s shift or past closing time (the latest shift end of the day). The pop-up says why, for example "Lyn\'s shift today is 9:00am to 5:00pm, but this service would run until 5:30pm", and you can still start anyway or switch staff member. Book a time now also offers times where the service runs up to 90 minutes past the end of a shift (online booking still never does)', vi: 'Bắt đầu làm nay cũng cảnh báo khi dịch vụ sẽ kéo dài quá ca làm của thợ hoặc quá giờ đóng cửa (giờ kết thúc ca muộn nhất trong ngày). Hộp thoại nêu lý do, ví dụ "Ca làm của Lyn hôm nay là 9:00am đến 5:00pm, nhưng dịch vụ này sẽ kéo dài đến 5:30pm", và bạn vẫn có thể bắt đầu hoặc đổi thợ. Đặt giờ nay cũng hiện các giờ mà dịch vụ kéo dài quá ca làm tối đa 90 phút (đặt lịch online vẫn không bao giờ cho phép)' },
  ] },
  { version: '0.19.0', notes: [
    { en: 'Book a time has an "Any professional" button (when "Any professional = any free tech" is on in Online booking): it shows the times when any free tech can do the services and the system picks the techs; the booking shows ANY on the calendar and can move between techs until the customer checks in', vi: 'Đặt giờ có nút "Bất kỳ thợ nào" (khi bật "Bất kỳ thợ nào = thợ rảnh" trong Đặt lịch online): hiện các giờ mà thợ nào rảnh cũng làm được và hệ thống tự chọn thợ; lịch hẹn hiện ANY trên lịch và có thể đổi thợ cho đến khi khách check-in' },
  ] },
  { version: '0.18.1', notes: [
    { en: 'On "Who is doing the service?" every tech now shows their next booking today (for example "Next booking 2:00pm–2:30pm"). It is red when the service being added would run into that booking and green when it finishes in time (or there is nothing else today). New "Use a turn system" switch in Settings → Turn rotation: when on, the tech who should take the client is recommended (always only a recommendation); when off there is no recommendation and the rotation options are hidden', vi: 'Trên "Ai làm dịch vụ?" mỗi thợ nay hiện lịch hẹn kế tiếp hôm nay (ví dụ "Lịch hẹn kế tiếp 2:00pm–2:30pm"). Màu đỏ khi dịch vụ đang thêm sẽ chạm vào lịch hẹn đó, màu xanh khi làm xong kịp (hoặc hôm nay không còn lịch). Công tắc mới "Dùng hệ thống xoay vòng" trong Cài đặt → Xoay vòng: khi bật, hệ thống gợi ý thợ nên nhận khách (luôn chỉ là gợi ý); khi tắt thì không gợi ý và các tùy chọn xoay vòng được ẩn' },
  ] },
  { version: '0.17.2', notes: [
    { en: 'The "Who is doing the service?" list now also marks techs who have a booking right now that has not been started yet, as "Booked until …". Before, only techs already in the chair showed "Busy until …", so a tech with a booked customer looked free', vi: 'Danh sách "Ai làm dịch vụ?" nay cũng đánh dấu thợ đang có lịch hẹn ngay lúc này mà chưa bắt đầu là "Có hẹn đến …". Trước đây chỉ thợ đang làm mới hiện "Bận đến …", nên thợ có khách đặt lịch trông như đang rảnh' },
  ] },
  { version: '0.17.1', notes: [
    { en: 'Pressing Start service with no customer name now asks for one. "Add name" opens the name screen and then starts the service; "Skip (walk-in)" starts it right away as a walk-in. A name or phone number can still be added or changed later', vi: 'Nhấn Bắt đầu dịch vụ khi chưa có tên khách nay sẽ hỏi tên. "Thêm tên" mở màn hình nhập tên rồi bắt đầu dịch vụ; "Bỏ qua (khách vãng lai)" bắt đầu ngay như khách vãng lai. Vẫn có thể thêm hoặc đổi tên, số điện thoại sau' },
  ] },
  { version: '0.17.0', notes: [
    { en: 'When Start service warns that a tech is busy or not working, there is now a "Switch staff member" button. It takes that service off the customer and opens the tech menu so you can pick someone else', vi: 'Khi Bắt đầu dịch vụ cảnh báo thợ đang bận hoặc không làm việc, nay có thêm nút "Đổi thợ". Nút này gỡ dịch vụ đó khỏi khách và mở danh sách thợ để chọn người khác' },
  ] },
  { version: '0.16.2', notes: [
    { en: 'Adding a service to a customer no longer asks for a PIN. The PIN is only asked when taking payment (with staff PINs on)', vi: 'Thêm dịch vụ cho khách không còn hỏi PIN. PIN chỉ được hỏi khi thu tiền (khi bật PIN nhân viên)' },
  ] },
  { version: '0.16.1', notes: [
    { en: 'Taking payment with staff PINs on is now one step: just type your PIN. The PIN says who you are, so there is no list of names to tap first. Each tech needs a different PIN. Needs migration 057', vi: 'Thu tiền khi bật PIN nay chỉ một bước: chỉ cần nhập PIN. PIN cho biết bạn là ai nên không cần bấm chọn tên. Mỗi thợ cần một PIN khác nhau. Cần chạy migration 057' },
  ] },
  { version: '0.16.0', notes: [
    { en: 'When "Ask each tech for their PIN" is on, the tech taking payment taps their name and enters their own PIN before the total is shown. The sale then records who collected the payment (shown on the slip). Needs migration 056. With PINs off, nothing changes', vi: 'Khi bật "Hỏi mã PIN của thợ", thợ thu tiền bấm tên và nhập PIN của mình trước khi hiện tổng tiền. Phiếu sẽ ghi lại ai đã thu tiền (hiện trên phiếu). Cần chạy migration 056. Khi tắt PIN thì không có gì thay đổi' },
  ] },
  { version: '0.15.2', notes: [
    { en: 'Start service now also checks that the tech is working today. If they have time off, the salon is closed, today is not one of their days or their hours are not set, it says why (for example "hours not set") and asks "Would you like to start the service anyway?", so the service can start now and the hours be set later', vi: 'Bắt đầu dịch vụ nay cũng kiểm tra thợ có làm hôm nay không. Nếu thợ nghỉ phép, tiệm đóng cửa, hôm nay không phải ngày làm của thợ hoặc chưa đặt giờ làm, hệ thống nói rõ lý do (ví dụ "chưa đặt giờ làm") và hỏi "Bạn có muốn bắt đầu dịch vụ dù vậy không?", để bắt đầu ngay và đặt giờ sau' },
  ] },
  { version: '0.15.1', notes: [
    { en: 'Setting or removing the access code or the owner void code now asks for your admin password again. Removing a code always asks; setting one asks unless you entered the password in the last 3 minutes', vi: 'Đặt hoặc xóa mã truy cập hay mã hủy của chủ nay phải nhập lại mật khẩu quản trị. Xóa mã luôn hỏi; đặt mã chỉ hỏi nếu bạn chưa nhập mật khẩu trong 3 phút qua' },
  ] },
  { version: '0.15.0', notes: [
    { en: 'In progress: tap a customer and their checkout appears on the right, with no screen change, so reception can click through customers without pressing Back. Each customer card has an Edit button to change their services', vi: 'Đang làm: bấm vào khách là phần tính tiền của họ hiện ở bên phải, không đổi màn hình, nên lễ tân bấm qua từng khách mà không cần nút Quay lại. Mỗi thẻ khách có nút Sửa để đổi dịch vụ' },
    { en: 'The "WALK-IN/Checkout" menu item is now "New booking". Every click starts a clear, empty booking, even if another customer was still on screen', vi: 'Mục "KHÁCH VÃNG LAI/Tính tiền" nay là "Đặt lịch mới". Mỗi lần bấm là bắt đầu một lượt mới, trống, kể cả khi còn khách khác trên màn hình' },
  ] },
  { version: '0.14.5', notes: [
    { en: 'Number pads (owner code, discount, price, tips, phone) no longer stretch tall when the browser is zoomed out: they stop at a comfortable size', vi: 'Bàn phím số (mã chủ, giảm giá, giá, tiền tip, số điện thoại) không còn bị kéo dài khi thu nhỏ trình duyệt: chỉ cao tối đa một cỡ vừa phải' },
  ] },
  { version: '0.14.3', notes: [
    { en: 'In progress cards now have a "View client profile" button (for customers who are in the client list). It opens the full client profile: notes, phone, email, upcoming and recent appointments, past visits, favourite techs. Notes, phone and email can be edited there', vi: 'Thẻ Đang làm nay có nút "Xem hồ sơ khách" (cho khách có trong danh sách khách). Mở hồ sơ khách đầy đủ: ghi chú, số điện thoại, email, lịch hẹn sắp tới và gần đây, các lần đã làm, thợ yêu thích. Có thể sửa ghi chú, số điện thoại và email tại đó' },
  ] },
  { version: '0.14.2', notes: [
    { en: 'In progress cards: the No-show and Cancel service buttons are now always the same size and sit at the bottom of every card, whatever the name length', vi: 'Thẻ Đang làm: nút Không đến và Hủy dịch vụ nay luôn cùng cỡ và nằm sát đáy mọi thẻ, dù tên dài hay ngắn' },
  ] },
  { version: '0.14.1', notes: [
    { en: 'Checkout text never spills out of its box any more: long names (like "Nail Enhancement/Extension") wrap onto more rows, breaking after a "/" first, on every screen and tile size', vi: 'Chữ ở màn hình tính tiền không còn tràn ra ngoài ô: tên dài (như "Nail Enhancement/Extension") tự xuống dòng, ưu tiên ngắt sau dấu "/", ở mọi màn hình và cỡ ô' },
  ] },
  { version: '0.14.0', notes: [
    { en: 'Checkout now starts with the service: choose the group and the service first, then who is doing it. Only techs who can do that service are shown, free techs first, and anyone in the chair says "Busy until …"', vi: 'Tính tiền nay bắt đầu bằng dịch vụ: chọn nhóm và dịch vụ trước, rồi chọn ai làm. Chỉ hiện thợ làm được dịch vụ đó, thợ rảnh đứng trước, thợ đang làm ghi "Bận đến …"' },
    { en: 'New "In progress" link under Checkout in the left menu opens the In progress screen in one tap', vi: 'Mục "Đang làm" mới dưới Tính tiền trong menu bên trái mở thẳng màn hình Đang làm chỉ bằng một chạm' },
  ] },
  { version: '0.13.4', notes: [
    { en: 'Every number-pad screen (cash, tip, discount, price, codes, phone) now fits the screen without scrolling at every tile size: the pad shrinks to the space left. The pay-method tiles do the same', vi: 'Mọi màn hình có bàn phím số (tiền mặt, tip, giảm giá, giá, mã, số điện thoại) nay vừa màn hình mà không cần cuộn ở mọi cỡ ô: bàn phím tự thu nhỏ theo chỗ còn lại. Các ô chọn cách thanh toán cũng vậy' },
    { en: 'Cash: the quick-amount buttons are in one row, and the Tip and Change labels sit above their boxes', vi: 'Tiền mặt: các nút số tiền nhanh nằm trên một hàng, nhãn Tip và Tiền thối nằm phía trên ô' },
    { en: 'Tips are always typed in (no 15% / 18% / 20% buttons), and e-transfer payments can now have a tip', vi: 'Tiền tip luôn nhập tay (bỏ các nút 15% / 18% / 20%), và thanh toán e-transfer nay cũng có thể có tip' },
    { en: 'Discount screen is centred, says No Discount, and its words stay inside the buttons', vi: 'Màn hình giảm giá được căn giữa, ghi Không Giảm Giá và chữ nằm gọn trong nút' },
    { en: 'The name for a new phone number is typed in a box at the top, like Add name. Reopening Add name or Phone number for a customer created on this sale shows what was entered, and saving changes that customer instead of making a new one', vi: 'Tên cho số điện thoại mới được nhập trong hộp ở phía trên, giống Thêm tên. Mở lại Thêm tên hoặc Số điện thoại của khách vừa tạo sẽ hiện thông tin đã nhập, và lưu sẽ sửa khách đó thay vì tạo khách mới' },
  ] },
  { version: '0.13.3', notes: [
    { en: 'In progress now also lists booked customers (online or from the calendar) as soon as their appointment time has passed today, with a No-show button for anyone who did not come in. Nothing is changed on the calendar until you act, so no-shows are not flagged in the activity log', vi: 'Đang thực hiện nay cũng hiện khách đã đặt lịch (online hoặc từ lịch) ngay khi qua giờ hẹn hôm nay, kèm nút Không đến cho khách không tới. Lịch không bị thay đổi cho đến khi bạn thao tác, nên không bị đánh dấu trong nhật ký hoạt động' },
  ] },
  { version: '0.13.2', notes: [
    { en: 'Discount screen: the amount box and the Back / No discount / OK buttons now match the number pad width, and the $ / % toggle sits above the 3', vi: 'Màn hình giảm giá: ô số tiền và các nút Quay lại / Không giảm giá / OK nay rộng bằng bàn phím số, nút $ / % nằm trên phím 3' },
    { en: 'A customer who is already in the client list can no longer be edited at the checkout: Name and Phone number now show their details and notes (read-only). Customers created during this sale stay editable until it is closed', vi: 'Khách đã có trong danh sách khách không thể sửa tại quầy thanh toán nữa: Tên và Số điện thoại chỉ hiển thị thông tin và ghi chú. Khách tạo trong lần bán này vẫn sửa được cho đến khi đóng' },
    { en: 'Picking a customer from In progress no longer shows the From the calendar bar (with the full slip form button); that bar is only for customers opened from the calendar', vi: 'Chọn khách từ Đang thực hiện không còn hiện thanh Từ lịch (có nút biểu mẫu đầy đủ); thanh đó chỉ dành cho khách mở từ lịch' },
    { en: 'The version number moved to small text under the signed-in email in the header (tap it for the list of updates)', vi: 'Số phiên bản chuyển thành chữ nhỏ dưới email đăng nhập ở đầu trang (bấm vào để xem danh sách cập nhật)' },
  ] },
  { version: '0.13.1', notes: [
    { en: 'Cash payment: new Tip (cash) box under the number pad, and Change to give back now sits under the pad too, so the keys no longer jump. Change shows only what is left after the bill and the tip; cash tips are saved for the tech', vi: 'Thanh toán tiền mặt: có ô Tiền tip (tiền mặt) dưới bàn phím số, và Tiền thối lại cũng nằm dưới bàn phím nên các phím không còn nhảy. Tiền thối chỉ tính phần còn lại sau hóa đơn và tiền tip; tiền tip mặt được ghi cho thợ' },
  ] },
  { version: '0.13.0', notes: [
    { en: 'New on/off switch for the big-button checkout (Admin → Settings → Salon & payments). Off = the app works exactly like the booking core: no Checkout menu, and Calendar → Checkout opens the slip form', vi: 'Thêm nút bật/tắt tính tiền nút lớn (Quản trị → Cài đặt → Salon & thanh toán). Tắt = ứng dụng hoạt động y như bản đặt lịch gốc: không có mục Tính tiền, và Thanh toán từ Lịch mở phiếu thường' },
  ] },
  { version: '0.12.0', notes: [
    { en: 'New Book a time button next to Start service: shows the free times for the services in the cart (today and the next days), then books the customer for the time chosen', vi: 'Nút Đặt giờ mới cạnh Bắt đầu làm: hiện các giờ còn trống cho dịch vụ trong giỏ (hôm nay và những ngày tới), rồi đặt giờ cho khách' },
  ] },
  { version: '0.11.1', notes: [
    { en: 'Every checkout screen now follows the tile size (List / Small / Medium / Large): Pay, In progress, tech PIN, cancel / undo, pick-a-line and undo-sale', vi: 'Mọi màn hình thanh toán nay theo cỡ ô (Danh sách / Nhỏ / Vừa / Lớn): Thanh toán, Đang làm, mã PIN, huỷ / hoàn tác, chọn dòng và hoàn tác bán hàng' },
  ] },
  { version: '0.11.0', notes: [
    { en: 'Add name now searches the client list as you type — tap a match to use that client, or press OK to save just the name', vi: 'Thêm tên nay tìm trong danh sách khách khi đang gõ — chạm vào kết quả để chọn khách, hoặc bấm OK để chỉ lưu tên' },
  ] },
  { version: '0.10.5', notes: [
    { en: 'Discount: amount box on top with a $ / % toggle; Add name is now a card at the top of the screen so the iPad keyboard never covers it', vi: 'Giảm giá: ô số tiền ở trên cùng với nút gạt $ / %; Thêm tên nay là thẻ nhỏ ở đầu màn hình nên bàn phím iPad không che được' },
  ] },
  { version: '0.10.4', notes: [
    { en: 'Discount, name, phone, code and price screens follow the tile size and fit on the screen (discount is two columns); the name box no longer hides behind the iPad keyboard and the page no longer stays zoomed in afterwards', vi: 'Các màn hình giảm giá, tên, số điện thoại, mã và giá theo cỡ ô và vừa màn hình (giảm giá chia hai cột); ô nhập tên không còn bị bàn phím iPad che và trang không còn bị phóng to sau đó' },
  ] },
  { version: '0.10.3', notes: [
    { en: 'Checkout: removed the second language button (use the one at the top of the screen next to Sign out)', vi: 'Thanh toán: bỏ nút đổi ngôn ngữ thứ hai (dùng nút ở trên cùng cạnh Đăng xuất)' },
  ] },
  { version: '0.10.2', notes: [
    { en: 'Checkout: smaller title, In progress, tile-size and language buttons; the checkout window (cart) grows or shrinks with the tile size chosen (List is smallest, Large is biggest)', vi: 'Thanh toán: tiêu đề và các nút Đang làm, cỡ ô, ngôn ngữ nhỏ hơn; giỏ hàng to hay nhỏ theo cỡ ô đã chọn (Danh sách nhỏ nhất, Lớn to nhất)' },
  ] },
  { version: '0.10.1', notes: [
    { en: 'Smaller number pad on the code and price screens; OK and Back stay visible at the bottom; the pad no longer re-attaches its keyboard listener on every key', vi: 'Bàn phím số nhỏ hơn ở màn hình mã và giá; nút OK và Quay lại luôn hiện ở dưới; bàn phím số không còn gắn lại bộ lắng nghe phím mỗi lần bấm' },
  ] },
  { version: '0.10.0', notes: [
    { en: 'Checkout: choose the tile size (List, Small, Medium, Large) with the buttons at the top — remembered on each device; the language switch is now one button', vi: 'Thanh toán: chọn cỡ ô (Danh sách, Nhỏ, Vừa, Lớn) bằng các nút ở trên — nhớ theo từng thiết bị; nút đổi ngôn ngữ nay chỉ còn một nút' },
  ] },
  { version: '0.9.4', notes: [
    { en: 'Checkout on iPad: services get most of the cart; Start service and Pay sit side by side, the four extra buttons and Start over are smaller', vi: 'Thanh toán trên iPad: dịch vụ chiếm phần lớn giỏ hàng; nút Bắt đầu và Thanh toán nằm cạnh nhau, bốn nút phụ và nút Làm lại nhỏ hơn' },
  ] },
  { version: '0.9.3', notes: [
    { en: 'Checkout on short screens (iPad): the cart tightens up so the list of services is always visible above the totals and Pay', vi: 'Thanh toán trên màn hình thấp (iPad): giỏ hàng gọn lại để danh sách dịch vụ luôn hiện phía trên tổng tiền và nút Thanh toán' },
  ] },
  { version: '0.9.2', notes: [
    { en: 'Checkout: services now show one button per category; tap a category to see its services (less scrolling on the iPad)', vi: 'Thanh toán: dịch vụ nay hiện mỗi nhóm một nút; chạm vào nhóm để xem các dịch vụ (ít phải cuộn hơn trên iPad)' },
  ] },
  { version: '0.9.1', notes: [
    { en: 'Checkout fits the iPad screen: smaller tiles, cart and Pay button always fully visible, tiles scroll on their own, and the Done button stays at the bottom while picking add-ons', vi: 'Màn hình thanh toán vừa với iPad: ô nhỏ hơn, giỏ hàng và nút Thanh toán luôn hiện đủ, các ô tự cuộn riêng, và nút Xong luôn nằm dưới khi chọn dịch vụ thêm' },
  ] },
  { version: '0.9.0', notes: [
    { en: 'New service menu template and import: works out categories, which are add-on categories, descriptions, lengths and Vietnamese names, and shows a preview before saving', vi: 'Tệp mẫu và cách nhập dịch vụ mới: tự nhận ra nhóm, nhóm dịch vụ thêm, mô tả, thời gian và tên tiếng Việt, và cho xem trước khi lưu' },
    { en: 'Start from a menu now includes Vietnamese names, lengths, add-on rules and pick-one groups', vi: 'Bảng dịch vụ mẫu nay có tên tiếng Việt, thời gian, quy tắc dịch vụ thêm và nhóm chọn một' },
  ] },
  { version: '0.8.1', notes: [
    { en: 'The number pad also accepts the keyboard: number row and numpad, Backspace to delete, Enter to confirm codes and prices', vi: 'Bàn phím số trên màn hình cũng nhận phím từ bàn phím: hàng số và numpad, Backspace để xóa, Enter để xác nhận mã và giá' },
  ] },
  { version: '0.8.0', notes: [
    { en: 'Cancel service on each In progress customer — needs the owner void code and a reason', vi: 'Hủy dịch vụ cho khách đang làm — cần mã hủy của chủ tiệm và lý do' },
    { en: 'Undo last sale: free for the first minute, then needs the owner void code; a reason is always asked', vi: 'Hủy phiếu vừa rồi: miễn phí trong phút đầu, sau đó cần mã hủy của chủ tiệm; luôn hỏi lý do' },
    { en: 'Admin → Checkout: set the owner void code', vi: 'Admin → Tính tiền: đặt mã hủy của chủ tiệm' },
    { en: 'Daily Close lists sales voided and services cancelled that day, with reasons', vi: 'Đóng ngày liệt kê phiếu bị hủy và dịch vụ bị hủy trong ngày, kèm lý do' },
  ] },
  { version: '0.7.0', notes: [
    { en: 'In progress button: lists customers who started but are not checked out yet — tap one to check out', vi: 'Nút Đang làm: danh sách khách đã bắt đầu nhưng chưa tính tiền — bấm vào để tính tiền' },
    { en: 'Add name: put a customer\'s name on the sale without a phone number', vi: 'Thêm tên: ghi tên khách vào phiếu mà không cần số điện thoại' },
    { en: 'The menu on the left no longer shrinks on the checkout page', vi: 'Menu bên trái không còn thu nhỏ ở trang tính tiền' },
  ] },
  { version: '0.6.0', notes: [
    { en: 'Start service: puts the customer on the calendar now, and warns if the tech has an appointment in the way', vi: 'Bắt đầu làm: ghi khách vào lịch ngay, và báo nếu thợ có lịch hẹn vướng' },
    { en: 'Checkout from the calendar opens the big-button checkout', vi: 'Tính tiền từ lịch mở màn hình nút lớn' },
    { en: 'Roomier iPad layout and a taller summary; sidebar tab renamed WALK-IN/Checkout', vi: 'Giao diện iPad thoáng hơn, phần tổng kết cao hơn; đổi tên thành KHÁCH VÃNG LAI/Tính tiền' },
  ] },
  { version: '0.5.0', notes: [
    { en: 'Admin → Checkout: access code (starts as 1234), staff PINs, undo time', vi: 'Admin → Tính tiền: mã cho phép (ban đầu là 1234), mã PIN của thợ, thời gian hủy phiếu' },
    { en: 'Change price, discount, add phone number, undo last sale', vi: 'Đổi giá, giảm giá, thêm số điện thoại, hủy phiếu vừa rồi' },
    { en: 'A sale that fails to save its services is no longer left half-saved', vi: 'Phiếu không lưu được dịch vụ sẽ không còn bị lưu dở' },
  ] },
  { version: '0.4.0', notes: [
    { en: 'Pay screen: cash (with change due), credit, debit, gift card, e-transfer and split; card tips', vi: 'Màn hình thanh toán: tiền mặt (có tiền thối), thẻ tín dụng, ghi nợ, thẻ quà tặng, chuyển khoản, chia nhiều cách; tip bằng thẻ' },
  ] },
  { version: '0.3.0', notes: [
    { en: 'Big-button checkout: choose tech (optional PIN), services and add-ons, cart always visible', vi: 'Tính tiền nút lớn: chọn thợ (có thể có PIN), dịch vụ và dịch vụ thêm, giỏ luôn hiện' },
  ] },
  { version: '0.2.0', notes: [
    { en: 'Tiếng Việt / English button, remembered on each device; Vietnamese service names', vi: 'Nút Tiếng Việt / English, nhớ theo từng máy; tên dịch vụ tiếng Việt' },
  ] },
  { version: '0.1.0', notes: [
    { en: 'Walk-in foundations: PIN and access-code storage, add-on rules', vi: 'Nền tảng khách vãng lai: lưu mã PIN và mã cho phép, quy tắc dịch vụ thêm' },
  ] },
]
