import React from 'react';
import { OR_BANKS, orBank } from '@/lib/paymentChannels';

/**
 * The O.R. field, everywhere money is taken.
 *
 * Cash is a receipt number out of the book. A bank transfer has no receipt
 * number, so the bank's name goes in its place — which makes this one field
 * the record of both what was written and where the money went, and lets the
 * daily collections be reconciled bank by bank rather than against one lump
 * "online" figure.
 *
 * Typed by hand it was "EWB", "ewb", "E.W.B" and blank on different days, so
 * the names are buttons: one tap fills the field, a second clears it back to
 * typing. Nothing stops a number being typed over a bank name — the field is
 * still just text, and the buttons only say what it currently holds.
 */
const ORInput = ({
  value,
  onChange,
  placeholder = 'e.g 12345',
  className = '',
  inputClassName = '',
  disabled = false,
  autoFocus = false,
  onKeyDown,
}) => {
  const picked = orBank(value);

  return (
    <div className={`flex items-stretch gap-1 ${className}`}>
      <input
        type="text"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        disabled={disabled}
        autoFocus={autoFocus}
        placeholder={placeholder}
        className={inputClassName || `flex-1 min-w-0 px-3 py-2 border-2 border-gray-300 rounded-md
          focus:border-(--dominant-red) focus:outline-none bg-white`}
      />
      {OR_BANKS.map((bank) => (
        <button
          key={bank}
          type="button"
          disabled={disabled}
          // Tapping the bank already chosen clears it, so the cashier is never
          // stuck having to select the text to get back to typing a number.
          onClick={() => onChange(picked === bank ? '' : bank)}
          title={picked === bank ? `Clear ${bank}` : `Paid through ${bank}`}
          className={`shrink-0 px-2.5 rounded-md border-2 text-xs font-bold tracking-wide
            transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed
            ${picked === bank
              ? 'border-(--dominant-red) bg-(--dominant-red) text-white'
              : 'border-gray-300 bg-white text-gray-500 hover:border-(--dominant-red) hover:text-(--dominant-red)'}`}
        >
          {bank}
        </button>
      ))}
    </div>
  );
};

export default ORInput;
