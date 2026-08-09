import PDFDocument from 'pdfkit';
import { TimetableEntry } from '../types/timetable';

export function generateTimetablePdf(entries: TimetableEntry[], title = 'TimetableGen'): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  const chunks: Buffer[] = [];

  return new Promise((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    (doc as any).on('error', reject);

    doc.fillColor('#1f2937').fontSize(22).font('Helvetica-Bold').text(title, { align: 'center' });
    doc.moveDown(0.5);
    doc.fontSize(10).font('Helvetica').fillColor('#475569').text(`Generated on ${new Date().toLocaleDateString()}`, { align: 'center' });
    doc.moveDown(0.25);
    doc.fontSize(10).fillColor('#475569').text(`${entries.length} exam${entries.length === 1 ? '' : 's'}`, { align: 'center' });
    doc.moveDown(1);

    const tableTop = doc.y;
    const headerHeight = 28;
    const columnPositions = {
      code: 48,
      name: 112,
      date: 292,
      time: 360,
      mode: 438,
    };

    doc.fillColor('#0f172a').rect(40, tableTop, 515, headerHeight).fill();
    doc.fillColor('#f8fafc').fontSize(10).font('Helvetica-Bold');
    doc.text('Code', columnPositions.code, tableTop + 8, { width: 56 });
    doc.text('Course Name', columnPositions.name, tableTop + 8, { width: 170 });
    doc.text('Date', columnPositions.date, tableTop + 8, { width: 68 });
    doc.text('Time', columnPositions.time, tableTop + 8, { width: 60 });
    doc.text('Mode', columnPositions.mode, tableTop + 8, { width: 100 });

    doc.moveDown(2.4);

    const sorted = [...entries].sort((a, b) => {
      const dateA = new Date(`${a.date}T${a.startTime}`);
      const dateB = new Date(`${b.date}T${b.startTime}`);
      return dateA.getTime() - dateB.getTime();
    });

    sorted.forEach((entry, index) => {
      const [year, month, day] = entry.date.split('-').map(Number);
      const date = new Date(year, month - 1, day);
      const formattedDate = date.toLocaleDateString('en-US', {
        month: 'short',
        day: '2-digit',
        year: 'numeric',
      });

      const rowTop = doc.y;
      const rowHeight = 48;
      const rowBackground = index % 2 === 0 ? '#ffffff' : '#f8fafc';

      doc.fillColor(rowBackground).rect(40, rowTop, 515, rowHeight).fill();
      doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(40, rowTop + rowHeight).lineTo(555, rowTop + rowHeight).stroke();

      doc.fillColor('#111827').fontSize(10).font('Helvetica-Bold').text(entry.courseCode, columnPositions.code, rowTop + 14, { width: 56 });
      doc.font('Helvetica').fontSize(10).fillColor('#1f2937').text(entry.courseName, columnPositions.name, rowTop + 14, { width: 170 });
      doc.text(formattedDate, columnPositions.date, rowTop + 14, { width: 68 });
      doc.text(`${entry.startTime} - ${entry.endTime}`, columnPositions.time, rowTop + 14, { width: 60 });
      doc.text(entry.mode, columnPositions.mode, rowTop + 14, { width: 100 });

      doc.y = rowTop + rowHeight + 12;
    });

    doc.end();
  });
}
