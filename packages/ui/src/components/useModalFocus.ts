import { useEffect, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

// Счётчик открытых модалок: inert на фоне снимается только когда закрыта
// последняя, иначе стек из двух диалогов разблокирует фон раньше времени.
let openModals = 0;
let appWasInert = false;

function focusableWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (node) => node.getClientRects().length > 0 && !node.closest('[inert]'),
  );
}

/**
 * Общий контракт модалки: inert на фоне, начальный фокус, ловушка Tab,
 * Escape и возврат фокуса на триггер. Диалог обязан рендериться в body —
 * иначе inert на .app погасит и его самого.
 */
export function useModalFocus(onCancel: () => void) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const restore = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // capture до inert: выставление inert снимает фокус с фонового элемента.
    const app = document.querySelector<HTMLElement>('.app');
    if (openModals === 0) {
      appWasInert = app?.inert ?? false;
      if (app) app.inert = true;
    }
    openModals += 1;

    const timer = window.setTimeout(() => {
      const root = containerRef.current;
      if (!root) return;
      // Дочерний компонент мог сам поставить фокус (поле переименования) —
      // тогда не перебиваем его.
      if (root.contains(document.activeElement)) return;
      const initial = root.querySelector<HTMLElement>('[data-autofocus]') ?? root;
      initial.focus();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      openModals = Math.max(0, openModals - 1);
      if (openModals === 0 && app) app.inert = appWasInert;
      if (restore?.isConnected) restore.focus();
    };
  }, []);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
      return;
    }
    if (event.key !== 'Tab') return;
    const root = containerRef.current;
    if (!root) return;
    const nodes = focusableWithin(root);
    if (nodes.length === 0) {
      event.preventDefault();
      root.focus();
      return;
    }
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = document.activeElement;
    const inside = active instanceof Node && root.contains(active);
    if (!event.shiftKey && (!inside || active === last)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && (!inside || active === first)) {
      event.preventDefault();
      last.focus();
    }
  };

  return { containerRef, onKeyDown };
}
