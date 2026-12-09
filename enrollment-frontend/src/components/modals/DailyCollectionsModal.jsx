import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X, CalendarDays, ChevronLeft, ChevronRight, Wallet, Users, Loader2, Ban,
  FileText, Sheet, Check, Globe, Pencil,
} from 'lucide-react';
import { paymentAPI } from '../../services/api';
import CustomCalendar from '../layout/CustomCalendar';
import { buildDailyCollectionsPdf, buildDailyCollectionsWorkbook } from '@/lib/dailyCollectionsExport';

/**
 * One day at the cashier's window.
 *
 * The list is every receipt written that day — term payments and INC
 * clearances alike — in O.R. order, with the lettered receipts of online
 * payments after the numbered run so the sequence reads unbroken and a
 * missing O.R. shows up as a gap rather than hiding behind a sort.
 *
 * The deposit is typed here, against the day it belongs to, and saved as it is
 * entered. It is part of the record, not part of the export: the same report
 * run twice says the same thing, and a month later the day still knows what
 * was banked against it.
 */

// ₱ currency formatter
const peso = (n) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(Number(n) || 0);

// Local YYYY-MM-DD (avoids UTC off-by-one from toISOString)
const localISO = (d) => {
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().split('T')[0];
};
const todayStr = () => localISO(new Date());

const shiftDay = (str, delta) => {
  const [y, m, d] = str.split('-').map(Number);
  return localISO(new Date(y, m - 1, d + delta));
};

const prettyDate = (str) => {
  if (!str) return '';
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-PH', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });
};

// Bridge between our internal ISO (YYYY-MM-DD) and CustomCalendar's MM/DD/YYYY
const isoToUS = (iso) => {
  const [y, m, d] = iso.split('-');
  return `${m}/${d}/${y}`;
};
const usToISO = (us) => {
  const [m, d, y] = (us || '').split('/');
  if (!m || !d || !y) return todayStr();
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
};

/** A receipt filed under a word rather than a number — an online payment. */
const isLettered = (or) => {
  const text = String(or ?? '').trim();
  return text === '' || /[A-Za-z]/.test(text) || !/\d/.test(text);
};

const DailyCollectionsModal = ({ isOpen, onClose }) => {
  const [date, setDate] = useState(todayStr());
  const [rows, setRows] = useState([]);
  const [grandTotal, setGrandTotal] = useState(0);
  // Cash is in the drawer and gets counted; online is already in the bank and
  // gets confirmed. The grand total alone reconciles against neither.
  const [split, setSplit] = useState({ cash: 0, cashCount: 0, online: 0, onlineCount: 0 });
  const [voided, setVoided] = useState({ count: 0, total: 0 });
  // The receipt being voided, and why. A cancellation is not undoable from
  // here, so it is never one click away.
  const [voiding, setVoiding] = useState(null); // { row, reason, busy, error }
  // The receipt being corrected. Both figures are typed by hand at the window,
  // so both are fixable here rather than by voiding a good receipt.
  const [editing, setEditing] = useState(null); // { row, or, amount, busy, error }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [deposit, setDeposit] = useState({ amount: '', date: '' });
  const [depositState, setDepositState] = useState('idle'); // idle | saving | saved
  const [exporting, setExporting] = useState(null); // 'pdf' | 'xlsx'

  const savedTimer = useRef(null);

  const fetchData = useCallback(async (d) => {
    setLoading(true);
    setError(null);
    try {
      const res = await paymentAPI.getByDate(d);
      if (res.success) {
        setRows(res.data.payments || []);
        setGrandTotal(res.data.grand_total || 0);
        setSplit({
          cash: res.data.cash_total || 0,
          cashCount: res.data.cash_count || 0,
          online: res.data.online_total || 0,
          onlineCount: res.data.online_count || 0,
        });
        setVoided({ count: res.data.cancelled_count || 0, total: res.data.cancelled_total || 0 });
        setDeposit({
          amount: res.data.deposit?.amount_deposited ?? '',
          date: res.data.deposit?.deposited_date ?? '',
        });
      } else {
        setError(res.message || 'Failed to load collections.');
        setRows([]);
        setGrandTotal(0);
        setSplit({ cash: 0, cashCount: 0, online: 0, onlineCount: 0 });
        setDeposit({ amount: '', date: '' });
      }
    } catch (e) {
      setError(e.message || 'Failed to load collections.');
      setRows([]);
      setGrandTotal(0);
      setSplit({ cash: 0, cashCount: 0, online: 0, onlineCount: 0 });
      setDeposit({ amount: '', date: '' });
    } finally {
      setLoading(false);
      setDepositState('idle');
    }
  }, []);

  // Reset to today each time the modal is opened
  useEffect(() => {
    if (isOpen) setDate(todayStr());
  }, [isOpen]);

  // Fetch whenever the modal is open and the date changes
  useEffect(() => {
    if (isOpen) fetchData(date);
  }, [isOpen, date, fetchData]);

  useEffect(() => () => clearTimeout(savedTimer.current), []);

  /** Write the deposit against this day. Called on blur and on date pick. */
  const saveDeposit = useCallback(async (next) => {
    setDepositState('saving');
    try {
      await paymentAPI.saveDailyDeposit({
        date,
        amount_deposited: next.amount === '' ? 0 : Number(next.amount),
        deposited_date: next.date || null,
      });
      setDepositState('saved');
      clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setDepositState('idle'), 1800);
    } catch {
      // Nothing is lost — the figures stay on screen and go out with the
      // export either way; only the record of them failed to write.
      setDepositState('idle');
    }
  }, [date]);

  // Where the numbered run ends and the online payments begin.
  const firstLettered = useMemo(
    () => rows.findIndex((r) => isLettered(r.or_number)),
    [rows],
  );

  const exportPdf = async () => {
    setExporting('pdf');
    try {
      const doc = await buildDailyCollectionsPdf({
        date, rows, grandTotal, split,
        deposit: { amount: deposit.amount === '' ? null : Number(deposit.amount), date: deposit.date },
      });
      doc.save(`daily-collections-${date}.pdf`);
    } finally {
      setExporting(null);
    }
  };

  const exportExcel = async () => {
    setExporting('xlsx');
    try {
      await buildDailyCollectionsWorkbook({
        date, rows, grandTotal, split,
        deposit: { amount: deposit.amount === '' ? null : Number(deposit.amount), date: deposit.date },
      });
    } finally {
      setExporting(null);
    }
  };

  const canExport = !loading && !error && rows.length > 0;

  /** Void the receipt in `voiding`, then reload so every total is the server's. */
  const confirmVoid = async () => {
    const reason = (voiding?.reason || '').trim();
    if (reason.length < 3) {
      setVoiding((v) => ({ ...v, error: 'Give a short reason — it is the first thing anyone will ask.' }));
      return;
    }
    setVoiding((v) => ({ ...v, busy: true, error: null }));
    try {
      await paymentAPI.cancelCollection({ date, reference: voiding.row.id, reason });
      setVoiding(null);
      fetchData(date);
    } catch (err) {
      setVoiding((v) => ({ ...v, busy: false, error: err?.message || 'Could not cancel that receipt.' }));
    }
  };

  /**
   * What the correction dialog would actually change.
   *
   * The two fields are independent — a wrong amount and a wrong O.R. are
   * different mistakes — so only the one that moved is sent, and a field left
   * alone is never rewritten with the value the browser happened to hold.
   */
  const editChanges = useMemo(() => {
    if (!editing) return null;

    const orMoved = editing.or.trim() !== String(editing.row.or_number ?? '').trim();

    // Each charge is corrected on its own line, so a receipt covering six INC
    // subjects fixes the one that was mistyped and leaves the other five.
    const amounts = editing.charges
      .map((c) => ({ id: c.id, typed: c.amount.trim(), value: Number(c.amount) }))
      .filter((c) => c.typed !== '' && Number.isFinite(c.value));

    const moved = amounts.filter((c) => {
      const was = editing.charges.find((x) => x.id === c.id)?.was ?? 0;
      return Math.abs(c.value - Number(was)) > 0.004;
    });

    const blank = editing.charges.some((c) => c.amount.trim() === '' || !Number.isFinite(Number(c.amount)));
    const total = amounts.reduce((sum, c) => sum + c.value, 0);

    return { orMoved, moved, blank, total };
  }, [editing]);

  /** Write whichever fields moved, then reload so the totals are the server's. */
  const confirmEdit = async () => {
    if (!editChanges?.orMoved && !editChanges?.moved.length) return;

    if (editChanges.blank || editChanges.moved.some((c) => c.value <= 0)) {
      setEditing((e) => ({ ...e, error: 'Give the amount actually received. To void the receipt, use Cancel.' }));
      return;
    }

    setEditing((e) => ({ ...e, busy: true, error: null }));
    try {
      await paymentAPI.correctCollection({
        date,
        reference: editing.row.id,
        ...(editChanges.orMoved ? { or_number: editing.or.trim() } : {}),
        ...(editChanges.moved.length
          ? { amounts: editChanges.moved.map((c) => ({ id: c.id, amount: c.value })) }
          : {}),
      });
      setEditing(null);
      fetchData(date);
    } catch (err) {
      setEditing((e) => ({ ...e, busy: false, error: err?.message || 'Could not update that receipt.' }));
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="relative bg-white rounded-2xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col"
          >
            {/* Header */}
            <div className="bg-(--dominant-red) text-white px-6 py-5 flex items-start justify-between shrink-0 rounded-t-2xl">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center">
                  <Wallet className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold heading-bold">Daily Collections</h2>
                  <p className="text-white/80 text-sm">Payments received on the selected day</p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="text-white/80 hover:text-white hover:bg-white/15 rounded-lg p-1.5 transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Which day, and what was banked for it — one strip, because
                they are read and set together. */}
            <div className="px-6 py-3.5 border-b border-gray-100 bg-gray-50/70 shrink-0">
              <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
                    Collection day
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setDate((d) => shiftDay(d, -1))}
                      className="w-9 h-9 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-100 shadow-sm cursor-pointer"
                      title="Previous day"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    <CustomCalendar
                      value={isoToUS(date)}
                      onChange={(us) => setDate(us ? usToISO(us) : todayStr())}
                      className="w-52"
                    />

                    <button
                      onClick={() => setDate((d) => shiftDay(d, 1))}
                      disabled={date >= todayStr()}
                      className="w-9 h-9 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-100 shadow-sm disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                      title="Next day"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <span className="hidden lg:block w-px h-9 bg-gray-200 mb-0.5" />

                <div className="w-44">
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
                    Amount deposited
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₱</span>
                    <input
                      type="number" step="0.01" min="0" inputMode="decimal"
                      value={deposit.amount}
                      onChange={(e) => setDeposit((d) => ({ ...d, amount: e.target.value }))}
                      onBlur={() => saveDeposit(deposit)}
                      placeholder="0.00"
                      className="w-full h-9 pl-7 pr-3 text-sm text-right tabular-nums border border-gray-200 rounded-lg
                        bg-white focus:border-(--dominant-red) focus:ring-2 focus:ring-(--dominant-red)/20 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="w-52">
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
                    Deposited date
                  </label>
                  <CustomCalendar
                    value={deposit.date ? isoToUS(deposit.date) : ''}
                    onChange={(us) => {
                      const next = { ...deposit, date: us ? usToISO(us) : '' };
                      setDeposit(next);
                      saveDeposit(next);
                    }}
                    placeholder="Select date"
                    className="w-full"
                  />
                </div>

                <div className="h-9 flex items-center">
                  <AnimatePresence mode="wait">
                    {depositState !== 'idle' && (
                      <motion.span
                        key={depositState}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className="text-xs text-gray-500 flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {depositState === 'saving'
                          ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />Saving…</>
                          : <><Check className="w-3.5 h-3.5 text-green-600" />Saved</>}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </div>

                <div className="ml-auto text-right">
                  {/* Collected against banked — the check this page exists for */}
                  {deposit.amount !== '' && !loading ? (() => {
                    const gap = Number(grandTotal || 0) - Number(deposit.amount || 0);
                    return (
                      <>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                          Collected − deposited
                        </p>
                        <p className={`text-sm font-bold tabular-nums leading-tight ${gap === 0 ? 'text-green-700' : 'text-red-700'}`}>
                          {gap === 0 ? 'Balanced' : `${peso(Math.abs(gap))} ${gap > 0 ? 'short' : 'over'}`}
                        </p>
                      </>
                    );
                  })() : (
                    <p className="text-sm text-gray-500 pb-2">{prettyDate(date)}</p>
                  )}
                </div>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto min-h-[300px]">
              {loading ? (
                <div className="flex flex-col items-center justify-center py-20 text-gray-400">
                  <Loader2 className="w-8 h-8 animate-spin mb-3" />
                  Loading collections…
                </div>
              ) : error ? (
                <div className="py-16 text-center text-red-500">{error}</div>
              ) : rows.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-gray-400">
                  <CalendarDays className="w-12 h-12 mb-3 opacity-40" />
                  <p className="font-medium text-gray-500">No payments recorded on this date.</p>
                  <p className="text-sm">Try another day using the date picker above.</p>
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-white shadow-[0_1px_0_0_#f1f1f1]">
                    <tr className="text-left text-gray-500">
                      <th className="px-6 py-3 font-semibold w-10">#</th>
                      <th className="px-3 py-3 font-semibold">Student Name</th>
                      <th className="px-3 py-3 font-semibold w-24">Course</th>
                      <th className="px-3 py-3 font-semibold">Particulars</th>
                      <th className="px-3 py-3 font-semibold w-28">O.R. No.</th>
                      <th className="px-3 py-3 font-semibold text-right w-36">Amount</th>
                      <th className="px-6 py-3 font-semibold text-center w-36">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <React.Fragment key={r.id}>
                        {i === firstLettered && i > 0 && (
                          <tr>
                            <td colSpan={7} className="px-6 pt-4 pb-1">
                              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                                <Globe className="w-3.5 h-3.5" />
                                Online payments — no O.R. number in the sequence
                                <span className="flex-1 h-px bg-gray-200" />
                              </div>
                            </td>
                          </tr>
                        )}
                        <tr className={`border-t border-gray-50 transition-colors
                          ${r.cancelled ? 'bg-gray-50/80 text-gray-400' : 'hover:bg-(--whitish-pink)/50'}`}>
                          <td className="px-6 py-3 text-gray-400">{i + 1}</td>
                          <td className="px-3 py-3">
                            <div className={`font-semibold uppercase ${r.cancelled ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
                              {r.name}
                            </div>
                            {r.cancelled ? (
                              <div className="text-xs text-red-600 mt-0.5" title={`Cancelled by ${r.cancelled_by || 'staff'}`}>
                                <span className="inline-flex items-center rounded bg-red-100 text-red-700 font-bold px-1.5 py-px text-[10px] tracking-wide mr-1.5">
                                  CANCELLED
                                </span>
                                {r.cancel_reason}
                              </div>
                            ) : r.student_id_number && (
                              <div className="text-xs text-gray-400 font-mono">{r.student_id_number}</div>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            {/* Credential and fabric receipts carry the course
                                as free text, so this is not always a code. */}
                            <span
                              className="inline-flex items-center max-w-full rounded-md bg-(--whitish-pink) text-(--dominant-red)
                                font-semibold px-2 py-0.5 text-xs truncate"
                              title={r.course_code}
                            >
                              {r.course_code}
                            </span>
                          </td>
                          <td className={`px-3 py-3 ${r.cancelled ? 'text-gray-400 line-through' : 'text-gray-600'}`}>
                            {r.particulars || '—'}
                          </td>
                          <td className="px-3 py-3 text-gray-600 font-mono">{r.or_number || '—'}</td>
                          <td className={`px-3 py-3 text-right font-bold whitespace-nowrap
                            ${r.cancelled ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
                            {peso(r.amount)}
                          </td>
                          <td className="px-6 py-3 text-center">
                            {r.cancelled ? (
                              <span className="inline-flex items-center gap-1.5 text-xs text-gray-400">
                                <Ban className="w-3.5 h-3.5" />
                                Cancelled
                              </span>
                            ) : (
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => setEditing({
                                    row: r,
                                    or: r.or_number ?? '',
                                    // One line per charge, so the figure that
                                    // was mistyped is the figure that is fixed.
                                    charges: (r.items || []).map((it) => ({
                                      id: it.id,
                                      label: it.label,
                                      was: it.amount,
                                      amount: String(it.amount ?? ''),
                                    })),
                                    busy: false,
                                    error: null,
                                  })}
                                  className="inline-flex items-center justify-center w-7 h-7 rounded-md border border-gray-200
                                    bg-white text-gray-500 hover:border-(--dominant-red) hover:bg-(--whitish-pink)
                                    hover:text-(--dominant-red) transition-colors cursor-pointer"
                                  title="Correct the O.R. number or the amount"
                                  aria-label="Correct this receipt"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => setVoiding({ row: r, reason: '', busy: false, error: null })}
                                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-gray-200
                                    bg-white text-xs font-medium text-gray-600 hover:border-red-300 hover:bg-red-50
                                    hover:text-red-700 transition-colors cursor-pointer whitespace-nowrap"
                                  title="Cancel this receipt — the O.R. stays on the list"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  Cancel
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Footer: exports + grand total */}
            <div className="border-t border-gray-100 bg-white px-6 py-4 flex flex-wrap items-center justify-between gap-4 shrink-0 rounded-b-2xl">
              <div className="flex items-center gap-3 text-gray-500 text-sm">
                <span className="flex items-center gap-2">
                  <Users className="w-4 h-4" />
                  {rows.length - voided.count} payment{rows.length - voided.count === 1 ? '' : 's'}
                </span>
                {voided.count > 0 && (
                  <span className="text-xs text-red-700 bg-red-50 border border-red-100 rounded-md px-2 py-0.5">
                    {voided.count} cancelled · {peso(voided.total)} voided
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={exportPdf}
                  disabled={!canExport || exporting !== null}
                  className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-gray-200 bg-white text-sm
                    font-medium text-gray-700 hover:border-(--dominant-red) hover:text-(--dominant-red)
                    disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  {exporting === 'pdf'
                    ? <Loader2 className="w-4 h-4 animate-spin" />
                    : <FileText className="w-4 h-4" />}
                  PDF
                </button>
                <button
                  onClick={exportExcel}
                  disabled={!canExport || exporting !== null}
                  className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-gray-200 bg-white text-sm
                    font-medium text-gray-700 hover:border-green-700 hover:text-green-700
                    disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  {exporting === 'xlsx'
                    ? <Loader2 className="w-4 h-4 animate-spin" />
                    : <Sheet className="w-4 h-4" />}
                  Excel
                </button>

                <span className="w-px h-7 bg-gray-200" />

                {/* Counted separately because they are reconciled separately */}
                <div className="text-right">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                    Cash <span className="font-normal normal-case">({split.cashCount})</span>
                  </p>
                  <p className="text-sm font-bold text-gray-900 tabular-nums leading-tight">{peso(split.cash)}</p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                    Online <span className="font-normal normal-case">({split.onlineCount})</span>
                  </p>
                  <p className="text-sm font-bold text-blue-700 tabular-nums leading-tight">{peso(split.online)}</p>
                </div>

                <span className="w-px h-7 bg-gray-200" />

                <span className="text-sm font-semibold text-gray-500 uppercase tracking-wide">Grand Total</span>
                <span className="text-2xl font-extrabold text-(--dominant-red)">{peso(grandTotal)}</span>
              </div>
            </div>
            {/* Correcting what was typed at the window. Both figures are shown
                as they stand so the change made is visible before it is made. */}
            <AnimatePresence>
              {editing && (
                <motion.div
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 rounded-2xl p-4"
                  onMouseDown={(e) => { if (e.target === e.currentTarget && !editing.busy) setEditing(null); }}
                >
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: 10 }}
                    transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                    className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden"
                    role="dialog" aria-modal="true" aria-label="Correct this receipt"
                  >
                    <div className="px-6 py-4 bg-(--dominant-red) text-white">
                      <h3 className="text-lg font-bold flex items-center">
                        <Pencil className="w-5 h-5 mr-2" />
                        Correct this receipt
                      </h3>
                    </div>

                    <div className="px-6 py-5 space-y-4">
                      <div className="text-sm bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5">
                        <div className="font-semibold text-gray-900 uppercase">{editing.row.name}</div>
                        <div className="text-gray-600 mt-0.5">{editing.row.particulars}</div>
                        <div className="flex items-center justify-between mt-1.5 text-gray-500">
                          <span className="font-mono">Was O.R. {editing.row.or_number || '—'}</span>
                          <span className="font-bold text-gray-900">{peso(editing.row.amount)}</span>
                        </div>
                      </div>

                      <div className="flex gap-3">
                        <div className="flex-1">
                          <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
                            O.R. No.
                          </label>
                          <input
                            autoFocus
                            value={editing.or}
                            onChange={(e) => setEditing((v) => ({ ...v, or: e.target.value, error: null }))}
                            onKeyDown={(e) => { if (e.key === 'Enter') confirmEdit(); }}
                            placeholder="Leave blank if paid online"
                            className="w-full h-9 px-3 text-sm font-mono border border-gray-300 rounded-lg bg-white
                              focus:border-(--dominant-red) focus:ring-2 focus:ring-(--dominant-red)/20 focus:outline-none"
                          />
                        </div>
                        {/* A receipt of one charge is one field, which is the
                            usual case; a receipt of several gets one each. */}
                        {editing.charges.length === 1 && (
                          <div className="w-40">
                            <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
                              Amount
                            </label>
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₱</span>
                              <input
                                type="number" step="0.01" min="0.01" inputMode="decimal"
                                value={editing.charges[0].amount}
                                onChange={(e) => setEditing((v) => ({
                                  ...v,
                                  charges: [{ ...v.charges[0], amount: e.target.value }],
                                  error: null,
                                }))}
                                onKeyDown={(e) => { if (e.key === 'Enter') confirmEdit(); }}
                                className="w-full h-9 pl-7 pr-3 text-sm text-right tabular-nums border border-gray-300
                                  rounded-lg bg-white focus:border-(--dominant-red) focus:ring-2
                                  focus:ring-(--dominant-red)/20 focus:outline-none"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {editing.charges.length > 1 && (
                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
                            Amounts — this O.R. covers {editing.charges.length} charges
                          </label>
                          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                            {editing.charges.map((c, idx) => (
                              <div key={c.id} className="flex items-center gap-2">
                                <span className="flex-1 text-sm text-gray-600 truncate" title={c.label}>
                                  {c.label}
                                </span>
                                <div className="relative w-32 shrink-0">
                                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₱</span>
                                  <input
                                    type="number" step="0.01" min="0.01" inputMode="decimal"
                                    value={c.amount}
                                    onChange={(e) => setEditing((v) => ({
                                      ...v,
                                      charges: v.charges.map((x, i) =>
                                        i === idx ? { ...x, amount: e.target.value } : x),
                                      error: null,
                                    }))}
                                    onKeyDown={(e) => { if (e.key === 'Enter') confirmEdit(); }}
                                    className="w-full h-9 pl-7 pr-3 text-sm text-right tabular-nums border
                                      border-gray-300 rounded-lg bg-white focus:border-(--dominant-red)
                                      focus:ring-2 focus:ring-(--dominant-red)/20 focus:outline-none"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                          <div className="flex items-center justify-between mt-2 pt-2 border-t border-gray-100
                            text-sm font-semibold text-gray-700">
                            <span>Receipt total</span>
                            <span className="tabular-nums">{peso(editChanges?.total ?? 0)}</span>
                          </div>
                        </div>
                      )}

                      <p className="text-xs text-gray-500">
                        Change whichever was typed wrong — anything you leave alone is left exactly as it is.
                        The O.R. number moves on every charge under it. A blank O.R. files the receipt as an
                        online payment.
                      </p>

                      {editing.error && <p className="text-xs text-red-600">{editing.error}</p>}
                    </div>

                    <div className="flex items-center justify-end gap-2 px-6 py-4 bg-gray-50">
                      <button
                        onClick={() => setEditing(null)}
                        disabled={editing.busy}
                        className="h-9 px-3.5 rounded-lg border border-gray-200 bg-white text-sm font-medium
                          text-gray-700 hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                      >
                        Leave it
                      </button>
                      <button
                        onClick={confirmEdit}
                        disabled={editing.busy || (!editChanges?.orMoved && !editChanges?.moved.length)}
                        className="h-9 px-3.5 rounded-lg bg-(--dominant-red) hover:bg-red-800 text-white text-sm
                          font-semibold inline-flex items-center gap-2 disabled:opacity-50
                          disabled:cursor-not-allowed cursor-pointer"
                      >
                        {editing.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                        {editing.busy ? 'Saving…' : 'Save correction'}
                      </button>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Voiding a receipt reverts the collection behind it and cannot
                be undone here, so it asks — and asks why. */}
            <AnimatePresence>
              {voiding && (
                <motion.div
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 rounded-2xl p-4"
                  onMouseDown={(e) => { if (e.target === e.currentTarget && !voiding.busy) setVoiding(null); }}
                >
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: 10 }}
                    transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                    className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden"
                    role="dialog" aria-modal="true" aria-label="Cancel this receipt"
                  >
                    <div className="px-6 py-4 bg-red-800 text-white">
                      <h3 className="text-lg font-bold flex items-center">
                        <Ban className="w-5 h-5 mr-2 text-amber-300" />
                        Cancel this receipt
                      </h3>
                    </div>

                    <div className="px-6 py-5 space-y-4">
                      <div className="text-sm bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5">
                        <div className="font-semibold text-gray-900 uppercase">{voiding.row.name}</div>
                        <div className="text-gray-600 mt-0.5">{voiding.row.particulars}</div>
                        <div className="flex items-center justify-between mt-1.5 text-gray-500">
                          <span className="font-mono">O.R. {voiding.row.or_number || '—'}</span>
                          <span className="font-bold text-gray-900">{peso(voiding.row.amount)}</span>
                        </div>
                      </div>

                      <p className="text-xs text-gray-500">
                        The payment is reverted and the money stops counting. The O.R. stays on this
                        day's list marked <strong>CANCELLED</strong>, so the sequence has no gap.
                      </p>

                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
                          Reason
                        </label>
                        <input
                          autoFocus
                          value={voiding.reason}
                          onChange={(e) => setVoiding((v) => ({ ...v, reason: e.target.value, error: null }))}
                          onKeyDown={(e) => { if (e.key === 'Enter') confirmVoid(); }}
                          placeholder="e.g. Student changed their mind"
                          className="w-full h-9 px-3 text-sm border border-gray-300 rounded-lg bg-white
                            focus:border-(--dominant-red) focus:ring-2 focus:ring-(--dominant-red)/20 focus:outline-none"
                        />
                        {voiding.error && <p className="text-xs text-red-600 mt-1.5">{voiding.error}</p>}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 px-6 py-4 bg-gray-50">
                      <button
                        onClick={() => setVoiding(null)}
                        disabled={voiding.busy}
                        className="h-9 px-3.5 rounded-lg border border-gray-200 bg-white text-sm font-medium
                          text-gray-700 hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                      >
                        Keep it
                      </button>
                      <button
                        onClick={confirmVoid}
                        disabled={voiding.busy}
                        className="h-9 px-3.5 rounded-lg bg-red-800 hover:bg-red-900 text-white text-sm font-semibold
                          inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                      >
                        {voiding.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ban className="w-4 h-4" />}
                        {voiding.busy ? 'Cancelling…' : 'Cancel receipt'}
                      </button>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default DailyCollectionsModal;
