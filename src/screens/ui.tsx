// Small shared building blocks for every screen.
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

/**
 * The part of the screen the keyboard leaves visible (iPhone). While the keyboard is open, sheets fill exactly
 * that area, so they neither hide under the keyboard nor jump when their content (e.g. search results) changes.
 */
function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range'].includes((el as HTMLInputElement).type);
}

/** The part of the screen not covered by the keyboard. iPhone home-screen apps don't always
 *  shrink innerHeight, so a focused text field also counts as "keyboard open". */
function useVisibleArea(): { top: number; height: number; keyboard: boolean } | null {
  const [a, setA] = useState<{ top: number; height: number; keyboard: boolean } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    const on = () => {
      const h = vv ? vv.height : window.innerHeight;
      setA({ top: vv ? vv.offsetTop : 0, height: h, keyboard: window.innerHeight - h > 120 || isTyping() });
    };
    const later = () => setTimeout(on, 50);
    on();
    vv?.addEventListener('resize', on);
    vv?.addEventListener('scroll', on);
    document.addEventListener('focusin', later);
    document.addEventListener('focusout', later);
    return () => {
      vv?.removeEventListener('resize', on);
      vv?.removeEventListener('scroll', on);
      document.removeEventListener('focusin', later);
      document.removeEventListener('focusout', later);
    };
  }, []);
  return a;
}

/** A bottom panel. `full`: always fills the visible screen from the top, so a list that grows
 *  or shrinks under a search box never moves the box. */
export function Sheet({ title, children, onClose, closeLabel = 'Close', full = false }: { title?: string; children: ComponentChildren; onClose: () => void; closeLabel?: string; full?: boolean }) {
  const area = useVisibleArea();
  const fixed = full || !!area?.keyboard;
  useEffect(() => {
    const root = document.documentElement;
    const prev = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => { root.style.overflow = prev; };
  }, []);
  return (
    <div class={fixed ? 'sheet-bg kb' : 'sheet-bg'} style={area && fixed ? { top: `${area.top}px`, height: `${area.height}px`, bottom: 'auto' } : undefined} onClick={onClose}>
      <div class={full ? 'sheet full' : 'sheet'} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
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

/** A small i in a title: the explanation opens under it, so it is there when you want it and out of the way when you don't. */
export function Info({ children }: { children: ComponentChildren }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" class={'info-btn' + (open ? ' on' : '')} aria-label={open ? 'Hide the explanation' : 'What is this?'} aria-expanded={open}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(!open); }}><span aria-hidden="true">i</span></button>
      {open && <span class="info-text" role="note" onClick={(e) => e.stopPropagation()}>{children}</span>}
    </>
  );
}

/** While a screen loads: grey placeholder cards in the shape of content. With an error: the message. */
export function Loading({ err }: { err?: string }) {
  if (err) return <section class="card empty">{err}</section>;
  return (
    <div class="skeleton" role="status" aria-label="Loading">
      {[0, 1, 2].map((i) => (
        <section class="card">
          <span class="sk sk-title" />
          <span class="sk" style={{ width: i === 1 ? '60%' : '85%' }} />
          <span class="sk" style={{ width: '45%' }} />
        </section>
      ))}
    </div>
  );
}

/** iPhone only opens the keyboard for a focus made during the tap itself. Call this in the tap
 * handler that opens a sheet with an autoFocus field: a hidden field takes focus now and keeps the
 * keyboard up until the sheet's field takes it over a moment later. */
export function primeKeyboard() {
  const el = document.createElement('input');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'position:fixed;top:40%;left:0;width:1px;height:1px;opacity:0;border:0;padding:0;font-size:16px';
  document.body.appendChild(el);
  el.focus();
  el.addEventListener('blur', () => el.remove());
  setTimeout(() => el.remove(), 1500);
}
