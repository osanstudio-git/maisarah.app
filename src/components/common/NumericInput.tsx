import React, { useState, useEffect } from 'react';

export interface NumericInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number | string | null | undefined;
  onValueChange: (val: number) => void;
  /** Value emitted when input is cleared/empty (defaults to 0) */
  emptyValue?: number;
}

/**
 * Numeric input that never traps a stubborn leading `0` when clearing or typing.
 * Empty/zero initial values render cleanly as an empty field with a subtle placeholder.
 */
export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onValueChange,
  emptyValue = 0,
  placeholder = '0',
  onFocus,
  onBlur,
  onWheel,
  ...rest
}) => {
  const formatProp = (v: number | string | null | undefined): string => {
    if (v === null || v === undefined || v === '') return '';
    const num = typeof v === 'number' ? v : Number(v);
    if (Number.isNaN(num) || num === 0) return '';
    return String(v);
  };

  const [text, setText] = useState<string>(() => formatProp(value));
  const [isFocused, setIsFocused] = useState(false);

  // Sync external updates when user is not actively typing
  useEffect(() => {
    if (!isFocused) {
      setText(formatProp(value));
    }
  }, [value, isFocused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setText(raw);

    if (raw === '' || raw === '-' || raw === '.') {
      onValueChange(emptyValue);
      return;
    }

    const parsed = parseFloat(raw);
    onValueChange(Number.isNaN(parsed) ? emptyValue : parsed);
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(true);
    if (text === '0') {
      setText('');
    }
    onFocus?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(false);
    const parsed = parseFloat(text);
    if (text === '' || Number.isNaN(parsed) || parsed === 0) {
      setText('');
    } else {
      setText(String(parsed));
    }
    onBlur?.(e);
  };

  const handleWheel = (e: React.WheelEvent<HTMLInputElement>) => {
    // Prevent accidental mouse-wheel changes on focused number inputs
    (e.target as HTMLInputElement).blur();
    onWheel?.(e);
  };

  return (
    <input
      {...rest}
      type="number"
      value={text}
      placeholder={placeholder}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onWheel={handleWheel}
    />
  );
};

export default NumericInput;
