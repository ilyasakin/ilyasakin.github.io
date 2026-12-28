/**
 * Pure-JS zero-dependency deterministic image assets for bloodpdf Web Studio presets.
 * Includes a genuine baseline JPEG (/DCTDecode) plus a tiny stored-DEFLATE 32-bit RGBA
 * PNG encoder (/SMask alpha channel) that works identically in Browser and Node.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(buf) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < buf.length; i++) {
    a = (a + buf[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function u32be(n) {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}

function makeChunk(type, data) {
  const body = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) body[i] = type.charCodeAt(i);
  body.set(data, 4);
  const out = new Uint8Array(12 + data.length);
  out.set(u32be(data.length), 0);
  out.set(body, 4);
  out.set(u32be(crc32(body)), 8 + data.length);
  return out;
}

function zlibStored(raw) {
  const blocks = [];
  let pos = 0;
  while (pos < raw.length) {
    const len = Math.min(65535, raw.length - pos);
    const last = pos + len >= raw.length ? 1 : 0;
    const hdr = new Uint8Array(5);
    hdr[0] = last;
    hdr[1] = len & 0xff;
    hdr[2] = (len >>> 8) & 0xff;
    hdr[3] = (~len) & 0xff;
    hdr[4] = ((~len) >>> 8) & 0xff;
    blocks.push(hdr, raw.subarray(pos, pos + len));
    pos += len;
  }
  const total = 2 + blocks.reduce((s, b) => s + b.length, 0) + 4;
  const out = new Uint8Array(total);
  out[0] = 0x78;
  out[1] = 0x01;
  let off = 2;
  for (const b of blocks) {
    out.set(b, off);
    off += b.length;
  }
  out.set(u32be(adler32(raw)), off);
  return out;
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export function encodeRgbaPngDataUri(width, height, rgba) {
  const stride = width * 4;
  const raw = new Uint8Array(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + stride)] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (1 + stride) + 1);
  }
  const ihdr = new Uint8Array(13);
  ihdr.set(u32be(width), 0);
  ihdr.set(u32be(height), 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = makeChunk("IHDR", ihdr);
  const c2 = makeChunk("IDAT", zlibStored(raw));
  const c3 = makeChunk("IEND", new Uint8Array(0));
  const png = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let off = 0;
  for (const part of [sig, c1, c2, c3]) {
    png.set(part, off);
    off += part.length;
  }
  return "data:image/png;base64," + bytesToBase64(png);
}

/** 32-bit RGBA alpha transparency seal (transparent corners + glass halo + crimson core) */
function makeAlphaSealUri() {
  const w = 96;
  const h = 96;
  const px = new Uint8Array(w * h * 4);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      const i = (y * w + x) * 4;
      if (d <= 44) {
        if (d > 38) {
          px[i] = 190; px[i + 1] = 18; px[i + 2] = 60; px[i + 3] = 240;
        } else if (d > 28) {
          px[i] = 225; px[i + 1] = 29; px[i + 2] = 72; px[i + 3] = 115;
        } else if (d > 14) {
          px[i] = 15; px[i + 1] = 23; px[i + 2] = 42; px[i + 3] = 245;
        } else {
          px[i] = 244; px[i + 1] = 63; px[i + 2] = 94; px[i + 3] = 255;
        }
      }
    }
  }
  return encodeRgbaPngDataUri(w, h, px);
}

/** Crisp square obsidian-and-crimson emblem for object-fit: contain & circular avatar */
function makePrismIconUri() {
  const w = 96;
  const h = 96;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const gx = x / w;
      const gy = y / h;
      let r = Math.round(12 + gx * 18);
      let g = Math.round(12 + gy * 10);
      let b = Math.round(18 + (1 - gx) * 14);
      const dx = Math.abs(x - 48);
      const dy = Math.abs(y - 48);
      if (dx + dy < 32) {
        const glow = Math.max(0, 1 - (dx + dy) / 32);
        r = Math.min(255, Math.round(140 + glow * 110));
        g = Math.min(255, Math.round(16 + glow * 45));
        b = Math.min(255, Math.round(48 + glow * 55));
      } else if (dx + dy < 35) {
        r = 253; g = 164; b = 175;
      }
      px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
    }
  }
  return encodeRgbaPngDataUri(w, h, px);
}

/** Sleek obsidian + themed accent geometric card cover for the 2x3 product catalog */
function makeCardCoverUri(c1, c2, accent, variant) {
  const w = 160;
  const h = 84;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tx = x / (w - 1);
      const ty = y / (h - 1);
      const i = (y * w + x) * 4;
      let r = c1[0] + (c2[0] - c1[0]) * tx;
      let g = c1[1] + (c2[1] - c1[1]) * tx;
      let b = c1[2] + (c2[2] - c1[2]) * ty;
      // Subtle diagonal architectural grid
      if ((x + y) % 18 === 0 || (x - y + 200) % 24 === 0) {
        r += 10; g += 10; b += 14;
      }
      // Distinct glowing geometric motif per product card
      const cx = 114;
      const cy = 42;
      const dist = Math.hypot(x - cx, y - cy);
      if (variant === 0 && dist < 28) {
        const k = 1 - dist / 28;
        r += accent[0] * k * 0.85; g += accent[1] * k * 0.85; b += accent[2] * k * 0.85;
      } else if (variant === 1 && Math.abs(x - cx) < 24 && Math.abs(y - cy) < 20) {
        const ring = Math.abs(Math.max(Math.abs(x - cx) / 24, Math.abs(y - cy) / 20) - 0.72) < 0.14;
        const k = ring ? 0.95 : 0.35;
        r += accent[0] * k; g += accent[1] * k; b += accent[2] * k;
      } else if (variant === 2 && Math.abs(x - cx) + Math.abs(y - cy) < 28) {
        const k = 1 - (Math.abs(x - cx) + Math.abs(y - cy)) / 28;
        r += accent[0] * k * 0.9; g += accent[1] * k * 0.9; b += accent[2] * k * 0.9;
      } else if (variant === 3 && Math.abs(dist - 20) < 5) {
        r += accent[0] * 0.9; g += accent[1] * 0.9; b += accent[2] * 0.9;
      } else if (variant === 4 && y > 22 && y < 62 && x > 86 && x < 142 && ((x - 86) % 10 < 5)) {
        const k = 0.55 + 0.35 * (1 - ty);
        r += accent[0] * k; g += accent[1] * k; b += accent[2] * k;
      } else if (variant === 5 && dist < 26 && (dist > 14 || dist < 7)) {
        r += accent[0] * 0.8; g += accent[1] * 0.8; b += accent[2] * 0.8;
      }
      px[i] = Math.max(0, Math.min(255, Math.round(r)));
      px[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
      px[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
      px[i + 3] = 255;
    }
  }
  return encodeRgbaPngDataUri(w, h, px);
}

/** Genuine baseline JPEG (320x180, /DCTDecode passthrough) of the bloodpdf brand artwork */
export const HERO_BANNER_JPEG_URI = "data:image/jpeg;base64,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";

let _cache = null;
export function getPresetMedia() {
  if (_cache) return _cache;
  _cache = {
    heroJpeg: HERO_BANNER_JPEG_URI,
    alphaSealPng: makeAlphaSealUri(),
    prismIconPng: makePrismIconUri(),
    catalogCovers: [
      makeCardCoverUri([9, 9, 14], [48, 8, 22], [225, 29, 72], 0),
      makeCardCoverUri([9, 12, 20], [18, 36, 68], [56, 189, 248], 1),
      makeCardCoverUri([10, 14, 14], [14, 52, 42], [16, 185, 129], 2),
      makeCardCoverUri([16, 10, 22], [58, 18, 82], [192, 132, 252], 3),
      makeCardCoverUri([18, 12, 10], [66, 30, 12], [251, 146, 60], 4),
      makeCardCoverUri([12, 12, 16], [42, 14, 30], [244, 63, 94], 5),
    ],
  };
  return _cache;
}
