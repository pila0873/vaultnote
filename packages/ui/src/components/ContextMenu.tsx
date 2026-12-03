import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export interface MenuItem {
  label: string;
  onSelect?: () => void;
  icon?: ReactNode;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
  label?: string;
}

const MENU_WIDTH = 208;
const MENU_MARGIN = 8;

/**
 * Контекстное меню у курсора или у кнопки «…». Позиция зажимается в вьюпорт,
 * закрывается по Esc, клику мимо и скроллу, как настоящее всплытие.
 */
export function ContextMenu({ x, y, items, onClose, label = 'Действия' }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useEffect(() => {
    const node = ref.current;
    const height = node?.offsetHeight ?? items.length * 28 + 8;
    const maxLeft = Math.max(MENU_MARGIN, window.innerWidth - MENU_WIDTH - MENU_MARGIN);
    const maxTop = Math.max(MENU_MARGIN, window.innerHeight - height - MENU_MARGIN);
    setPos({
      left: Math.min(Math.max(MENU_MARGIN, x), maxLeft),
      top: Math.min(Math.max(MENU_MARGIN, y), maxTop),
    });
  }, [x, y, items.length]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    const onScroll = () => onClose();
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      aria-label={label}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item, index) =>
        item.divider ? (
          <div key={`divider-${index}`} className="context-divider" role="separator" />
        ) : (
          <button
            key={`${item.label}-${index}`}
            type="button"
            role="menuitem"
            className={`context-item${item.danger ? ' is-danger' : ''}`}
            disabled={item.disabled}
            autoFocus={index === 0}
            onClick={() => {
              if (item.disabled) return;
              onClose();
              item.onSelect?.();
            }}
          >
            <span className="context-icon" aria-hidden="true">
              {item.icon}
            </span>
            <span className="context-label">{item.label}</span>
            {item.hint ? <span className="context-hint">{item.hint}</span> : null}
          </button>
        ),
      )}
    </div>
  );
}
