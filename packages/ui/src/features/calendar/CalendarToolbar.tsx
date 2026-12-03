import type { RefObject } from 'react';
import { MODES, MODE_LABELS, plural, type CalendarMode } from './calendarUtils';
import { PeriodPicker } from './PeriodPicker';
import { IconChevronDown } from './icons';

export interface CalendarToolbarProps {
  mode: CalendarMode;
  title: string;
  cursor: Date;
  eventCount: number;
  noteCount: number;
  refreshing: boolean;
  pickerOpen: boolean;
  titleWrapRef: RefObject<HTMLDivElement | null>;
  onShift: (delta: number) => void;
  onToday: () => void;
  onSelectMode: (mode: CalendarMode) => void;
  onTogglePicker: () => void;
  onPickDate: (date: Date) => void;
  onClosePicker: () => void;
  onNewEvent: () => void;
}

export function CalendarToolbar({
  mode,
  title,
  cursor,
  eventCount,
  noteCount,
  refreshing,
  pickerOpen,
  titleWrapRef,
  onShift,
  onToday,
  onSelectMode,
  onTogglePicker,
  onPickDate,
  onClosePicker,
  onNewEvent,
}: CalendarToolbarProps) {
  return (
    <div className="vn-cal__toolbar">
      <div className="vn-cal__nav">
        <button
          type="button"
          className="vn-cal__btn vn-cal__btn-icon"
          aria-label="Предыдущий период"
          aria-keyshortcuts="ArrowLeft"
          onClick={() => onShift(-1)}
        >
          ‹
        </button>
        <button
          type="button"
          className="vn-cal__btn vn-cal__btn-icon"
          aria-label="Следующий период"
          aria-keyshortcuts="ArrowRight"
          onClick={() => onShift(1)}
        >
          ›
        </button>
        <button
          type="button"
          className="vn-cal__btn"
          aria-keyshortcuts="T"
          onClick={onToday}
        >
          Сегодня
        </button>
      </div>

      <div className="vn-cal__title-wrap" ref={titleWrapRef}>
        <button
          type="button"
          className="vn-cal__title"
          aria-haspopup="dialog"
          aria-expanded={pickerOpen}
          onClick={onTogglePicker}
        >
          <span aria-live="polite">{title}</span>
          <IconChevronDown className="vn-cal__title-icon" />
        </button>
        {pickerOpen ? (
          <PeriodPicker
            cursor={cursor}
            onPick={onPickDate}
            onToday={onToday}
            onClose={onClosePicker}
          />
        ) : null}
      </div>

      <div className="vn-cal__modes" role="group" aria-label="Режим календаря">
        {MODES.map((item) => (
          <button
            key={item}
            type="button"
            className="vn-cal__mode"
            aria-pressed={mode === item}
            aria-keyshortcuts={
              item === 'month' ? 'M' : item === 'week' ? 'W' : item === 'day' ? 'D' : 'A'
            }
            onClick={() => onSelectMode(item)}
          >
            {MODE_LABELS[item]}
          </button>
        ))}
      </div>

      <div className="vn-cal__toolbar-end">
        <span className="vn-cal__count" aria-live="polite">
          {eventCount} {plural(eventCount, ['событие', 'события', 'событий'])}
          <span className="vn-cal__count-sep">·</span>
          {noteCount} {plural(noteCount, ['заметка', 'заметки', 'заметок'])}
          {refreshing ? <span className="vn-cal__refreshing">обновляем</span> : null}
        </span>
        <button
          type="button"
          className="vn-cal__btn vn-cal__btn-primary"
          onClick={onNewEvent}
        >
          Новое событие
        </button>
      </div>
    </div>
  );
}
