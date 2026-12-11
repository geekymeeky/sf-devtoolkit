// Accessible dialogs: focus moves into the dialog, Tab stays inside it, Escape closes
// it, and focus returns to whatever was focused before it opened.
import React, { useEffect, useId, useRef } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** Focusable, visible elements inside `root`, in tab order. */
export function focusables(root) {
  if (!root) return [];
  return [...root.querySelectorAll(FOCUSABLE)].filter(
    el => !el.closest('[inert]') && (el.offsetParent !== null || el === document.activeElement)
  );
}

/**
 * Trap focus inside `ref` while mounted.
 * @param {React.RefObject<HTMLElement>} ref
 * @param {{onEscape?: () => void, initialFocus?: React.RefObject<HTMLElement>}} [opts]
 */
/**
 * For `autoFocus` on a panel's first field: false while a dialog is open, so a panel that
 * finishes loading behind ⌘K (or any dialog) doesn't take the keystrokes meant for it.
 */
export const noDialogOpen = () =>
  typeof document === 'undefined' || !document.querySelector('[data-focus-trap]');

export function useFocusTrap(ref, { onEscape, initialFocus } = {}) {
  const escRef = useRef(onEscape);
  escRef.current = onEscape;

  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    const previous = document.activeElement;

    // Initial focus: an explicit target, an [autofocus] element, the first field, or the dialog.
    const pick = () => {
      if (root.contains(document.activeElement) && document.activeElement !== root) return;
      const target =
        initialFocus?.current ||
        root.querySelector('[autofocus], [data-autofocus]') ||
        focusables(root).find(el => /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) ||
        focusables(root)[0] ||
        root;
      if (target === root && !root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    };
    const raf = requestAnimationFrame(pick);

    const onKeyDown = e => {
      if (e.key === 'Escape' && escRef.current) {
        e.stopPropagation();
        escRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables(root);
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (
        e.shiftKey &&
        (document.activeElement === first || !root.contains(document.activeElement))
      ) {
        e.preventDefault();
        last.focus();
      } else if (
        !e.shiftKey &&
        (document.activeElement === last || !root.contains(document.activeElement))
      ) {
        e.preventDefault();
        first.focus();
      }
    };
    root.addEventListener('keydown', onKeyDown);

    // Marks an open dialog, so panels that load behind it don't take focus (noDialogOpen).
    root.setAttribute('data-focus-trap', '');
    return () => {
      cancelAnimationFrame(raf);
      root.removeEventListener('keydown', onKeyDown);
      root.removeAttribute('data-focus-trap');
      if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/**
 * Modal dialog. The first heading inside labels it unless `label` is given.
 * Clicking the backdrop or pressing Escape calls onClose.
 */
export function Dialog({
  children,
  onClose,
  label,
  width,
  className = '',
  style,
  role = 'dialog',
}) {
  const ref = useRef(null);
  const titleId = useId();
  useFocusTrap(ref, { onEscape: onClose });

  // Point aria-labelledby at the first heading.
  useEffect(() => {
    if (label || !ref.current) return;
    const h = ref.current.querySelector('h1, h2, h3');
    if (h) {
      if (!h.id) h.id = titleId;
      ref.current.setAttribute('aria-labelledby', h.id);
    }
  }, [label, titleId]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        ref={ref}
        className={`modal-card ${className}`}
        role={role}
        aria-modal="true"
        aria-label={label}
        style={
          width
            ? {
                width,
                maxWidth: '95vw',
                maxHeight: '90vh',
                display: 'flex',
                flexDirection: 'column',
                ...style,
              }
            : style
        }
      >
        {children}
      </div>
    </div>
  );
}
