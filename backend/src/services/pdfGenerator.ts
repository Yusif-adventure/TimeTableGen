import PDFDocument from 'pdfkit';
import { TimetableEntry } from '../types/timetable';

export function generateTimetablePdf(
  entries: TimetableEntry[],
  university: string | null = null,
  title = 'TimetableGen',
): Promise<Buffer> {
  const isUmt = university === 'University of Mines and Technology';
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
    const columnPositions = isUmt
      ? {
          code: 40,
          name: 104,
          date: 264,
          time: 332,
          courseClass: 396,
          room: 462,
        }
      : {
          code: 40,
          name: 104,
          date: 264,
          time: 332,
          mode: 396,
        } as const;

    const tableWidth = isUmt ? 515 : 456;

    doc.fillColor('#0f172a').rect(40, tableTop, tableWidth, headerHeight).fill();
    doc.fillColor('#f8fafc').fontSize(10).font('Helvetica-Bold');
    doc.text('Code', columnPositions.code, tableTop + 8, { width: 56 });
    doc.text('Course Name', columnPositions.name, tableTop + 8, { width: 140 });
    doc.text('Date', columnPositions.date, tableTop + 8, { width: 60 });
    doc.text('Time', columnPositions.time, tableTop + 8, { width: 60 });
    if (isUmt) {
      const uomtPositions = columnPositions as {
        code: number;
        name: number;
        date: number;
        time: number;
        courseClass: number;
        room: number;
      };
      doc.text('Class', uomtPositions.courseClass, tableTop + 8, { width: 60 });
      doc.text('Room', uomtPositions.room, tableTop + 8, { width: 95 });
    } else {
      const ugPositions = columnPositions as {
        code: number;
        name: number;
        date: number;
        time: number;
        mode: number;
      };
      doc.text('Mode', ugPositions.mode, tableTop + 8, { width: 95 });
    }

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

      doc.fillColor(rowBackground).rect(40, rowTop, tableWidth, rowHeight).fill();
      doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(40, rowTop + rowHeight).lineTo(40 + tableWidth + 40, rowTop + rowHeight).stroke();

      doc.fillColor('#111827').fontSize(10).font('Helvetica-Bold').text(entry.courseCode, columnPositions.code, rowTop + 14, { width: 56 });
      doc.font('Helvetica').fontSize(10).fillColor('#1f2937').text(entry.courseName, columnPositions.name, rowTop + 14, { width: 140 });
      doc.text(formattedDate, columnPositions.date, rowTop + 14, { width: 60 });
      doc.text(`${entry.startTime} - ${entry.endTime}`, columnPositions.time, rowTop + 14, { width: 60 });
      if (isUmt) {
        const uomtPositions = columnPositions as {
          code: number;
          name: number;
          date: number;
          time: number;
          courseClass: number;
          room: number;
        };
        doc.text(entry.courseClass || 'TBA', uomtPositions.courseClass, rowTop + 14, { width: 60 });
        doc.text(entry.room || 'TBA', uomtPositions.room, rowTop + 14, { width: 95 });
      } else {
        const ugPositions = columnPositions as {
          code: number;
          name: number;
          date: number;
          time: number;
          mode: number;
        };
        doc.text(entry.mode || 'TBA', ugPositions.mode, rowTop + 14, { width: 95 });
      }

      doc.y = rowTop + rowHeight + 12;
    });

    doc.end();
  });
}
