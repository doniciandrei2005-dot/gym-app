// Small shared building blocks for every screen.
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

/**
 * The part of the screen the keyboard leaves visible (iPhone). While the keyboard is open, sheets fill exactly
 * that area, so they neither hide under the keyboard nor jump when their content (e.g. search results) changes.
 */
function useVisibleArea(): { top: number; height: number; keyboard: boolean } | null {
  const [a, setA] = useState<{ top: number; height: number; keyboard: boolean } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () => setA({ top: vv.offsetTop, height: vv.height, keyboard: window.innerHeight - vv.height > 120 });
    on();
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on);
    return () => { vv.removeEventListener('resize', on); vv.removeEventListener('scroll', on); };
  }, []);
  return a;
}

export function Sheet({ title, children, onClose, closeLabel = 'Close' }: { title?: string; children: ComponentChildren; onClose: () => void; closeLabel?: string }) {
  const area = useVisibleArea();
  const kb = !!area?.keyboard;
  return (
    <div class={kb ? 'sheet-bg kb' : 'sheet-bg'} style={area && kb ? { top: `${area.top}px`, height: `${area.height}px`, bottom: 'auto' } : undefined} onClick={onClose}>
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
