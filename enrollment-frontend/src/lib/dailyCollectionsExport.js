import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';

import { loadSchoolLogo } from '@/lib/schoolLogo';
import { shownChannels } from '@/lib/paymentChannels';

/**
 * One day's collections, as a report and as a spreadsheet.
 *
 * Both come off the same rows in the same order the screen shows them — O.R.
 * sequence, with the lettered receipts of online payments after it — so a
 * printed copy and the workbook can be read side by side without reconciling
 * two different orderings of the same day.
 *
 * The deposit is carried on the first line rather than repeated down the
 * column, which is how the cashier's own sheet records it: one figure for the
 * day, not a figure per receipt.
 */

const RED = [153, 27, 27];
const INK = [17, 24, 39];
const SOFT = [107, 114, 128];
const VOID_INK = [150, 150, 150];

const money = (n) => Number(n || 0).toLocaleString('en-PH', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});

const prettyDate = (iso) => {
  if (!iso) return '';
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return String(iso);
  return new Date(y, m - 1, d).toLocaleDateString('en-PH', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
};

const HEADINGS = [
  '#', 'Name', 'Course', 'Particulars', 'O.R. No.', 'Amount', 'Status',
  'Total per day - Amount Deposited', 'Deposited Date',
];

/** The shared shape of a row, so the PDF and the workbook cannot drift. */
const toCells = (rows, deposit) => rows.map((r, i) => [
  i + 1,
  (r.name || '').toUpperCase(),
  r.course_code || '',
  r.particulars || '',
  r.or_number || '',
  Number(r.amount || 0),
  r.cancelled ? 'CANCELLED' : '',
  // Once, on the first line — the day's deposit, not each receipt's.
  i === 0 && deposit.amount ? Number(deposit.amount) : null,
  i === 0 && deposit.date ? prettyDate(deposit.date) : '',
]);

/** The drawer counted, each bank confirmed against its own statement. */
const splitLine = (split, grandTotal) => (split
  ? shownChannels(split)
      .map((c) => `${c.label} (${split[`${c.key}Count`] || 0}) PHP ${money(split[c.key])}`)
      .join('     ') + `     Total PHP ${money(grandTotal)}`
  : '');

export const buildDailyCollectionsPdf = async ({ date, rows, grandTotal, split, deposit }) => {
  const logo = await loadSchoolLogo();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  if (logo) {
    try { doc.addImage(logo, 'JPEG', 14, 10, 17, 17); } catch { /* print without it */ }
  }

  doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...INK);
  doc.text('VINEYARD INTERNATIONAL POLYTECHNIC COLLEGE', logo ? 35 : 14, 16);

  doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...RED);
  doc.text('Daily Collections', logo ? 35 : 14, 22);

  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...SOFT);
  doc.text(prettyDate(date), logo ? 35 : 14, 27);
  doc.text(
    `Generated ${new Date().toLocaleDateString('en-PH', { day: 'numeric', month: 'long', year: 'numeric' })}`,
    pageW - 14, 27, { align: 'right' },
  );

  doc.setDrawColor(229, 231, 235).setLineWidth(0.3);
  doc.line(14, 31, pageW - 14, 31);

  if (split) {
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...INK);
    doc.text(splitLine(split, grandTotal), 14, 35.5);
  }

  const cells = toCells(rows, deposit).map((c) => [
    c[0], c[1], c[2], c[3], c[4],
    money(c[5]),
    c[6],
    c[7] === null ? '' : money(c[7]),
    c[8],
  ]);

  cells.push(['', 'GRAND TOTAL', '', '', '', money(grandTotal), '', '', '']);

  // A cancelled line is printed, struck through in grey, so the O.R. sequence
  // reads unbroken and the voided number explains itself.
  const voidedAt = new Set(rows.map((r, i) => (r.cancelled ? i : -1)).filter((i) => i >= 0));

  autoTable(doc, {
    startY: split ? 39 : 36,
    head: [HEADINGS],
    body: cells,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 1.5, textColor: INK, lineColor: [229, 231, 235], lineWidth: 0.1 },
    headStyles: { fillColor: RED, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
    alternateRowStyles: { fillColor: [250, 250, 251] },
    columnStyles: {
      0: { cellWidth: 8, halign: 'right', textColor: SOFT },
      1: { cellWidth: 50 },
      2: { cellWidth: 17 },
      3: { cellWidth: 60 },
      4: { cellWidth: 20 },
      5: { cellWidth: 24, halign: 'right' },
      6: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
      7: { cellWidth: 36, halign: 'right' },
      8: { cellWidth: 30 },
    },
    didParseCell: (data) => {
      if (data.section !== 'body') return;

      if (data.row.index === cells.length - 1) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [243, 244, 246];
        return;
      }

      if (voidedAt.has(data.row.index)) {
        data.cell.styles.textColor = VOID_INK;
        data.cell.styles.fillColor = [248, 248, 248];
        if (data.column.index === 6) data.cell.styles.textColor = RED;
      }
    },
    margin: { left: 14, right: 14, bottom: 16 },
  });

  // What the day took in against what reached the bank. A short deposit is the
  // one thing this report exists to make visible, so it is not left to be
  // worked out from two figures in different corners of the page.
  if (deposit.amount !== null && deposit.amount !== '' && deposit.amount !== undefined) {
    const gap = Number(grandTotal || 0) - Number(deposit.amount || 0);
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...INK);
    doc.text(
      `Collected PHP ${money(grandTotal)}     Deposited PHP ${money(deposit.amount)}`
      + `     ${gap === 0 ? 'Balanced' : `Difference PHP ${money(Math.abs(gap))}${gap > 0 ? ' short' : ' over'}`}`,
      14, doc.lastAutoTable.finalY + 7,
    );
  }

  const pages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...SOFT);
    doc.text(`VIPC Enroll · Daily Collections · ${prettyDate(date)}`, 14, doc.internal.pageSize.getHeight() - 8);
    doc.text(`Page ${p} of ${pages}`, pageW - 14, doc.internal.pageSize.getHeight() - 8, { align: 'right' });
  }

  return doc;
};

export const buildDailyCollectionsWorkbook = async ({ date, rows, grandTotal, split, deposit }) => {
  const book = new ExcelJS.Workbook();
  book.creator = 'VIPC Enroll';
  book.created = new Date();

  const sheet = book.addWorksheet(`Collections ${date}`, {
    views: [{ state: 'frozen', ySplit: 3 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  sheet.columns = [
    { key: 'n', width: 5 },
    { key: 'name', width: 34 },
    { key: 'course', width: 10 },
    { key: 'particulars', width: 38 },
    { key: 'or', width: 12 },
    { key: 'amount', width: 14 },
    { key: 'status', width: 12 },
    { key: 'deposited', width: 30 },
    { key: 'depositedOn', width: 18 },
  ];

  const title = sheet.addRow(['DAILY COLLECTIONS']);
  title.font = { bold: true, size: 14, color: { argb: 'FF991B1B' } };
  sheet.mergeCells(title.number, 1, title.number, 9);

  const when = sheet.addRow([prettyDate(date)]);
  when.font = { size: 10, color: { argb: 'FF6B7280' } };
  sheet.mergeCells(when.number, 1, when.number, 9);

  const head = sheet.addRow(HEADINGS);
  head.height = 28;
  head.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF991B1B' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });

  toCells(rows, deposit).forEach((cells, i) => {
    const row = sheet.addRow(cells);
    row.getCell(1).alignment = { horizontal: 'right' };
    // Struck through and greyed, never dropped: the O.R. must stay readable
    // in sequence or the voided number looks like a missing one.
    if (rows[i]?.cancelled) {
      row.font = { color: { argb: 'FF9CA3AF' }, strike: true };
      row.getCell(7).font = { color: { argb: 'FFB91C1C' }, bold: true };
    }
    // Text, not a number: an O.R. of "EWB" is a label and "013759" must keep
    // its leading zero, so the whole column is left as typed.
    row.getCell(5).alignment = { horizontal: 'left' };
    row.getCell(6).numFmt = '#,##0.00';
    row.getCell(7).alignment = { horizontal: 'center' };
    row.getCell(8).numFmt = '#,##0.00';
  });

  // Each channel before the grand total: the figures that are actually
  // reconciled, one against the drawer and one against each bank.
  if (split) {
    shownChannels(split).forEach(({ key, label, colour }) => {
      const count = split[`${key}Count`] || 0;
      const row = sheet.addRow(
        ['', `${label.toUpperCase()} (${count})`, '', '', '', Number(split[key] || 0), '', '', ''],
      );
      row.font = { bold: true, color: { argb: colour } };
      row.getCell(6).numFmt = '#,##0.00';
    });
  }

  const totalRow = sheet.addRow(['', 'GRAND TOTAL', '', '', '', Number(grandTotal || 0), '', '', '']);
  totalRow.font = { bold: true };
  totalRow.getCell(6).numFmt = '#,##0.00';
  totalRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
    cell.border = { top: { style: 'thin', color: { argb: 'FFD1D5DB' } } };
  });

  if (deposit.amount !== null && deposit.amount !== '' && deposit.amount !== undefined) {
    const gap = Number(grandTotal || 0) - Number(deposit.amount || 0);
    sheet.addRow([]);
    const check = sheet.addRow([
      '', 'Deposited', '', '', '', Number(deposit.amount || 0), '', '',
      gap === 0 ? 'Balanced' : `${money(Math.abs(gap))} ${gap > 0 ? 'short' : 'over'}`,
    ]);
    check.font = { bold: true, color: { argb: gap === 0 ? 'FF15803D' : 'FFB91C1C' } };
    check.getCell(6).numFmt = '#,##0.00';
  }

  const buffer = await book.xlsx.writeBuffer();
  saveAs(new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }), `daily-collections-${date}.xlsx`);
};
