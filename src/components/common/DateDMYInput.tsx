import React, { useState, useEffect, useRef } from 'react';
import { Calendar } from 'lucide-react';

/**
 * Format an ISO YYYY-MM-DD string as DD / MM / YYYY (e.g. "03/12/2026").
 */
export function formatDateDMY(iso?: string | null): string {
  if (!iso) return '';
  const match = String(iso).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(iso);
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function isoToSpacedDMY(iso?: string): string {
  if (!iso) return '';
  const match = String(iso).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return '';
  return `${match[3]} / ${match[2]} / ${match[1]}`;
}

function parseDMYToISO(text: string): string | null {
  const digits = text.replace(/\D/g, '');
  if (digits.length !== 8) return null;
  const day = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  const year = Number(digits.slice(4, 8));
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) {
    return null;
  }
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

interface DateDMYInputProps {
  value: string; // ISO YYYY-MM-DD
  onChange: (isoDate: string) => void;
  max?: string; // ISO YYYY-MM-DD
  min?: string; // ISO YYYY-MM-DD
  disabled?: boolean;
  required?: boolean;
  className?: string;
  'data-field'?: string;
  placeholder?: string;
}

/**
 * Locale-independent DD / MM / YYYY date input with an integrated calendar picker.
 * Always stores and emits ISO YYYY-MM-DD strings while displaying day / month / year.
 */
export const DateDMYInput: React.FC<DateDMYInputProps> = ({
  value,
  onChange,
  max,
  min,
  disabled = false,
  required = false,
  className = '',
  'data-field': dataField,
  placeholder = 'DD / MM / YYYY',
}) => {
  const [displayText, setDisplayText] = useState(() => isoToSpacedDMY(value));
  const pickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDisplayText(isoToSpacedDMY(value));
  }, [value]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDisplayText(raw);

    if (!raw.trim()) {
      onChange('');
      return;
    }

    const parsedIso = parseDMYToISO(raw);
    if (parsedIso) {
      if (max && parsedIso > max) return;
      if (min && parsedIso < min) return;
      onChange(parsedIso);
    }
  };

  const handleBlur = () => {
    const parsedIso = parseDMYToISO(displayText);
    if (parsedIso) {
      let clamped = parsedIso;
      if (max && clamped > max) clamped = max;
      if (min && clamped < min) clamped = min;
      onChange(clamped);
      setDisplayText(isoToSpacedDMY(clamped));
    } else if (!displayText.trim()) {
      onChange('');
    } else {
      // Revert invalid partial input back to current valid value
      setDisplayText(isoToSpacedDMY(value));
    }
  };

  const openPicker = () => {
    if (disabled) return;
    const el = pickerRef.current;
    if (!el) return;
    if (typeof (el as any).showPicker === 'function') {
      try {
        (el as any).showPicker();
        return;
      } catch {
        // fallback below
      }
    }
    el.focus();
    el.click();
  };

  return (
    <div className="relative flex items-center" dir="ltr">
      <input
        type="text"
        inputMode="numeric"
        data-field={dataField}
        disabled={disabled}
        required={required}
        value={displayText}
        onChange={handleTextChange}
        onBlur={handleBlur}
        placeholder={placeholder}
        className={`${className} pe-9 font-mono`}
      />
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        max={max}
        min={min}
        value={value || ''}
        onChange={e => {
          const picked = e.target.value;
          onChange(picked);
          setDisplayText(isoToSpacedDMY(picked));
        }}
        className="sr-only"
      />
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled}
        tabIndex={-1}
        title="Open Calendar"
        className="absolute right-2.5 text-gray-500 hover:text-red-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <Calendar size={15} />
      </button>
    </div>
  );
};
