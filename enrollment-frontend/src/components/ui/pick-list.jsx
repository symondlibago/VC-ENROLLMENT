import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * A chooser for a fixed list — the app's own dropdown, not a native `select`,
 * so it looks and behaves the same on every machine.
 *
 * Options are `{ value, label }`. With no match for `value` the trigger shows
 * the placeholder rather than silently presenting the first option as chosen.
 */
const PickList = ({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  disabled = false,
  className = '',
  align = 'left',
  'aria-label': ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={wrap}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          `w-full flex items-center justify-between gap-2 px-3 py-2.5 bg-white border border-gray-200
           rounded-lg text-sm text-gray-900 hover:border-gray-300 focus:border-(--dominant-red)
           focus:ring-2 focus:ring-(--dominant-red)/20 focus:outline-none cursor-pointer
           disabled:opacity-50 disabled:cursor-not-allowed`,
          className,
        )}
      >
        <span className={cn('truncate', !current && 'text-gray-400')}>
          {current?.label ?? placeholder}
        </span>
        <ChevronDown className={cn('w-4 h-4 text-gray-400 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.ul
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
            className={cn(
              `absolute z-30 top-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg
               overflow-hidden max-h-60 overflow-y-auto min-w-full`,
              align === 'right' ? 'right-0' : 'left-0',
            )}
          >
            {options.map((o) => (
              <li key={o.value}>
                <button
                  type="button"
                  onClick={() => { onChange(o.value); setOpen(false); }}
                  className={cn(
                    'w-full text-left px-3 py-2 text-sm flex items-center justify-between gap-3 cursor-pointer',
                    o.value === value
                      ? 'bg-red-50 text-red-900 font-medium'
                      : 'text-gray-700 hover:bg-gray-50',
                  )}
                >
                  <span className="truncate">{o.label}</span>
                  {o.hint && <span className="text-xs text-gray-400 shrink-0 tabular-nums">{o.hint}</span>}
                  {o.value === value && <Check className="w-3.5 h-3.5 shrink-0 text-(--dominant-red)" />}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
};

export default PickList;
