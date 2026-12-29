import path from 'path';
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
  timetableTitle = '',
  provisional = false,
): Promise<Buffer> {
  const title = timetableTitle || 'My exam timetable';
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
      doc.fillColor('#1b1c19').rect(marginX, tableTop, tableWidth, headerHeight).fill();
      doc.fillColor('#faf9f5').fontSize(9.5).font('Helvetica-Bold');
      doc.text('Code', cols.code.x, tableTop + 10, { width: cols.code.width });
      doc.text('Course Name', cols.name.x, tableTop + 10, { width: cols.name.width });
      doc.text('Date', cols.date.x, tableTop + 10, { width: cols.date.width });
      doc.text('Time', cols.time.x, tableTop + 10, { width: cols.time.width });
      doc.text('Mode', cols.mode.x, tableTop + 10, { width: cols.mode.width });
      doc.y = tableTop + headerHeight;
    };

    const sorted = [...entries].sort((a, b) => {
      const dateA = new Date(`${a.date}T${a.startTime}`);
      const dateB = new Date(`${b.date}T${b.startTime}`);
      return dateA.getTime() - dateB.getTime();
    });

    const formatDay = new Intl.DateTimeFormat('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
    });
    const first = sorted[0].date;
    const last = sorted[sorted.length - 1].date;
    const period = first === last
      ? formatDay.format(new Date(first))
      : `${formatDay.format(new Date(first))} – ${formatDay.format(new Date(last))}`;

    doc.fillColor('#ffcd32').rect(marginX, 40, 56, 5).fill();
    doc.font(path.join(__dirname, '../../fonts/DejaVuSerif.ttf')).fontSize(25).fillColor('#1b1c19');
    if (doc.heightOfString(title, { width: tableWidth }) > 36) doc.fontSize(20);
    doc.text(title, marginX, 58, { width: tableWidth });
    const summaryY = doc.y + 9;
    doc.font('Helvetica').fontSize(11).fillColor('#505149')
      .text(period, marginX, summaryY, { width: tableWidth });
    doc.font('Helvetica-Bold').fillColor('#1b1c19')
      .text(`${sorted.length} exam${sorted.length === 1 ? '' : 's'}`, marginX, summaryY,
        { width: tableWidth, align: 'right' });
    doc.y = summaryY + 32;
    if (provisional) {
      const top = doc.y;
      doc.fillColor('#fff0ba').rect(marginX, top, tableWidth, 26).fill();
      doc.fillColor('#1b1c19').font('Helvetica-Bold').fontSize(10)
        .text('Provisional timetable. Confirm dates and times with your school.', marginX + 8, top + 8);
      doc.y = top + 34;
    }
    drawHeader();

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
      const extraPerRow = Math.min(20, spare / pageGroup.items.length);

      pageGroup.items.forEach((entry, idx) => {
        const formattedDate = formatDay.format(new Date(entry.date));
        const formattedTime =
          entry.endTime && entry.endTime !== entry.startTime
            ? `${formatTime12h(entry.startTime)} - ${formatTime12h(entry.endTime)}`
            : formatTime12h(entry.startTime);

        const rowHeight = pageGroup.heights[idx] + extraPerRow;
        const rowTop = doc.y;
        const rowBackground = globalIndex % 2 === 0 ? '#ffffff' : '#faf9f5';
        globalIndex += 1;

        doc.fillColor(rowBackground).rect(marginX, rowTop, tableWidth, rowHeight).fill();
        doc
          .strokeColor('#d5d4ce')
          .lineWidth(0.5)
          .moveTo(marginX, rowTop + rowHeight)
          .lineTo(marginX + tableWidth, rowTop + rowHeight)
          .stroke();

        // Subtle left/right border for a crisp table frame
        doc
          .strokeColor('#d5d4ce')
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
          .fillColor('#1b1c19')
          .fontSize(9.5)
          .font('Helvetica-Bold')
          .text(entry.courseCode, cols.code.x, rowTop + (rowHeight - codeH) / 2, {
            width: cols.code.width,
          });
        doc
          .font('Helvetica')
          .fontSize(9.5)
          .fillColor('#1b1c19')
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
    const generated = formatDay.format(new Date());
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      // PDFKit paginates text below the bottom margin, including footers with a width.
      const footerY = pageHeight - doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc
        .fillColor('#60615b')
        .font('Helvetica')
        .fontSize(8)
        .text(`Generated with TimetableGen on ${generated}`, marginX, footerY, { width: 340, lineBreak: false });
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
