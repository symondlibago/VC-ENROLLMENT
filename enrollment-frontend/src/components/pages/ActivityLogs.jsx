import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, ChevronDown, RotateCcw, Loader2, Shield, AlertCircle,
} from 'lucide-react';

import { activityLogAPI } from '@/services/api';
import PickList from '@/components/ui/pick-list';
import CustomCalendar from '@/components/layout/CustomCalendar';
import { cn } from '@/lib/utils';

/**
 * The system's audit trail, read as a feed.
 *
 * Laid out as a dated timeline rather than a table because the question asked
 * of it is almost always "what happened, in order" — and because the entries
 * are sentences of different lengths, which a fixed grid of columns would
 * either truncate or leave mostly empty.
 *
 * Each entry already reads on its own: the server writes a summary at the
 * time of the event, so nothing here has to reassemble meaning out of field
 * names. The diff underneath is for when somebody wants the exact before and
 * after, which is a second question and so is folded away by default.
 */

/* `border-input` on the shared Input is all but invisible against white, so
 * every field on this page states its own border. */
const FIELD = 'border-gray-300 bg-white focus:border-(--dominant-red)';

/* A quiet dot per family of events — enough to scan by, not enough to shout. */
const DOT = {
  student: 'bg-blue-500',
  approval: 'bg-emerald-500',
  assessment: 'bg-amber-500',
  term_payment: 'bg-amber-500',
  other_collection: 'bg-amber-500',
  inc: 'bg-amber-500',
  credential: 'bg-amber-500',
  void: 'bg-red-500',
  grade: 'bg-violet-500',
  account: 'bg-slate-600',
  auth: 'bg-gray-400',
  school_year: 'bg-indigo-500',
};

/* The few events worth catching a reader's eye without being hunted for. */
const FLAGGED = new Set(['void.created', 'account.role_changed', 'auth.failed']);

const humanise = (field) =>
  String(field)
    .replace(/_id$/, '')
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());

const dayKey = (iso) => String(iso || '').slice(0, 10);

const prettyDay = (iso) => {
  const [y, m, d] = dayKey(iso).split('-').map(Number);
  if (!y || !m || !d) return 'Unknown date';

  const date = new Date(y, m - 1, d);
  const today = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  if (same(date, today)) return 'Today';
  if (same(date, yesterday)) return 'Yesterday';

  return date.toLocaleDateString('en-PH', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
};

const prettyTime = (iso) =>
  iso
    ? new Date(iso).toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' })
    : '';

const EMPTY = {
  q: '', action: '', actor_id: '', from: '', to: '',
};

const ActivityLogs = () => {
  const [rows, setRows] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [expanded, setExpanded] = useState(null);

  const [filters, setFilters] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [meta, setMeta] = useState({ groups: [], actors: [], total: 0, today: 0 });

  /* The search box is typed into, so it is applied on a delay rather than on
   * every keystroke — otherwise a ten-character name is ten round trips. */
  useEffect(() => {
    const timer = setTimeout(() => setApplied(filters), 350);
    return () => clearTimeout(timer);
  }, [filters]);

  const load = useCallback(async (params, { append } = {}) => {
    append ? setLoadingMore(true) : setLoading(true);
    setError(null);

    try {
      const res = await activityLogAPI.getAll(params);
      const incoming = res?.data ?? [];

      setRows((prev) => (append ? [...prev, ...incoming] : incoming));
      setCursor(res?.next_cursor ?? null);
    } catch (e) {
      setError(e?.message || 'Could not load the activity log.');
      if (!append) setRows([]);
    } finally {
      append ? setLoadingMore(false) : setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(applied);
  }, [applied, load]);

  useEffect(() => {
    activityLogAPI
      .getFilters()
      .then((res) => setMeta(res?.data ?? { groups: [], actors: [], total: 0, today: 0 }))
      .catch(() => { /* the feed still works without the dropdowns */ });
  }, []);

  const categoryOptions = useMemo(() => ([
    { value: '', label: 'All activity' },
    ...meta.groups.map((g) => ({ value: g.key, label: `${g.label} (${g.total})` })),
  ]), [meta.groups]);

  const actorOptions = useMemo(() => ([
    { value: '', label: 'Anyone' },
    ...meta.actors.map((a) => ({
      value: String(a.id),
      label: `${a.name}${a.role ? ` · ${a.role}` : ''}`,
    })),
  ]), [meta.actors]);

  /* Grouped by day for the headers, while staying one flat ordered list. */
  const days = useMemo(() => {
    const out = [];

    rows.forEach((row) => {
      const key = dayKey(row.created_at);
      const last = out[out.length - 1];

      if (last && last.key === key) last.rows.push(row);
      else out.push({ key, rows: [row] });
    });

    return out;
  }, [rows]);

  const dirty = useMemo(
    () => Object.keys(EMPTY).some((k) => filters[k] !== EMPTY[k]),
    [filters],
  );

  const set = (key) => (value) => setFilters((f) => ({ ...f, [key]: value }));

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto">
      {/* ------------------------------------------------------------ filters */}
      <div className="bg-white border border-gray-200 rounded-xl p-3 mb-5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
            <input
              type="text"
              value={filters.q}
              onChange={(e) => set('q')(e.target.value)}
              placeholder="Search a name, a receipt, anything…"
              className={cn(
                'w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border outline-none',
                'focus:ring-2 focus:ring-(--dominant-red)/20',
                FIELD,
              )}
            />
          </div>

          <div className="w-44">
            <PickList
              value={filters.action}
              onChange={set('action')}
              options={categoryOptions}
              placeholder="All activity"
              aria-label="Kind of activity"
              className={FIELD}
            />
          </div>

          <div className="w-48">
            <PickList
              value={filters.actor_id}
              onChange={set('actor_id')}
              options={actorOptions}
              placeholder="Anyone"
              aria-label="Who did it"
              className={FIELD}
            />
          </div>

          {/* Same width and same size as each other and as the fields beside
              them — a date picker that is shorter than the box next to it
              makes the whole row look misaligned. */}
          <div className="w-40">
            <CustomCalendar
              value={filters.from}
              onChange={set('from')}
              placeholder="From"
              size="md"
            />
          </div>

          <div className="w-40">
            <CustomCalendar
              value={filters.to}
              onChange={set('to')}
              placeholder="To"
              size="md"
            />
          </div>

          {dirty && (
            <button
              type="button"
              onClick={() => setFilters(EMPTY)}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 text-sm text-gray-600
                         hover:text-(--dominant-red) transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 mt-2.5 px-0.5 text-xs text-gray-500">
          <Shield className="w-3.5 h-3.5 text-gray-400" />
          <span>
            {meta.total.toLocaleString()} entries on record
            {meta.today > 0 && ` · ${meta.today.toLocaleString()} today`}
            {' · '}entries can never be edited or deleted
          </span>
        </div>
      </div>

      {/* --------------------------------------------------------------- feed */}
      {error && (
        <div className="flex items-start gap-2 p-3 mb-4 text-sm text-red-700 bg-red-50
                        border border-red-200 rounded-lg">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <div className="text-center py-20">
          <p className="text-sm text-gray-500">
            {dirty ? 'Nothing matches those filters.' : 'Nothing has been recorded yet.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {days.map(({ key, rows: dayRows }) => (
            <div key={key}>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 px-1">
                {prettyDay(key)}
              </h2>

              <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100">
                {dayRows.map((row) => {
                  const open = expanded === row.id;
                  const hasDiff = row.changes && Object.keys(row.changes).length > 0;
                  // The summary usually names the subject already; repeating
                  // it underneath would just be the same words twice.
                  const showLabel =
                    row.subject_label && !row.summary?.includes(row.subject_label);

                  return (
                    <div key={row.id} className="px-4 py-3">
                      <div className="flex items-start gap-3">
                        <span
                          className={cn(
                            'w-2 h-2 rounded-full mt-1.5 shrink-0',
                            DOT[row.category] || 'bg-gray-300',
                          )}
                          aria-hidden
                        />

                        <div className="flex-1 min-w-0">
                          <p className={cn(
                            'text-sm text-gray-900 break-words',
                            FLAGGED.has(row.action) && 'font-medium',
                          )}>
                            {row.summary}
                          </p>

                          {showLabel && (
                            <p className="text-xs text-gray-500 mt-0.5 break-words">
                              {row.subject_label}
                            </p>
                          )}

                          <p className="text-xs text-gray-500 mt-1">
                            <span className="text-gray-600">{row.actor_name}</span>
                            {row.actor_role && ` · ${row.actor_role}`}
                            {' · '}
                            <span className="tabular-nums">{prettyTime(row.created_at)}</span>
                            {/* Shown only where it means something. On every
                                other row it is the same address repeated down
                                the page — and behind a host's load balancer it
                                would be the balancer's address, which looks
                                like information and is not. It is recorded on
                                every entry regardless: a run of failed
                                sign-ins from one address is the only warning
                                the system gets that somebody is guessing. */}
                            {row.ip && row.category === 'auth' && (
                              <span className="text-gray-400"> · {row.ip}</span>
                            )}
                          </p>

                          {hasDiff && (
                            <button
                              type="button"
                              onClick={() => setExpanded(open ? null : row.id)}
                              className="inline-flex items-center gap-1 mt-1.5 text-xs text-gray-500
                                         hover:text-(--dominant-red) transition-colors cursor-pointer"
                            >
                              <ChevronDown className={cn(
                                'w-3.5 h-3.5 transition-transform',
                                open && 'rotate-180',
                              )} />
                              {open ? 'Hide' : 'What changed'}
                            </button>
                          )}

                          <AnimatePresence initial={false}>
                            {open && hasDiff && (
                              <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                transition={{ duration: 0.18 }}
                                className="overflow-hidden"
                              >
                                <dl className="mt-2 rounded-lg bg-gray-50 border border-gray-200
                                               divide-y divide-gray-200 text-xs">
                                  {Object.entries(row.changes).map(([field, pair]) => {
                                    const [before, after] = Array.isArray(pair)
                                      ? pair
                                      : [null, pair];

                                    return (
                                      <div
                                        key={field}
                                        className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-2"
                                      >
                                        <dt className="text-gray-500 min-w-[120px]">
                                          {humanise(field)}
                                        </dt>
                                        <dd className="flex-1 min-w-0 break-words">
                                          {before !== null && before !== undefined && (
                                            <span className="text-gray-400 line-through mr-1.5">
                                              {String(before)}
                                            </span>
                                          )}
                                          <span className="text-gray-900">
                                            {after === null || after === undefined
                                              ? <span className="text-gray-400 italic">cleared</span>
                                              : String(after)}
                                          </span>
                                        </dd>
                                      </div>
                                    );
                                  })}
                                </dl>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {cursor && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => load({ ...applied, cursor }, { append: true })}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm text-gray-700 bg-white
                           border border-gray-300 rounded-lg hover:border-(--dominant-red)
                           hover:text-(--dominant-red) transition-colors cursor-pointer
                           disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ActivityLogs;
