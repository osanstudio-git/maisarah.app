import React, { useMemo } from 'react';

export interface CountryDialOption {
  code: string;
  country: string;
  short: string;
  placeholder: string;
}

/**
 * Lightweight static country dial list (0 ms load time, zero external dependencies).
 * Oman (+968) is first and used as the default for all new client/lead records.
 */
export const COUNTRY_DIAL_CODES: CountryDialOption[] = [
  { code: '+968', country: 'Oman', short: 'OM', placeholder: '9000 0000' },
  { code: '+971', country: 'United Arab Emirates', short: 'AE', placeholder: '50 000 0000' },
  { code: '+966', country: 'Saudi Arabia', short: 'SA', placeholder: '50 000 0000' },
  { code: '+974', country: 'Qatar', short: 'QA', placeholder: '3300 0000' },
  { code: '+973', country: 'Bahrain', short: 'BH', placeholder: '3600 0000' },
  { code: '+965', country: 'Kuwait', short: 'KW', placeholder: '5000 0000' },
  { code: '+91', country: 'India', short: 'IN', placeholder: '98000 00000' },
  { code: '+92', country: 'Pakistan', short: 'PK', placeholder: '300 0000000' },
  { code: '+880', country: 'Bangladesh', short: 'BD', placeholder: '1700 000000' },
  { code: '+63', country: 'Philippines', short: 'PH', placeholder: '917 000 0000' },
  { code: '+20', country: 'Egypt', short: 'EG', placeholder: '10 0000 0000' },
  { code: '+962', country: 'Jordan', short: 'JO', placeholder: '79 000 0000' },
  { code: '+961', country: 'Lebanon', short: 'LB', placeholder: '71 000 000' },
  { code: '+44', country: 'United Kingdom', short: 'GB', placeholder: '7700 900000' },
  { code: '+1', country: 'United States / Canada', short: 'US', placeholder: '555 000 0000' },
  { code: '+49', country: 'Germany', short: 'DE', placeholder: '151 0000 0000' },
  { code: '+33', country: 'France', short: 'FR', placeholder: '6 00 00 00 00' },
  { code: '+86', country: 'China', short: 'CN', placeholder: '138 0000 0000' },
  { code: '+90', country: 'Turkey', short: 'TR', placeholder: '532 000 0000' },
  { code: '+249', country: 'Sudan', short: 'SD', placeholder: '91 000 0000' },
  { code: '+967', country: 'Yemen', short: 'YE', placeholder: '770 000 000' },
  { code: '+212', country: 'Morocco', short: 'MA', placeholder: '600 000000' },
  { code: '+216', country: 'Tunisia', short: 'TN', placeholder: '20 000 000' },
  { code: '+254', country: 'Kenya', short: 'KE', placeholder: '712 000000' },
  { code: '+94', country: 'Sri Lanka', short: 'LK', placeholder: '71 000 0000' },
  { code: '+977', country: 'Nepal', short: 'NP', placeholder: '980 0000000' },
];

// Sort codes longest-first so '+968' or '+880' matches before '+1' or '+91'
const SORTED_CODES = [...COUNTRY_DIAL_CODES].sort((a, b) => b.code.length - a.code.length);

export function parsePhoneValue(rawValue?: string | null, defaultCode = '+968'): { code: string; local: string } {
  const raw = (rawValue || '').trim();
  if (!raw) return { code: defaultCode, local: '' };

  // Normalize 00968... -> +968...
  const normalized = raw.startsWith('00') ? `+${raw.slice(2)}` : raw;

  for (const item of SORTED_CODES) {
    if (normalized.startsWith(item.code)) {
      return {
        code: item.code,
        local: normalized.slice(item.code.length).trimStart(),
      };
    }
    const bareDigits = item.code.slice(1);
    if (!normalized.startsWith('+') && normalized.startsWith(bareDigits) && normalized.length > bareDigits.length + 5) {
      return {
        code: item.code,
        local: normalized.slice(bareDigits.length).trimStart(),
      };
    }
  }

  // Handle arbitrary custom +CCC prefix if present
  const plusMatch = normalized.match(/^(\+\d{1,4})\s*(.*)$/);
  if (plusMatch) {
    return { code: plusMatch[1], local: plusMatch[2] };
  }

  return { code: defaultCode, local: raw };
}

export interface PhoneInputWithCodeProps {
  value?: string | null;
  onChange: (fullNumber: string) => void;
  defaultCode?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  selectClassName?: string;
  inputClassName?: string;
  dir?: 'ltr' | 'rtl';
}

/**
 * Combined Country Code (+968 Oman default) + Local Number input.
 * Stores/emits a clean single combined string (e.g. "+968 91234567") compatible with existing DB text columns.
 */
export const PhoneInputWithCode: React.FC<PhoneInputWithCodeProps> = ({
  value,
  onChange,
  defaultCode = '+968',
  placeholder,
  required = false,
  disabled = false,
  className = '',
  selectClassName = '',
  inputClassName = '',
}) => {
  const { code, local } = useMemo(() => parsePhoneValue(value, defaultCode), [value, defaultCode]);

  const activeMeta = useMemo(
    () => COUNTRY_DIAL_CODES.find((c) => c.code === code) || { code, country: code, short: '', placeholder: '9000 0000' },
    [code]
  );

  const handleCodeChange = (nextCode: string) => {
    const cleanLocal = local.trim();
    onChange(cleanLocal ? `${nextCode} ${cleanLocal}` : nextCode);
  };

  const handleLocalChange = (rawInput: string) => {
    const trimmed = rawInput.trimStart();
    // If user pastes a full international number (+968... or 00968...), auto-parse prefix cleanly
    if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
      const parsed = parsePhoneValue(trimmed, code);
      onChange(parsed.local ? `${parsed.code} ${parsed.local}` : parsed.code);
      return;
    }

    const sanitized = rawInput.replace(/[^\d\s-]/g, '');
    if (!sanitized.trim()) {
      onChange('');
      return;
    }
    onChange(`${code} ${sanitized}`);
  };

  return (
    <div dir="ltr" className={`flex items-stretch gap-1.5 ${className}`}>
      <select
        aria-label="Country code"
        disabled={disabled}
        value={code}
        onChange={(e) => handleCodeChange(e.target.value)}
        className={
          selectClassName ||
          'px-2.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none focus:border-brand-dark cursor-pointer shrink-0'
        }
      >
        {COUNTRY_DIAL_CODES.map((c) => (
          <option key={c.code} value={c.code}>
            {c.short} {c.code}
          </option>
        ))}
        {!COUNTRY_DIAL_CODES.some((c) => c.code === code) && (
          <option value={code}>{code}</option>
        )}
      </select>

      <input
        type="tel"
        disabled={disabled}
        required={required}
        value={local}
        onChange={(e) => handleLocalChange(e.target.value)}
        placeholder={placeholder || activeMeta.placeholder}
        className={
          inputClassName ||
          'flex-1 min-w-0 px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-brand-dark text-sm font-bold text-gray-900'
        }
      />
    </div>
  );
};

export default PhoneInputWithCode;
