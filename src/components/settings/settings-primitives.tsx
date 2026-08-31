"use client"

import { useId, type ReactNode } from "react"

/**
 * A titled group of related rows.
 *
 * Grouping is what makes a long settings page readable: the eye lands on a
 * heading, then scans a short list, rather than one undifferentiated column.
 */
export function SettingsGroup({
  title,
  description,
  children,
}: {
  readonly title: string
  readonly description?: string
  readonly children: ReactNode
}) {
  return (
    <section className="mb-10">
      <div className="mb-3 px-1">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-white/45">
          {title}
        </h2>
        {description ? (
          <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-white/40">
            {description}
          </p>
        ) : null}
      </div>
      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#18181d]">
        {children}
      </div>
    </section>
  )
}

/**
 * One setting: what it is on the left, the control on the right.
 *
 * The control keeps its own column so a column of them stays aligned however
 * long the labels get. Below `sm` the row stacks instead of crushing both
 * halves into a narrow screen.
 */
export function SettingsRow({
  label,
  description,
  control,
  htmlFor,
}: {
  readonly label: string
  readonly description?: string
  readonly control: ReactNode
  readonly htmlFor?: string
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-white/[0.07] px-4 py-3.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-5 sm:py-4">
      <div className="min-w-0">
        <label
          htmlFor={htmlFor}
          className="block text-[14px] font-medium leading-snug text-white/90"
        >
          {label}
        </label>
        {description ? (
          <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-white/40">
            {description}
          </p>
        ) : null}
      </div>
      <div className="shrink-0 sm:pl-2">{control}</div>
    </div>
  )
}

/** A read-only fact — where data lives, what a fixed policy is. */
export function SettingsFact({ value }: { readonly value: string }) {
  return (
    <span className="font-mono text-[12.5px] text-white/55">{value}</span>
  )
}

export function SettingsToggle({
  checked,
  onChange,
  label,
  id,
}: {
  readonly checked: boolean
  readonly onChange: (next: boolean) => void
  readonly label: string
  readonly id?: string
}) {
  const generatedId = useId()
  return (
    <button
      id={id ?? generatedId}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
        checked ? "bg-[var(--primary)]" : "bg-white/15"
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-[3px] h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 motion-reduce:transition-none ${
          checked ? "translate-x-[21px]" : "translate-x-[3px]"
        }`}
      />
    </button>
  )
}

/**
 * A small set of mutually exclusive choices, shown all at once.
 *
 * A segmented control beats a dropdown here because the options are few and
 * short: the user sees what else is available without opening anything.
 */
export function SettingsSegmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  readonly value: T
  readonly options: readonly { readonly value: T; readonly label: string }[]
  readonly onChange: (next: T) => void
  readonly label: string
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-lg bg-white/[0.06] p-0.5"
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={`rounded-[7px] px-3 py-1.5 text-[13px] font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)] motion-reduce:transition-none ${
              selected
                ? "bg-white/[0.14] text-white shadow-[0_1px_0_rgb(255_255_255/0.08)_inset]"
                : "text-white/50 hover:text-white/75"
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
