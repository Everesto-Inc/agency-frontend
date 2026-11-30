import type { Schemas } from '@/api/client';

/** Month select on the gradient board (white on glass). */
export function MonthPicker({ months, value, onChange }:
  { months?: Schemas['MonthsResponse']; value?: string; onChange: (m: string) => void }) {
  if (!months) return null;
  return (
    <label className="inline-flex items-center gap-2 text-sm font-medium text-muted">
      <span className="sr-only">Month</span>
      <select
        value={value ?? months.current}
        onChange={e => onChange(e.target.value)}
        className="h-9 rounded-lg bg-panel px-3 font-medium text-ink shadow-[var(--shadow-card)] outline-none hover:bg-bubble"
      >
        {months.months.map(m => <option key={m.month} value={m.month} disabled={!m.has_data && !m.is_current}>{m.label}</option>)}
      </select>
    </label>
  );
}
