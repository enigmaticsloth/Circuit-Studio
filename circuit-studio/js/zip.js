'use strict';
// ZIP32：檔案只留在記憶體，支援一般 ZIP、Fritzing 與含資料描述符的封裝。
(function (CS) {
  const maxFiles = 1024, maxSize = 48 * 1024 * 1024;
  const fail = () => { throw new Error('This ZIP is damaged, unsupported, or larger than 48 MB.'); };
  const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const checkName = name => {
    if (!name || name.includes('\0') || /^([\\/]|[a-z]:)/i.test(name) || name.split(/[\\/]/).includes('..')) fail();
  };
  const table = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n;
  });
  function crc32(bytes) {
    let n = -1;
    for (let i = 0; i < bytes.length; i++) n = table[(n ^ bytes[i]) & 255] ^ (n >>> 8);
    return ~n >>> 0;
  }
  function inflate(bytes, size) {
    const raw = new Uint8Array(size), stream = new window.pako.Inflate({ raw: true });
    let offset = 0;
    stream.onData = chunk => {
      if (chunk.length + offset > size) fail();
      raw.set(chunk, offset);
      offset += chunk.length;
    };
    if (!stream.push(bytes, true) || !stream.ended || offset !== size) fail();
    return raw;
  }
  async function read(bytes) {
    const b = new Uint8Array(bytes), d = view(b), files = new Map();
    const u16 = n => d.getUint16(n, true), u32 = n => d.getUint32(n, true);
    if (b.length > maxSize) fail();
    let end = b.length - 22;
    while (end >= Math.max(0, b.length - 65557) && u32(end) !== 0x06054b50) end--;
    if (end < 0 || u32(end) !== 0x06054b50 || u32(end + 4) || u16(end + 8) !== u16(end + 10)) fail();
    const count = u16(end + 10);
    let pos = u32(end + 16), total = 0;
    if (count > maxFiles || pos + u32(end + 12) !== end) fail();
    for (let i = 0; i < count; i++) {
      if (pos + 46 > end || u32(pos) !== 0x02014b50 || u16(pos + 8) & 1) fail();
      const method = u16(pos + 10), crc = u32(pos + 16), packed = u32(pos + 20), size = u32(pos + 24);
      const length = u16(pos + 28), local = u32(pos + 42);
      const name = new TextDecoder().decode(b.subarray(pos + 46, pos + 46 + length));
      pos += 46 + length + u16(pos + 30) + u16(pos + 32);
      checkName(name);
      total += size;
      if (pos > end || total > maxSize || local + 30 > end || u32(local) !== 0x04034b50 ||
          method !== u16(local + 8) || (method !== 0 && method !== 8) || files.has(name)) fail();
      const start = local + 30 + u16(local + 26) + u16(local + 28);
      if (start + packed > u32(end + 16)) fail();
      if (name.endsWith('/')) continue;
      const data = b.subarray(start, start + packed);
      const raw = method === 0 ? data : inflate(data, size);
      if (raw.length !== size || crc32(raw) !== crc) fail();
      files.set(name, raw);
    }
    return files;
  }
  async function write(files) {
    const local = [], directory = [], encoder = new TextEncoder();
    let offset = 0, dirSize = 0, total = 0;
    if (files.size > maxFiles) fail();
    for (const [name, data] of files) {
      checkName(name);
      const path = encoder.encode(name);
      const raw = typeof data === 'string' ? encoder.encode(data) : new Uint8Array(data);
      total += raw.length;
      if (total > maxSize || path.length > 65535) fail();
      const packed = window.pako.deflateRaw(raw);
      const header = new Uint8Array(30 + path.length), h = view(header);
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x800, true);
      h.setUint16(8, 8, true);
      h.setUint16(12, 33, true); // 固定日期 1980-01-01，輸出可重現
      h.setUint32(14, crc32(raw), true);
      h.setUint32(18, packed.length, true);
      h.setUint32(22, raw.length, true);
      h.setUint16(26, path.length, true);
      header.set(path, 30);
      const record = new Uint8Array(46 + path.length), c = view(record);
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      record.set(header.subarray(4, 30), 6);
      c.setUint32(42, offset, true);
      record.set(path, 46);
      local.push(header, packed);
      directory.push(record);
      offset += header.length + packed.length;
      dirSize += record.length;
      if (offset + dirSize + 22 > maxSize) fail();
    }
    const result = new Uint8Array(offset + dirSize + 22), d = view(result);
    let i = 0;
    for (const part of [...local, ...directory]) { result.set(part, i); i += part.length; }
    d.setUint32(i, 0x06054b50, true);
    d.setUint16(i + 8, files.size, true);
    d.setUint16(i + 10, files.size, true);
    d.setUint32(i + 12, dirSize, true);
    d.setUint32(i + 16, offset, true);
    return result;
  }
  CS.zip = { read, write };
})(window.CS);
