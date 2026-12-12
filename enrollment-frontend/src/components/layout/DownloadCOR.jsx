import React, { useCallback, useEffect, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Button } from '@/components/ui/button';
import { Download, ChevronDown, Loader2 } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import vineyardLogo from '../../assets/vineyard.png';
import circleLogo from '../../assets/circlelogo.jpg';
import { enrollmentAPI } from '@/services/api';
import { buildPastTermCor, pastTermCorFilename } from '@/lib/pastTermCorPdf';

const DownloadCOR = ({ student, subjectsWithSchedules, paymentData, termPayments = [] }) => {

  const generatePDF = () => {
    const doc = new jsPDF('p', 'mm', 'a4');
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 14;

    // Helper function to abbreviate day names
    const abbreviateDay = (day) => {
      if (!day) return 'TBA';
      switch (day.toLowerCase()) {
        case 'monday': return 'M';
        case 'tuesday': return 'T';
        case 'wednesday': return 'W';
        case 'thursday': return 'Th';
        case 'friday': return 'F';
        case 'saturday': return 'Sa';
        case 'sunday': return 'Su';
        default: return day.substring(0, 3);
      }
    };

    const drawBrandingAndTitle = (startY) => {
      const imgWidth = 80; const imgHeight = 15;
      const imgX = (pageWidth - imgWidth) / 2;
      doc.addImage(vineyardLogo, 'PNG', imgX, startY, imgWidth, imgHeight);

      let y = startY + imgHeight + 5;
      doc.setFontSize(8).setFont('helvetica', 'normal');
      doc.text('Prince Pad Bldg., Antonio Luna St., Mabulay Subd.,', pageWidth / 2, y, { align: 'center' });
      y += 3;
      doc.text('Cagayan de Oro City', pageWidth / 2, y, { align: 'center' });
      y += 4;

      doc.setFontSize(9).setFont('helvetica', 'bold');
      doc.text('ENROLLMENT FORM', pageWidth / 2, y, { align: 'center' });
      y += 3;
      
      doc.setFontSize(9).setFont('helvetica', 'normal');
      doc.text(`A.Y. ${student.school_year || 'N/A'} - ${student.semester || 'N/A'}`, pageWidth / 2, y, { align: 'center' });
      return y;
    };
    
    const drawStudentDetails = (startY, fontSize = 8) => { 
      let y = startY + 7;
      doc.setFontSize(fontSize);
      doc.text('Student No.:', margin, y);
      doc.text(student.student_id_number || 'N/A', margin + 30, y);
      y += 3.5; 
      doc.text('Student Name:', margin, y);
      doc.text(`${student.last_name}, ${student.first_name} ${student.middle_name || ''}`, margin + 30, y);
      y += 3.5; 
      doc.text('Course & Year:', margin, y);
      const courseText = `[${student.course?.course_code || 'N/A'}] ${student.course?.course_name || 'N/A'} - ${student.year || 'N/A'} (${student.enrollment_type || ''})`;
      doc.text(courseText, margin + 30, y);
      y += 3.5; 
      doc.text('Scholarship:', margin, y);
      const scholarText = (student.scholarship || 'N/A');
      doc.text(scholarText, margin + 30, y);
      y += 3.5;
      // The term this registration is for. Written on both copies, because a
      // student keeps a COR from every term and they are otherwise identical
      // on their face — only the subjects differ.
      doc.text('Semester:', margin, y);
      doc.text(student.semester || 'N/A', margin + 30, y);
      y += 3.5;
      doc.text('School Year:', margin, y);
      doc.text(student.school_year || 'N/A', margin + 30, y);
      return y;
    };

    const drawSecondSectionHeader = (startY) => {
        const logoSize = 15;
        doc.addImage(circleLogo, 'JPG', margin, startY, logoSize, logoSize);

        const textX = margin + logoSize + 4;
        let textY = startY + 3;

        doc.setFontSize(11).setFont('helvetica', 'bold');
        doc.text('VINEYARD INTERNATIONAL POLYTECHNIC COLLEGE, INC.', textX, textY);
        textY += 4;

        doc.setFontSize(8).setFont('helvetica', 'normal');
        doc.text('Prince Pad Bldg., Antonio Luna St., Mabulay Subd., Cagayan de Oro City', textX, textY);
        textY += 4;
        doc.text('(088) 856 8646 / +639639477295', textX, textY);

        let finalY = startY + logoSize + 4;
        doc.setFontSize(10).setFont('helvetica', 'bold');
        doc.text('CERTIFICATE OF REGISTRATION', pageWidth / 2, finalY, { align: 'center' });
        return finalY;
    };

    const drawStudentPersonalDetails = () => {
      doc.addPage();
      const startY = 10;
      let y = startY;
      const smallMargin = 10;

      doc.setFontSize(10).setFont('helvetica', 'bold').text('STUDENT PERSONAL DATA', pageWidth / 2, y, { align: 'center' });
      y += 5;

      const fieldSpacing = 3.5;
      const labelFontSize = 7;
      const valueFontSize = 8;

      const nameLineY = y + 1;
      doc.setFontSize(labelFontSize).text('Name:', smallMargin, y);
      doc.setFontSize(valueFontSize).text(student.last_name || 'N/A', smallMargin + 18, y);
      doc.setFontSize(valueFontSize).text(student.first_name || 'N/A', smallMargin + 65, y);
      doc.setFontSize(valueFontSize).text(student.middle_name || 'N/A', smallMargin + 112, y);
      
      doc.setFontSize(5).text('(Last Name)', smallMargin + 18, y + 3);
      doc.setFontSize(5).text('(First Name)', smallMargin + 65, y + 3);
      doc.setFontSize(5).text('(Middle Name)', smallMargin + 112, y + 3);
      
      doc.line(smallMargin + 18, nameLineY, smallMargin + 60, nameLineY);
      doc.line(smallMargin + 65, nameLineY, smallMargin + 107, nameLineY);
      doc.line(smallMargin + 112, nameLineY, smallMargin + 154, nameLineY);
      y += fieldSpacing * 2.5;

      doc.setFontSize(labelFontSize).text('Birth Date:', smallMargin, y);
      doc.setFontSize(valueFontSize).text(new Date(student.birth_date).toLocaleDateString() || 'N/A', smallMargin + 25, y);
      doc.setFontSize(labelFontSize).text('Birth Place:', pageWidth / 2, y);
      doc.setFontSize(valueFontSize).text(student.birth_place || 'N/A', pageWidth / 2 + 25, y);
      doc.line(smallMargin + 25, y + 1, smallMargin + 60, y + 1);
      doc.line(pageWidth / 2 + 25, y + 1, pageWidth - smallMargin, y + 1);
      y += fieldSpacing;

      doc.setFontSize(labelFontSize).text('Nationality:', smallMargin, y);
      doc.setFontSize(valueFontSize).text(student.nationality || 'N/A', smallMargin + 25, y);
      doc.setFontSize(labelFontSize).text('Civil Status:', smallMargin + 60, y);
      doc.setFontSize(valueFontSize).text(student.civil_status || 'N/A', smallMargin + 85, y);
      doc.setFontSize(labelFontSize).text('Religion:', smallMargin + 120, y);
      doc.setFontSize(valueFontSize).text(student.religion || 'N/A', smallMargin + 140, y);
      doc.line(smallMargin + 25, y + 1, smallMargin + 55, y + 1);
      doc.line(smallMargin + 85, y + 1, smallMargin + 115, y + 1);
      doc.line(smallMargin + 140, y + 1, smallMargin + 170, y + 1);
      y += fieldSpacing;

      doc.setFontSize(labelFontSize).text('Address:', smallMargin, y);
      doc.setFontSize(valueFontSize).text(student.address || 'N/A', smallMargin + 25, y);
      doc.line(smallMargin + 25, y + 1, pageWidth - smallMargin, y + 1);
      y += fieldSpacing;

      doc.setFontSize(labelFontSize).text('Contact No.:', smallMargin, y);
      doc.setFontSize(valueFontSize).text(student.contact_number || 'N/A', smallMargin + 28, y);
      doc.setFontSize(labelFontSize).text('Email Address:', pageWidth / 2, y);
      doc.setFontSize(valueFontSize).text(student.email_address || 'N/A', pageWidth / 2 + 28, y);
      doc.line(smallMargin + 28, y + 1, smallMargin + 70, y + 1);
      doc.line(pageWidth / 2 + 28, y + 1, pageWidth - smallMargin, y + 1);
      y += fieldSpacing * 2;

      doc.setFontSize(9).setFont('helvetica', 'bold').text('PARENT\'S INFORMATION', smallMargin, y);
      y += 2.5;
      doc.line(smallMargin, y, pageWidth - smallMargin, y);
      y += 4;

      doc.setFontSize(labelFontSize).setFont('helvetica', 'normal');
      doc.text('Father\'s Name:', smallMargin, y);
      doc.setFontSize(valueFontSize).text(student.father_name || 'N/A', smallMargin + 30, y);
      doc.setFontSize(labelFontSize).text('Occupation:', smallMargin + 80, y);
      doc.setFontSize(valueFontSize).text(student.father_occupation || 'N/A', smallMargin + 100, y);
      doc.setFontSize(labelFontSize).text('Contact No.:', smallMargin + 140, y);
      doc.setFontSize(valueFontSize).text(student.father_contact_number || 'N/A', smallMargin + 162, y);
      doc.line(smallMargin + 30, y + 1, smallMargin + 70, y + 1);
      doc.line(smallMargin + 100, y + 1, smallMargin + 135, y + 1);
      doc.line(smallMargin + 162, y + 1, pageWidth - smallMargin, y + 1);
      y += fieldSpacing;

      doc.setFontSize(labelFontSize).text('Mother\'s Name:', smallMargin, y);
      doc.setFontSize(valueFontSize).text(student.mother_name || 'N/A', smallMargin + 30, y);
      doc.setFontSize(labelFontSize).text('Occupation:', smallMargin + 80, y);
      doc.setFontSize(valueFontSize).text(student.mother_occupation || 'N/A', smallMargin + 100, y);
      doc.setFontSize(labelFontSize).text('Contact No.:', smallMargin + 140, y);
      doc.setFontSize(valueFontSize).text(student.mother_contact_number || 'N/A', smallMargin + 162, y);
      doc.line(smallMargin + 30, y + 1, smallMargin + 70, y + 1);
      doc.line(smallMargin + 100, y + 1, smallMargin + 135, y + 1);
      doc.line(smallMargin + 162, y + 1, pageWidth - smallMargin, y + 1);
      y += fieldSpacing * 2;

      doc.setFontSize(9).setFont('helvetica', 'bold').text('SCHOOL ATTENDED', smallMargin, y);
      y += 2.5;
      doc.line(smallMargin, y, pageWidth - smallMargin, y);
      y += 4;

      const schools = [
          { label: 'Elementary', name: student.elementary, date: student.elementary_date_completed },
          { label: 'Junior High School', name: student.junior_high_school, date: student.junior_high_date_completed },
          { label: 'Senior High School (SHS)', name: student.senior_high_school, date: student.senior_high_date_completed },
          { label: 'High School (Non-K12)', name: student.high_school_non_k12, date: student.high_school_non_k12_date_completed },
          { label: 'College', name: student.college, date: student.college_date_completed },
      ].filter(s => s.name);

      const tableData = schools.map(s => [s.label, s.name, s.date]);

      autoTable(doc, {
          startY: y,
          head: [['Level', 'School Name', 'Date Completed']],
          body: tableData,
          margin: { left: smallMargin, right: smallMargin },
          theme: 'striped',
          headStyles: { fillColor: [220, 220, 220], textColor: 0, fontSize: 7, fontStyle: 'bold', cellPadding: 1 },
          styles: { fontSize: 7, cellPadding: 1 },
      });
      y = doc.lastAutoTable.finalY + 8;
      
      doc.setFontSize(6).setFont('helvetica', 'normal');
      doc.text('I hereby certify to the truth of the foregoing information and with my enrollment, I hereby bind myself to abide by', smallMargin, y);
      y += 3;
      doc.text('and comply with the rules and policies of Vineyard International Polytechnic College.', smallMargin, y);
      y += 10;

      doc.line(smallMargin, y, smallMargin + 50, y);
      doc.setFontSize(6).text('Student\'s Signature over Printed Name', smallMargin, y + 3);
    };

    // --- Section 1: Registrar's Copy (Enrollment Form) ---
    let yPos1 = drawBrandingAndTitle(10);
    yPos1 = drawStudentDetails(yPos1);

    let totalLecHrs = 0, totalLabHrs = 0, totalUnits = 0;
    const subjectsTableRows = [];
    
    // FETCH THE STUDENT'S SECTION ID
    const studentSectionId = student?.sections?.[0]?.id;
    const creditedSubjectIds = (student?.grades || [])
      .filter(g => g.status === 'Credited')
      .map(g => g.subject_id);

    subjectsWithSchedules
      .filter(subject => !creditedSubjectIds.includes(subject.id))
      .forEach(subject => {
      // FILTER SCHEDULES BY SECTION ID
      const filteredSchedules = (subject.schedules || []).filter(
        sched => !studentSectionId || sched.section_id === studentSectionId
      );

      subjectsTableRows.push([ 
        subject.subject_code, 
        subject.descriptive_title, 
        subject.lec_hrs, 
        subject.lab_hrs, 
        subject.total_units, 
        filteredSchedules.map(s => s.day || 'TBA').join('\n') || 'TBA', 
        filteredSchedules.map(s => s.time || 'TBA').join('\n') || 'TBA', 
        filteredSchedules.map(s => s.room_no || 'TBA').join('\n') || 'TBA' 
      ]);
      totalLecHrs += subject.lec_hrs || 0;
      totalLabHrs += subject.lab_hrs || 0;
      totalUnits += subject.total_units || 0;
    });
    subjectsTableRows.push(['', 'TOTAL', totalLecHrs, totalLabHrs, totalUnits, '', '', '']);

    autoTable(doc, {
      head: [["Code", "Descriptive Title", "Lec", "Lab", "Units", "Day", "Time", "Room"]], 
      body: subjectsTableRows, 
      startY: yPos1 + 5,
      margin: { left: margin, right: margin }, 
      theme: 'grid', 
      headStyles: { fillColor: [255, 255, 255], textColor: 0, lineWidth: 0.1, lineColor: 100, fontSize: 6 },
      styles: { fontSize: 6, cellPadding: 1, lineWidth: 0.1, lineColor: 100, valign: 'middle' }, 
      columnStyles: { 1: { cellWidth: 50 } },
      didParseCell: (data) => { if (data.row.index === subjectsTableRows.length - 1) data.cell.styles.fontStyle = 'bold'; },
    });
    
    const finalY1 = doc.lastAutoTable.finalY;
    const approvalY = finalY1 + 15;
    
    doc.setFontSize(8).setFont('helvetica', 'normal');

    const drawApproval = (text, x) => {
      doc.text(text, x, approvalY);
      const textWidth = doc.getStringUnitWidth(text) * doc.internal.getFontSize() / doc.internal.scaleFactor;
      doc.line(x, approvalY + 1, x + textWidth, approvalY + 1);
    };

    const approvalText2 = 'Approved by: Registrar';
    const textWidth2 = doc.getStringUnitWidth(approvalText2) * doc.internal.getFontSize() / doc.internal.scaleFactor;
    
    drawApproval('Approved by: Program Head', margin);
    drawApproval(approvalText2, (pageWidth / 2) - (textWidth2 / 2));
    drawApproval('Approved by: Cashier', pageWidth - margin - 40);
    
    const separatorY = approvalY + 5;
    doc.setLineDashPattern([2, 1], 0).line(margin, separatorY, pageWidth - margin, separatorY).setLineDashPattern([], 0);

    // --- Section 2: Student's Copy (COR) ---
    if (separatorY > 260) {
        doc.addPage();
    }
    
    let yPos2 = drawSecondSectionHeader(separatorY + 2);
    yPos2 = drawStudentDetails(yPos2, 7); 

    const section2SubjectsBody = subjectsTableRows.map((row, index) => {
      if (index === subjectsTableRows.length - 1) { return row; }
      const dayString = row[5]; 
      const abbreviatedDays = dayString.split('\n').map(abbreviateDay).join(' / ');
      return [row[0], row[1], row[2], row[3], row[4], abbreviatedDays, row[6], row[7]];
    });

    const formatCurrency = (val) => `${parseFloat(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    let paymentsToSum = [];
    if (termPayments && termPayments.length > 0) {
        paymentsToSum = termPayments;
    } else if (paymentData.term_payments && Array.isArray(paymentData.term_payments)) {
        paymentsToSum = paymentData.term_payments.filter(p => 
            p.year == student.year && 
            p.semester == student.semester &&
            p.school_year == student.school_year
        );
    }

    const totalActualPayment = paymentsToSum.reduce((sum, payment) => {
        return sum + (parseFloat(payment.amount) || 0);
    }, 0);

    const totalAmount = parseFloat(paymentData.total_amount) || 0;
    const discountDeduction = parseFloat(paymentData.discount_deduction) || 0;
    const calculatedRemaining = Math.max(0, totalAmount - discountDeduction - totalActualPayment);

    const paymentBody = [
        ['Previous Account', formatCurrency(paymentData.previous_account)], 
        ['Registration Fee', formatCurrency(paymentData.registration_fee)], 
        ['Tuition Fee', formatCurrency(paymentData.tuition_fee)],
        ['Laboratory Fee', formatCurrency(paymentData.laboratory_fee)], 
        ['Miscellaneous Fee', formatCurrency(paymentData.miscellaneous_fee)], 
        ['Other Fees', formatCurrency(paymentData.other_fees)],
        ['Bundled Program Fee', formatCurrency(paymentData.bundled_program_fee)], 
        ['TOTAL', formatCurrency(paymentData.total_amount)], 
        ['Payment', formatCurrency(totalActualPayment)], 
        ['Discount', formatCurrency(paymentData.discount)], 
        ['REMAINING AMOUNT', formatCurrency(calculatedRemaining)], 
        ['TERM PAYMENT', formatCurrency(paymentData.term_payment)],
    ];
    
    const tableStartY = yPos2 + 5;
    let paymentTableFinalY = tableStartY;
    let subjectTableFinalY = tableStartY;
    
    const subjectTableRightEdge = pageWidth * 0.65; 
    const paymentTableLeftEdge = pageWidth * 0.68; 

    autoTable(doc, {
      head: [["ACCOUNT", "AMOUNT"]], body: paymentBody, 
      startY: tableStartY, 
      margin: { left: paymentTableLeftEdge, right: margin }, 
      theme: 'grid', 
      headStyles: { fillColor: [255, 255, 255], textColor: 0, lineWidth: 0.1, lineColor: 100, fontSize: 6.5 },
      styles: { fontSize: 6.5, cellPadding: 1, lineWidth: 0.1, lineColor: 100 }, 
      columnStyles: { 1: { halign: 'right' } },
      didParseCell: (data) => {
          const boldRows = ['TOTAL', 'REMAINING AMOUNT', 'TERM PAYMENT'];
          if (boldRows.includes(data.row.raw[0])) data.cell.styles.fontStyle = 'bold';
      },
    });

    paymentTableFinalY = doc.lastAutoTable.finalY; 

    autoTable(doc, {
      head: [["Course Code", "Course Description", "Lec", "Lab", "Units", "Day", "Time", "Room No."]], 
      body: section2SubjectsBody, 
      startY: tableStartY, 
      margin: { left: margin, right: pageWidth - subjectTableRightEdge }, 
      theme: 'grid', 
      headStyles: { fillColor: [255, 255, 255], textColor: 0, lineWidth: 0.1, lineColor: 100, fontSize: 6 },
      styles: { fontSize: 6, cellPadding: 1, lineWidth: 0.1, lineColor: 100, valign: 'middle' }, 
      columnStyles: { 
        1: { cellWidth: 35 }, 2: { cellWidth: 8 }, 3: { cellWidth: 8 }, 4: { cellWidth: 8 }
      },
      didParseCell: (data) => { 
        if (data.row.index === section2SubjectsBody.length - 1) data.cell.styles.fontStyle = 'bold'; 
      }
    });

    subjectTableFinalY = doc.lastAutoTable.finalY;

    let finalY2 = Math.max(subjectTableFinalY, paymentTableFinalY);
    
    const maxPrintableY = 270;
    if (finalY2 > maxPrintableY) {
        doc.addPage();
        finalY2 = margin; 
    }

    const signatureStartOffset = 5; 
    const signatureLineY = finalY2 + signatureStartOffset + 10;
    
    doc.line(margin, signatureLineY, margin + 70, signatureLineY); 
    doc.setFontSize(7).text('Student\'s Signature over Printed Name', margin, signatureLineY + 4);

    const releaseName = 'ESTEPHANIE E. TRIGUEROS'; 
    const releaseTitle = 'Finance Officer';
    const releaseX = pageWidth - margin; 
    
    doc.setFontSize(8).text('RELEASED BY:', releaseX, finalY2 + signatureStartOffset + 5, { align: 'right' }); 
    doc.line(releaseX - 40, signatureLineY, releaseX, signatureLineY); 
    doc.setFontSize(9).setFont('helvetica', 'bold').text(releaseName, releaseX, signatureLineY - 0.5, { align: 'right' }); 
    doc.setFontSize(8).setFont('helvetica', 'normal').text(releaseTitle, releaseX, signatureLineY + 3.5, { align: 'right' }); 

    drawStudentPersonalDetails();

    doc.save(`COR_${student.last_name}_${student.school_year}.pdf`);
  };

  /**
   * Terms this student has already finished.
   *
   * Looked up once the student is known, because the answer decides whether
   * this is a button or a menu: most students have only the term they are in,
   * and a menu of one is worse than no menu at all.
   */
  const [pastTerms, setPastTerms] = useState([]);
  const [busyTerm, setBusyTerm] = useState(null);

  useEffect(() => {
    let cancelled = false;

    if (!student?.id) {
      setPastTerms([]);
      return undefined;
    }

    enrollmentAPI.getPastTerms(student.id)
      .then((res) => {
        if (!cancelled && res.success) {
          setPastTerms((res.data || []).filter((t) => !t.current));
        }
      })
      // A student whose earlier terms were never recorded is the normal case,
      // not a failure worth telling anybody about: the menu simply does not
      // appear and the current-term button works as it always has.
      .catch(() => { if (!cancelled) setPastTerms([]); });

    return () => { cancelled = true; };
  }, [student?.id]);

  const downloadPastTerm = useCallback(async (term) => {
    const key = `${term.school_year}|${term.semester}`;
    setBusyTerm(key);
    try {
      const res = await enrollmentAPI.getPastTermCor(student.id, term);
      if (!res.success) return;
      const doc = buildPastTermCor(res.data);
      doc.save(pastTermCorFilename(res.data));
    } catch {
      // Nothing was written and nothing was changed; the menu stays open.
    } finally {
      setBusyTerm(null);
    }
  }, [student?.id]);

  if (!pastTerms.length) {
    return (
      <Button onClick={generatePDF} className="bg-green-600 hover:bg-green-700 text-white px-3 py-1 h-auto">
        <Download className="w-4 h-4 mr-2" />
        Download COR
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="bg-green-600 hover:bg-green-700 text-white px-3 py-1 h-auto">
          <Download className="w-4 h-4 mr-2" />
          Download COR
          <ChevronDown className="w-4 h-4 ml-1 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 bg-white border shadow-md">
        <DropdownMenuItem className="cursor-pointer hover:bg-gray-100 p-2" onClick={generatePDF}>
          Current term
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-gray-500 font-normal">
          Previous terms — subjects and payments, no fees
        </DropdownMenuLabel>
        {pastTerms.map((term) => {
          const key = `${term.school_year}|${term.semester}`;
          return (
            <DropdownMenuItem
              key={key}
              className="cursor-pointer hover:bg-gray-100 p-2"
              disabled={busyTerm !== null}
              onSelect={(e) => { e.preventDefault(); downloadPastTerm(term); }}
            >
              {busyTerm === key && <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />}
              <span className="flex-1">{term.semester} {term.school_year}</span>
              <span className="text-xs text-gray-400 ml-2">
                {term.year} · {term.subjects} subj
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default DownloadCOR;