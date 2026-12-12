import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';

import { loadSchoolLogo } from '@/lib/schoolLogo';

/**
 * The career-guidance contact book, as a workbook and as a report.
 *
 * Both are built from the same rows in the same order — by school, and by
 * name within each school — so a printed copy and the spreadsheet can be read
 * side by side. That ordering is deliberately not the screen's: the page puts
 * the newest first, which is right for typing up a fresh sign-up sheet and
 * wrong for a printed list somebody is scanning for a name.
 *
 * Contacted rows are green in both. In the workbook that is a cell fill, in
 * the report a row background — in each case the same thing the page shows,
 * so nobody has to learn a second convention to read the export.
 */

/* ------------------------------------------------------------------ shared */

const RED = [153, 27, 27];
const INK = [17, 24, 39];
const SOFT = [107, 114, 128];

const ARGB = {
  red: 'FF991B1B',
  white: 'FFFFFFFF',
  grey: 'FF6B7280',
  rule: 'FFD1D5DB',
  band: 'FFF3F4F6',
  greenFill: 'FFDCFCE7',
  greenInk: 'FF166534',
  amberInk: 'FFB45309',
};

/** Contacted rows are green; everything else is left alone. */
const GREEN_ROW = [220, 252, 231];

const HEADINGS = ['#', 'Full Name', 'Grade', 'Contact Number', 'Facebook Name', 'School', 'Interested Program', 'Status', 'Contacted On'];

const prettyDate = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('en-PH', { day: 'numeric', month: 'long', year: 'numeric' });
};

const shortDate = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

/** One contact as the nine cells both exports use. */
const toCells = (contact, index) => [
  index + 1,
  contact.full_name || '',
  contact.grade_level || '',
  contact.contact_number || '',
  contact.facebook_name || '',
  contact.school || '',
  contact.interested_program || '',
  contact.contacted_at ? 'Contacted' : 'To call',
  shortDate(contact.contacted_at),
];

const totals = (schools) => {
  const contacts = schools.reduce((sum, s) => sum + (s.students?.length || 0), 0);
  const contacted = schools.reduce(
    (sum, s) => sum + (s.students || []).filter((c) => c.contacted_at).length,
    0,
  );
  return { contacts, contacted, pending: contacts - contacted };
};

/** `career-guidance-2026-12-12` — one stem for both files. */
const fileStem = (schools) => {
  const day = new Date().toISOString().slice(0, 10);
  return schools.length === 1
    ? `career-guidance-${schools[0].name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${day}`
    : `career-guidance-${day}`;
};

/* --------------------------------------------------------------- worksheet */

/**
 * A worksheet name Excel will actually accept.
 *
 * Excel refuses `: \ / ? * [ ]`, caps the name at 31 characters, and refuses
 * two sheets with the same name — which this book hits for real, because two
 * schools in the file genuinely share a name and are told apart only by their
 * address.
 *
 * So a clash is first resolved with the town from the address, which is the
 * thing that actually distinguishes them and the thing somebody clicking
 * between two tabs needs to see. A number is the last resort, for the case
 * where even the addresses do not separate them.
 */
const sheetNamer = () => {
  const used = new Set();
  const clean = (text) => String(text || '').replace(/[:\\/?*[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  const fits = (text) => text.slice(0, 31);

  return (name, address = '') => {
    const base = clean(name) || 'School';

    // "Carmen, Cagayan de Oro City" -> "Carmen"
    const town = clean(address).split(',')[0].trim();
    const candidates = [base];

    if (town) {
      const room = 31 - town.length - 3; // " - "
      if (room > 6) candidates.push(`${base.slice(0, room)} - ${town}`);
    }

    let chosen = candidates.find((c) => !used.has(fits(c).toLowerCase()));

    if (!chosen) {
      const withTown = candidates[candidates.length - 1];
      for (let n = 2; n < 100; n += 1) {
        const suffix = ` (${n})`;
        const attempt = `${withTown.slice(0, 31 - suffix.length)}${suffix}`;
        if (!used.has(attempt.toLowerCase())) { chosen = attempt; break; }
      }
    }

    const final = fits(chosen || base);
    used.add(final.toLowerCase());
    return final;
  };
};

/**
 * The workbook: a summary page, then one page per school.
 *
 * A page each rather than one long sheet with a school column, because the
 * people who use this hand a school's page to whoever is making that school's
 * calls — and a filter somebody has to re-apply is a filter somebody forgets.
 */
export const buildCareerGuidanceWorkbook = async (schools) => {
  const book = new ExcelJS.Workbook();
  book.creator = 'VIPC Enroll';
  book.created = new Date();

  const nameSheet = sheetNamer();
  const sum = totals(schools);

  /* --- summary ----------------------------------------------------- */
  if (schools.length > 1) {
    const overview = book.addWorksheet(nameSheet('Summary'), {
      views: [{ state: 'frozen', ySplit: 3 }],
      pageSetup: { fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    overview.columns = [
      { key: 'school', width: 42 },
      { key: 'address', width: 34 },
      { key: 'contacts', width: 12 },
      { key: 'contacted', width: 12 },
      { key: 'pending', width: 12 },
    ];

    const title = overview.addRow(['CAREER GUIDANCE — CONTACT BOOK']);
    title.font = { bold: true, size: 14, color: { argb: ARGB.red } };
    overview.mergeCells(title.number, 1, title.number, 5);

    const when = overview.addRow([`As of ${prettyDate(new Date().toISOString())}`]);
    when.font = { size: 10, color: { argb: ARGB.grey } };
    overview.mergeCells(when.number, 1, when.number, 5);

    const head = overview.addRow(['School', 'Address', 'Contacts', 'Contacted', 'To call']);
    head.height = 22;
    head.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: ARGB.white }, size: 10 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.red } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });

    schools.forEach((school) => {
      const list = school.students || [];
      const done = list.filter((c) => c.contacted_at).length;
      const row = overview.addRow([school.name, school.address || '', list.length, done, list.length - done]);

      [3, 4, 5].forEach((n) => { row.getCell(n).alignment = { horizontal: 'center' }; });
      // A school whose list is finished is green on the summary too, so the
      // first page answers "where is there still work" on its own.
      if (list.length > 0 && done === list.length) {
        row.eachCell((cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.greenFill } };
          cell.font = { color: { argb: ARGB.greenInk }, bold: true };
        });
      }
    });

    const totalRow = overview.addRow(['TOTAL', '', sum.contacts, sum.contacted, sum.pending]);
    totalRow.font = { bold: true };
    [3, 4, 5].forEach((n) => { totalRow.getCell(n).alignment = { horizontal: 'center' }; });
    totalRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.band } };
      cell.border = { top: { style: 'thin', color: { argb: ARGB.rule } } };
    });
  }

  /* --- one page per school ------------------------------------------ */
  schools.forEach((school) => {
    const list = school.students || [];
    const done = list.filter((c) => c.contacted_at).length;

    const sheet = book.addWorksheet(nameSheet(school.name, school.address), {
      views: [{ state: 'frozen', ySplit: 4 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    sheet.columns = [
      { key: 'n', width: 5 },
      { key: 'name', width: 30 },
      { key: 'grade', width: 11 },
      { key: 'contact', width: 17 },
      { key: 'facebook', width: 24 },
      { key: 'school', width: 30 },
      { key: 'program', width: 40 },
      { key: 'status', width: 12 },
      { key: 'on', width: 15 },
    ];

    const title = sheet.addRow([school.name]);
    title.font = { bold: true, size: 13, color: { argb: ARGB.red } };
    sheet.mergeCells(title.number, 1, title.number, 9);

    const where = sheet.addRow([school.address || 'No address recorded']);
    where.font = { size: 10, color: { argb: ARGB.grey } };
    sheet.mergeCells(where.number, 1, where.number, 9);

    const tally = sheet.addRow([
      `${list.length} contact${list.length === 1 ? '' : 's'} · ${done} contacted · ${list.length - done} to call`,
    ]);
    tally.font = { size: 10, color: { argb: ARGB.grey } };
    sheet.mergeCells(tally.number, 1, tally.number, 9);

    const head = sheet.addRow(HEADINGS);
    head.height = 24;
    head.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: ARGB.white }, size: 10 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.red } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });

    if (list.length === 0) {
      const none = sheet.addRow(['', 'No names recorded for this school yet.']);
      none.font = { italic: true, color: { argb: ARGB.grey } };
      return;
    }

    list.forEach((contact, i) => {
      const row = sheet.addRow(toCells(contact, i));

      row.getCell(1).alignment = { horizontal: 'right' };
      // Text, not a number: a mobile number keeps its leading zero only if
      // the whole column is left as typed.
      row.getCell(4).alignment = { horizontal: 'left' };
      row.getCell(8).alignment = { horizontal: 'center' };
      row.getCell(9).alignment = { horizontal: 'center' };

      if (contact.contacted_at) {
        row.eachCell((cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.greenFill } };
        });
        row.getCell(8).font = { bold: true, color: { argb: ARGB.greenInk } };
      } else {
        row.getCell(8).font = { color: { argb: ARGB.amberInk } };
      }
    });

    sheet.autoFilter = { from: { row: head.number, column: 1 }, to: { row: head.number + list.length, column: 9 } };
  });

  const buffer = await book.xlsx.writeBuffer();
  saveAs(new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }), `${fileStem(schools)}.xlsx`);
};

/* -------------------------------------------------------------- pdf report */

/**
 * The report: a cover summary, then each school's list.
 *
 * Landscape, because nine columns of names and programme titles in portrait
 * wrap into something nobody reads twice.
 */
export const buildCareerGuidanceReport = async (schools) => {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 12;
  const sum = totals(schools);

  const logo = await loadSchoolLogo();

  /** The masthead, repeated at the top of every page. */
  const header = () => {
    if (logo) {
      try { doc.addImage(logo, 'JPEG', margin, 8, 14, 14); } catch { /* print without it */ }
    }

    doc.setTextColor(...RED).setFont('helvetica', 'bold').setFontSize(13);
    doc.text('VINEYARD INTERNATIONAL POLYTECHNIC COLLEGE', margin + (logo ? 18 : 0), 14);

    doc.setTextColor(...SOFT).setFont('helvetica', 'normal').setFontSize(8);
    doc.text('Career Guidance — Contact Book', margin + (logo ? 18 : 0), 19);

    doc.setFontSize(7.5);
    doc.text(
      `Generated ${prettyDate(new Date().toISOString())}`,
      pageWidth - margin, 14, { align: 'right' },
    );
    doc.text(
      `${sum.contacts} contacts · ${sum.contacted} contacted · ${sum.pending} to call`,
      pageWidth - margin, 19, { align: 'right' },
    );

    doc.setDrawColor(...RED).setLineWidth(0.4);
    doc.line(margin, 23, pageWidth - margin, 23);
  };

  header();
  let y = 30;

  /* --- summary ------------------------------------------------------ */
  if (schools.length > 1) {
    doc.setTextColor(...INK).setFont('helvetica', 'bold').setFontSize(10);
    doc.text('SUMMARY', margin, y);
    y += 2;

    autoTable(doc, {
      startY: y,
      head: [['School', 'Address', 'Contacts', 'Contacted', 'To call']],
      body: schools.map((school) => {
        const list = school.students || [];
        const done = list.filter((c) => c.contacted_at).length;
        return [school.name, school.address || '—', list.length, done, list.length - done];
      }),
      foot: [['TOTAL', '', sum.contacts, sum.contacted, sum.pending]],
      theme: 'grid',
      margin: { left: margin, right: margin },
      styles: { fontSize: 8, cellPadding: 1.8, lineWidth: 0.1, lineColor: [209, 213, 219] },
      headStyles: { fillColor: RED, textColor: 255, fontSize: 8 },
      footStyles: { fillColor: [243, 244, 246], textColor: INK, fontStyle: 'bold' },
      columnStyles: {
        2: { halign: 'center', cellWidth: 22 },
        3: { halign: 'center', cellWidth: 22 },
        4: { halign: 'center', cellWidth: 22 },
      },
      // A finished school is green here too, so the first page says where
      // the remaining work is without reading the columns.
      didParseCell: (data) => {
        if (data.section !== 'body') return;
        const list = schools[data.row.index]?.students || [];
        const done = list.filter((c) => c.contacted_at).length;
        if (list.length > 0 && done === list.length) {
          data.cell.styles.fillColor = GREEN_ROW;
          data.cell.styles.textColor = [22, 101, 52];
        }
      },
    });

    y = doc.lastAutoTable.finalY + 8;
  }

  /* --- one section per school --------------------------------------- */
  schools.forEach((school, index) => {
    const list = school.students || [];
    const done = list.filter((c) => c.contacted_at).length;

    // Each school starts its own page: a section split across a page break
    // leaves a heading at the bottom of one page and its list on the next.
    if (index > 0 || schools.length > 1) {
      doc.addPage();
      header();
      y = 30;
    }

    doc.setTextColor(...INK).setFont('helvetica', 'bold').setFontSize(11);
    doc.text(school.name, margin, y);

    doc.setTextColor(...SOFT).setFont('helvetica', 'normal').setFontSize(8);
    doc.text(school.address || 'No address recorded', margin, y + 4.5);
    doc.text(
      `${list.length} contact${list.length === 1 ? '' : 's'}  ·  ${done} contacted  ·  ${list.length - done} to call`,
      pageWidth - margin, y + 4.5, { align: 'right' },
    );

    y += 8;

    if (list.length === 0) {
      doc.setFont('helvetica', 'italic').setFontSize(8.5).setTextColor(...SOFT);
      doc.text('No names recorded for this school yet.', margin, y + 4);
      y += 12;
      return;
    }

    autoTable(doc, {
      startY: y,
      head: [HEADINGS],
      body: list.map((contact, i) => toCells(contact, i)),
      theme: 'grid',
      margin: { left: margin, right: margin, top: 30 },
      styles: { fontSize: 7.5, cellPadding: 1.6, lineWidth: 0.1, lineColor: [209, 213, 219], overflow: 'linebreak' },
      headStyles: { fillColor: RED, textColor: 255, fontSize: 7.5, halign: 'center' },
      columnStyles: {
        0: { cellWidth: 8, halign: 'right' },
        1: { cellWidth: 46 },
        2: { cellWidth: 16, halign: 'center' },
        3: { cellWidth: 26 },
        4: { cellWidth: 36 },
        5: { cellWidth: 44 },
        7: { cellWidth: 20, halign: 'center' },
        8: { cellWidth: 22, halign: 'center' },
      },
      didParseCell: (data) => {
        if (data.section !== 'body') return;
        if (list[data.row.index]?.contacted_at) {
          data.cell.styles.fillColor = GREEN_ROW;
          data.cell.styles.textColor = [22, 101, 52];
        }
      },
      // The masthead on every page the table spills onto, not just the first.
      didDrawPage: (data) => {
        if (data.pageNumber > 1) header();
      },
    });

    y = doc.lastAutoTable.finalY + 8;
  });

  /* --- page numbers, once the page count is known -------------------- */
  const pages = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...SOFT);
    doc.text(
      `Page ${page} of ${pages}`,
      pageWidth - margin,
      doc.internal.pageSize.getHeight() - 6,
      { align: 'right' },
    );
    doc.text(
      'These are career-guidance prospects, not enrolled students.',
      margin,
      doc.internal.pageSize.getHeight() - 6,
    );
  }

  doc.save(`${fileStem(schools)}.pdf`);
};
