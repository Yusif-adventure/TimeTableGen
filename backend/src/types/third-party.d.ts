interface PdfTextItem { str: string; transform: number[] }

interface PdfTextPage {
  getTextContent(): Promise<{ items: PdfTextItem[] }>;
}

declare module 'pdf-parse' {
  const pdfParse: (data: Buffer | Uint8Array | string, options?: { pagerender: (page: PdfTextPage) => Promise<string> }) => Promise<{ text: string }>;
  export default pdfParse;
}

declare module 'pdfkit' {
  import { Readable } from 'stream';

  interface PDFDocumentOptions {
    size?: string | number[];
    margin?: number;
    bufferPages?: boolean;
    info?: Record<string, any>;
  }

  interface PageGeometry {
    width: number;
    height: number;
    margins: {
      top: number;
      bottom: number;
      left: number;
      right: number;
    };
  }

  class PDFDocument extends Readable {
    constructor(options?: PDFDocumentOptions);
    page: PageGeometry;
    y: number;
    on(event: 'data', listener: (chunk: Buffer) => void): this;
    on(event: 'end', listener: () => void): this;
    fontSize(size: number): this;
    font(name: string, size?: number): this;
    text(text: string, options?: any): this;
    text(text: string, x: number, y: number, options?: any): this;
    heightOfString(text: string, options?: any): number;
    addPage(options?: PDFDocumentOptions): this;
    bufferedPageRange(): { start: number; count: number };
    switchToPage(index: number): this;
    moveDown(count?: number): this;
    fillColor(color: string): this;
    fill(): this;
    strokeColor(color: string): this;
    lineWidth(width: number): this;
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    rect(x: number, y: number, width: number, height: number): this;
    stroke(): this;
    end(): void;
  }

  export default PDFDocument;
}
