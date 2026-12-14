// Small shared building blocks for every screen.
import type { ComponentChildren } from 'preact';

export function Sheet({ title, children, onClose, closeLabel = 'Close' }: { title?: string; children: ComponentChildren; onClose: () => void; closeLabel?: string }) {
  return (
    <div class="sheet-bg" onClick={onClose}>
      <div class="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div class="sheet-grip" aria-hidden="true" />
        {title && <h2 class="sheet-title">{title}</h2>}
        {children}
        <button class="ghost" onClick={onClose}>{closeLabel}</button>
      </div>
    </div>
  );
}

/** An on/off switch row: label on the left, switch on the right. */
export function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="switch-row">
      <span>{label}{hint && <small>{hint}</small>}</span>
      <input type="checkbox" role="switch" class="switch" checked={checked} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />
    </label>
  );
}

export function Loading({ err }: { err?: string }) {
  return <section class="card empty">{err || 'Loading…'}</section>;
}
