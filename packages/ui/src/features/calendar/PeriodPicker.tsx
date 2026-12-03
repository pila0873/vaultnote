import { useState } from 'react';
import { MONTHS_NOM, isSameMonth } from './calendarUtils';
import { IconChevronLeft } from './icons';

export interface PeriodPickerProps {
  cursor: Date;
  onPick: (date: Date) => void;
  onToday: () => void;
  onClose: () => void;
}

export function PeriodPicker({ cursor, onPick, onToday, onClose }: PeriodPickerProps) {
  const [year, setYear] = useState(cursor.getFullYear());

  return (
    <div className="vn-cal__picker" role="dialog" aria-label="Выбор месяца и года">
      <div className="vn-cal__picker-head">
        <button
          type="button"
          className="vn-cal__btn vn-cal__btn-icon"
          aria-label="Предыдущий год"
          onClick={() => setYear((value) => value - 1)}
        >
          <IconChevronLeft />
        </button>
        <span className="vn-cal__picker-year" aria-live="polite">
          {year}
        </span>
        <button
          type="button"
          className="vn-cal__btn vn-cal__btn-icon is-flipped"
          aria-label="Следующий год"
          onClick={() => setYear((value) => value + 1)}
        >
          <IconChevronLeft />
        </button>
      </div>

      <div className="vn-cal__picker-grid">
        {MONTHS_NOM.map((name, index) => {
          const monthDate = new Date(year, index, 1);
          const current = isSameMonth(monthDate, cursor) && year === cursor.getFullYear();
          return (
            <button
              key={name}
              type="button"
              className="vn-cal__picker-month"
              aria-pressed={current}
              autoFocus={current}
              onClick={() => {
                onPick(monthDate);
                onClose();
              }}
            >
              {name}
            </button>
          );
        })}
      </div>

      <div className="vn-cal__picker-foot">
        <button
          type="button"
          className="vn-cal__btn"
          onClick={() => {
            onToday();
            onClose();
          }}
        >
          Сегодня
        </button>
      </div>
    </div>
  );
}
