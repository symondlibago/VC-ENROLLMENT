import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import vineyardLogo from '@/assets/vineyard.png';

/**
 * The registration of a term the student has already finished.
 *
 * Not a reprint of the original, and it does not pretend to be. The fee
 * assessment lives in one row per student and is rewritten at every
 * re-enrolment, so an old term's figures no longer exist anywhere — printing
 * today's under last year's heading would be a wrong document with the
 * school's name on it. What survives its term is printed instead: the
 * subjects, from grade rows that carry their own term and section, and the
 * payments received, from receipts that carry theirs.
 *
 * Headed and footed so nobody mistakes it for the original: it certifies
 * enrolment and what was paid, which is what a transfer or a scholarship
 * board actually asks for.
 */
const peso = (n) => `${Number(n || 0).toLocaleString('en-PH', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
})}`;

const prettyDate = (iso) => {
  if (!iso) return '';
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return String(iso);
  return new Date(y, m - 1, d).toLocaleDateString('en-PH', {
    year: 'numeric', month: 'long', day: 'numeric',
  });
};

export const buildPastTermCor = ({ student, term, subjects, payments, total_paid: totalPaid }) => {
  const doc = new jsPDF('p', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  /* ------------------------------------------------------------- heading */
  const imgWidth = 80;
  const imgHeight = 15;
  doc.addImage(vineyardLogo, 'PNG', (pageWidth - imgWidth) / 2, 10, imgWidth, imgHeight);

  let y = 10 + imgHeight + 5;
  doc.setFontSize(8).setFont('helvetica', 'normal');
  doc.text('Prince Pad Bldg., Antonio Luna St., Mabulay Subd.,', pageWidth / 2, y, { align: 'center' });
  y += 3;
  doc.text('Cagayan de Oro City', pageWidth / 2, y, { align: 'center' });
  y += 3;
  doc.text('(088) 856 8646 / +639639477295', pageWidth / 2, y, { align: 'center' });
  y += 6;

  doc.setFontSize(11).setFont('helvetica', 'bold');
  doc.text('CERTIFICATE OF REGISTRATION', pageWidth / 2, y, { align: 'center' });
  y += 4.5;

  // Said in the heading, not the small print: this is a record of a finished
  // term, reissued now, and the date it was reissued is part of the record.
  doc.setFontSize(8).setFont('helvetica', 'normal');
  doc.text(
    `Previous Term Record · Reissued ${prettyDate(new Date().toISOString().slice(0, 10))}`,
    pageWidth / 2, y, { align: 'center' },
  );

  /* ------------------------------------------------------ student + term */
  y += 7;
  doc.setFontSize(8);

  const field = (label, value) => {
    doc.text(label, margin, y);
    doc.text(String(value || 'N/A'), margin + 30, y);
    y += 3.5;
  };

  field('Student No.:', student.student_id_number);
  field('Student Name:', `${student.last_name}, ${student.first_name} ${student.middle_name || ''}`.trim());
  field('Course & Year:', `[${student.course_code}] ${student.course_name} - ${term.year || 'N/A'}`);
  field('Scholarship:', student.scholarship);
  field('Semester:', term.semester);
  field('School Year:', term.school_year);

  /* ----------------------------------------------------------- subjects */
  const rows = subjects.map((s) => [
    s.subject_code, s.descriptive_title, s.lec_hrs, s.lab_hrs, s.total_units,
    s.days, s.times, s.rooms,
  ]);

  const totals = subjects.reduce((acc, s) => ({
    lec: acc.lec + (Number(s.lec_hrs) || 0),
    lab: acc.lab + (Number(s.lab_hrs) || 0),
    units: acc.units + (Number(s.total_units) || 0),
  }), { lec: 0, lab: 0, units: 0 });

  rows.push(['', 'TOTAL', totals.lec, totals.lab, totals.units, '', '', '']);

  autoTable(doc, {
    head: [['Code', 'Descriptive Title', 'Lec', 'Lab', 'Units', 'Day', 'Time', 'Room']],
    body: rows,
    startY: y + 4,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: { fillColor: [255, 255, 255], textColor: 0, lineWidth: 0.1, lineColor: 100, fontSize: 6 },
    styles: { fontSize: 6, cellPadding: 1, lineWidth: 0.1, lineColor: 100, valign: 'middle' },
    columnStyles: { 1: { cellWidth: 50 } },
    didParseCell: (data) => {
      if (data.row.index === rows.length - 1) data.cell.styles.fontStyle = 'bold';
    },
  });

  /* ----------------------------------------------------------- payments */
  let afterSubjects = doc.lastAutoTable.finalY + 8;

  doc.setFontSize(9).setFont('helvetica', 'bold');
  doc.text('PAYMENTS RECEIVED THIS TERM', margin, afterSubjects);
  afterSubjects += 2;

  const paymentRows = payments.length
    ? payments.map((p) => [p.or_number || '—', prettyDate(p.payment_date), peso(p.amount)])
    : [['—', 'No payment recorded for this term', '0.00']];

  if (payments.length) {
    paymentRows.push(['', 'TOTAL PAID', peso(totalPaid)]);
  }

  autoTable(doc, {
    head: [['O.R. No.', 'Date', 'Amount']],
    body: paymentRows,
    startY: afterSubjects,
    // Narrow and left-aligned: it is a short list, not a second full table.
    margin: { left: margin, right: pageWidth / 2 },
    theme: 'grid',
    headStyles: { fillColor: [255, 255, 255], textColor: 0, lineWidth: 0.1, lineColor: 100, fontSize: 6 },
    styles: { fontSize: 6, cellPadding: 1, lineWidth: 0.1, lineColor: 100 },
    columnStyles: { 2: { halign: 'right' } },
    didParseCell: (data) => {
      if (payments.length && data.row.index === paymentRows.length - 1) {
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  /* ------------------------------------------------- what this is not */
  let footY = doc.lastAutoTable.finalY + 8;

  doc.setFontSize(6.5).setFont('helvetica', 'italic');
  doc.text(
    'Issued from the school\'s records of a term already completed. It certifies the subjects enrolled in and the',
    margin, footY,
  );
  footY += 3;
  doc.text(
    'payments received for that term. The fee assessment of a past term is not retained and is therefore not shown.',
    margin, footY,
  );

  /* ---------------------------------------------------------- signatures */
  footY += 16;
  doc.setFont('helvetica', 'normal').setFontSize(8);

  doc.line(margin, footY, margin + 70, footY);
  doc.setFontSize(7).text("Student's Signature over Printed Name", margin, footY + 4);

  const rightX = pageWidth - margin;
  doc.setFontSize(8).text('CERTIFIED BY:', rightX, footY - 8, { align: 'right' });
  doc.line(rightX - 60, footY, rightX, footY);
  doc.setFontSize(7).text('Registrar', rightX, footY + 4, { align: 'right' });

  return doc;
};

export const pastTermCorFilename = ({ student, term }) =>
  `COR_${student.last_name}_${term.school_year}_${term.semester}`.replace(/\s+/g, '_') + '.pdf';
