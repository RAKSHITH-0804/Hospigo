import { inflateRawSync } from 'node:zlib';
import {
  REPORT_FORMATS,
  REPORT_LIMITS as L,
  type ReportFormat,
} from '../radiology-core/radiology.config';

/** A report file that cannot be accepted. The reason is a plain code; the web turns it into words. */
export class ReportFileError extends Error {
  constructor(public readonly reason: string) {
    super(reason);
  }
}

export type ReportFile = {
  format: ReportFormat;
  contentType: string;
  extension: string;
  /** The name shown back to staff: no folders, no control characters, shortened. */
  displayName: string;
};

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL = 0x06054b50;
const ZIP64_MARK = 0xffffffff;
const OLE2 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

/** Old and macro Word types are named so the person is told what to do (save as .docx or PDF). */
const REFUSED_EXTENSIONS: Record<string, string> = {
  doc: 'OLD_WORD_NOT_ACCEPTED',
  dot: 'OLD_WORD_NOT_ACCEPTED',
  docm: 'MACRO_WORD_NOT_ACCEPTED',
  dotm: 'MACRO_WORD_NOT_ACCEPTED',
  dotx: 'TEMPLATE_NOT_ACCEPTED',
  rtf: 'TYPE_NOT_ACCEPTED',
};

/** What the name says: a name never ends in a folder, has no control characters, and is short. */
export function safeDisplayName(raw: string): string {
  const base = raw.replace(/\\/g, '/').split('/').pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return cleaned.slice(-L.filenameMax) || 'report';
}

/**
 * Decides what a report file REALLY is from its bytes, and refuses everything else: an empty or too big file, an old
 * Word file (.doc), a Word file with macros (.docm), an encrypted one, a zip that hides a huge file, a PDF with scripts or
 * an attached program, and any file whose name says one type while its bytes are another. The type the browser sent is
 * never looked at.
 */
export function inspectReportFile(buf: Buffer, originalName: string): ReportFile {
  if (buf.length === 0) {
    throw new ReportFileError('EMPTY');
  }
  if (buf.length > L.maxBytes) {
    throw new ReportFileError('TOO_BIG');
  }
  const displayName = safeDisplayName(originalName);
  const dot = displayName.lastIndexOf('.');
  const ext = dot < 0 ? '' : displayName.slice(dot + 1).toLowerCase();
  const refusedByName = REFUSED_EXTENSIONS[ext];
  if (refusedByName) {
    throw new ReportFileError(refusedByName);
  }

  // An old Word file (also an encrypted .docx, which Word stores in this container) is never accepted.
  if (buf.length >= 8 && buf.subarray(0, 8).equals(OLE2)) {
    throw new ReportFileError('OLD_WORD_NOT_ACCEPTED');
  }

  let format: ReportFormat;
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') {
    inspectPdf(buf);
    format = 'PDF';
  } else if (buf.length >= 4 && buf.readUInt32LE(0) === LOCAL_HEADER) {
    inspectDocx(buf);
    format = 'DOCX';
  } else {
    throw new ReportFileError('TYPE_NOT_ACCEPTED');
  }
  const wanted = REPORT_FORMATS[format].extension;
  if (ext !== wanted) {
    throw new ReportFileError('EXTENSION_MISMATCH');
  }
  return {
    format,
    contentType: REPORT_FORMATS[format].contentType,
    extension: wanted,
    displayName,
  };
}

function inspectPdf(buf: Buffer): void {
  const tail = buf.subarray(Math.max(0, buf.length - L.pdfTailBytes)).toString('latin1');
  if (!tail.includes('%%EOF')) {
    throw new ReportFileError('PDF_BROKEN');
  }
  // The whole file is looked at as plain text for the names that make a PDF run code or hide a file.
  const text = buf.toString('latin1');
  if (text.includes('/Encrypt')) {
    throw new ReportFileError('ENCRYPTED');
  }
  if (/\/(JavaScript|JS|Launch|EmbeddedFile|RichMedia)(?![A-Za-z0-9])/.test(text)) {
    throw new ReportFileError('ACTIVE_CONTENT');
  }
}

/** Reads one stored part of a zip (the small XML parts only), or null. */
function readPart(
  buf: Buffer,
  localOffset: number,
  method: number,
  compressed: number,
  stated: number,
): Buffer | null {
  if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOCAL_HEADER) {
    return null;
  }
  const dataStart =
    localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
  if (dataStart + compressed > buf.length) {
    return null;
  }
  const data = buf.subarray(dataStart, dataStart + compressed);
  if (method === 0) {
    return data;
  }
  if (method === 8) {
    try {
      return inflateRawSync(data, { maxOutputLength: stated + 1 });
    } catch {
      return null;
    }
  }
  return null;
}

function inspectDocx(buf: Buffer): void {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i -= 1) {
    if (buf.readUInt32LE(i) === END_OF_CENTRAL) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new ReportFileError('NOT_DOCX');
  }
  const entries = buf.readUInt16LE(eocd + 10);
  const dirSize = buf.readUInt32LE(eocd + 12);
  const dirOffset = buf.readUInt32LE(eocd + 16);
  if (entries === 0xffff || dirOffset === ZIP64_MARK || dirSize === ZIP64_MARK) {
    throw new ReportFileError('NOT_DOCX');
  }
  if (entries === 0) {
    throw new ReportFileError('NOT_DOCX');
  }
  if (entries > L.maxZipEntries) {
    throw new ReportFileError('TOO_MANY_PARTS');
  }
  if (dirOffset + dirSize > buf.length) {
    throw new ReportFileError('NOT_DOCX');
  }

  const names = new Set<string>();
  let contentTypes = '';
  let templateRels = '';
  let total = 0;
  let p = dirOffset;
  for (let n = 0; n < entries; n += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CENTRAL_HEADER) {
      throw new ReportFileError('NOT_DOCX');
    }
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compressed = buf.readUInt32LE(p + 20);
    const stated = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    if (p + 46 + nameLen > buf.length) {
      throw new ReportFileError('NOT_DOCX');
    }
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (flags & 1) {
      throw new ReportFileError('ENCRYPTED');
    }
    if (compressed === ZIP64_MARK || stated === ZIP64_MARK) {
      throw new ReportFileError('TOO_BIG_UNPACKED');
    }
    if (name.includes('..') || name.startsWith('/') || name.includes('\\')) {
      throw new ReportFileError('NOT_DOCX');
    }
    names.add(name);
    total += stated;
    if (total > L.maxUnzippedBytes) {
      throw new ReportFileError('TOO_BIG_UNPACKED');
    }
    if (!name.endsWith('/')) {
      // Every part is really unpacked, under a hard limit, and its real size must equal the stated size.
      const part = readPart(buf, localOffset, method, compressed, stated);
      if (part === null) {
        throw new ReportFileError(method === 0 || method === 8 ? 'TOO_BIG_UNPACKED' : 'NOT_DOCX');
      }
      if (part.length !== stated) {
        throw new ReportFileError('TOO_BIG_UNPACKED');
      }
      if (name === '[Content_Types].xml') {
        contentTypes = part.toString('utf8');
      } else if (name === 'word/_rels/settings.xml.rels') {
        templateRels = part.toString('utf8');
      }
    }
    p += 46 + nameLen + extraLen + commentLen;
  }

  if (!names.has('[Content_Types].xml') || !names.has('word/document.xml')) {
    throw new ReportFileError('NOT_DOCX');
  }
  if (/macroEnabled/i.test(contentTypes)) {
    throw new ReportFileError('MACRO_WORD_NOT_ACCEPTED');
  }
  for (const name of names) {
    const lower = name.toLowerCase();
    if (lower.includes('vbaproject') || lower.includes('vbadata')) {
      throw new ReportFileError('MACRO_WORD_NOT_ACCEPTED');
    }
    if (lower.startsWith('word/embeddings/') || lower.startsWith('word/activex/')) {
      throw new ReportFileError('EMBEDDED_OBJECTS');
    }
  }
  // a document that pulls its template from another place is refused
  if (/attachedTemplate/i.test(templateRels) || /TargetMode="External"/i.test(templateRels)) {
    throw new ReportFileError('EXTERNAL_LINKS');
  }
}
