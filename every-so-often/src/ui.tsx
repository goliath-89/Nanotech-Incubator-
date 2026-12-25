import { useEffect, useRef, type ReactNode } from 'react'
import { CreditCard, HeartPulse, House, Package, Wrench, X, type LucideIcon } from 'lucide-react'
import type { Category, Status } from './logic'

export const CATEGORIES: { id: Category; label: string; icon: LucideIcon }[] = [
  { id: 'home', label: 'Home & Appliances', icon: House },
  { id: 'auto', label: 'Auto & Gear', icon: Wrench },
  { id: 'health', label: 'Habits & Health', icon: HeartPulse },
  { id: 'restock', label: 'Restock & Supplies', icon: Package },
  { id: 'documents', label: 'Cards & Documents', icon: CreditCard },
]
export const categoryOf = (id: Category) => CATEGORIES.find((c) => c.id === id)!

const BAR = { overdue: 'bg-late', soon: 'bg-soon', ok: 'bg-good' }
const BADGE = { overdue: 'bg-red-50 text-red-700', soon: 'bg-amber-50 text-amber-800', ok: 'bg-emerald-50 text-emerald-800' }

export function Bar({ status, label }: { status: Status; label: string }) {
  const pct = Math.round(status.progress * 100)
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
      className="h-2 overflow-hidden rounded-full bg-gray-100">
      <div className={`h-full rounded-full transition-all duration-500 ${BAR[status.level]}`} style={{ width: `${Math.max(3, pct)}%` }} />
    </div>
  )
}

export const Badge = ({ status, children }: { status: Status; children: ReactNode }) => (
  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[13px] font-medium whitespace-nowrap ${BADGE[status.level]}`}>{children}</span>
)

export const Pill = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" aria-pressed={on} onClick={onClick}
    className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium whitespace-nowrap transition active:scale-[0.97] ${
      on ? 'border-ink bg-ink text-onink' : 'border-line bg-surface text-gray-600 hover:bg-gray-50 hover:text-ink'}`}>
    {children}
  </button>
)

export function Segments<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-xl bg-gray-200/70 p-1">
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`min-h-10 flex-1 rounded-lg px-1.5 text-sm whitespace-nowrap font-medium transition ${
            value === id ? 'bg-raised text-ink shadow-xs' : 'text-gray-600 hover:text-ink'}`}>
          {text}
        </button>
      ))}
    </div>
  )
}

/** A sheet from the bottom on phones, a centred dialog on larger screens. */
export function Sheet({ title, onClose, children, footer, dismissOnBackdrop = true }: {
  title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; dismissOnBackdrop?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    if (!el.open) el.showModal()
    const scroll = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => { document.documentElement.style.overflow = scroll }
  }, [])
  return (
    <dialog ref={ref} aria-labelledby="sheet-title"
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onMouseDown={(e) => { if (dismissOnBackdrop && e.target === e.currentTarget) onClose() }}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none animate-drawer overflow-hidden rounded-t-3xl bg-surface text-ink shadow-xl backdrop:bg-black/45 sm:m-auto sm:max-w-lg sm:rounded-3xl">
      <div className="flex max-h-[92dvh] flex-col">
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <h2 id="sheet-title" className="pt-1.5 text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose}
            className="-mr-1 flex size-11 shrink-0 items-center justify-center rounded-full text-slate hover:bg-gray-100">
            <X size={20} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
        {footer && <div className="border-t border-line bg-surface p-4">{footer}</div>}
      </div>
    </dialog>
  )
}

export const Label = ({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) =>
  htmlFor ? <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium">{children}</label>
    : <div className="mb-1.5 text-sm font-medium">{children}</div>
