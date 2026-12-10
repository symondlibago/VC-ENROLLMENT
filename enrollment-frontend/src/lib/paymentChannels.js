/**
 * Where the school's money arrives, and how the O.R. column records it.
 *
 * Cash is a receipt number out of the book. A bank transfer has no receipt
 * number, so the bank's name goes in its place — which makes the O.R. field
 * the record of both what was written and where the money went, and lets a
 * day be reconciled bank by bank instead of against one lump "online" figure.
 *
 * To offer another bank at the window, add it here and to `BANKS` in
 * DailyCollectionController. Nothing else needs to change: the buttons, the
 * daily totals, the PDF and the workbook all read these lists.
 */
export const OR_BANKS = ['EWB', 'AUB'];

/** Which bank an O.R. names, if any. Matches the server's own reading. */
export const orBank = (value) => {
  const text = String(value ?? '').trim().toUpperCase();
  return OR_BANKS.find((bank) => text.startsWith(bank)) || null;
};

/**
 * The day's money, by channel.
 *
 * `other` is a lettered receipt naming no bank in the list — older rows, and
 * anything taken at the window under a word we do not know yet (TES, cheques,
 * Landbank). It is kept rather than folded into cash so the parts always add
 * up to the grand total and no figure quietly disappears.
 */
export const CHANNELS = [
  { key: 'cash', label: 'Cash', tone: 'text-gray-900', colour: 'FF111827' },
  { key: 'ewb', label: 'EWB', tone: 'text-blue-700', colour: 'FF1D4ED8' },
  { key: 'aub', label: 'AUB', tone: 'text-emerald-700', colour: 'FF047857' },
  { key: 'other', label: 'Other', tone: 'text-amber-700', colour: 'FFB45309' },
];

/** Every channel worth printing: Other only once it holds something. */
export const shownChannels = (split) =>
  CHANNELS.filter((c) => c.key !== 'other' || Number(split?.otherCount || 0) > 0);

export const EMPTY_SPLIT = Object.fromEntries(
  CHANNELS.flatMap((c) => [[c.key, 0], [`${c.key}Count`, 0]]),
);
