import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

type PanelSide = 'left' | 'right';
type PanelName = 'sidebar' | 'right';

interface PanelResizerProps {
  side: PanelSide;
  panel: PanelName;
  min: number;
  max: number;
  defaultWidth: number;
  label: string;
}

const CSS_VAR: Record<PanelName, string> = {
  sidebar: '--sidebar-w',
  right: '--right-w',
};

const STORAGE_PREFIX = 'vaultnote.panel.';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readStoredWidth(panel: PanelName, min: number, max: number, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${panel}`);
    if (!raw) return fallback;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback;
  } catch {
    return fallback;
  }
}

function readCurrentWidth(cssVar: string, fallback: number): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(cssVar);
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function writeWidth(cssVar: string, width: number): void {
  document.documentElement.style.setProperty(cssVar, `${Math.round(width)}px`);
}

/**
 * Перетаскиваемая граница панели. Ширина живёт в CSS-переменной на :root,
 * поэтому оболочка не держит её в React-состоянии и не ререндерится на каждый пиксель.
 */
export function PanelResizer({
  side,
  panel,
  min,
  max,
  defaultWidth,
  label,
}: PanelResizerProps) {
  const cssVar = CSS_VAR[panel];
  const storageKey = `${STORAGE_PREFIX}${panel}`;
  const [width, setWidth] = useState(defaultWidth);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    const stored = readStoredWidth(panel, min, max, defaultWidth);
    setWidth(stored);
    writeWidth(cssVar, stored);
  }, [panel, min, max, defaultWidth, cssVar]);

  const apply = (next: number, persist: boolean): number => {
    const value = clamp(Math.round(next), min, max);
    setWidth(value);
    writeWidth(cssVar, value);
    if (persist) {
      try {
        window.localStorage.setItem(storageKey, String(value));
      } catch {
        // Приватный режим может запретить storage: ширина продолжит работать в сессии.
      }
    }
    return value;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: readCurrentWidth(cssVar, width),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    document.body.classList.add('is-resizing');
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const delta = side === 'left' ? event.clientX - active.startX : active.startX - event.clientX;
    apply(active.startWidth + delta, false);
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
    document.body.classList.remove('is-resizing');
    apply(readCurrentWidth(cssVar, width), true);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = (event.shiftKey ? 24 : 8) * (event.key === 'ArrowRight' ? 1 : -1);
    apply(width + (side === 'left' ? step : -step), true);
  };

  const reset = () => {
    apply(defaultWidth, false);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // storage недоступен: сброс всё равно применён к текущей сессии.
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(width)}
      tabIndex={0}
      className={`panel-resizer panel-resizer--${panel}${dragging ? ' is-dragging' : ''}`}
      title="Потяните, чтобы изменить ширину. Двойной клик сбрасывает."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
    >
      <span className="panel-resizer-line" aria-hidden="true" />
    </div>
  );
}
