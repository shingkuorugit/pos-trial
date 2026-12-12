/**
 * A large window over the current page (about 75% wide, 80% tall) that starts after the sidebar,
 * so the menu and the page behind it stay visible. Used for the big-button booking window on the
 * Calendar and the calendar picker on the checkout. Close it from inside (Cancel / Back).
 */
export default function BigWindow({ children }) {
  return (
    <div className="fixed inset-y-0 right-0 left-[var(--app-sidebar-w,0px)] z-50 flex items-center justify-center bg-black/40 p-3">
      <div className="h-[82dvh] w-[78%] min-w-[min(100%,46rem)] max-w-full overflow-auto rounded-3xl bg-gray-50 p-4 shadow-2xl">
        {children}
      </div>
    </div>
  )
}
