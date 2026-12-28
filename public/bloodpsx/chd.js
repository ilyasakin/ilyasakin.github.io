/**
 * bloodpsx — Zero-Dependency Browser & Node.js CHD (MAME Compressed Hunks of Data) Decoder
 *
 * Pure ES module with zero external dependencies, matching MAME's CHD v5 & v4 specifications:
 * - CHD v5 (124 B header, compressed Huffman+RLE hunk map & uncompressed 4 B/hunk map)
 * - CHD v4 (108 B header, 16 B/hunk map including COMPRESSED / UNCOMPRESSED / MINI / SELF / PARENT)
 * - All PS1 CD codecs: `cdlz` (CD LZMA), `cdzl` (CD Zlib), `cdfl` (CD FLAC), plus
 *   `lzma`, `zlib`, `flac`, `huff`, and `none`
 * - Exact MAME CD-ROM 12-byte sync & Mode 1/2 P/Q Reed-Solomon ECC restoration
 * - `CHT2` / `CHTR` / `CHCD` / `CHGD` track metadata parsing, 4-frame CHD track padding skip,
 *   big-endian -> little-endian CD-DA audio byte-swap, and `.cue` synthesis
 * - Memory-efficient `file.slice()` streaming API for 300-700 MB PS1 images
 */

// ============================================================================
// Constants & FourCC Tags
// ============================================================================

export const CHD_MAGIC = 'MComprHD';
export const CHD_V4_HEADER_SIZE = 108;
export const CHD_V5_HEADER_SIZE = 124;

export const CD_SECTOR_DATA = 2352;
export const CD_SUBCODE_DATA = 96;
export const CD_FRAME_SIZE = CD_SECTOR_DATA + CD_SUBCODE_DATA; // 2448
export const CD_TRACK_PADDING = 4;

export const CODEC_NONE = 0x00000000;
export const CODEC_ZLIB = 0x7a6c6962; // 'zlib'
export const CODEC_LZMA = 0x6c7a6d61; // 'lzma'
export const CODEC_HUFF = 0x68756666; // 'huff'
export const CODEC_FLAC = 0x666c6163; // 'flac'
export const CODEC_CDZL = 0x63647a6c; // 'cdzl'
export const CODEC_CDLZ = 0x63646c7a; // 'cdlz'
export const CODEC_CDFL = 0x6364666c; // 'cdfl'

// v5 map compression types (matching MAME src/lib/util/chd.h)
export const COMP_TYPE_0 = 0;
export const COMP_TYPE_1 = 1;
export const COMP_TYPE_2 = 2;
export const COMP_TYPE_3 = 3;
export const COMP_NONE = 4;
export const COMP_SELF = 5;
export const COMP_PARENT = 6;
export const COMP_RLE_SMALL = 7;
export const COMP_RLE_LARGE = 8;
export const COMP_SELF_0 = 9;
export const COMP_SELF_1 = 10;
export const COMP_PARENT_SELF = 11;
export const COMP_PARENT_0 = 12;
export const COMP_PARENT_1 = 13;
// Internal sentinel for v4 MINI / v5 unallocated zero hunks
const COMP_MINI = 14;

// Metadata FourCC tags
const META_CHT2 = 0x43485432; // 'CHT2'
const META_CHTR = 0x43485452; // 'CHTR'
const META_CHCD = 0x43484344; // 'CHCD'
const META_CHGD = 0x43484744; // 'CHGD'
const META_GDOLD = 0x43484754; // 'CHGT'

const CD_SYNC_HEADER = new Uint8Array([
  0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00,
]);

// ============================================================================
// Binary & Hash Helpers
// ============================================================================

export function isChdMagic(bytes) {
  if (!bytes || bytes.length < 8) return false;
  return (
    bytes[0] === 0x4d && // M
    bytes[1] === 0x43 && // C
    bytes[2] === 0x6f && // o
    bytes[3] === 0x6d && // m
    bytes[4] === 0x70 && // p
    bytes[5] === 0x72 && // r
    bytes[6] === 0x48 && // H
    bytes[7] === 0x44    // D
  );
}

export function fourccToString(code) {
  if (code === 0) return 'none';
  return String.fromCharCode(
    (code >>> 24) & 0xff,
    (code >>> 16) & 0xff,
    (code >>> 8) & 0xff,
    code & 0xff,
  );
}

function u16be(b, o) {
  return ((b[o] << 8) | b[o + 1]) >>> 0;
}

function u24be(b, o) {
  return ((b[o] << 16) | (b[o + 1] << 8) | b[o + 2]) >>> 0;
}

function u32be(b, o) {
  return (((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0);
}

function u48be(b, o) {
  const hi = ((b[o] << 8) | b[o + 1]) >>> 0;
  const lo = u32be(b, o + 2);
  return hi * 4294967296 + lo;
}

function u64be(b, o) {
  const hi = u32be(b, o);
  const lo = u32be(b, o + 4);
  return hi * 4294967296 + lo;
}

function putU16be(b, o, v) {
  b[o] = (v >>> 8) & 0xff;
  b[o + 1] = v & 0xff;
}

function putU24be(b, o, v) {
  b[o] = (v >>> 16) & 0xff;
  b[o + 1] = (v >>> 8) & 0xff;
  b[o + 2] = v & 0xff;
}

function putU48be(b, o, v) {
  const hi = Math.floor(v / 4294967296);
  const lo = v >>> 0;
  b[o] = (hi >>> 8) & 0xff;
  b[o + 1] = hi & 0xff;
  b[o + 2] = (lo >>> 24) & 0xff;
  b[o + 3] = (lo >>> 16) & 0xff;
  b[o + 4] = (lo >>> 8) & 0xff;
  b[o + 5] = lo & 0xff;
}

// CRC-16-CCITT (poly 0x1021, init 0xFFFF, matching MAME util::crc16_creator)
const CRC16_TABLE = (() => {
  const t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 8;
    for (let b = 0; b < 8; b++) {
      c = (c & 0x8000) ? ((c << 1) ^ 0x1021) : (c << 1);
    }
    t[i] = c & 0xffff;
  }
  return t;
})();

export function crc16Ccitt(data, start = 0, end = data.length) {
  let crc = 0xffff;
  for (let i = start; i < end; i++) {
    crc = ((crc << 8) ^ CRC16_TABLE[((crc >>> 8) ^ data[i]) & 0xff]) & 0xffff;
  }
  return crc;
}

// ============================================================================
// CD-ROM Reed-Solomon P & Q ECC Generator (Bit-exact with MAME cdrom.cpp)
// ============================================================================

const ECC_P_OFFSET = 0x81c;
const ECC_P_NUM_BYTES = 86;
const ECC_P_COMP = 24;
const ECC_Q_OFFSET = ECC_P_OFFSET + 2 * ECC_P_NUM_BYTES; // 0x8c8
const ECC_Q_NUM_BYTES = 52;
const ECC_Q_COMP = 43;

const ECC_LOW = new Uint8Array(256);
const ECC_HIGH = new Uint8Array(256);

(() => {
  for (let i = 0; i < 256; i++) {
    ECC_LOW[i] = ((i << 1) ^ ((i & 0x80) ? 0x11d : 0)) & 0xff;
  }
  // ECC_HIGH[x] = gf_mul(x, 0xf4) in GF(2^8) / 0x11d (matches MAME cdrom_file::ecchigh)
  for (let i = 0; i < 256; i++) {
    let a = i;
    let b = 0xf4;
    let prod = 0;
    for (let bit = 0; bit < 8; bit++) {
      if (b & 1) prod ^= a;
      a = ECC_LOW[a];
      b >>>= 1;
    }
    ECC_HIGH[i] = prod;
  }
})();

export function cdEccGenerate(sector, baseOffset = 0) {
  const isMode2 = sector[baseOffset + 15] === 2;
  const base12 = baseOffset + 12;
  const pOff = baseOffset + ECC_P_OFFSET;
  const qOff = baseOffset + ECC_Q_OFFSET;

  // P parity (86 pairs of bytes at 0x81c..0x8c7)
  for (let b = 0; b < ECC_P_NUM_BYTES; b++) {
    let v1 = 0;
    let v2 = 0;
    let off = b;
    for (let c = 0; c < ECC_P_COMP; c++) {
      const s = isMode2 && off < 4 ? 0 : sector[base12 + off];
      v1 ^= s;
      v2 ^= s;
      v1 = ECC_LOW[v1];
      off += 86;
    }
    v1 = ECC_HIGH[ECC_LOW[v1] ^ v2];
    v2 ^= v1;
    sector[pOff + b] = v1;
    sector[pOff + ECC_P_NUM_BYTES + b] = v2;
  }

  // Q parity (52 pairs of bytes at 0x8c8..0x92f)
  for (let b = 0; b < ECC_Q_NUM_BYTES; b++) {
    let v1 = 0;
    let v2 = 0;
    const major = (b >>> 1) * 43;
    const minor = b & 1;
    let idx = major;
    for (let c = 0; c < ECC_Q_COMP; c++) {
      const off = (idx << 1) + minor;
      const s = isMode2 && off < 4 ? 0 : sector[base12 + off];
      v1 ^= s;
      v2 ^= s;
      v1 = ECC_LOW[v1];
      idx += 44;
      if (idx >= 1118) idx -= 1118;
    }
    v1 = ECC_HIGH[ECC_LOW[v1] ^ v2];
    v2 ^= v1;
    sector[qOff + b] = v1;
    sector[qOff + ECC_Q_NUM_BYTES + b] = v2;
  }
}

// ============================================================================
// MSB-First Bitstream Reader (for MAME Huffman & FLAC)
// ============================================================================

class MsbBitReader {
  constructor(buf, start = 0, end = buf.length) {
    this.buf = buf;
    this.pos = start;
    this.end = end;
    this.bitBuf = 0; // holds bits MSB-aligned at bit 31
    this.bits = 0;
    this.overflowed = false;
  }

  _fill(needed) {
    while (this.bits < needed) {
      if (this.pos < this.end) {
        this.bitBuf = (this.bitBuf | (this.buf[this.pos++] << (24 - this.bits))) >>> 0;
        this.bits += 8;
      } else {
        this.overflowed = true;
        this.bits = Math.max(this.bits, needed);
        break;
      }
    }
  }

  peek(numBits) {
    if (numBits === 0) return 0;
    if (this.bits < numBits) this._fill(numBits);
    return this.bitBuf >>> (32 - numBits);
  }

  remove(numBits) {
    if (numBits === 0) return;
    if (this.bits < numBits) this._fill(numBits);
    this.bitBuf = numBits >= 32 ? 0 : (this.bitBuf << numBits) >>> 0;
    this.bits -= numBits;
  }

  read(numBits) {
    if (numBits === 0) return 0;
    if (numBits <= 24) {
      const v = this.peek(numBits);
      this.remove(numBits);
      return v;
    }
    const hi = this.read(numBits - 16);
    const lo = this.read(16);
    return hi * 65536 + lo;
  }

  readSigned(numBits) {
    if (numBits === 0) return 0;
    const u = this.read(numBits);
    if (numBits <= 31) {
      const signBit = 1 << (numBits - 1);
      return (u & signBit) ? (u - (signBit * 2)) : u;
    }
    const signBit = 2147483648; // 2^31
    return u >= signBit ? u - 4294967296 : u;
  }

  readUnaryZeros() {
    let count = 0;
    while (true) {
      if (this.bits === 0) {
        if (this.pos < this.end) {
          const b = this.buf[this.pos++];
          if (b === 0) {
            count += 8;
            continue;
          }
          this.bitBuf = (b << 24) >>> 0;
          this.bits = 8;
        } else {
          this.overflowed = true;
          return count;
        }
      }
      const lz = Math.clz32(this.bitBuf);
      if (lz < this.bits) {
        count += lz;
        const shift = lz + 1;
        this.bitBuf = shift >= 32 ? 0 : (this.bitBuf << shift) >>> 0;
        this.bits -= shift;
        return count;
      }
      count += this.bits;
      this.bitBuf = 0;
      this.bits = 0;
    }
  }

  alignToByte() {
    const rem = this.bits & 7;
    if (rem > 0) this.remove(rem);
  }

  // Exact byte offset of the next unread byte (valid when byte-aligned)
  byteOffset() {
    return this.pos - (this.bits >>> 3);
  }
}

// ============================================================================
// MAME Canonical Huffman Decoder (matching src/lib/util/huffman.cpp)
// ============================================================================

class MameHuffmanDecoder {
  constructor(numCodes, maxBits) {
    this.numCodes = numCodes;
    this.maxBits = maxBits;
    this.numBits = new Uint8Array(numCodes);
    this.codes = new Uint32Array(numCodes);
    this.lookup = new Uint32Array(1 << maxBits); // (symbol << 5) | bitLen
  }

  assignCanonicalCodes() {
    const histo = new Uint32Array(33);
    for (let i = 0; i < this.numCodes; i++) {
      const bits = this.numBits[i];
      if (bits > this.maxBits) throw new Error(`CHD Huffman code length ${bits} > ${this.maxBits}`);
      histo[bits]++;
    }

    // MAME assigns canonical codes starting from LONGEST code length down to 1
    let curStart = 0;
    for (let len = 32; len > 0; len--) {
      const nextStart = (curStart + histo[len]) >>> 1;
      if (len !== 1 && nextStart * 2 !== curStart + histo[len]) {
        throw new Error('CHD Huffman tree is inconsistent');
      }
      histo[len] = curStart;
      curStart = nextStart;
    }

    for (let i = 0; i < this.numCodes; i++) {
      const bits = this.numBits[i];
      if (bits > 0) {
        this.codes[i] = histo[bits]++;
      }
    }
  }

  buildLookupTable() {
    this.lookup.fill(0);
    for (let sym = 0; sym < this.numCodes; sym++) {
      const bits = this.numBits[sym];
      if (bits > 0) {
        const entry = (sym << 5) | bits;
        const shift = this.maxBits - bits;
        const start = this.codes[sym] << shift;
        const end = ((this.codes[sym] + 1) << shift);
        this.lookup.fill(entry, start, end);
      }
    }
  }

  importTreeRle(bitReader) {
    const entryBits = this.maxBits >= 16 ? 5 : (this.maxBits >= 8 ? 4 : 3);
    let cur = 0;
    while (cur < this.numCodes) {
      let nodeBits = bitReader.read(entryBits);
      if (nodeBits !== 1) {
        this.numBits[cur++] = nodeBits;
      } else {
        nodeBits = bitReader.read(entryBits);
        if (nodeBits === 1) {
          this.numBits[cur++] = 1;
        } else {
          let rep = bitReader.read(entryBits) + 3;
          while (rep-- > 0 && cur < this.numCodes) {
            this.numBits[cur++] = nodeBits;
          }
        }
      }
    }
    if (cur !== this.numCodes) {
      throw new Error('CHD Huffman RLE tree overflow');
    }
    this.assignCanonicalCodes();
    this.buildLookupTable();
  }

  importTreeHuffman(bitReader) {
    const small = new MameHuffmanDecoder(24, 6);
    small.numBits[0] = bitReader.read(3);
    const start = bitReader.read(3) + 1;
    let count = 0;
    for (let idx = 1; idx < 24; idx++) {
      if (idx < start || count === 7) {
        small.numBits[idx] = 0;
      } else {
        count = bitReader.read(3);
        small.numBits[idx] = count === 7 ? 0 : count;
      }
    }
    small.assignCanonicalCodes();
    small.buildLookupTable();

    let temp = this.numCodes - 9;
    let rleFullBits = 0;
    while (temp !== 0) {
      temp >>>= 1;
      rleFullBits++;
    }

    let last = 0;
    let cur = 0;
    while (cur < this.numCodes) {
      const value = small.decodeOne(bitReader);
      if (value !== 0) {
        last = value - 1;
        this.numBits[cur++] = last;
      } else {
        let rep = bitReader.read(3) + 2;
        if (rep === 9) rep += bitReader.read(rleFullBits);
        while (rep-- > 0 && cur < this.numCodes) {
          this.numBits[cur++] = last;
        }
      }
    }
    if (cur !== this.numCodes) {
      throw new Error('CHD Huffman tree decode overflow');
    }
    this.assignCanonicalCodes();
    this.buildLookupTable();
  }

  decodeOne(bitReader) {
    const peek = bitReader.peek(this.maxBits);
    const entry = this.lookup[peek];
    bitReader.remove(entry & 0x1f);
    return entry >>> 5;
  }
}

export function decodeMameHuffman8(src, start, end, out, outOffset, destLen) {
  const br = new MsbBitReader(src, start, end);
  const huff = new MameHuffmanDecoder(256, 16);
  huff.importTreeHuffman(br);
  for (let i = 0; i < destLen; i++) {
    out[outOffset + i] = huff.decodeOne(br);
  }
}

// ============================================================================
// Pure-JS RFC 1951 Raw Deflate Decompressor (LSB-first)
// ============================================================================

const DEFLATE_LEN_BASE = new Uint16Array([
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
  35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
]);
const DEFLATE_LEN_EXTRA = new Uint8Array([
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
  3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
]);
const DEFLATE_DIST_BASE = new Uint16Array([
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
  257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
]);
const DEFLATE_DIST_EXTRA = new Uint8Array([
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
  7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
]);
const DEFLATE_CL_ORDER = new Uint8Array([
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
]);

function buildDeflateTable(lengths, count) {
  let maxBits = 0;
  const blCount = new Uint16Array(16);
  for (let i = 0; i < count; i++) {
    const l = lengths[i];
    if (l > 0) {
      blCount[l]++;
      if (l > maxBits) maxBits = l;
    }
  }
  if (maxBits === 0) {
    return { maxBits: 1, table: new Uint32Array(2) };
  }
  const nextCode = new Uint16Array(16);
  let code = 0;
  for (let bits = 1; bits <= maxBits; bits++) {
    code = (code + blCount[bits - 1]) << 1;
    nextCode[bits] = code;
  }

  const size = 1 << maxBits;
  const table = new Uint32Array(size);
  for (let sym = 0; sym < count; sym++) {
    const len = lengths[sym];
    if (len === 0) continue;
    let c = nextCode[len]++;
    // Reverse `len` bits for LSB-first lookup
    let rev = 0;
    for (let b = 0; b < len; b++) {
      rev = (rev << 1) | (c & 1);
      c >>>= 1;
    }
    const entry = (sym << 5) | len;
    const step = 1 << len;
    for (let idx = rev; idx < size; idx += step) {
      table[idx] = entry;
    }
  }
  return { maxBits, table };
}

const FIXED_LIT_TABLE = (() => {
  const lens = new Uint8Array(288);
  lens.fill(8, 0, 144);
  lens.fill(9, 144, 256);
  lens.fill(7, 256, 280);
  lens.fill(8, 280, 288);
  return buildDeflateTable(lens, 288);
})();

const FIXED_DIST_TABLE = (() => {
  const lens = new Uint8Array(32);
  lens.fill(5);
  return buildDeflateTable(lens, 32);
})();

export function inflateRaw(src, start, end, out, outOffset, expectedLen) {
  let pos = start;
  let bitBuf = 0;
  let bitCount = 0;
  let outPos = outOffset;
  const outLimit = outOffset + expectedLen;

  const ensure = (n) => {
    while (bitCount < n) {
      if (pos < end) {
        bitBuf |= src[pos++] << bitCount;
        bitCount += 8;
      } else {
        bitCount = n;
        break;
      }
    }
  };

  const readBits = (n) => {
    if (n === 0) return 0;
    if (bitCount < n) ensure(n);
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCount -= n;
    return v;
  };

  const decodeSym = (tbl) => {
    if (bitCount < tbl.maxBits) ensure(tbl.maxBits);
    const entry = tbl.table[bitBuf & ((1 << tbl.maxBits) - 1)];
    const len = entry & 0x1f;
    if (len === 0) throw new Error('Invalid Deflate Huffman code');
    bitBuf >>>= len;
    bitCount -= len;
    return entry >>> 5;
  };

  let bfinal = 0;
  while (!bfinal) {
    bfinal = readBits(1);
    const btype = readBits(2);
    if (btype === 0) {
      // Stored block: discard remaining bits in current byte
      const drop = bitCount & 7;
      if (drop > 0) {
        bitBuf >>>= drop;
        bitCount -= drop;
      }
      // Rewind any whole buffered bytes back into pos
      while (bitCount >= 8) {
        pos--;
        bitCount -= 8;
      }
      bitBuf = 0;
      bitCount = 0;
      if (pos + 4 > end) throw new Error('Truncated Deflate stored block');
      const len = src[pos] | (src[pos + 1] << 8);
      const nlen = src[pos + 2] | (src[pos + 3] << 8);
      pos += 4;
      if (((len ^ nlen) & 0xffff) !== 0xffff) {
        throw new Error('Corrupt Deflate stored block length');
      }
      if (pos + len > end || outPos + len > outLimit) {
        throw new Error('Deflate stored block out of bounds');
      }
      out.set(src.subarray(pos, pos + len), outPos);
      pos += len;
      outPos += len;
    } else if (btype === 1 || btype === 2) {
      let litTbl;
      let distTbl;
      if (btype === 1) {
        litTbl = FIXED_LIT_TABLE;
        distTbl = FIXED_DIST_TABLE;
      } else {
        const hlit = readBits(5) + 257;
        const hdist = readBits(5) + 1;
        const hclen = readBits(4) + 4;
        const clLens = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) {
          clLens[DEFLATE_CL_ORDER[i]] = readBits(3);
        }
        const clTbl = buildDeflateTable(clLens, 19);
        const total = hlit + hdist;
        const lens = new Uint8Array(total);
        let idx = 0;
        while (idx < total) {
          const sym = decodeSym(clTbl);
          if (sym < 16) {
            lens[idx++] = sym;
          } else if (sym === 16) {
            if (idx === 0) throw new Error('Invalid Deflate repeat code');
            const rep = readBits(2) + 3;
            const prev = lens[idx - 1];
            for (let r = 0; r < rep && idx < total; r++) lens[idx++] = prev;
          } else if (sym === 17) {
            const rep = readBits(3) + 3;
            idx = Math.min(total, idx + rep);
          } else if (sym === 18) {
            const rep = readBits(7) + 11;
            idx = Math.min(total, idx + rep);
          } else {
            throw new Error(`Invalid Deflate code-length symbol ${sym}`);
          }
        }
        litTbl = buildDeflateTable(lens, hlit);
        distTbl = buildDeflateTable(lens.subarray(hlit), hdist);
      }

      while (true) {
        const sym = decodeSym(litTbl);
        if (sym < 256) {
          if (outPos >= outLimit) throw new Error('Deflate output overflow');
          out[outPos++] = sym;
        } else if (sym === 256) {
          break;
        } else {
          const lenIdx = sym - 257;
          if (lenIdx >= 29) throw new Error(`Invalid Deflate length symbol ${sym}`);
          const length = DEFLATE_LEN_BASE[lenIdx] + readBits(DEFLATE_LEN_EXTRA[lenIdx]);
          const distSym = decodeSym(distTbl);
          if (distSym >= 30) throw new Error(`Invalid Deflate distance symbol ${distSym}`);
          const dist = DEFLATE_DIST_BASE[distSym] + readBits(DEFLATE_DIST_EXTRA[distSym]);
          if (outPos - dist < outOffset || outPos + length > outLimit) {
            throw new Error('Deflate back-reference out of bounds');
          }
          let copySrc = outPos - dist;
          for (let i = 0; i < length; i++) {
            out[outPos++] = out[copySrc++];
          }
        }
      }
    } else {
      throw new Error(`Invalid Deflate block type ${btype}`);
    }
  }

  return outPos - outOffset;
}

// ============================================================================
// Pure-JS Raw LZMA1 Decoder (lc=3, lp=0, pb=2 — matching MAME chd_lzma_decompressor)
// Single flat probability pool + inlined range coder (zero per-hunk GC / closures)
// ============================================================================

const LZMA_OFF_IS_MATCH = 0;       // 12 * 16 = 192
const LZMA_OFF_IS_REP = 192;       // 12
const LZMA_OFF_IS_REP_G0 = 204;    // 12
const LZMA_OFF_IS_REP_G1 = 216;    // 12
const LZMA_OFF_IS_REP_G2 = 228;    // 12
const LZMA_OFF_IS_REP0_LONG = 240; // 12 * 16 = 192
const LZMA_OFF_POS_SLOT = 432;     // 4 * 64 = 256
const LZMA_OFF_POS_DECODERS = 688; // 115
const LZMA_OFF_ALIGN = 803;        // 16
const LZMA_OFF_LEN_CHOICE = 819;   // 2
const LZMA_OFF_LEN_LOW = 821;      // 16 * 8 = 128
const LZMA_OFF_LEN_MID = 949;      // 16 * 8 = 128
const LZMA_OFF_LEN_HIGH = 1077;    // 256
const LZMA_OFF_REP_CHOICE = 1333;  // 2
const LZMA_OFF_REP_LOW = 1335;     // 16 * 8 = 128
const LZMA_OFF_REP_MID = 1463;     // 16 * 8 = 128
const LZMA_OFF_REP_HIGH = 1591;    // 256
const LZMA_OFF_LIT = 1847;         // 0x300 << (lc + lp)

export function decodeLzmaRaw(
  src,
  start,
  end,
  out,
  outOffset,
  destLen,
  lc = 3,
  lp = 0,
  pb = 2,
  probsPool = null,
) {
  if (destLen === 0) return 0;
  if (end - start < 5) throw new Error('Truncated LZMA stream');

  let srcPos = start + 1; // byte 0 is range-coder init byte (0x00)
  let range = 0xffffffff;
  let code =
    ((src[srcPos++] << 24) |
      (src[srcPos++] << 16) |
      (src[srcPos++] << 8) |
      src[srcPos++]) >>> 0;

  const pbMask = (1 << pb) - 1;
  const lpMask = (1 << lp) - 1;
  const lcShift = 8 - lc;

  const needProbs = LZMA_OFF_LIT + (0x300 << (lc + lp));
  const probs =
    probsPool && probsPool.length >= needProbs
      ? probsPool
      : new Uint16Array(needProbs);
  probs.fill(1024, 0, needProbs);

  let state = 0;
  let rep0 = 0;
  let rep1 = 0;
  let rep2 = 0;
  let rep3 = 0;
  let pos = 0; // relative to outOffset

  let prob = 0;
  let bound = 0;
  let idx = 0;

  while (pos < destLen) {
    const posState = pos & pbMask;

    // isMatch[(state << 4) + posState]
    idx = LZMA_OFF_IS_MATCH + (state << 4) + posState;
    prob = probs[idx];
    bound = (range >>> 11) * prob;
    if (code < bound) {
      range = bound;
      probs[idx] = prob + ((2048 - prob) >>> 5);
      if (range < 0x01000000) {
        range = (range << 8) >>> 0;
        code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
      }

      // Literal byte
      const prevByte = pos > 0 ? out[outOffset + pos - 1] : 0;
      const litBase = LZMA_OFF_LIT + ((((pos & lpMask) << lc) | (prevByte >>> lcShift)) * 0x300);
      let sym = 1;
      if (state >= 7) {
        let matchByte = pos > rep0 ? out[outOffset + pos - rep0 - 1] : 0;
        do {
          const matchBit = (matchByte >>> 7) & 1;
          matchByte = (matchByte << 1) & 0xff;
          idx = litBase + ((1 + matchBit) << 8) + sym;
          prob = probs[idx];
          bound = (range >>> 11) * prob;
          let bit;
          if (code < bound) {
            range = bound;
            probs[idx] = prob + ((2048 - prob) >>> 5);
            bit = 0;
          } else {
            range = (range - bound) >>> 0;
            code = (code - bound) >>> 0;
            probs[idx] = prob - (prob >>> 5);
            bit = 1;
          }
          if (range < 0x01000000) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
          }
          sym = (sym << 1) | bit;
          if (matchBit !== bit) {
            while (sym < 0x100) {
              idx = litBase + sym;
              prob = probs[idx];
              bound = (range >>> 11) * prob;
              if (code < bound) {
                range = bound;
                probs[idx] = prob + ((2048 - prob) >>> 5);
                sym = sym << 1;
              } else {
                range = (range - bound) >>> 0;
                code = (code - bound) >>> 0;
                probs[idx] = prob - (prob >>> 5);
                sym = (sym << 1) | 1;
              }
              if (range < 0x01000000) {
                range = (range << 8) >>> 0;
                code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
              }
            }
            break;
          }
        } while (sym < 0x100);
      } else {
        while (sym < 0x100) {
          idx = litBase + sym;
          prob = probs[idx];
          bound = (range >>> 11) * prob;
          if (code < bound) {
            range = bound;
            probs[idx] = prob + ((2048 - prob) >>> 5);
            sym = sym << 1;
          } else {
            range = (range - bound) >>> 0;
            code = (code - bound) >>> 0;
            probs[idx] = prob - (prob >>> 5);
            sym = (sym << 1) | 1;
          }
          if (range < 0x01000000) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
          }
        }
      }
      out[outOffset + pos++] = sym & 0xff;
      state = state < 4 ? 0 : (state < 10 ? state - 3 : state - 6);
    } else {
      range = (range - bound) >>> 0;
      code = (code - bound) >>> 0;
      probs[idx] = prob - (prob >>> 5);
      if (range < 0x01000000) {
        range = (range << 8) >>> 0;
        code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
      }

      let len;
      // isRep[state]
      idx = LZMA_OFF_IS_REP + state;
      prob = probs[idx];
      bound = (range >>> 11) * prob;
      if (code >= bound) {
        range = (range - bound) >>> 0;
        code = (code - bound) >>> 0;
        probs[idx] = prob - (prob >>> 5);
        if (range < 0x01000000) {
          range = (range << 8) >>> 0;
          code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
        }

        // isRepG0[state]
        idx = LZMA_OFF_IS_REP_G0 + state;
        prob = probs[idx];
        bound = (range >>> 11) * prob;
        if (code < bound) {
          range = bound;
          probs[idx] = prob + ((2048 - prob) >>> 5);
          if (range < 0x01000000) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
          }

          // isRep0Long[(state << 4) + posState]
          idx = LZMA_OFF_IS_REP0_LONG + (state << 4) + posState;
          prob = probs[idx];
          bound = (range >>> 11) * prob;
          if (code < bound) {
            range = bound;
            probs[idx] = prob + ((2048 - prob) >>> 5);
            if (range < 0x01000000) {
              range = (range << 8) >>> 0;
              code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
            }
            // ShortRep (len = 1)
            state = state < 7 ? 9 : 11;
            const srcIdx = pos - rep0 - 1;
            if (srcIdx < 0) throw new Error('LZMA shortrep distance out of bounds');
            out[outOffset + pos++] = out[outOffset + srcIdx];
            continue;
          }
          range = (range - bound) >>> 0;
          code = (code - bound) >>> 0;
          probs[idx] = prob - (prob >>> 5);
          if (range < 0x01000000) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
          }
        } else {
          range = (range - bound) >>> 0;
          code = (code - bound) >>> 0;
          probs[idx] = prob - (prob >>> 5);
          if (range < 0x01000000) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
          }

          let dist;
          // isRepG1[state]
          idx = LZMA_OFF_IS_REP_G1 + state;
          prob = probs[idx];
          bound = (range >>> 11) * prob;
          if (code < bound) {
            range = bound;
            probs[idx] = prob + ((2048 - prob) >>> 5);
            if (range < 0x01000000) {
              range = (range << 8) >>> 0;
              code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
            }
            dist = rep1;
          } else {
            range = (range - bound) >>> 0;
            code = (code - bound) >>> 0;
            probs[idx] = prob - (prob >>> 5);
            if (range < 0x01000000) {
              range = (range << 8) >>> 0;
              code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
            }

            // isRepG2[state]
            idx = LZMA_OFF_IS_REP_G2 + state;
            prob = probs[idx];
            bound = (range >>> 11) * prob;
            if (code < bound) {
              range = bound;
              probs[idx] = prob + ((2048 - prob) >>> 5);
              if (range < 0x01000000) {
                range = (range << 8) >>> 0;
                code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
              }
              dist = rep2;
            } else {
              range = (range - bound) >>> 0;
              code = (code - bound) >>> 0;
              probs[idx] = prob - (prob >>> 5);
              if (range < 0x01000000) {
                range = (range << 8) >>> 0;
                code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
              }
              dist = rep3;
              rep3 = rep2;
            }
            rep2 = rep1;
          }
          rep1 = rep0;
          rep0 = dist;
        }

        // decodeLen(repChoice, repLow, repMid, repHigh, posState)
        idx = LZMA_OFF_REP_CHOICE;
        prob = probs[idx];
        bound = (range >>> 11) * prob;
        if (code < bound) {
          range = bound;
          probs[idx] = prob + ((2048 - prob) >>> 5);
          if (range < 0x01000000) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
          }
          const tBase = LZMA_OFF_REP_LOW + (posState << 3);
          let m = 1;
          for (let i = 0; i < 3; i++) {
            idx = tBase + m;
            prob = probs[idx];
            bound = (range >>> 11) * prob;
            if (code < bound) {
              range = bound;
              probs[idx] = prob + ((2048 - prob) >>> 5);
              m = m << 1;
            } else {
              range = (range - bound) >>> 0;
              code = (code - bound) >>> 0;
              probs[idx] = prob - (prob >>> 5);
              m = (m << 1) | 1;
            }
            if (range < 0x01000000) {
              range = (range << 8) >>> 0;
              code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
            }
          }
          len = 2 + (m - 8);
        } else {
          range = (range - bound) >>> 0;
          code = (code - bound) >>> 0;
          probs[idx] = prob - (prob >>> 5);
          if (range < 0x01000000) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
          }
          idx = LZMA_OFF_REP_CHOICE + 1;
          prob = probs[idx];
          bound = (range >>> 11) * prob;
          if (code < bound) {
            range = bound;
            probs[idx] = prob + ((2048 - prob) >>> 5);
            if (range < 0x01000000) {
              range = (range << 8) >>> 0;
              code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
            }
            const tBase = LZMA_OFF_REP_MID + (posState << 3);
            let m = 1;
            for (let i = 0; i < 3; i++) {
              idx = tBase + m;
              prob = probs[idx];
              bound = (range >>> 11) * prob;
              if (code < bound) {
                range = bound;
                probs[idx] = prob + ((2048 - prob) >>> 5);
                m = m << 1;
              } else {
                range = (range - bound) >>> 0;
                code = (code - bound) >>> 0;
                probs[idx] = prob - (prob >>> 5);
                m = (m << 1) | 1;
              }
              if (range < 0x01000000) {
                range = (range << 8) >>> 0;
                code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
              }
            }
            len = 10 + (m - 8);
          } else {
            range = (range - bound) >>> 0;
            code = (code - bound) >>> 0;
            probs[idx] = prob - (prob >>> 5);
            if (range < 0x01000000) {
              range = (range << 8) >>> 0;
              code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
            }
            let m = 1;
            for (let i = 0; i < 8; i++) {
              idx = LZMA_OFF_REP_HIGH + m;
              prob = probs[idx];
              bound = (range >>> 11) * prob;
              if (code < bound) {
                range = bound;
                probs[idx] = prob + ((2048 - prob) >>> 5);
                m = m << 1;
              } else {
                range = (range - bound) >>> 0;
                code = (code - bound) >>> 0;
                probs[idx] = prob - (prob >>> 5);
                m = (m << 1) | 1;
              }
              if (range < 0x01000000) {
                range = (range << 8) >>> 0;
                code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
              }
            }
            len = 18 + (m - 256);
          }
        }
        state = state < 7 ? 8 : 11;
      } else {
        range = bound;
        probs[idx] = prob + ((2048 - prob) >>> 5);
        if (range < 0x01000000) {
          range = (range << 8) >>> 0;
          code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
        }

        // Simple Match
        rep3 = rep2;
        rep2 = rep1;
        rep1 = rep0;

        // decodeLen(lenChoice, lenLow, lenMid, lenHigh, posState)
        idx = LZMA_OFF_LEN_CHOICE;
        prob = probs[idx];
        bound = (range >>> 11) * prob;
        if (code < bound) {
          range = bound;
          probs[idx] = prob + ((2048 - prob) >>> 5);
          if (range < 0x01000000) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
          }
          const tBase = LZMA_OFF_LEN_LOW + (posState << 3);
          let m = 1;
          for (let i = 0; i < 3; i++) {
            idx = tBase + m;
            prob = probs[idx];
            bound = (range >>> 11) * prob;
            if (code < bound) {
              range = bound;
              probs[idx] = prob + ((2048 - prob) >>> 5);
              m = m << 1;
            } else {
              range = (range - bound) >>> 0;
              code = (code - bound) >>> 0;
              probs[idx] = prob - (prob >>> 5);
              m = (m << 1) | 1;
            }
            if (range < 0x01000000) {
              range = (range << 8) >>> 0;
              code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
            }
          }
          len = 2 + (m - 8);
        } else {
          range = (range - bound) >>> 0;
          code = (code - bound) >>> 0;
          probs[idx] = prob - (prob >>> 5);
          if (range < 0x01000000) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
          }
          idx = LZMA_OFF_LEN_CHOICE + 1;
          prob = probs[idx];
          bound = (range >>> 11) * prob;
          if (code < bound) {
            range = bound;
            probs[idx] = prob + ((2048 - prob) >>> 5);
            if (range < 0x01000000) {
              range = (range << 8) >>> 0;
              code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
            }
            const tBase = LZMA_OFF_LEN_MID + (posState << 3);
            let m = 1;
            for (let i = 0; i < 3; i++) {
              idx = tBase + m;
              prob = probs[idx];
              bound = (range >>> 11) * prob;
              if (code < bound) {
                range = bound;
                probs[idx] = prob + ((2048 - prob) >>> 5);
                m = m << 1;
              } else {
                range = (range - bound) >>> 0;
                code = (code - bound) >>> 0;
                probs[idx] = prob - (prob >>> 5);
                m = (m << 1) | 1;
              }
              if (range < 0x01000000) {
                range = (range << 8) >>> 0;
                code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
              }
            }
            len = 10 + (m - 8);
          } else {
            range = (range - bound) >>> 0;
            code = (code - bound) >>> 0;
            probs[idx] = prob - (prob >>> 5);
            if (range < 0x01000000) {
              range = (range << 8) >>> 0;
              code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
            }
            let m = 1;
            for (let i = 0; i < 8; i++) {
              idx = LZMA_OFF_LEN_HIGH + m;
              prob = probs[idx];
              bound = (range >>> 11) * prob;
              if (code < bound) {
                range = bound;
                probs[idx] = prob + ((2048 - prob) >>> 5);
                m = m << 1;
              } else {
                range = (range - bound) >>> 0;
                code = (code - bound) >>> 0;
                probs[idx] = prob - (prob >>> 5);
                m = (m << 1) | 1;
              }
              if (range < 0x01000000) {
                range = (range << 8) >>> 0;
                code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
              }
            }
            len = 18 + (m - 256);
          }
        }

        state = state < 7 ? 7 : 10;

        // posSlot[lenToPosState << 6] (6-bit tree)
        const psBase = LZMA_OFF_POS_SLOT + ((len - 2 < 4 ? len - 2 : 3) << 6);
        let slotM = 1;
        for (let i = 0; i < 6; i++) {
          idx = psBase + slotM;
          prob = probs[idx];
          bound = (range >>> 11) * prob;
          if (code < bound) {
            range = bound;
            probs[idx] = prob + ((2048 - prob) >>> 5);
            slotM = slotM << 1;
          } else {
            range = (range - bound) >>> 0;
            code = (code - bound) >>> 0;
            probs[idx] = prob - (prob >>> 5);
            slotM = (slotM << 1) | 1;
          }
          if (range < 0x01000000) {
            range = (range << 8) >>> 0;
            code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
          }
        }
        const slot = slotM - 64;

        if (slot >= 4) {
          const numDirectBits = (slot >>> 1) - 1;
          let dist = (2 | (slot & 1)) << numDirectBits;
          if (slot < 14) {
            const pdBase = LZMA_OFF_POS_DECODERS + dist - slot;
            let m = 1;
            for (let i = 0; i < numDirectBits; i++) {
              idx = pdBase + m;
              prob = probs[idx];
              bound = (range >>> 11) * prob;
              if (code < bound) {
                range = bound;
                probs[idx] = prob + ((2048 - prob) >>> 5);
                m = m << 1;
              } else {
                range = (range - bound) >>> 0;
                code = (code - bound) >>> 0;
                probs[idx] = prob - (prob >>> 5);
                m = (m << 1) | 1;
                dist |= 1 << i;
              }
              if (range < 0x01000000) {
                range = (range << 8) >>> 0;
                code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
              }
            }
          } else {
            const directN = numDirectBits - 4;
            let directRes = 0;
            for (let i = 0; i < directN; i++) {
              range >>>= 1;
              directRes <<= 1;
              if (code >= range) {
                code = (code - range) >>> 0;
                directRes |= 1;
              }
              if (range < 0x01000000) {
                range = (range << 8) >>> 0;
                code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
              }
            }
            dist += directRes << 4;
            let m = 1;
            for (let i = 0; i < 4; i++) {
              idx = LZMA_OFF_ALIGN + m;
              prob = probs[idx];
              bound = (range >>> 11) * prob;
              if (code < bound) {
                range = bound;
                probs[idx] = prob + ((2048 - prob) >>> 5);
                m = m << 1;
              } else {
                range = (range - bound) >>> 0;
                code = (code - bound) >>> 0;
                probs[idx] = prob - (prob >>> 5);
                m = (m << 1) | 1;
                dist |= 1 << i;
              }
              if (range < 0x01000000) {
                range = (range << 8) >>> 0;
                code = ((code << 8) | (srcPos < end ? src[srcPos++] : 0)) >>> 0;
              }
            }
          }
          rep0 = dist >>> 0;
        } else {
          rep0 = slot;
        }

        if (rep0 === 0xffffffff) {
          break; // End-of-stream marker
        }
      }

      if (rep0 >= pos) {
        throw new Error(`LZMA match distance ${rep0} exceeds output pos ${pos}`);
      }
      const copyEnd = pos + len < destLen ? pos + len : destLen;
      let dstP = outOffset + pos;
      let srcP = dstP - rep0 - 1;
      const dstEnd = outOffset + copyEnd;
      while (dstP < dstEnd) {
        out[dstP++] = out[srcP++];
      }
      pos = copyEnd;
    }
  }

  return pos;
}

// ============================================================================
// Pure-JS Raw FLAC Frame Decoder (CONSTANT, VERBATIM, FIXED 0..4, LPC 1..32,
// Rice & Rice2 partitions, INDEPENDENT / LEFT_SIDE / RIGHT_SIDE / MID_SIDE)
// ============================================================================

function decodeFlacResidual(br, out, order, blockSize) {
  const method = br.read(2);
  if (method !== 0 && method !== 1) {
    throw new Error(`Unsupported FLAC residual coding method ${method}`);
  }
  const paramBits = method === 0 ? 4 : 5;
  const escapeCode = method === 0 ? 15 : 31;
  const partOrder = br.read(4);
  const numParts = 1 << partOrder;
  const partSamples = blockSize >>> partOrder;

  let idx = order;
  for (let p = 0; p < numParts; p++) {
    const count = p === 0 ? partSamples - order : partSamples;
    const param = br.read(paramBits);
    if (param === escapeCode) {
      const rawBits = br.read(5);
      if (rawBits === 0) {
        for (let i = 0; i < count; i++) out[idx++] = 0;
      } else {
        for (let i = 0; i < count; i++) out[idx++] = br.readSigned(rawBits);
      }
    } else {
      const scale = param < 31 ? (1 << param) : Math.pow(2, param);
      for (let i = 0; i < count; i++) {
        const q = br.readUnaryZeros();
        const r = param > 0 ? br.read(param) : 0;
        const u = q * scale + r;
        out[idx++] = (u & 1) ? -((u + 1) / 2) : (u / 2);
      }
    }
  }
}

function decodeFlacSubframe(br, out, blockSize, bps) {
  const pad = br.read(1);
  if (pad !== 0) throw new Error('Invalid FLAC subframe padding bit');
  const type = br.read(6);
  let wasted = 0;
  if (br.read(1) === 1) {
    wasted = br.readUnaryZeros() + 1;
  }
  const effBps = bps - wasted;

  if (type === 0) {
    // CONSTANT
    const val = br.readSigned(effBps);
    out.fill(val, 0, blockSize);
  } else if (type === 1) {
    // VERBATIM
    for (let i = 0; i < blockSize; i++) {
      out[i] = br.readSigned(effBps);
    }
  } else if (type >= 8 && type <= 12) {
    // FIXED (order 0..4)
    const order = type - 8;
    for (let i = 0; i < order; i++) {
      out[i] = br.readSigned(effBps);
    }
    decodeFlacResidual(br, out, order, blockSize);
    if (order === 1) {
      for (let i = 1; i < blockSize; i++) out[i] += out[i - 1];
    } else if (order === 2) {
      for (let i = 2; i < blockSize; i++) out[i] += 2 * out[i - 1] - out[i - 2];
    } else if (order === 3) {
      for (let i = 3; i < blockSize; i++) {
        out[i] += 3 * out[i - 1] - 3 * out[i - 2] + out[i - 3];
      }
    } else if (order === 4) {
      for (let i = 4; i < blockSize; i++) {
        out[i] += 4 * out[i - 1] - 6 * out[i - 2] + 4 * out[i - 3] - out[i - 4];
      }
    }
  } else if (type >= 32 && type <= 63) {
    // LPC (order 1..32)
    const order = type - 31;
    for (let i = 0; i < order; i++) {
      out[i] = br.readSigned(effBps);
    }
    const precision = br.read(4) + 1;
    if (precision === 16) throw new Error('Invalid FLAC LPC precision 16');
    const shift = br.readSigned(5);
    const coeffs = new Int32Array(order);
    for (let i = 0; i < order; i++) {
      coeffs[i] = br.readSigned(precision);
    }
    decodeFlacResidual(br, out, order, blockSize);

    // Note: JS Number has 53-bit exact integer mantissa; Math.floor(sum / 2^shift)
    // matches 64-bit signed arithmetic right shift for both positive and negative sums.
    const div = shift >= 0 ? Math.pow(2, shift) : 1;
    const mul = shift < 0 ? Math.pow(2, -shift) : 1;
    for (let i = order; i < blockSize; i++) {
      let sum = 0;
      for (let j = 0; j < order; j++) {
        sum += coeffs[j] * out[i - 1 - j];
      }
      const pred = shift >= 0 ? Math.floor(sum / div) : sum * mul;
      out[i] += pred;
    }
  } else {
    throw new Error(`Unsupported FLAC subframe type ${type}`);
  }

  if (wasted > 0) {
    for (let i = 0; i < blockSize; i++) {
      out[i] <<= wasted;
    }
  }
}

const FLAC_SAMPLE_SIZE_TABLE = [0, 8, 12, 0, 16, 20, 24, 32];

/**
 * Decodes raw stripped FLAC frames (no fLaC/STREAMINFO header, matching MAME chd_flac / chd_cd_flac)
 * into interleaved 16-bit stereo PCM bytes.
 *
 * @param {Uint8Array} src
 * @param {number} start
 * @param {number} end
 * @param {Uint8Array} out
 * @param {number} outOffset
 * @param {number} totalStereoSamples - number of stereo sample pairs (destBytes / 4)
 * @param {boolean} bigEndianOut - true to write big-endian i16 bytes (MAME CD CHD format), false for LE
 * @returns {number} byte offset in `src` immediately after the last FLAC frame footer
 */
export function decodeFlacRawStereo16(
  src,
  start,
  end,
  out,
  outOffset,
  totalStereoSamples,
  bigEndianOut,
) {
  const br = new MsbBitReader(src, start, end);
  let samplesDone = 0;
  let ch0 = new Int32Array(4096);
  let ch1 = new Int32Array(4096);
  let writePos = outOffset;

  while (samplesDone < totalStereoSamples) {
    // Frame sync: 14 bits 0x3FFE + 1 reserved bit (0) + 1 blocking strategy bit
    const sync = br.read(14);
    if (sync !== 0x3ffe) {
      throw new Error(`Invalid FLAC frame sync 0x${sync.toString(16)} at byte ${br.byteOffset()}`);
    }
    const reserved0 = br.read(1);
    if (reserved0 !== 0) throw new Error('Invalid FLAC frame reserved bit');
    /* const varBlock = */ br.read(1);

    const bsCode = br.read(4);
    const srCode = br.read(4);
    const chAssign = br.read(4);
    const bpsCode = br.read(3);
    const reserved1 = br.read(1);
    if (reserved1 !== 0) throw new Error('Invalid FLAC frame header trailing bit');

    // Coded UTF-8-like frame/sample number
    const b0 = br.read(8);
    if ((b0 & 0x80) !== 0) {
      let extra = 0;
      let mask = 0x40;
      while ((b0 & mask) !== 0 && extra < 6) {
        extra++;
        mask >>>= 1;
      }
      for (let i = 0; i < extra; i++) br.read(8);
    }

    // Block size
    let blockSize;
    if (bsCode === 1) blockSize = 192;
    else if (bsCode >= 2 && bsCode <= 5) blockSize = 576 << (bsCode - 2);
    else if (bsCode === 6) blockSize = br.read(8) + 1;
    else if (bsCode === 7) blockSize = br.read(16) + 1;
    else if (bsCode >= 8) blockSize = 256 << (bsCode - 8);
    else throw new Error('Invalid FLAC blocksize code 0');

    // Skip optional sample rate bytes
    if (srCode === 12) br.read(8);
    else if (srCode === 13 || srCode === 14) br.read(16);

    // Header CRC-8
    br.read(8);

    const bps = bpsCode === 0 ? 16 : FLAC_SAMPLE_SIZE_TABLE[bpsCode];
    if (bps !== 16) {
      throw new Error(`Unsupported FLAC sample size ${bps} (expected 16)`);
    }

    if (ch0.length < blockSize) {
      ch0 = new Int32Array(blockSize);
      ch1 = new Int32Array(blockSize);
    }

    if (chAssign === 1) {
      // 2 independent stereo channels
      decodeFlacSubframe(br, ch0, blockSize, 16);
      decodeFlacSubframe(br, ch1, blockSize, 16);
    } else if (chAssign === 8) {
      // Left / Side (Side = Left - Right, 17 bits)
      decodeFlacSubframe(br, ch0, blockSize, 16);
      decodeFlacSubframe(br, ch1, blockSize, 17);
      for (let i = 0; i < blockSize; i++) {
        ch1[i] = ch0[i] - ch1[i];
      }
    } else if (chAssign === 9) {
      // Right / Side (ch0 = Side = Left - Right, 17 bits; ch1 = Right)
      decodeFlacSubframe(br, ch0, blockSize, 17);
      decodeFlacSubframe(br, ch1, blockSize, 16);
      for (let i = 0; i < blockSize; i++) {
        ch0[i] = ch0[i] + ch1[i];
      }
    } else if (chAssign === 10) {
      // Mid / Side (ch0 = Mid, ch1 = Side 17 bits)
      decodeFlacSubframe(br, ch0, blockSize, 16);
      decodeFlacSubframe(br, ch1, blockSize, 17);
      for (let i = 0; i < blockSize; i++) {
        const side = ch1[i];
        const mid = (ch0[i] << 1) | (side & 1);
        ch0[i] = (mid + side) >> 1;
        ch1[i] = (mid - side) >> 1;
      }
    } else {
      throw new Error(`Unsupported FLAC stereo channel assignment ${chAssign}`);
    }

    // Frame footer: zero-pad to byte boundary + 16-bit CRC
    br.alignToByte();
    br.read(16);

    const toWrite = Math.min(blockSize, totalStereoSamples - samplesDone);
    if (bigEndianOut) {
      for (let i = 0; i < toWrite; i++) {
        const l = ch0[i] & 0xffff;
        const r = ch1[i] & 0xffff;
        out[writePos++] = (l >>> 8) & 0xff;
        out[writePos++] = l & 0xff;
        out[writePos++] = (r >>> 8) & 0xff;
        out[writePos++] = r & 0xff;
      }
    } else {
      for (let i = 0; i < toWrite; i++) {
        const l = ch0[i] & 0xffff;
        const r = ch1[i] & 0xffff;
        out[writePos++] = l & 0xff;
        out[writePos++] = (l >>> 8) & 0xff;
        out[writePos++] = r & 0xff;
        out[writePos++] = (r >>> 8) & 0xff;
      }
    }
    samplesDone += toWrite;
  }

  return br.byteOffset();
}

// ============================================================================
// Random-Access Source Adapters (File/Blob slice streaming or Uint8Array)
// ============================================================================

function createReader(source) {
  if (source instanceof Uint8Array) {
    return {
      size: source.byteLength,
      async read(offset, length) {
        if (offset < 0 || offset + length > source.byteLength) {
          throw new Error(`CHD read out of bounds (off=${offset}, len=${length}, size=${source.byteLength})`);
        }
        return source.subarray(offset, offset + length);
      },
    };
  }
  if (source instanceof ArrayBuffer) {
    return createReader(new Uint8Array(source));
  }
  if (typeof source?.slice === 'function' && typeof source?.size === 'number') {
    // Browser File / Blob — streaming via .slice() so 600 MB CHDs never load fully in RAM
    return {
      size: source.size,
      async read(offset, length) {
        if (offset < 0 || offset + length > source.size) {
          throw new Error(`CHD read out of bounds (off=${offset}, len=${length}, size=${source.size})`);
        }
        const ab = await source.slice(offset, offset + length).arrayBuffer();
        return new Uint8Array(ab);
      },
    };
  }
  if (typeof source?.read === 'function' && typeof source?.size === 'number') {
    return source;
  }
  throw new Error('Unsupported CHD source (expected File, Blob, Uint8Array, or ArrayBuffer)');
}

// ============================================================================
// CD Track Metadata Parser (`CHT2`, `CHTR`, `CHCD`, `CHGD`)
// ============================================================================

function parseTrackTypeInfo(typeStr) {
  const t = typeStr.toUpperCase();
  switch (t) {
    case 'MODE1':
      return { cueType: 'MODE1/2048', dataSize: 2048, isAudio: false };
    case 'MODE1/2048':
      return { cueType: 'MODE1/2048', dataSize: 2048, isAudio: false };
    case 'MODE1_RAW':
    case 'MODE1/2352':
      return { cueType: 'MODE1/2352', dataSize: 2352, isAudio: false };
    case 'MODE2':
    case 'MODE2/2336':
      return { cueType: 'MODE2/2336', dataSize: 2336, isAudio: false };
    case 'MODE2_FORM1':
    case 'MODE2/2048':
      return { cueType: 'MODE2/2048', dataSize: 2048, isAudio: false };
    case 'MODE2_FORM2':
    case 'MODE2/2324':
      return { cueType: 'MODE2/2324', dataSize: 2324, isAudio: false };
    case 'MODE2_FORM_MIX':
      return { cueType: 'MODE2/2336', dataSize: 2336, isAudio: false };
    case 'MODE2_RAW':
    case 'MODE2/2352':
      return { cueType: 'MODE2/2352', dataSize: 2352, isAudio: false };
    case 'AUDIO':
      return { cueType: 'AUDIO', dataSize: 2352, isAudio: true };
    default:
      return { cueType: 'MODE2/2352', dataSize: 2352, isAudio: false };
  }
}

function parseSubTypeSize(subStr) {
  if (!subStr) return 0;
  const s = subStr.toUpperCase();
  if (s === 'RW' || s === 'RW_RAW') return 96;
  return 0;
}

function parseKeyValueMetadata(text) {
  // e.g. "TRACK:1 TYPE:MODE2_RAW SUBTYPE:NONE FRAMES:12345 PAD:0 PREGAP:0 PGTYPE:MODE1 PGSUB:NONE POSTGAP:0"
  const nul = text.indexOf('\0');
  const clean = (nul >= 0 ? text.slice(0, nul) : text).trim();
  const map = Object.create(null);
  for (const tok of clean.split(/\s+/)) {
    const idx = tok.indexOf(':');
    if (idx > 0) {
      map[tok.slice(0, idx).toUpperCase()] = tok.slice(idx + 1);
    }
  }
  return map;
}

function formatMsf(frames) {
  const f = frames % 75;
  const totalSec = Math.floor(frames / 75);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60);
  return (
    String(m).padStart(2, '0') +
    ':' +
    String(s).padStart(2, '0') +
    ':' +
    String(f).padStart(2, '0')
  );
}

// ============================================================================
// ChdFile — Main Public API
// ============================================================================

export class ChdFile {
  constructor(reader) {
    this.reader = reader;
    this.version = 0;
    this.compressors = [0, 0, 0, 0];
    this.logicalBytes = 0;
    this.mapOffset = 0;
    this.metaOffset = 0;
    this.hunkBytes = 0;
    this.unitBytes = 0;
    this.totalHunks = 0;
    this.isCompressed = false;
    this.isGdromLe = false;

    // Decoded hunk map stored in compact typed arrays (no millions of JS objects!)
    this.mapType = null;   // Uint8Array(totalHunks)
    this.mapLength = null; // Uint32Array(totalHunks)
    this.mapOffsetArr = null; // Float64Array(totalHunks) — file offset or SELF hunk index
    this.mapCrc = null;    // Uint16Array(totalHunks)
    this.mapMini = null;   // Map<hunkIndex, Uint8Array(8)> for rare MINI entries

    this.metadata = [];
    this.tracks = [];
    this.totalBinFrames = 0;

    // Small LRU cache of recently decoded hunks (speeds up COMPRESSION_SELF & multi-track reads)
    this._hunkCache = new Map();
    this._hunkCacheMax = 16;
    this._codecScratch = null;
    this._lzmaProbs = new Uint16Array(LZMA_OFF_LIT + (0x300 << 3));
  }

  static async open(source) {
    const reader = createReader(source);
    const chd = new ChdFile(reader);
    if (typeof Blob !== 'undefined' && source instanceof Blob) {
      chd._sourceBlob = source;
    } else {
      chd._sourceBlob = null;
    }
    await chd._init();
    return chd;
  }

  async _init() {
    if (this.reader.size < CHD_V4_HEADER_SIZE) {
      throw new Error('File too small to be a valid CHD image');
    }
    const hdr = await this.reader.read(0, Math.min(CHD_V5_HEADER_SIZE, this.reader.size));
    if (!isChdMagic(hdr)) {
      throw new Error('Invalid CHD header magic (expected "MComprHD")');
    }

    const headerLen = u32be(hdr, 8);
    const version = u32be(hdr, 12);
    this.version = version;

    if (version === 5) {
      if (headerLen !== CHD_V5_HEADER_SIZE || hdr.length < CHD_V5_HEADER_SIZE) {
        throw new Error(`Invalid CHD v5 header size ${headerLen}`);
      }
      this.compressors = [
        u32be(hdr, 16),
        u32be(hdr, 20),
        u32be(hdr, 24),
        u32be(hdr, 28),
      ];
      this.logicalBytes = u64be(hdr, 32);
      this.mapOffset = u64be(hdr, 40);
      this.metaOffset = u64be(hdr, 48);
      this.hunkBytes = u32be(hdr, 56);
      this.unitBytes = u32be(hdr, 60);
      if (!this.hunkBytes || !this.unitBytes) {
        throw new Error('Invalid CHD v5 hunkBytes or unitBytes (0)');
      }
      this.totalHunks = Math.ceil(this.logicalBytes / this.hunkBytes);
      this.isCompressed = this.compressors[0] !== CODEC_NONE;
    } else if (version === 4) {
      if (headerLen !== CHD_V4_HEADER_SIZE) {
        throw new Error(`Invalid CHD v4 header size ${headerLen}`);
      }
      const compId = u32be(hdr, 20);
      if (compId === 0) this.compressors = [CODEC_NONE, 0, 0, 0];
      else if (compId === 1 || compId === 2) this.compressors = [CODEC_ZLIB, 0, 0, 0];
      else throw new Error(`Unsupported CHD v4 compression type ${compId}`);

      this.totalHunks = u32be(hdr, 24);
      this.logicalBytes = u64be(hdr, 28);
      this.mapOffset = CHD_V4_HEADER_SIZE;
      this.metaOffset = u64be(hdr, 36);
      this.hunkBytes = u32be(hdr, 44);
      this.unitBytes = this.hunkBytes % CD_FRAME_SIZE === 0 ? CD_FRAME_SIZE : 512;
      this.isCompressed = compId !== 0;
    } else {
      throw new Error(`Unsupported CHD version ${version} (supported: v4, v5)`);
    }

    this._codecScratch = new Uint8Array(this.hunkBytes);

    await this._readMetadata();
    await this._readMap();
    this._parseCdTracks();
  }

  async _readMetadata() {
    let off = this.metaOffset;
    const dec = new TextDecoder('utf-8');
    let guard = 0;
    while (off !== 0 && off + 16 <= this.reader.size && guard < 1024) {
      guard++;
      const mhdr = await this.reader.read(off, 16);
      const tag = u32be(mhdr, 0);
      const flags = mhdr[4];
      const len = u24be(mhdr, 5);
      const next = u64be(mhdr, 8);
      const data = len > 0 ? await this.reader.read(off + 16, len) : new Uint8Array(0);
      this.metadata.push({
        tag,
        tagStr: fourccToString(tag),
        flags,
        data,
        text: tag === META_CHT2 || tag === META_CHTR || tag === META_CHGD || tag === META_GDOLD
          ? dec.decode(data)
          : null,
      });
      off = next;
    }
  }

  async _readMap() {
    const n = this.totalHunks;
    this.mapType = new Uint8Array(n);
    this.mapLength = new Uint32Array(n);
    this.mapOffsetArr = new Float64Array(n);
    this.mapCrc = new Uint16Array(n);
    this.mapMini = new Map();

    if (n === 0) return;

    if (this.version === 4) {
      const raw = await this.reader.read(this.mapOffset, n * 16);
      for (let i = 0; i < n; i++) {
        const base = i * 16;
        const offset = u64be(raw, base);
        const lenLo = u16be(raw, base + 12);
        const lenHi = raw[base + 14];
        const length = lenLo | (lenHi << 16);
        const flags = raw[base + 15];
        const entryType = flags & 0x0f;
        switch (entryType) {
          case 0x01: // MAP_ENTRY_TYPE_COMPRESSED
            this.mapType[i] = COMP_TYPE_0;
            this.mapOffsetArr[i] = offset;
            this.mapLength[i] = length;
            break;
          case 0x02: // MAP_ENTRY_TYPE_UNCOMPRESSED
            this.mapType[i] = COMP_NONE;
            this.mapOffsetArr[i] = offset;
            this.mapLength[i] = this.hunkBytes;
            break;
          case 0x03: // MAP_ENTRY_TYPE_MINI
            this.mapType[i] = COMP_MINI;
            this.mapMini.set(i, raw.slice(base, base + 8));
            break;
          case 0x04: // MAP_ENTRY_TYPE_SELF_HUNK
            this.mapType[i] = COMP_SELF;
            this.mapOffsetArr[i] = offset;
            break;
          case 0x05: // MAP_ENTRY_TYPE_PARENT_HUNK
            this.mapType[i] = COMP_PARENT;
            this.mapOffsetArr[i] = offset;
            break;
          case 0x06: // MAP_ENTRY_TYPE_2ND_COMPRESSED
            this.mapType[i] = COMP_TYPE_1;
            this.mapOffsetArr[i] = offset;
            this.mapLength[i] = length;
            break;
          default:
            throw new Error(`Unknown CHD v4 map entry type ${entryType} at hunk ${i}`);
        }
      }
      return;
    }

    // CHD v5
    if (!this.isCompressed) {
      // Uncompressed v5 map: 4-byte BE hunk block index per hunk
      if (this.mapOffset === 0) {
        this.mapType.fill(COMP_MINI);
        return;
      }
      const raw = await this.reader.read(this.mapOffset, n * 4);
      for (let i = 0; i < n; i++) {
        const blockIdx = u32be(raw, i * 4);
        if (blockIdx === 0) {
          this.mapType[i] = COMP_MINI;
        } else {
          this.mapType[i] = COMP_NONE;
          this.mapOffsetArr[i] = blockIdx * this.hunkBytes;
          this.mapLength[i] = this.hunkBytes;
        }
      }
      return;
    }

    // Compressed v5 map (MAME chd.cpp decompress_v5_map)
    if (this.mapOffset === 0) {
      throw new Error('Compressed CHD v5 has mapOffset == 0');
    }
    const mapHdr = await this.reader.read(this.mapOffset, 16);
    const mapBytes = u32be(mapHdr, 0);
    const firstOffs = u48be(mapHdr, 4);
    const mapCrc = u16be(mapHdr, 10);
    const lengthBits = mapHdr[12];
    const selfBits = mapHdr[13];
    const parentBits = mapHdr[14];

    const compMap = await this.reader.read(this.mapOffset + 16, mapBytes);
    const bitReader = new MsbBitReader(compMap, 0, mapBytes);

    const decoder = new MameHuffmanDecoder(16, 8);
    decoder.importTreeRle(bitReader);

    // Pass 1: Decode compression types with RLE
    let lastComp = 0;
    let repCount = 0;
    for (let h = 0; h < n; h++) {
      if (repCount > 0) {
        this.mapType[h] = lastComp;
        repCount--;
      } else {
        const val = decoder.decodeOne(bitReader);
        if (val === COMP_RLE_SMALL) {
          this.mapType[h] = lastComp;
          repCount = 2 + decoder.decodeOne(bitReader);
        } else if (val === COMP_RLE_LARGE) {
          this.mapType[h] = lastComp;
          repCount = 2 + 16 + (decoder.decodeOne(bitReader) << 4);
          repCount += decoder.decodeOne(bitReader);
        } else {
          lastComp = val;
          this.mapType[h] = val;
        }
      }
    }

    // Pass 2: Extract lengths, offsets, CRCs and compute CRC-16 of the 12-byte/hunk rawmap
    let curOffset = firstOffs;
    let lastSelf = 0;
    let lastParent = 0;
    const unitsPerHunk = Math.floor(this.hunkBytes / this.unitBytes);

    let crc = 0xffff;
    const rawEntry = new Uint8Array(12);
    const crcFeedEntry = () => {
      for (let k = 0; k < 12; k++) {
        crc = ((crc << 8) ^ CRC16_TABLE[((crc >>> 8) ^ rawEntry[k]) & 0xff]) & 0xffff;
      }
    };

    for (let h = 0; h < n; h++) {
      let type = this.mapType[h];
      let offset = curOffset;
      let length = 0;
      let hunkCrc = 0;

      switch (type) {
        case COMP_TYPE_0:
        case COMP_TYPE_1:
        case COMP_TYPE_2:
        case COMP_TYPE_3:
          length = bitReader.read(lengthBits);
          curOffset += length;
          hunkCrc = bitReader.read(16);
          break;

        case COMP_NONE:
          length = this.hunkBytes;
          curOffset += length;
          hunkCrc = bitReader.read(16);
          break;

        case COMP_SELF:
          lastSelf = bitReader.read(selfBits);
          offset = lastSelf;
          break;

        case COMP_PARENT:
          lastParent = bitReader.read(parentBits);
          offset = lastParent;
          break;

        case COMP_SELF_1:
          lastSelf++;
          // fallthrough
        case COMP_SELF_0:
          type = COMP_SELF;
          offset = lastSelf;
          break;

        case COMP_PARENT_SELF:
          type = COMP_PARENT;
          lastParent = h * unitsPerHunk;
          offset = lastParent;
          break;

        case COMP_PARENT_1:
          lastParent += unitsPerHunk;
          // fallthrough
        case COMP_PARENT_0:
          type = COMP_PARENT;
          offset = lastParent;
          break;

        default:
          throw new Error(`Invalid CHD v5 hunk map type ${type} at hunk ${h}`);
      }

      this.mapType[h] = type;
      this.mapLength[h] = length;
      this.mapOffsetArr[h] = offset;
      this.mapCrc[h] = hunkCrc;

      rawEntry[0] = type;
      putU24be(rawEntry, 1, length);
      putU48be(rawEntry, 4, offset);
      putU16be(rawEntry, 10, hunkCrc);
      crcFeedEntry();
    }

    if (crc !== mapCrc) {
      throw new Error(
        `CHD v5 map CRC-16 mismatch (computed 0x${crc.toString(16)}, expected 0x${mapCrc.toString(16)})`,
      );
    }
  }

  _parseCdTracks() {
    const parsed = [];

    for (const m of this.metadata) {
      if (m.tag === META_CHT2 || m.tag === META_CHTR || m.tag === META_CHGD || m.tag === META_GDOLD) {
        if (m.tag === META_GDOLD) this.isGdromLe = true;
        const kv = parseKeyValueMetadata(m.text || '');
        const number = Number.parseInt(kv.TRACK || '0', 10);
        if (!number) continue;
        const typeStr = kv.TYPE || 'MODE2_RAW';
        const info = parseTrackTypeInfo(typeStr);
        const subSize = parseSubTypeSize(kv.SUBTYPE);
        const frames = Number.parseInt(kv.FRAMES || '0', 10);
        const padFrames = Number.parseInt(kv.PAD || '0', 10);
        const pregap = Number.parseInt(kv.PREGAP || '0', 10);
        const pgType = kv.PGTYPE || '';
        const postgap = Number.parseInt(kv.POSTGAP || '0', 10);

        const padded = Math.ceil(frames / CD_TRACK_PADDING) * CD_TRACK_PADDING;
        const extraFrames = padded - frames;
        const pgInFile = pregap > 0 && pgType.toUpperCase().startsWith('V');

        parsed.push({
          number,
          type: typeStr,
          cueType: info.cueType,
          isAudio: info.isAudio,
          dataSize: info.dataSize,
          subSize,
          frames,
          padFrames,
          extraFrames,
          pregap,
          pgInFile,
          postgap,
          chdFrameOffset: 0,
          binFrameOffset: 0,
          index01Lba: 0,
        });
      }
    }

    // Legacy binary CHCD metadata fallback (CHD v3/v4)
    if (parsed.length === 0) {
      const old = this.metadata.find((m) => m.tag === META_CHCD);
      if (old && old.data.length >= 4) {
        const numTrks = u32be(old.data, 0);
        let pos = 4;
        for (let i = 0; i < numTrks && pos + 24 <= old.data.length; i++) {
          const trkType = u32be(old.data, pos);
          const subType = u32be(old.data, pos + 4);
          const dataSize = u32be(old.data, pos + 8);
          const subSize = u32be(old.data, pos + 12);
          const frames = u32be(old.data, pos + 16);
          const padFrames = u32be(old.data, pos + 20);
          pos += 24;
          const isAudio = trkType === 5; // CD_TRACK_AUDIO
          const padded = Math.ceil(frames / CD_TRACK_PADDING) * CD_TRACK_PADDING;
          parsed.push({
            number: i + 1,
            type: isAudio ? 'AUDIO' : `MODE2/${dataSize}`,
            cueType: isAudio ? 'AUDIO' : (dataSize === 2048 ? 'MODE1/2048' : 'MODE2/2352'),
            isAudio,
            dataSize: dataSize || CD_SECTOR_DATA,
            subSize: subType ? (subSize || 96) : 0,
            frames,
            padFrames,
            extraFrames: padded - frames,
            pregap: 0,
            pgInFile: false,
            postgap: 0,
            chdFrameOffset: 0,
            binFrameOffset: 0,
            index01Lba: 0,
          });
        }
      }
    }

    parsed.sort((a, b) => a.number - b.number);

    // Fallback if no CD track metadata exists (generic raw disc CHD)
    if (parsed.length === 0) {
      const isCdUnit = this.unitBytes === CD_FRAME_SIZE || this.hunkBytes % CD_FRAME_SIZE === 0;
      const frameBytes = isCdUnit ? CD_FRAME_SIZE : 2048;
      const frames = Math.floor(this.logicalBytes / frameBytes);
      parsed.push({
        number: 1,
        type: isCdUnit ? 'MODE2_RAW' : 'MODE1',
        cueType: isCdUnit ? 'MODE2/2352' : 'MODE1/2048',
        isAudio: false,
        dataSize: isCdUnit ? CD_SECTOR_DATA : 2048,
        subSize: isCdUnit ? CD_SUBCODE_DATA : 0,
        frames,
        padFrames: 0,
        extraFrames: 0,
        pregap: 0,
        pgInFile: false,
        postgap: 0,
        chdFrameOffset: 0,
        binFrameOffset: 0,
        index01Lba: 0,
      });
    }

    // Compute exact CHD frame offsets (including 4-frame padding) & BIN LBA offsets
    let chdOfs = 0;
    let binOfs = 0;
    for (const trk of parsed) {
      trk.chdFrameOffset = chdOfs;
      trk.binFrameOffset = binOfs;
      trk.index01Lba = trk.pgInFile ? binOfs + trk.pregap : binOfs;
      binOfs += trk.frames;
      chdOfs += trk.frames + trk.extraFrames;
    }

    this.tracks = parsed;
    this.totalBinFrames = binOfs;
  }

  getInfo() {
    const activeCodecs = this.compressors
      .filter((c) => c !== CODEC_NONE)
      .map(fourccToString);
    return {
      version: this.version,
      codecs: activeCodecs.length ? activeCodecs : ['none'],
      hunkBytes: this.hunkBytes,
      unitBytes: this.unitBytes,
      totalHunks: this.totalHunks,
      logicalBytes: this.logicalBytes,
      trackCount: this.tracks.length,
      totalFrames: this.totalBinFrames,
      sectorSize: this.outputSectorSize(),
      tracks: this.tracks,
    };
  }

  outputSectorSize() {
    if (this.tracks.length === 1 && this.tracks[0].dataSize === 2048 && !this.tracks[0].isAudio) {
      return 2048;
    }
    return CD_SECTOR_DATA;
  }

  generateCue(binName = 'disc.bin') {
    const lines = [`FILE "${binName}" BINARY`];
    for (const trk of this.tracks) {
      const num = String(trk.number).padStart(2, '0');
      lines.push(`  TRACK ${num} ${trk.cueType}`);
      if (trk.pregap > 0 && !trk.pgInFile) {
        lines.push(`    PREGAP ${formatMsf(trk.pregap)}`);
        lines.push(`    INDEX 01 ${formatMsf(trk.binFrameOffset)}`);
      } else if (trk.pregap > 0 && trk.pgInFile) {
        lines.push(`    INDEX 00 ${formatMsf(trk.binFrameOffset)}`);
        lines.push(`    INDEX 01 ${formatMsf(trk.index01Lba)}`);
      } else {
        lines.push(`    INDEX 01 ${formatMsf(trk.index01Lba)}`);
      }
      if (trk.postgap > 0) {
        lines.push(`    POSTGAP ${formatMsf(trk.postgap)}`);
      }
    }
    return lines.join('\n') + '\n';
  }

  async readHunk(hunkIndex, depth = 0) {
    if (hunkIndex < 0 || hunkIndex >= this.totalHunks) {
      throw new Error(`CHD hunk index ${hunkIndex} out of range (0..${this.totalHunks - 1})`);
    }
    if (depth > 32) {
      throw new Error(`CHD COMPRESSION_SELF chain too deep at hunk ${hunkIndex}`);
    }

    const cached = this._hunkCache.get(hunkIndex);
    if (cached) {
      // Refresh LRU position
      this._hunkCache.delete(hunkIndex);
      this._hunkCache.set(hunkIndex, cached);
      return cached;
    }

    const type = this.mapType[hunkIndex];
    const out = new Uint8Array(this.hunkBytes);

    if (type === COMP_MINI) {
      const mini = this.mapMini.get(hunkIndex);
      if (mini) {
        for (let i = 0; i < this.hunkBytes; i++) {
          out[i] = mini[i & 7];
        }
      }
      // else already zero-filled
    } else if (type === COMP_SELF) {
      const target = this.mapOffsetArr[hunkIndex];
      const refBuf = await this.readHunk(target, depth + 1);
      out.set(refBuf);
    } else if (type === COMP_PARENT) {
      throw new Error('Delta CHD referencing a parent CHD is not supported standalone');
    } else if (type === COMP_NONE) {
      const raw = await this.reader.read(this.mapOffsetArr[hunkIndex], this.hunkBytes);
      out.set(raw);
    } else if (type >= COMP_TYPE_0 && type <= COMP_TYPE_3) {
      const codec = this.compressors[type];
      const compLen = this.mapLength[hunkIndex];
      const compData = await this.reader.read(this.mapOffsetArr[hunkIndex], compLen);
      this._decompressCodec(codec, compData, compLen, out);
    } else {
      throw new Error(`Unsupported CHD hunk type ${type} at hunk ${hunkIndex}`);
    }

    this._hunkCache.set(hunkIndex, out);
    if (this._hunkCache.size > this._hunkCacheMax) {
      const oldestKey = this._hunkCache.keys().next().value;
      this._hunkCache.delete(oldestKey);
    }
    return out;
  }

  _decompressCodec(codec, src, compLen, dest) {
    const destLen = dest.length;
    switch (codec) {
      case CODEC_NONE:
        dest.set(src.subarray(0, destLen));
        return;

      case CODEC_ZLIB:
        inflateRaw(src, 0, compLen, dest, 0, destLen);
        return;

      case CODEC_LZMA:
        decodeLzmaRaw(src, 0, compLen, dest, 0, destLen, 3, 0, 2, this._lzmaProbs);
        return;

      case CODEC_HUFF:
        decodeMameHuffman8(src, 0, compLen, dest, 0, destLen);
        return;

      case CODEC_FLAC: {
        if (compLen < 2) throw new Error('Truncated CHD FLAC hunk');
        const endianTag = src[0];
        if (endianTag !== 0x4c && endianTag !== 0x42) {
          throw new Error(`Invalid CHD FLAC endianness tag 0x${endianTag.toString(16)}`);
        }
        decodeFlacRawStereo16(
          src,
          1,
          compLen,
          dest,
          0,
          destLen >>> 2,
          endianTag === 0x42, // 'B' -> big-endian, 'L' -> little-endian
        );
        return;
      }

      case CODEC_CDZL:
        this._decompressCdGeneric(src, compLen, dest, 'zlib');
        return;

      case CODEC_CDLZ:
        this._decompressCdGeneric(src, compLen, dest, 'lzma');
        return;

      case CODEC_CDFL:
        this._decompressCdFlac(src, compLen, dest);
        return;

      default:
        throw new Error(`Unsupported CHD codec '${fourccToString(codec)}'`);
    }
  }

  _decompressCdGeneric(src, compLen, dest, baseKind) {
    const destLen = dest.length;
    if (destLen % CD_FRAME_SIZE !== 0) {
      throw new Error(`CD codec hunk size ${destLen} is not a multiple of ${CD_FRAME_SIZE}`);
    }
    const frames = destLen / CD_FRAME_SIZE;
    const eccBytes = (frames + 7) >>> 3;
    const compLenBytes = destLen < 65536 ? 2 : 3;
    const headerBytes = eccBytes + compLenBytes;
    if (compLen < headerBytes) {
      throw new Error('Truncated CD codec header');
    }

    const baseCompLen = compLenBytes === 2 ? u16be(src, eccBytes) : u24be(src, eccBytes);
    const subStart = headerBytes + baseCompLen;
    if (subStart > compLen) {
      throw new Error('CD codec base stream length exceeds hunk payload');
    }

    const scratch = this._codecScratch;
    const baseOutLen = frames * CD_SECTOR_DATA;
    const subOutLen = frames * CD_SUBCODE_DATA;

    if (baseKind === 'zlib') {
      inflateRaw(src, headerBytes, subStart, scratch, 0, baseOutLen);
    } else {
      decodeLzmaRaw(src, headerBytes, subStart, scratch, 0, baseOutLen, 3, 0, 2, this._lzmaProbs);
    }

    if (subStart < compLen) {
      inflateRaw(src, subStart, compLen, scratch, baseOutLen, subOutLen);
    } else {
      scratch.fill(0, baseOutLen, baseOutLen + subOutLen);
    }

    // Reassemble 2352-byte sector + 96-byte subcode per frame, restoring sync + ECC where flagged
    for (let f = 0; f < frames; f++) {
      const dstOff = f * CD_FRAME_SIZE;
      const srcBase = f * CD_SECTOR_DATA;
      const srcSub = baseOutLen + f * CD_SUBCODE_DATA;
      dest.set(scratch.subarray(srcBase, srcBase + CD_SECTOR_DATA), dstOff);
      dest.set(scratch.subarray(srcSub, srcSub + CD_SUBCODE_DATA), dstOff + CD_SECTOR_DATA);

      if ((src[f >>> 3] & (1 << (f & 7))) !== 0) {
        dest.set(CD_SYNC_HEADER, dstOff);
        cdEccGenerate(dest, dstOff);
      }
    }
  }

  _decompressCdFlac(src, compLen, dest) {
    const destLen = dest.length;
    if (destLen % CD_FRAME_SIZE !== 0) {
      throw new Error(`CD FLAC hunk size ${destLen} is not a multiple of ${CD_FRAME_SIZE}`);
    }
    const frames = destLen / CD_FRAME_SIZE;
    const baseOutLen = frames * CD_SECTOR_DATA;
    const subOutLen = frames * CD_SUBCODE_DATA;
    const scratch = this._codecScratch;

    // MAME stores CD audio in CHD hunk buffers in BIG-ENDIAN 16-bit order
    const subStart = decodeFlacRawStereo16(
      src,
      0,
      compLen,
      scratch,
      0,
      baseOutLen >>> 2,
      true,
    );

    if (subStart < compLen) {
      inflateRaw(src, subStart, compLen, scratch, baseOutLen, subOutLen);
    } else {
      scratch.fill(0, baseOutLen, baseOutLen + subOutLen);
    }

    for (let f = 0; f < frames; f++) {
      const dstOff = f * CD_FRAME_SIZE;
      const srcBase = f * CD_SECTOR_DATA;
      const srcSub = baseOutLen + f * CD_SUBCODE_DATA;
      dest.set(scratch.subarray(srcBase, srcBase + CD_SECTOR_DATA), dstOff);
      dest.set(scratch.subarray(srcSub, srcSub + CD_SUBCODE_DATA), dstOff + CD_SECTOR_DATA);
    }
  }

  async _readHunkWithReader(hunkIndex, reader, reuseOut = null, depth = 0) {
    if (hunkIndex < 0 || hunkIndex >= this.totalHunks) {
      throw new Error(`CHD hunk index ${hunkIndex} out of range (0..${this.totalHunks - 1})`);
    }
    if (depth > 32) {
      throw new Error(`CHD COMPRESSION_SELF chain too deep at hunk ${hunkIndex}`);
    }

    const cached = this._hunkCache.get(hunkIndex);
    if (cached) {
      this._hunkCache.delete(hunkIndex);
      this._hunkCache.set(hunkIndex, cached);
      return cached;
    }

    const type = this.mapType[hunkIndex];
    const out = reuseOut || new Uint8Array(this.hunkBytes);

    if (type === COMP_MINI) {
      const mini = this.mapMini.get(hunkIndex);
      if (mini) {
        for (let i = 0; i < this.hunkBytes; i++) {
          out[i] = mini[i & 7];
        }
      } else {
        out.fill(0);
      }
    } else if (type === COMP_SELF) {
      const target = this.mapOffsetArr[hunkIndex];
      const refBuf = await this._readHunkWithReader(target, reader, null, depth + 1);
      out.set(refBuf);
    } else if (type === COMP_PARENT) {
      throw new Error('Delta CHD referencing a parent CHD is not supported standalone');
    } else if (type === COMP_NONE) {
      const raw = await reader.read(this.mapOffsetArr[hunkIndex], this.hunkBytes);
      out.set(raw);
    } else if (type >= COMP_TYPE_0 && type <= COMP_TYPE_3) {
      const codec = this.compressors[type];
      const compLen = this.mapLength[hunkIndex];
      const compData = await reader.read(this.mapOffsetArr[hunkIndex], compLen);
      this._decompressCodec(codec, compData, compLen, out);
    } else {
      throw new Error(`Unsupported CHD hunk type ${type} at hunk ${hunkIndex}`);
    }

    if (!reuseOut) {
      this._hunkCache.set(hunkIndex, out);
      if (this._hunkCache.size > this._hunkCacheMax) {
        const oldestKey = this._hunkCache.keys().next().value;
        this._hunkCache.delete(oldestKey);
      }
    }
    return out;
  }

  /**
   * Streams decoded PS1 disc sectors directly to a chunk sink without allocating the
   * entire uncompressed disc in JS memory. Skips CHD 4-frame inter-track padding so
   * every track's LBA matches the original `.bin` byte-for-byte, and converts CD-DA
   * audio tracks from CHD big-endian to PS1 little-endian 16-bit PCM.
   *
   * @param {(chunk: Uint8Array, byteOffset: number, totalBytes: number) => void|Promise<void>} onChunk
   * @param {((doneFrames: number, totalFrames: number) => void)|null} onProgress
   * @param {{ chunkSectors?: number, yieldMs?: number }} [opts]
   */
  async extractRawDiscToSink(onChunk, onProgress = null, opts = {}) {
    const sectorSize = this.outputSectorSize();
    const totalFrames = this.totalBinFrames;
    const totalBytes = totalFrames * sectorSize;
    const isCdUnit = this.unitBytes === CD_FRAME_SIZE || this.hunkBytes % CD_FRAME_SIZE === 0;
    const chdFrameStride = isCdUnit ? CD_FRAME_SIZE : sectorSize;
    const framesPerHunk = Math.floor(this.hunkBytes / chdFrameStride);
    if (framesPerHunk <= 0) {
      throw new Error(`Invalid CHD hunk layout (hunkBytes=${this.hunkBytes}, stride=${chdFrameStride})`);
    }

    // Batch sectors into ~2 MiB staging buffer for fast chunked Wasm uploads
    const chunkSectors = opts.chunkSectors || Math.max(64, Math.floor((2 * 1024 * 1024) / sectorSize));
    const stageBuf = new Uint8Array(Math.min(totalFrames, chunkSectors) * sectorSize);
    let stageSectors = 0;
    let flushedBytes = 0;
    let doneFrames = 0;

    // 4 MiB sequential read-ahead window avoids 30,000+ individual File.slice() IPC calls in browsers
    const baseReader = this.reader;
    const windowSize = 4 * 1024 * 1024;
    let winBuf = null;
    let winStart = 0;
    let winEnd = 0;
    const seqReader = {
      size: baseReader.size,
      async read(offset, length) {
        if (winBuf && offset >= winStart && offset + length <= winEnd) {
          const rel = offset - winStart;
          return winBuf.subarray(rel, rel + length);
        }
        if (length >= windowSize) {
          return baseReader.read(offset, length);
        }
        const take = Math.min(windowSize, baseReader.size - offset);
        winBuf = await baseReader.read(offset, take);
        winStart = offset;
        winEnd = offset + winBuf.length;
        return winBuf.subarray(0, length);
      },
    };

    // Reuse one hunk output buffer for sequential hunks not referenced by COMP_SELF
    const selfTargets = new Set();
    for (let h = 0; h < this.totalHunks; h++) {
      if (this.mapType[h] === COMP_SELF) {
        selfTargets.add(this.mapOffsetArr[h]);
      }
    }
    const seqHunkBuf = new Uint8Array(this.hunkBytes);

    // Optional multi-core Web Worker pipeline for large browser Blob/File CHDs
    let workerPool = null;
    if (
      this._sourceBlob &&
      !opts.disableWorkers &&
      this.totalHunks >= 256 &&
      selfTargets.size === 0 &&
      typeof Worker !== 'undefined' &&
      typeof navigator !== 'undefined'
    ) {
      workerPool = this._createWorkerPool();
    }

    const yieldMs = opts.yieldMs ?? 16;
    const hasPerf = typeof performance !== 'undefined' && typeof performance.now === 'function';
    let lastYield = hasPerf ? performance.now() : Date.now();
    let lastProgressReport = 0;

    let cachedHunkIdx = -1;
    let cachedHunkBuf = null;

    const flush = async () => {
      if (stageSectors === 0) return;
      const byteLen = stageSectors * sectorSize;
      await onChunk(stageBuf.subarray(0, byteLen), flushedBytes, totalBytes);
      flushedBytes += byteLen;
      stageSectors = 0;
    };

    const swapAudio = !this.isGdromLe;

    try {
      for (const trk of this.tracks) {
        const needsByteSwap = trk.isAudio && swapAudio;
        for (let f = 0; f < trk.frames; f++) {
          if (opts.shouldCancel && (f & 31) === 0 && opts.shouldCancel()) {
            return { cancelled: true, totalBytes, totalFrames, sectorSize, cue: '', info: this.getInfo() };
          }
          const chdFrame = trk.chdFrameOffset + f;
          const hunkIdx = Math.floor(chdFrame / framesPerHunk);
          const frameInHunk = chdFrame - hunkIdx * framesPerHunk;

          if (hunkIdx !== cachedHunkIdx) {
            if (workerPool) {
              cachedHunkBuf = await workerPool.getHunk(hunkIdx);
            } else {
              const reuse = selfTargets.has(hunkIdx) ? null : seqHunkBuf;
              cachedHunkBuf = await this._readHunkWithReader(hunkIdx, seqReader, reuse);
            }
            cachedHunkIdx = hunkIdx;
          }

          const srcOff = frameInHunk * chdFrameStride;
          const dstOff = stageSectors * sectorSize;

          if (needsByteSwap) {
            // Convert CHD big-endian 16-bit CD-DA samples -> little-endian .bin CD-DA
            for (let i = 0; i < sectorSize; i += 2) {
              stageBuf[dstOff + i] = cachedHunkBuf[srcOff + i + 1];
              stageBuf[dstOff + i + 1] = cachedHunkBuf[srcOff + i];
            }
          } else if (trk.dataSize === sectorSize) {
            stageBuf.set(cachedHunkBuf.subarray(srcOff, srcOff + sectorSize), dstOff);
          } else if (trk.dataSize === 2048 && sectorSize === CD_SECTOR_DATA) {
            // Promote 2048-byte cooked sector into a valid 2352-byte Mode2 Form1 raw sector
            stageBuf.fill(0, dstOff, dstOff + CD_SECTOR_DATA);
            stageBuf.set(CD_SYNC_HEADER, dstOff);
            stageBuf[dstOff + 15] = 2; // Mode 2
            stageBuf.set(cachedHunkBuf.subarray(srcOff, srcOff + 2048), dstOff + 24);
          } else {
            const copyLen = Math.min(trk.dataSize, sectorSize);
            stageBuf.fill(0, dstOff, dstOff + sectorSize);
            stageBuf.set(cachedHunkBuf.subarray(srcOff, srcOff + copyLen), dstOff);
          }

          stageSectors++;
          doneFrames++;

          if (stageSectors >= chunkSectors) {
            await flush();
          }

          // Yield periodically so the browser UI stays responsive and repaints progress
          if ((doneFrames & 63) === 0 || doneFrames === totalFrames) {
            const now = hasPerf ? performance.now() : Date.now();
            if (onProgress && (doneFrames === totalFrames || now - lastProgressReport >= 50)) {
              onProgress(doneFrames, totalFrames);
              lastProgressReport = now;
            }
            if (!workerPool && yieldMs > 0 && now - lastYield >= yieldMs && typeof setTimeout === 'function') {
              await new Promise((resolve) => setTimeout(resolve, 0));
              lastYield = hasPerf ? performance.now() : Date.now();
            }
          }
        }
      }

      await flush();
      if (onProgress) onProgress(totalFrames, totalFrames);
    } finally {
      if (workerPool) workerPool.dispose();
    }

    return {
      totalBytes,
      totalFrames,
      sectorSize,
      cue: this.generateCue(),
      info: this.getInfo(),
    };
  }

  _createWorkerPool() {
    const BATCH_HUNKS = 64;
    const totalBatches = Math.ceil(this.totalHunks / BATCH_HUNKS);
    const numWorkers = Math.min(8, Math.max(2, navigator.hardwareConcurrency || 4));
    const workers = [];
    const idleWorkers = [];
    const readyBatches = new Map();
    const waiters = new Map();
    let nextDispatch = 0;
    let inFlight = 0;
    let fatalError = null;
    let disposed = false;

    const failAll = (err) => {
      if (!fatalError) fatalError = err;
      for (const [, w] of waiters) {
        w.reject(fatalError);
      }
      waiters.clear();
    };

    const dispatchMore = (minBatchId) => {
      if (disposed || fatalError) return;
      const maxAhead = minBatchId + numWorkers + 2;
      while (
        idleWorkers.length > 0 &&
        nextDispatch < totalBatches &&
        nextDispatch < maxAhead
      ) {
        const batchId = nextDispatch++;
        const startHunk = batchId * BATCH_HUNKS;
        const count = Math.min(BATCH_HUNKS, this.totalHunks - startHunk);
        const types = this.mapType.slice(startHunk, startHunk + count);
        const offsets = this.mapOffsetArr.slice(startHunk, startHunk + count);
        const lengths = this.mapLength.slice(startHunk, startHunk + count);
        let minis = null;
        if (this.mapMini.size > 0) {
          for (let i = 0; i < count; i++) {
            if (types[i] === COMP_MINI) {
              const m = this.mapMini.get(startHunk + i);
              if (m) {
                if (!minis) minis = new Array(count).fill(null);
                minis[i] = m;
              }
            }
          }
        }
        const worker = idleWorkers.pop();
        inFlight++;
        worker.postMessage(
          { type: 'batch', batchId, startHunk, count, types, offsets, lengths, minis },
          [types.buffer, offsets.buffer, lengths.buffer],
        );
      }
    };

    try {
      for (let i = 0; i < numWorkers; i++) {
        const w = new Worker(new URL(import.meta.url), { type: 'module' });
        w.onmessage = (ev) => {
          const msg = ev.data;
          if (msg.type === 'batchResult') {
            inFlight--;
            idleWorkers.push(w);
            if (!disposed) {
              readyBatches.set(msg.batchId, msg.out);
              const waiter = waiters.get(msg.batchId);
              if (waiter) {
                waiters.delete(msg.batchId);
                waiter.resolve(msg.out);
              }
              dispatchMore(msg.batchId);
            }
          } else if (msg.type === 'error') {
            inFlight--;
            failAll(new Error(msg.message || 'CHD worker decompression error'));
          }
        };
        w.onerror = (ev) => {
          failAll(new Error(ev?.message || 'CHD worker crashed'));
        };
        w.postMessage({
          type: 'init',
          blob: this._sourceBlob,
          hunkBytes: this.hunkBytes,
          unitBytes: this.unitBytes,
          compressors: this.compressors,
        });
        workers.push(w);
        idleWorkers.push(w);
      }
    } catch (_) {
      for (const w of workers) {
        try { w.terminate(); } catch {}
      }
      return null;
    }

    dispatchMore(0);

    let currentBatchId = -1;
    let currentBatchBuf = null;
    const hunkBytes = this.hunkBytes;

    return {
      async getHunk(hunkIdx) {
        if (fatalError) throw fatalError;
        const batchId = Math.floor(hunkIdx / BATCH_HUNKS);
        if (batchId !== currentBatchId) {
          // Drop previous batch buffer to keep memory strictly bounded
          if (currentBatchId >= 0) {
            readyBatches.delete(currentBatchId);
          }
          // Also drop any skipped batches (e.g. if track padding crossed a batch boundary)
          for (const k of readyBatches.keys()) {
            if (k < batchId) readyBatches.delete(k);
          }
          if (batchId >= nextDispatch) {
            nextDispatch = batchId;
          }
          dispatchMore(batchId);
          let buf = readyBatches.get(batchId);
          if (!buf) {
            buf = await new Promise((resolve, reject) => {
              if (fatalError) return reject(fatalError);
              waiters.set(batchId, { resolve, reject });
            });
          }
          currentBatchId = batchId;
          currentBatchBuf = buf;
          dispatchMore(batchId);
        }
        const rel = (hunkIdx - batchId * BATCH_HUNKS) * hunkBytes;
        return currentBatchBuf.subarray(rel, rel + hunkBytes);
      },
      dispose() {
        disposed = true;
        readyBatches.clear();
        waiters.clear();
        currentBatchBuf = null;
        for (const w of workers) {
          try { w.terminate(); } catch {}
        }
      },
    };
  }

  /**
   * Convenience helper to decode the entire disc into a single `Uint8Array`
   * (ideal for Node.js tests and verification harnesses).
   */
  async decodeToBin(onProgress = null) {
    const sectorSize = this.outputSectorSize();
    const out = new Uint8Array(this.totalBinFrames * sectorSize);
    const result = await this.extractRawDiscToSink(
      (chunk, byteOffset) => {
        out.set(chunk, byteOffset);
      },
      onProgress,
      { yieldMs: 0 },
    );
    return {
      data: out,
      ...result,
    };
  }
}

export async function openChd(source) {
  return ChdFile.open(source);
}

// ============================================================================
// Self-Hosted Module Web Worker Entry Point (zero extra files / zero deps)
// ============================================================================

if (typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope) {
  let wBlob = null;
  let wChd = null;

  self.onmessage = async (ev) => {
    const msg = ev.data;
    if (msg.type === 'init') {
      wBlob = msg.blob;
      wChd = new ChdFile(null);
      wChd.hunkBytes = msg.hunkBytes;
      wChd.unitBytes = msg.unitBytes;
      wChd.compressors = msg.compressors;
      wChd._codecScratch = new Uint8Array(msg.hunkBytes);
      return;
    }

    if (msg.type === 'batch') {
      const { batchId, startHunk, count, types, offsets, lengths, minis } = msg;
      try {
        const hunkBytes = wChd.hunkBytes;
        const out = new Uint8Array(count * hunkBytes);

        // Compute tight bounding span so the whole batch is read in a single Blob.slice()
        let minOff = Infinity;
        let maxEnd = 0;
        for (let i = 0; i < count; i++) {
          const t = types[i];
          if (t === COMP_NONE || (t >= COMP_TYPE_0 && t <= COMP_TYPE_3)) {
            const len = t === COMP_NONE ? hunkBytes : lengths[i];
            const o = offsets[i];
            if (o < minOff) minOff = o;
            if (o + len > maxEnd) maxEnd = o + len;
          }
        }

        let spanBuf = null;
        if (maxEnd > minOff && maxEnd - minOff <= 8 * 1024 * 1024) {
          spanBuf = new Uint8Array(await wBlob.slice(minOff, maxEnd).arrayBuffer());
        }

        for (let i = 0; i < count; i++) {
          const t = types[i];
          const dst = out.subarray(i * hunkBytes, (i + 1) * hunkBytes);
          if (t === COMP_MINI) {
            const m = minis && minis[i];
            if (m) {
              for (let j = 0; j < hunkBytes; j++) dst[j] = m[j & 7];
            }
          } else if (t === COMP_NONE) {
            const o = offsets[i];
            if (spanBuf) {
              dst.set(spanBuf.subarray(o - minOff, o - minOff + hunkBytes));
            } else {
              dst.set(new Uint8Array(await wBlob.slice(o, o + hunkBytes).arrayBuffer()));
            }
          } else if (t >= COMP_TYPE_0 && t <= COMP_TYPE_3) {
            const o = offsets[i];
            const compLen = lengths[i];
            const src = spanBuf
              ? spanBuf.subarray(o - minOff, o - minOff + compLen)
              : new Uint8Array(await wBlob.slice(o, o + compLen).arrayBuffer());
            wChd._decompressCodec(wChd.compressors[t], src, compLen, dst);
          } else {
            throw new Error(`Unsupported worker CHD hunk type ${t} at hunk ${startHunk + i}`);
          }
        }

        self.postMessage({ type: 'batchResult', batchId, startHunk, count, out }, [out.buffer]);
      } catch (err) {
        self.postMessage({
          type: 'error',
          batchId,
          message: String(err?.message || err),
        });
      }
    }
  };
}
