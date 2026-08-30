/**
 * The one visible sign that the palette exists.
 *
 * A shortcut nobody knows about is a shortcut nobody uses, and this app has no
 * onboarding to teach it. Both chords are shown rather than one guessed from
 * the platform — the palette accepts both, so the hint should say both.
 */
export function CommandPaletteHint({ className = "" }: { readonly className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11.5px] text-white/30 ${className}`}>
      <kbd className="rounded border border-white/12 px-1.5 py-0.5 font-sans">⌘K</kbd>
      <span aria-hidden="true">/</span>
      <kbd className="rounded border border-white/12 px-1.5 py-0.5 font-sans">Ctrl K</kbd>
      <span>命令面板</span>
    </span>
  )
}
