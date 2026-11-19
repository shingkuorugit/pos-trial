/** A small ON/OFF slider. Turning it on calls onChange(true) immediately;
 * turning it off also just calls onChange(false) — callers that need a
 * confirmation first (e.g. archiving a tech) open their own dialog there
 * instead of writing straight away. */
export default function Switch({ on, onChange, disabled, title }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative inline-flex h-6 w-11 items-center rounded-full shrink-0 transition-colors focus:outline-none focus:ring-2 focus:ring-pink-400 disabled:opacity-40 disabled:cursor-not-allowed ${
        on ? 'bg-green-500' : 'bg-gray-300'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${
          on ? 'translate-x-5' : 'translate-x-0.5'
        }`}
      />
    </button>
  )
}
