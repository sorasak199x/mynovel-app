export function chapterWordParseZipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let endRecord = -1;
  const searchStart = Math.max(0, bytes.length - 65557);
  for (let offset = bytes.length - 22; offset >= searchStart; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      endRecord = offset;
      break;
    }
  }
  if (endRecord < 0) throw new Error("ไฟล์นี้ไม่ใช่ .docx ที่สมบูรณ์");
  const entryCount = view.getUint16(endRecord + 10, true);
  if (entryCount === 0xffff || view.getUint32(endRecord + 16, true) === 0xffffffff)
    throw new Error("ไฟล์ Word ใช้รูปแบบ ZIP64 ที่ยังไม่รองรับ");
  let directoryOffset = view.getUint32(endRecord + 16, true);
  const decoder = new TextDecoder();
  const entries = [];
  for (let index = 0; index < entryCount; index++) {
    if (directoryOffset + 46 > bytes.length || view.getUint32(directoryOffset, true) !== 0x02014b50)
      throw new Error("โครงสร้างไฟล์ .docx เสียหาย");
    const flags = view.getUint16(directoryOffset + 8, true);
    const method = view.getUint16(directoryOffset + 10, true);
    const compressedSize = view.getUint32(directoryOffset + 20, true);
    const uncompressedSize = view.getUint32(directoryOffset + 24, true);
    const nameLength = view.getUint16(directoryOffset + 28, true);
    const extraLength = view.getUint16(directoryOffset + 30, true);
    const commentLength = view.getUint16(directoryOffset + 32, true);
    const localOffset = view.getUint32(directoryOffset + 42, true);
    if (
      view.getUint16(directoryOffset + 34, true) !== 0 ||
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localOffset === 0xffffffff
    )
      throw new Error("ไฟล์ Word ใช้รูปแบบ ZIP64 ที่ยังไม่รองรับ");
    if (directoryOffset + 46 + nameLength + extraLength + commentLength > bytes.length)
      throw new Error("โครงสร้างไฟล์ .docx เสียหาย");
    const nameBytes = bytes.subarray(directoryOffset + 46, directoryOffset + 46 + nameLength);
    const name = decoder.decode(nameBytes);
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50)
      throw new Error("โครงสร้างไฟล์ .docx เสียหาย");
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    if (dataOffset + compressedSize > bytes.length) throw new Error("ข้อมูลในไฟล์ .docx ไม่ครบ");
    entries.push({
      name,
      nameBytes: nameBytes.slice(),
      flags,
      method,
      crc32: view.getUint32(directoryOffset + 16, true),
      compressedSize,
      uncompressedSize,
      modTime: view.getUint16(directoryOffset + 12, true),
      modDate: view.getUint16(directoryOffset + 14, true),
      versionMadeBy: view.getUint16(directoryOffset + 4, true),
      versionNeeded: view.getUint16(directoryOffset + 6, true),
      internalAttributes: view.getUint16(directoryOffset + 36, true),
      externalAttributes: view.getUint32(directoryOffset + 38, true),
      compressedData: bytes.subarray(dataOffset, dataOffset + compressedSize),
    });
    directoryOffset += 46 + nameLength + extraLength + commentLength;
  }
  if (!entries.some(entry => entry.name === "word/document.xml")) throw new Error("ไม่พบเนื้อหาเอกสาร Word ในไฟล์นี้");
  return entries;
}

export async function chapterWordReadDocxXml(entries, path) {
  const entry = entries.find(item => item.name === path);
  if (!entry) return null;
  if (entry.flags & 1) throw new Error("ไฟล์ .docx นี้เข้ารหัสไว้ จึงไม่สามารถแสดงตัวอย่างได้");
  if (entry.uncompressedSize > 30 * 1024 * 1024) throw new Error("เอกสารมีขนาดใหญ่เกินไปสำหรับแสดงตัวอย่างในหน้านี้");
  let output;
  if (entry.method === 0) output = entry.compressedData;
  else if (entry.method === 8 && typeof DecompressionStream === "function") {
    const stream = new Blob([entry.compressedData]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    output = new Uint8Array(await new Response(stream).arrayBuffer());
  } else throw new Error("เบราว์เซอร์นี้ไม่รองรับการคลายไฟล์ .docx");
  if (output.length !== entry.uncompressedSize) throw new Error("ไม่สามารถอ่านข้อมูลเอกสาร .docx ได้ครบ");
  if (chapterWordCrc32(output) !== entry.crc32) throw new Error("ตรวจสอบความถูกต้องของข้อมูลในไฟล์ .docx ไม่ผ่าน");
  return new TextDecoder().decode(output);
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

function chapterWordCrc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

export async function unpackWordDocument(blob) {
  const entries = chapterWordParseZipEntries(new Uint8Array(await blob.arrayBuffer()));
  const documentXml = await chapterWordReadDocxXml(entries, "word/document.xml");
  if (!documentXml) throw new Error("ไม่พบเนื้อหาเอกสาร Word ในไฟล์นี้");
  const stylesXml = await chapterWordReadDocxXml(entries, "word/styles.xml");
  const themeXml = await chapterWordReadDocxXml(entries, "word/theme/theme1.xml");
  return { entries, documentXml, stylesXml, themeXml };
}

export async function chapterWordCreateEditedDocx(entries, documentXmlBytes) {
  if (entries.length >= 65535) throw new Error("ไฟล์ Word มีรายการภายในมากเกินกว่าจะบันทึกได้");
  if (!entries.some(entry => entry.name === "word/document.xml")) throw new Error("ไม่พบเนื้อหาเอกสาร Word ที่จะแก้ไข");
  const localChunks = [];
  const centralChunks = [];
  let localOffset = 0;
  for (const entry of entries) {
    if (entry.flags & 1) throw new Error("ไม่สามารถบันทึกไฟล์ Word ที่มีเนื้อหาซึ่งเข้ารหัสไว้ได้");
    let method = entry.method;
    let compressedData = entry.compressedData;
    let uncompressedSize = entry.uncompressedSize;
    let crc = entry.crc32;
    if (entry.name === "word/document.xml") {
      uncompressedSize = documentXmlBytes.length;
      crc = chapterWordCrc32(documentXmlBytes);
      if (typeof CompressionStream === "function") {
        const stream = new Blob([documentXmlBytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
        compressedData = new Uint8Array(await new Response(stream).arrayBuffer());
        method = 8;
      } else {
        compressedData = documentXmlBytes;
        method = 0;
      }
    }
    if (compressedData.length > 0xffffffff || uncompressedSize > 0xffffffff || localOffset > 0xffffffff)
      throw new Error("ไฟล์ Word ที่แก้ไขมีขนาดเกินขีดจำกัด ZIP");
    const flags = entry.flags & ~8;
    const localHeader = new Uint8Array(30 + entry.nameBytes.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, entry.versionNeeded || 20, true);
    localView.setUint16(6, flags, true);
    localView.setUint16(8, method, true);
    localView.setUint16(10, entry.modTime, true);
    localView.setUint16(12, entry.modDate, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, compressedData.length, true);
    localView.setUint32(22, uncompressedSize, true);
    localView.setUint16(26, entry.nameBytes.length, true);
    localHeader.set(entry.nameBytes, 30);
    localChunks.push(localHeader, compressedData);

    const centralHeader = new Uint8Array(46 + entry.nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, entry.versionMadeBy || 20, true);
    centralView.setUint16(6, entry.versionNeeded || 20, true);
    centralView.setUint16(8, flags, true);
    centralView.setUint16(10, method, true);
    centralView.setUint16(12, entry.modTime, true);
    centralView.setUint16(14, entry.modDate, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, compressedData.length, true);
    centralView.setUint32(24, uncompressedSize, true);
    centralView.setUint16(28, entry.nameBytes.length, true);
    centralView.setUint16(36, entry.internalAttributes, true);
    centralView.setUint32(38, entry.externalAttributes, true);
    centralView.setUint32(42, localOffset, true);
    centralHeader.set(entry.nameBytes, 46);
    centralChunks.push(centralHeader);
    localOffset += localHeader.length + compressedData.length;
  }
  const centralSize = centralChunks.reduce((total, chunk) => total + chunk.length, 0);
  if (localOffset > 0xffffffff || centralSize > 0xffffffff) throw new Error("ไฟล์ Word ที่แก้ไขมีขนาดเกินขีดจำกัด ZIP");
  const endRecord = new Uint8Array(22);
  const endView = new DataView(endRecord.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, localOffset, true);
  return new Blob([...localChunks, ...centralChunks, endRecord], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}
