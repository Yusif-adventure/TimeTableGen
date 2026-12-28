import PDFDocument from 'pdfkit';
import { TimetableEntry } from '../types/timetable';

function formatTime12h(time24: string): string {
  const [rawH, rawM] = time24.split(':').map(Number);
  if (Number.isNaN(rawH) || Number.isNaN(rawM)) return time24;
  const period = rawH >= 12 ? 'PM' : 'AM';
  const hour12 = rawH % 12 === 0 ? 12 : rawH % 12;
  return `${hour12}:${rawM.toString().padStart(2, '0')} ${period}`;
}

export function generateTimetablePdf(
  entries: TimetableEntry[],
  title = 'TimetableGen',
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 40,
    bufferPages: true,
    info: {
      Title: title,
      Author: 'TimetableGen',
    },
  });
  const chunks: Buffer[] = [];

  return new Promise((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    (doc as any).on('error', reject);

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const marginX = 40;
    const tableWidth = pageWidth - marginX * 2;
    const bottomLimit = pageHeight - 54;

    const cols = {
      code: { x: 48, width: 72 },
      name: { x: 124, width: 168 },
      date: { x: 298, width: 72 },
      time: { x: 374, width: 64 },
      mode: { x: 442, width: 105 },
    };

    const drawHeader = () => {
      const tableTop = doc.y;
      const headerHeight = 30;
      doc.fillColor('#0f172a').rect(marginX, tableTop, tableWidth, headerHeight).fill();
      doc.fillColor('#f8fafc').fontSize(9.5).font('Helvetica-Bold');
      doc.text('Code', cols.code.x, tableTop + 10, { width: cols.code.width });
      doc.text('Course Name', cols.name.x, tableTop + 10, { width: cols.name.width });
      doc.text('Date', cols.date.x, tableTop + 10, { width: cols.date.width });
      doc.text('Time', cols.time.x, tableTop + 10, { width: cols.time.width });
      doc.text('Mode', cols.mode.x, tableTop + 10, { width: cols.mode.width });
      doc.y = tableTop + headerHeight;
    };

    // Centered header matching the original slate palette
    doc.y = 40;
    doc.fillColor('#1f2937').fontSize(22).font('Helvetica-Bold').text(title, { align: 'center' });
    doc.moveDown(0.4);
    doc
      .fontSize(10)
      .font('Helvetica')
      .fillColor('#475569')
      .text(
        `Generated on ${new Date().toLocaleDateString()}`,
        { align: 'center' },
      );
    doc.moveDown(0.2);
    doc
      .fontSize(10)
      .fillColor('#475569')
      .text(`${entries.length} exam${entries.length === 1 ? '' : 's'}`, { align: 'center' });
    doc.moveDown(1.1);

    drawHeader();

    const sorted = [...entries].sort((a, b) => {
      const dateA = new Date(`${a.date}T${a.startTime}`);
      const dateB = new Date(`${b.date}T${b.startTime}`);
      return dateA.getTime() - dateB.getTime();
    });

    const measureRowHeight = (entry: TimetableEntry): number => {
      doc.font('Helvetica').fontSize(9.5);
      const nameHeight = doc.heightOfString(entry.courseName || '—', { width: cols.name.width });
      const modeHeight = doc.heightOfString(entry.mode || 'TBA', { width: cols.mode.width });
      doc.font('Helvetica-Bold').fontSize(9.5);
      const codeHeight = doc.heightOfString(entry.courseCode, { width: cols.code.width });
      return Math.max(46, Math.max(nameHeight, modeHeight, codeHeight) + 22);
    };

    // Split sorted entries into pages so we can spread rows evenly across each page
    const headerHeight = 30;
    const firstPageAvailable = bottomLimit - doc.y;
    const nextPageAvailable = bottomLimit - (40 + headerHeight);

    const pages: { items: TimetableEntry[]; heights: number[]; available: number }[] = [];
    let currentItems: TimetableEntry[] = [];
    let currentHeights: number[] = [];
    let currentSum = 0;
    let currentAvailable = firstPageAvailable;

    for (const entry of sorted) {
      const h = measureRowHeight(entry);
      if (currentItems.length > 0 && currentSum + h > currentAvailable) {
        pages.push({ items: currentItems, heights: currentHeights, available: currentAvailable });
        currentItems = [];
        currentHeights = [];
        currentSum = 0;
        currentAvailable = nextPageAvailable;
      }
      currentItems.push(entry);
      currentHeights.push(h);
      currentSum += h;
    }
    if (currentItems.length > 0) {
      pages.push({ items: currentItems, heights: currentHeights, available: currentAvailable });
    }

    let globalIndex = 0;

    pages.forEach((pageGroup, pageIdx) => {
      if (pageIdx > 0) {
        doc.addPage();
        doc.y = 40;
        drawHeader();
      }

      const totalMinHeight = pageGroup.heights.reduce((sum, h) => sum + h, 0);
      const spare = Math.max(0, pageGroup.available - totalMinHeight);
      // Spread spare vertical space evenly across rows (capped so small lists stay balanced)
      const extraPerRow = Math.min(38, spare / pageGroup.items.length);

      pageGroup.items.forEach((entry, idx) => {
        const [year, month, day] = entry.date.split('-').map(Number);
        const date = new Date(year, month - 1, day);
        const formattedDate = date.toLocaleDateString('en-US', {
          month: 'short',
          day: '2-digit',
          year: 'numeric',
        });

        const formattedTime =
          entry.endTime && entry.endTime !== entry.startTime
            ? `${formatTime12h(entry.startTime)} - ${formatTime12h(entry.endTime)}`
            : formatTime12h(entry.startTime);

        const rowHeight = pageGroup.heights[idx] + extraPerRow;
        const rowTop = doc.y;
        const rowBackground = globalIndex % 2 === 0 ? '#ffffff' : '#f8fafc';
        globalIndex += 1;

        doc.fillColor(rowBackground).rect(marginX, rowTop, tableWidth, rowHeight).fill();
        doc
          .strokeColor('#e2e8f0')
          .lineWidth(0.5)
          .moveTo(marginX, rowTop + rowHeight)
          .lineTo(marginX + tableWidth, rowTop + rowHeight)
          .stroke();

        // Subtle left/right border for a crisp table frame
        doc
          .strokeColor('#e2e8f0')
          .lineWidth(0.5)
          .moveTo(marginX, rowTop)
          .lineTo(marginX, rowTop + rowHeight)
          .moveTo(marginX + tableWidth, rowTop)
          .lineTo(marginX + tableWidth, rowTop + rowHeight)
          .stroke();

        // Vertically center each cell within the stretched row
        doc.font('Helvetica-Bold').fontSize(9.5);
        const codeH = doc.heightOfString(entry.courseCode, { width: cols.code.width });
        doc.font('Helvetica').fontSize(9.5);
        const nameH = doc.heightOfString(entry.courseName || '—', { width: cols.name.width });
        const dateH = doc.heightOfString(formattedDate, { width: cols.date.width });
        const timeH = doc.heightOfString(formattedTime, { width: cols.time.width });
        const modeH = doc.heightOfString(entry.mode || 'TBA', { width: cols.mode.width });

        doc
          .fillColor('#111827')
          .fontSize(9.5)
          .font('Helvetica-Bold')
          .text(entry.courseCode, cols.code.x, rowTop + (rowHeight - codeH) / 2, {
            width: cols.code.width,
          });
        doc
          .font('Helvetica')
          .fontSize(9.5)
          .fillColor('#1f2937')
          .text(entry.courseName || '—', cols.name.x, rowTop + (rowHeight - nameH) / 2, {
            width: cols.name.width,
          });
        doc.text(formattedDate, cols.date.x, rowTop + (rowHeight - dateH) / 2, {
          width: cols.date.width,
        });
        doc.text(formattedTime, cols.time.x, rowTop + (rowHeight - timeH) / 2, {
          width: cols.time.width,
        });
        doc.text(entry.mode || 'TBA', cols.mode.x, rowTop + (rowHeight - modeH) / 2, {
          width: cols.mode.width,
        });

        doc.y = rowTop + rowHeight;
      });
    });

    // Subtle footer with page numbers
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      // PDFKit paginates text below the bottom margin, including footers with a width.
      const footerY = pageHeight - doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc
        .fillColor('#94a3b8')
        .font('Helvetica')
        .fontSize(8)
        .text('Generated with TimetableGen', marginX, footerY, { width: 200, lineBreak: false });
      doc.text(
        `Page ${i - range.start + 1} of ${range.count}`,
        pageWidth - marginX - 100,
        footerY,
        { width: 100, align: 'right', lineBreak: false },
      );
    }

    doc.end();
  });
}
