import fs from 'fs';
import zlib from 'zlib';

export interface PngCropRect {
  x: number;
  y: number;
  w: number;
  h: number;
  fullW: number;
  fullH: number;
}

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PNG_FILE_BYTES = 64 * 1024 * 1024;
const MAX_PNG_DIMENSION = 8192;

// 标准 CRC32 查找表（PNG 块校验用）
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodeRgbaPng(buf: Buffer): { width: number; height: number; rgba: Buffer } | null {
  if (buf.length < 33 || buf.length > MAX_PNG_FILE_BYTES || !buf.subarray(0, 8).equals(PNG_SIG)) {
    return null;
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let idatBytes = 0;
  const idatParts: Buffer[] = [];

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) return null;

    if (type === 'IHDR' && length >= 13) {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
      interlace = buf[dataStart + 12];
      // 仅处理标准 8-bit 非隔行 RGBA PNG（限制最大尺寸防畸形 IHDR 内存溢出）
      if (
        bitDepth !== 8 ||
        colorType !== 6 ||
        interlace !== 0 ||
        width <= 0 ||
        height <= 0 ||
        width > MAX_PNG_DIMENSION ||
        height > MAX_PNG_DIMENSION
      ) {
        return null;
      }
    } else if (type === 'IDAT') {
      idatBytes += length;
      if (idatBytes > MAX_PNG_FILE_BYTES) return null;
      idatParts.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (!width || !height || idatParts.length === 0) return null;
  const bpp = 4;
  const stride = width * bpp;
  const expectedRawBytes = (stride + 1) * height;
  const raw = zlib.inflateSync(Buffer.concat(idatParts), {
    maxOutputLength: expectedRawBytes + 4096,
  });
  if (raw.length < expectedRawBytes) return null;

  const rgba = Buffer.allocUnsafe(stride * height);
  for (let y = 0; y < height; y++) {
    const filterType = raw[y * (stride + 1)];
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;

    if (filterType === 0) {
      raw.copy(rgba, dstRow, srcRow, srcRow + stride);
    } else if (filterType === 1) {
      for (let x = 0; x < stride; x++) {
        const left = x >= bpp ? rgba[dstRow + x - bpp] : 0;
        rgba[dstRow + x] = (raw[srcRow + x] + left) & 0xff;
      }
    } else if (filterType === 2) {
      for (let x = 0; x < stride; x++) {
        const up = y > 0 ? rgba[prevRow + x] : 0;
        rgba[dstRow + x] = (raw[srcRow + x] + up) & 0xff;
      }
    } else if (filterType === 3) {
      for (let x = 0; x < stride; x++) {
        const left = x >= bpp ? rgba[dstRow + x - bpp] : 0;
        const up = y > 0 ? rgba[prevRow + x] : 0;
        rgba[dstRow + x] = (raw[srcRow + x] + ((left + up) >>> 1)) & 0xff;
      }
    } else if (filterType === 4) {
      for (let x = 0; x < stride; x++) {
        const left = x >= bpp ? rgba[dstRow + x - bpp] : 0;
        const up = y > 0 ? rgba[prevRow + x] : 0;
        const upLeft = y > 0 && x >= bpp ? rgba[prevRow + x - bpp] : 0;
        rgba[dstRow + x] = (raw[srcRow + x] + paethPredictor(left, up, upLeft)) & 0xff;
      }
    } else {
      return null;
    }
  }
  return { width, height, rgba };
}

function encodeRgbaPng(rgba: Buffer, width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const dst = y * (stride + 1);
    raw[dst] = 0; // filter None（极速编码且 PNG 压缩率高）
    rgba.copy(raw, dst + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 3 });

  return Buffer.concat([
    PNG_SIG,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * 将全画幅透明 PNG 裁剪到最小非透明包围盒（偶数像素对齐，兼容 yuva420p 色度采样零偏移）。
 * - 若可裁掉 >= 22% 的无效透明面积，则输出紧致 PNG 到 outPath 并返回包围盒坐标；
 * - 否则返回 null，调用方直接沿用原全画幅图。
 */
export function trimTransparentPng(
  srcPath: string,
  outPath: string,
  options?: { padding?: number; minSavingsRatio?: number }
): PngCropRect | null {
  try {
    const st = fs.statSync(srcPath);
    if (!st.isFile() || st.size <= 0 || st.size > MAX_PNG_FILE_BYTES) return null;
    const buf = fs.readFileSync(srcPath);
    const decoded = decodeRgbaPng(buf);
    if (!decoded) return null;

    const { width, height, rgba } = decoded;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
      const rowOff = y * width * 4;
      for (let x = 0; x < width; x++) {
        if (rgba[rowOff + x * 4 + 3] > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    // 整张全透明时跳过裁剪
    if (maxX < minX || maxY < minY) return null;

    const pad = options?.padding ?? 2;
    // 严格偶数对齐（避免 yuva420p 4:2:0 色度半像素错位）
    let x = Math.max(0, minX - pad);
    x = x - (x % 2);
    let y = Math.max(0, minY - pad);
    y = y - (y % 2);

    let right = Math.min(width, maxX + 1 + pad);
    if (right % 2 !== 0) right = Math.min(width, right + 1);
    let bottom = Math.min(height, maxY + 1 + pad);
    if (bottom % 2 !== 0) bottom = Math.min(height, bottom + 1);

    const w = Math.max(2, right - x);
    const h = Math.max(2, bottom - y);
    const areaRatio = (w * h) / (width * height);
    const maxKeepRatio = 1 - (options?.minSavingsRatio ?? 0.22);
    if (areaRatio >= maxKeepRatio) {
      return null;
    }

    const cropped = Buffer.allocUnsafe(w * h * 4);
    for (let row = 0; row < h; row++) {
      const srcStart = ((y + row) * width + x) * 4;
      rgba.copy(cropped, row * w * 4, srcStart, srcStart + w * 4);
    }

    const encoded = encodeRgbaPng(cropped, w, h);
    const tmpPath = `${outPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpPath, encoded);
    fs.renameSync(tmpPath, outPath);

    return { x, y, w, h, fullW: width, fullH: height };
  } catch {
    return null;
  }
}
