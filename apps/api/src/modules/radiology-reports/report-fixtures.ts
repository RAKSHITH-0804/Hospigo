import { deflateRawSync } from 'node:zlib';

/** Small file makers for the report specs: real zips (a .docx is one), PDFs and an old Word file. No library needed. */

const TABLE = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t.push(c >>> 0);
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) {
    c = TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export type ZipEntry = {
  name: string;
  data: Buffer | string;
  /** Store it deflated (default) or as is. */
  stored?: boolean;
  /** Lie about the unpacked size in the headers (to look like a zip bomb). */
  statedSize?: number;
  /** Set the "encrypted" flag. */
  encrypted?: boolean;
};

export function makeZip(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const method = e.stored ? 0 : 8;
    const body = e.stored ? raw : deflateRawSync(raw);
    const name = Buffer.from(e.name, 'utf8');
    const stated = e.statedSize ?? raw.length;
    const flags = e.encrypted ? 1 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(stated, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc32(raw), 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(stated, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
const DOCUMENT =
  '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Report</w:t></w:r></w:p></w:body></w:document>';

/** A small real .docx. `extra` adds parts; `contentTypes` replaces the content types part. */
export function makeDocx(
  o: { extra?: ZipEntry[]; contentTypes?: string; text?: string } = {},
): Buffer {
  return makeZip([
    { name: '[Content_Types].xml', data: o.contentTypes ?? CONTENT_TYPES },
    { name: 'word/document.xml', data: o.text ? DOCUMENT.replace('Report', o.text) : DOCUMENT },
    ...(o.extra ?? []),
  ]);
}

/** A small PDF. `extra` is put in the body (for scripts and the like); `eof` false leaves the end marker out. */
export function makePdf(o: { extra?: string; eof?: boolean; text?: string } = {}): Buffer {
  const body = `%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n${o.extra ?? ''}\n% ${o.text ?? 'report'}\ntrailer<</Root 1 0 R>>\n`;
  return Buffer.from(o.eof === false ? body : `${body}%%EOF\n`, 'latin1');
}

/** The first bytes of an old Word file (an OLE2 container). */
export function makeOldDoc(): Buffer {
  return Buffer.concat([
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    Buffer.alloc(512),
  ]);
}
