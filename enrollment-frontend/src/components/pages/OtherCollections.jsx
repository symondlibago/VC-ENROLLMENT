import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Coins, Plus, Trash2, Save, Loader2, Search, Check, X,
  Pencil, ChevronLeft, ChevronRight,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import PickList from '@/components/ui/pick-list';
import CustomCalendar from '@/components/layout/CustomCalendar';
import { otherCollectionAPI } from '@/services/api';
import SuccessAlert from '../modals/SuccessAlert';
import ORInput from '../layout/ORInput';

/**
 * The counter's other takings.
 *
 * A COR reprint, a COE, a few photocopies, and whatever else somebody pays for
 * at the window. None of it had anywhere to go, so the day's drawer never
 * matched the day's records.
 *
 * Built around the thirty seconds the transaction actually takes: find the
 * student or just type their name, pick what they are paying for, say how
 * many, and the amount is already worked out. A receipt can carry several
 * charges because a real one does — a COR and four long pages share one O.R.
 *
 * Nothing here is the record of a figure. Every amount is recomputed on the
 * server from quantity and unit price, so what the screen adds up and what the
 * database stores cannot disagree.
 */

const OTHERS = 'others';
const PER_PAGE = 25;

/**
 * Every field on this page wears this.
 *
 * The theme's own input border is nearly invisible against white, which on a
 * form this dense leaves the fields looking like plain text. A cashier needs
 * to see where there is something to type.
 */
const FIELD = 'border-gray-300 bg-white focus:border-(--dominant-red)';

/** # · Particulars · Qty · Unit price · Amount · remove */
const LINE_GRID = 'grid grid-cols-[1.25rem_minmax(0,1fr)_4.5rem_6.5rem_7rem_1.5rem] gap-2 items-center';

const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
})}`;

const localISO = (d) => {
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().split('T')[0];
};
const todayStr = () => localISO(new Date());

const isoToUS = (iso) => {
  if (!iso) return '';
  // Sliced for the same reason as prettyDate: the value may carry a time.
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  if (!y || !m || !d) return '';
  return `${m}/${d}/${y}`;
};
const usToISO = (us) => {
  const [m, d, y] = (us || '').split('/');
  if (!m || !d || !y) return '';
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
};

/**
 * A stored date as a person reads it.
 *
 * Takes the calendar day off the front rather than parsing the whole value:
 * the server may send "2026-12-02" or "2026-12-02T00:00:00.000000Z", and
 * handing the latter to `new Date` would also shift the day by one in any
 * timezone behind UTC. Anything unparseable is shown as it came rather than
 * as "Invalid Date".
 */
const prettyDate = (value) => {
  if (!value) return '';
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return String(value);
  return new Date(y, m - 1, d).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' });
};

const blankLine = (key) => ({ _key: key, feeTypeId: '', particulars: '', quantity: '1', unitPrice: '' });

const lineAmount = (line) => {
  const qty = Number(line.quantity);
  const price = Number(line.unitPrice);
  if (!Number.isFinite(qty) || !Number.isFinite(price) || line.quantity === '' || line.unitPrice === '') return null;
  return Math.round(qty * price * 100) / 100;
};

const lineReady = (line) => (
  String(line.particulars || '').trim() !== ''
  && Number(line.quantity) >= 1
  && line.unitPrice !== '' && Number.isFinite(Number(line.unitPrice)) && Number(line.unitPrice) >= 0
);

const OtherCollections = () => {
  const [feeTypes, setFeeTypes] = useState([]);
  const [alert, setAlert] = useState({ isVisible: false, message: '', type: 'success' });

  // ── The receipt being written ───────────────────────────────────
  const [mode, setMode] = useState('search'); // 'search' | 'manual'
  const [student, setStudent] = useState({ id: null, name: '', student_id_number: '', course: '' });
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [orNumber, setOrNumber] = useState('');
  const [date, setDate] = useState(todayStr());
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState([blankLine(1)]);
  const [saving, setSaving] = useState(false);

  const nextKey = useRef(2);
  const searchBox = useRef(null);
  const orRef = useRef(null);

  // ── The ledger ──────────────────────────────────────────────────
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ current_page: 1, last_page: 1, total: 0 });
  const [totals, setTotals] = useState({ today: 0, month: 0, filtered: 0, filtered_lines: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    otherCollectionAPI.getFeeTypes()
      .then((res) => { if (res?.success) setFeeTypes(res.data || []); })
      .catch(() => { /* Others still works; the dropdown is just shorter */ });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const params = {
      search: search.trim() || undefined,
      from: from || undefined,
      to: to || undefined,
    };
    try {
      const [list, sum] = await Promise.all([
        otherCollectionAPI.getAll({ ...params, per_page: PER_PAGE, page }),
        otherCollectionAPI.getSummary(params),
      ]);
      if (list?.success) { setRows(list.data || []); setMeta(list.meta || {}); }
      if (sum?.success) setTotals(sum.data || {});
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [search, from, to, page]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [search, from, to]);

  // Student search — only once there is enough to search on
  useEffect(() => {
    if (mode !== 'search' || query.trim().length < 2) { setResults([]); return undefined; }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(() => {
      otherCollectionAPI.searchStudents(query.trim())
        .then((res) => { if (!cancelled && res?.success) { setResults(res.data || []); setShowResults(true); } })
        .catch(() => { if (!cancelled) setResults([]); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 250);
    return () => { cancelled = true; clearTimeout(t); setSearching(false); };
  }, [query, mode]);

  useEffect(() => {
    const onDown = (e) => {
      if (searchBox.current && !searchBox.current.contains(e.target)) setShowResults(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const particularOptions = useMemo(() => [
    ...feeTypes.map((f) => ({
      value: String(f.id),
      label: f.label,
      hint: `${peso(f.unit_price)}${f.unit ? ` / ${f.unit}` : ''}`,
    })),
    { value: OTHERS, label: 'Others — type it in' },
  ], [feeTypes]);

  const receiptTotal = useMemo(
    () => lines.reduce((sum, l) => sum + (lineAmount(l) ?? 0), 0),
    [lines]
  );

  const setLine = (key, patch) =>
    setLines((prev) => prev.map((l) => (l._key === key ? { ...l, ...patch } : l)));

  /**
   * Picking from the price list fills the price in but leaves it editable —
   * the list is what things normally cost, not a rule about what was charged.
   */
  const pickParticular = (key, value) => {
    if (value === OTHERS) {
      setLine(key, { feeTypeId: OTHERS, particulars: '', unitPrice: '' });
      return;
    }
    const fee = feeTypes.find((f) => String(f.id) === value);
    setLine(key, {
      feeTypeId: value,
      particulars: fee?.label ?? '',
      unitPrice: fee ? String(Number(fee.unit_price)) : '',
    });
  };

  const addLine = () => {
    setLines((prev) => [...prev, blankLine(nextKey.current++)]);
  };

  const chooseStudent = (s) => {
    setStudent({
      id: s.id,
      name: s.name,
      student_id_number: s.student_id_number || '',
      course: s.course || '',
    });
    setQuery(s.name);
    setShowResults(false);
    orRef.current?.focus();
  };

  const switchMode = (next) => {
    setMode(next);
    setResults([]);
    setShowResults(false);
    setQuery('');
    setStudent({ id: null, name: '', student_id_number: '', course: '' });
  };

  const resetReceipt = () => {
    setStudent({ id: null, name: '', student_id_number: '', course: '' });
    setQuery('');
    setOrNumber('');
    setRemarks('');
    setLines([blankLine(nextKey.current++)]);
  };

  const readyLines = lines.filter(lineReady);
  const canSave = student.name.trim() !== '' && orNumber.trim() !== '' && date !== '' && readyLines.length > 0;

  const saveReceipt = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      const res = await otherCollectionAPI.save({
        pre_enrolled_student_id: student.id,
        student_name: student.name.trim(),
        student_id_number: student.student_id_number || null,
        course: student.course || null,
        or_number: orNumber.trim(),
        collection_date: date,
        remarks: remarks.trim() || null,
        lines: readyLines.map((l) => ({
          collection_fee_type_id: l.feeTypeId && l.feeTypeId !== OTHERS ? Number(l.feeTypeId) : null,
          particulars: l.particulars.trim(),
          quantity: Number(l.quantity),
          unit_price: Number(l.unitPrice),
        })),
      });
      setAlert({ isVisible: true, message: res?.message || 'Receipt recorded.', type: 'success' });
      resetReceipt();
      load();
    } catch (err) {
      // The server wraps the receipt in a transaction: nothing was written,
      // so the lines stay on screen and can be fixed and sent again.
      setAlert({
        isVisible: true,
        message: err?.message || 'Could not save — the charges are still here, nothing was lost.',
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    try {
      await otherCollectionAPI.update(editing.id, {
        student_name: editing.student_name,
        student_id_number: editing.student_id_number || null,
        course: editing.course || null,
        or_number: editing.or_number,
        collection_date: editing.collection_date?.slice(0, 10) || todayStr(),
        collection_fee_type_id: editing.collection_fee_type_id || null,
        particulars: editing.particulars,
        quantity: Number(editing.quantity),
        unit_price: Number(editing.unit_price),
        remarks: editing.remarks || null,
      });
      setEditing(null);
      load();
    } catch (err) {
      setAlert({ isVisible: true, message: err?.message || 'Could not update that charge.', type: 'error' });
    }
  };

  const removeRow = async (id) => {
    try {
      await otherCollectionAPI.remove(id);
      load();
    } catch (err) {
      setAlert({ isVisible: true, message: err?.message || 'Could not remove that charge.', type: 'error' });
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-4">
      <SuccessAlert
        isVisible={alert.isVisible}
        message={alert.message}
        type={alert.type}
        onClose={() => setAlert((a) => ({ ...a, isVisible: false }))}
      />

      {/* ── Title + where the day stands ───────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-bold heading-bold text-gray-900 flex items-center">
          <Coins className="w-5 h-5 text-(--dominant-red) mr-2" />
          Other Collections
        </h1>

        <div className="flex items-center gap-5 text-sm">
          <span className="text-gray-500">
            Today <strong className="text-(--dominant-red) tabular-nums ml-0.5">{peso(totals.today)}</strong>
          </span>
          <span className="w-px h-4 bg-gray-200" />
          <span className="text-gray-500">
            This month <strong className="text-gray-900 tabular-nums ml-0.5">{peso(totals.month)}</strong>
          </span>
        </div>
      </div>

      {/* ── Record a receipt ───────────────────────────────────── */}
      {/* No overflow-hidden anywhere on this card: the particulars list and
          the calendars drop out of their rows and would be clipped by it. */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
          {/* Who is paying, which receipt, which day — one row */}
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex-1 min-w-72">
              {mode === 'search' ? (
                <div className="relative" ref={searchBox}>
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                  <Input
                    value={query}
                    onChange={(e) => { setQuery(e.target.value); setStudent((s) => ({ ...s, id: null, name: e.target.value })); }}
                    onFocus={() => results.length > 0 && setShowResults(true)}
                    placeholder="Search student by name or ID number…"
                    className={`pl-9 h-9 ${FIELD}`}
                  />
                  {searching && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-gray-300" />}

                  <AnimatePresence>
                    {showResults && query.trim().length >= 2 && (
                      <motion.div
                        initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.15 }}
                        className="absolute z-30 top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-y-auto"
                      >
                        {results.length === 0 ? (
                          <div className="px-3 py-3 text-sm text-gray-500">
                            {searching ? 'Searching…' : (
                              <>
                                Nobody found.{' '}
                                <button onClick={() => switchMode('manual')} className="text-(--dominant-red) font-medium underline cursor-pointer">
                                  Type the name in instead
                                </button>
                              </>
                            )}
                          </div>
                        ) : results.map((s) => (
                          <button
                            key={s.id}
                            onClick={() => chooseStudent(s)}
                            className="w-full text-left px-3 py-2 hover:bg-gray-50 cursor-pointer border-b border-gray-50 last:border-0"
                          >
                            <div className="text-sm font-medium text-gray-900 uppercase truncate">{s.name}</div>
                            <div className="text-xs text-gray-400 flex items-center gap-2">
                              <span className="font-mono">{s.student_id_number || '—'}</span>
                              {s.course && <span>· {s.course}</span>}
                              {s.year_level && <span>· {s.year_level}</span>}
                            </div>
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
                  <Input
                    value={student.name}
                    onChange={(e) => setStudent((s) => ({ ...s, id: null, name: e.target.value }))}
                    placeholder="Surname, First Name"
                    className={`h-9 uppercase ${FIELD}`}
                    autoFocus
                  />
                  <Input
                    value={student.course}
                    onChange={(e) => setStudent((s) => ({ ...s, course: e.target.value }))}
                    placeholder="Course"
                    className={`h-9 uppercase ${FIELD}`}
                  />
                </div>
              )}

              {/* The mode switch lives under the field as a quiet link rather
                  than a control of its own — searching is what happens almost
                  every time, and typing a name is the exception. */}
              <p className="mt-1 text-xs flex items-center gap-1.5 h-4">
                {mode === 'search' && student.id ? (
                  <span className="text-green-700 flex items-center gap-1.5">
                    <Check className="w-3 h-3" />
                    {student.student_id_number || 'Linked'}{student.course && ` · ${student.course}`}
                  </span>
                ) : (
                  <button
                    onClick={() => switchMode(mode === 'search' ? 'manual' : 'search')}
                    className="text-gray-400 hover:text-(--dominant-red) underline underline-offset-2 cursor-pointer"
                  >
                    {mode === 'search' ? 'Not in the system? Type the name instead' : 'Search the system instead'}
                  </button>
                )}
              </p>
            </div>

            <ORInput
              value={orNumber}
              onChange={setOrNumber}
              placeholder="O.R. No."
              className="w-52"
              inputClassName={`flex-1 min-w-0 h-9 px-3 rounded-md font-mono border text-sm ${FIELD}`}
            />

            <CustomCalendar
              value={isoToUS(date)}
              onChange={(us) => setDate(us ? usToISO(us) : todayStr())}
              className="w-56"
              triggerClassName="!py-1.5 !rounded-lg"
            />
          </div>

          {/* What they are paying for */}
          <div className="border-t border-gray-100 pt-3">
            <div className={`${LINE_GRID} px-1 pb-1.5`}>
              <span />
              <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Particulars</span>
              <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400 text-right">Qty</span>
              <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400 text-right">Price</span>
              <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400 text-right">Amount</span>
              <span />
            </div>

            <AnimatePresence initial={false}>
              {lines.map((line, i) => {
                const amount = lineAmount(line);
                const isOthers = line.feeTypeId === OTHERS;
                return (
                  <motion.div
                    key={line._key}
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18 }}
                    className={`${LINE_GRID} px-1 py-1`}
                  >
                    <span className="text-xs text-gray-300 tabular-nums text-center">{i + 1}</span>

                    <div className={isOthers ? 'grid grid-cols-2 gap-2' : ''}>
                      <PickList
                        value={line.feeTypeId}
                        onChange={(v) => pickParticular(line._key, v)}
                        options={particularOptions}
                        placeholder="What is this for?"
                        className={`h-9 py-0 ${FIELD}`}
                        aria-label="Particulars"
                      />
                      {isOthers && (
                        <Input
                          value={line.particulars}
                          onChange={(e) => setLine(line._key, { particulars: e.target.value })}
                          placeholder="Describe it"
                          className={`h-9 ${FIELD}`}
                          autoFocus
                        />
                      )}
                    </div>

                    <Input
                      type="number" min="1" step="1" inputMode="numeric"
                      value={line.quantity}
                      onChange={(e) => setLine(line._key, { quantity: e.target.value })}
                      className={`h-9 text-right tabular-nums ${FIELD}`}
                    />
                    <Input
                      type="number" min="0" step="0.01" inputMode="decimal"
                      value={line.unitPrice}
                      onChange={(e) => setLine(line._key, { unitPrice: e.target.value })}
                      placeholder="0.00"
                      className={`h-9 text-right tabular-nums ${FIELD}`}
                    />
                    <div className={`h-9 flex items-center justify-end pr-1 text-sm tabular-nums
                      ${amount ? 'text-gray-900 font-semibold' : 'text-gray-300'}`}>
                      {amount === null ? '—' : peso(amount)}
                    </div>

                    <button
                      onClick={() => setLines((prev) => (prev.length === 1
                        ? [blankLine(nextKey.current++)]
                        : prev.filter((l) => l._key !== line._key)))}
                      className="justify-self-center text-gray-300 hover:text-red-700 cursor-pointer"
                      title={lines.length === 1 ? 'Clear this charge' : 'Remove this charge'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </motion.div>
                );
              })}
            </AnimatePresence>

            <div className="flex flex-wrap items-center gap-3 pt-2.5 mt-1 border-t border-gray-100">
              <button
                onClick={addLine}
                className="text-sm text-gray-500 hover:text-(--dominant-red) flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add charge
              </button>

              <Input
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Remarks (optional)"
                className={`h-9 flex-1 min-w-40 ${FIELD}`}
              />

              {/* Says what is missing without a banner — the button is already
                  off, this only explains why. */}
              {!canSave && (
                <span className="text-xs text-gray-400">
                  {student.name.trim() === ''
                    ? 'Who is paying?'
                    : orNumber.trim() === '' ? 'O.R. number?' : 'What for?'}
                </span>
              )}

              <span className="text-sm text-gray-500 whitespace-nowrap">
                Total
                <strong className="text-lg font-extrabold text-(--dominant-red) tabular-nums ml-1.5">
                  {peso(receiptTotal)}
                </strong>
              </span>

              <Button
                onClick={saveReceipt}
                disabled={!canSave || saving}
                size="sm"
                className="h-9 bg-(--dominant-red) hover:bg-red-800 text-white cursor-pointer"
              >
                {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Save className="w-4 h-4 mr-1.5" />}
                {saving ? 'Saving…' : 'Record'}
              </Button>
            </div>
          </div>
      </div>

      {/* ── What has been recorded ─────────────────────────────── */}
      <div className="bg-white border border-gray-200 rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-gray-200 rounded-t-xl">
          <h2 className="text-sm font-bold text-gray-900">
            Recorded
            <span className="ml-2 font-normal text-gray-500">
              {totals.filtered_lines ?? 0} {totals.filtered_lines === 1 ? 'charge' : 'charges'}
              {' · '}{peso(totals.filtered)}
            </span>
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-56">
              <CustomCalendar value={isoToUS(from)} onChange={(us) => setFrom(us ? usToISO(us) : '')} placeholder="From" className="w-full" triggerClassName="!py-1.5 !rounded-lg" />
            </div>
            <div className="w-56">
              <CustomCalendar value={isoToUS(to)} onChange={(us) => setTo(us ? usToISO(us) : '')} placeholder="To" className="w-full" triggerClassName="!py-1.5 !rounded-lg" />
            </div>
            {(from || to) && (
              <button onClick={() => { setFrom(''); setTo(''); }} className="text-xs text-gray-400 hover:text-gray-700 cursor-pointer" title="Clear dates">
                <X className="w-4 h-4" />
              </button>
            )}
            <div className="relative w-56">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
              <Input placeholder="Name, O.R. or particulars…" value={search} onChange={(e) => setSearch(e.target.value)} className={`pl-9 h-9 ${FIELD}`} />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-500 bg-gray-50 border-b border-gray-200">
                <th className="px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide">Date</th>
                <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide">O.R. No.</th>
                <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide">Student</th>
                <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide">Particulars</th>
                <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-right">Qty × Price</th>
                <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-right">Amount</th>
                <th className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-gray-500">
                  <Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading…
                </td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-gray-500">
                  Nothing recorded for this filter yet.
                </td></tr>
              ) : rows.map((row) => (
                editing?.id === row.id ? (
                  <tr key={row.id} className="border-b border-gray-100 bg-amber-50/50">
                    <td className="px-5 py-2">
                      <CustomCalendar
                        compact
                        value={isoToUS(editing.collection_date)}
                        onChange={(us) => setEditing((d) => ({ ...d, collection_date: us ? usToISO(us) : d.collection_date }))}
                        className="w-32"
                        triggerClassName="!bg-white"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <ORInput
                        value={editing.or_number}
                        onChange={(v) => setEditing((d) => ({ ...d, or_number: v }))}
                        className="w-44"
                        inputClassName={`flex-1 min-w-0 h-8 px-2 rounded-md font-mono border text-sm ${FIELD}`}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input value={editing.student_name} onChange={(e) => setEditing((d) => ({ ...d, student_name: e.target.value }))} className={`h-8 uppercase ${FIELD}`} />
                    </td>
                    <td className="px-3 py-2">
                      <Input value={editing.particulars} onChange={(e) => setEditing((d) => ({ ...d, particulars: e.target.value }))} className={`h-8 ${FIELD}`} />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1 justify-end">
                        <Input type="number" min="1" value={editing.quantity} onChange={(e) => setEditing((d) => ({ ...d, quantity: e.target.value }))} className={`h-8 w-14 text-right tabular-nums ${FIELD}`} />
                        <span className="text-gray-400 text-xs">×</span>
                        <Input type="number" min="0" step="0.01" value={editing.unit_price} onChange={(e) => setEditing((d) => ({ ...d, unit_price: e.target.value }))} className={`h-8 w-20 text-right tabular-nums ${FIELD}`} />
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-gray-900 tabular-nums whitespace-nowrap">
                      {peso(Number(editing.quantity || 0) * Number(editing.unit_price || 0))}
                    </td>
                    <td className="px-5 py-2">
                      <div className="flex items-center gap-1 justify-end">
                        <button onClick={saveEdit} className="text-green-600 hover:text-green-800 cursor-pointer" title="Save"><Check className="w-4 h-4" /></button>
                        <button onClick={() => setEditing(null)} className="text-gray-400 hover:text-gray-700 cursor-pointer" title="Cancel"><X className="w-4 h-4" /></button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={row.id} className="border-b border-gray-100 hover:bg-gray-50/80 group">
                    <td className="px-5 py-2.5 text-gray-500 whitespace-nowrap">{prettyDate(row.collection_date)}</td>
                    <td className="px-3 py-2.5 font-mono text-gray-600">{row.or_number}</td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-gray-900 uppercase truncate max-w-56" title={row.student_name}>{row.student_name}</div>
                      <div className="text-xs text-gray-400">
                        {row.student_id_number
                          ? <span className="font-mono">{row.student_id_number}</span>
                          : <span className="italic">not in system</span>}
                        {row.course && <span> · {row.course}</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-gray-700">
                      <div className="truncate max-w-72" title={row.particulars}>{row.particulars}</div>
                      {row.remarks && <div className="text-xs text-gray-400 truncate max-w-72">{row.remarks}</div>}
                    </td>
                    <td className="px-3 py-2.5 text-right text-gray-500 tabular-nums whitespace-nowrap">
                      {row.quantity} × {peso(row.unit_price)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-gray-900 tabular-nums whitespace-nowrap">{peso(row.amount)}</td>
                    <td className="px-5 py-2.5">
                      <div className="flex items-center gap-1 justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                        <button onClick={() => setEditing({ ...row })} className="text-gray-400 hover:text-(--dominant-red) cursor-pointer" title="Edit">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => removeRow(row.id)} className="text-gray-400 hover:text-red-700 cursor-pointer" title="Remove">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              ))}
            </tbody>
          </table>
        </div>

        {(meta.last_page ?? 1) > 1 && (
          <div className="flex items-center justify-between px-5 py-3 bg-gray-50/60 rounded-b-xl">
            <span className="text-xs text-gray-500">
              Page {meta.current_page} of {meta.last_page} · {meta.total} charges
            </span>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" className="cursor-pointer bg-white h-8 w-8 p-0"
                disabled={meta.current_page <= 1} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Button variant="outline" size="sm" className="cursor-pointer bg-white h-8 w-8 p-0"
                disabled={meta.current_page >= meta.last_page} onClick={() => setPage((p) => p + 1)}>
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default OtherCollections;
