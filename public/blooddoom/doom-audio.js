/**
 * Authentic DOOM WebAudio Engine (`web/doom-audio.js`)
 * Pure JS, zero dependencies — works in both Browser (WebAudio) and Node.js (parsing/tests).
 *
 * Features:
 *  1. Direct WAD directory parser extracting all `D_*` music lumps and `DS*` DMX PCM SFX lumps.
 *  2. Exact 140 Hz DMX `.MUS` binary parser & sequencer (`MUS\x1a` — DOOM Shareware / DOOM 1 / DOOM II)
 *     PLUS Standard MIDI File (`MThd` Format 0/1 — Freedoom `freedoom1.wad`!).
 *  3. Crunchy OPL2/FM-inspired WebAudio General MIDI synthesizer tuned for "At Doom's Gate" (`D_E1M1`):
 *     - Overdriven/distorted dual-osc electric guitars through WaveShaper + cabinet filter bus
 *     - Punchy sub+saw electric bass
 *     - Full rock drum kit on channel 15 (kick, snare, hi-hats, toms, crash/ride cymbals)
 *     - Organ, strings, brass, lead, pad, piano patches across all 128 GM programs
 *     - 24-voice cap with smooth voice stealing & WebAudio lookahead scheduling (zero jitter)
 *  4. Authentic WAD DMX 8-bit PCM SFX decoder (`DSPISTOL`, `DSSHOTGN`, `DSDOROPN`, `DSITEMUP`, etc.)
 *     with 3D spatial StereoPannerNode panning, distance attenuation, per-origin S_StopSound cutoff,
 *     and automatic procedural synth fallback when playing the built-in `demo.wad`.
 */

export const SFX_BITS = Object.freeze({
  PISTOL: 1,
  SHOTGUN: 2,
  PUNCH: 4,
  DOOR_OPEN: 8,
  DOOR_CLOSE: 16,
  LIFT: 32,
  SWITCH: 64,
  PICKUP: 128,
  MONSTER_SIGHT: 256,
  MONSTER_PAIN: 512,
  MONSTER_DEATH: 1024,
  FIREBALL: 2048,
  PLAYER_PAIN: 4096,
  BARREL_EXPLODE: 8192,
});

export const SFX_ID = Object.freeze({
  PISTOL: 1,
  SHOTGUN: 2,
  PUNCH: 3,
  SAWUP: 4,
  SAWHIT: 5,
  RLAUNC: 6,
  RXPLOD: 7,
  PLASMA: 8,
  BFG: 9,
  DOROPN: 10,
  DORCLS: 11,
  PSTART: 12,
  PSTOP: 13,
  SWTCHN: 14,
  ITEMUP: 15,
  WPNUP: 16,
  OOF: 17,
  TELEPT: 18,
  PLPAIN: 19,
  PLDETH: 20,
  POSIT1: 21,
  POSIT2: 22,
  POSIT3: 23,
  POPAIN: 24,
  PODTH1: 25,
  PODTH2: 26,
  PODTH3: 27,
  BGSIT1: 28,
  BGSIT2: 29,
  BGDTH1: 30,
  BGDTH2: 31,
  SGTSIT: 32,
  SGTATK: 33,
  DMPAIN: 34,
  SGTDTH: 35,
  CACSIT: 36,
  CACDTH: 37,
  BRSSIT: 38,
  BRSDTH: 39,
  SKLATK: 40,
  FIRSHT: 41,
  FIRXPL: 42,
  BAREXP: 43,
});

// Vanilla DOOM s_sound.c does not apply random pitch shift to itemup, wpnup, or tink.
const NO_PITCH_SHIFT_LUMPS = new Set(['DSITEMUP', 'DSWPNUP', 'DSTINK']);

export const SFX_ID_TABLE = Object.freeze({
  [SFX_ID.PISTOL]: { lumps: ['DSPISTOL'], gain: 0.88, proc: 'pistol' },
  [SFX_ID.SHOTGUN]: { lumps: ['DSSHOTGN'], gain: 0.95, proc: 'shotgun' },
  [SFX_ID.PUNCH]: { lumps: ['DSPUNCH'], gain: 0.85, proc: 'punch' },
  [SFX_ID.SAWUP]: { lumps: ['DSSAWUP', 'DSSAWIDL', 'DSSAWFUL'], gain: 0.85, proc: 'sawup' },
  [SFX_ID.SAWHIT]: { lumps: ['DSSAWHIT', 'DSSAWFUL'], gain: 0.88, proc: 'sawhit' },
  [SFX_ID.RLAUNC]: { lumps: ['DSRLAUNC'], gain: 0.95, proc: 'rlaunc' },
  [SFX_ID.RXPLOD]: { lumps: ['DSRXPLOD', 'DSBAREXP'], gain: 0.98, proc: 'explode' },
  [SFX_ID.PLASMA]: { lumps: ['DSPLASMA'], gain: 0.86, proc: 'plasma' },
  [SFX_ID.BFG]: { lumps: ['DSBFG'], gain: 0.96, proc: 'bfg' },
  [SFX_ID.DOROPN]: { lumps: ['DSDOROPN'], gain: 0.84, proc: 'door_open' },
  [SFX_ID.DORCLS]: { lumps: ['DSDORCLS'], gain: 0.84, proc: 'door_close' },
  [SFX_ID.PSTART]: { lumps: ['DSPSTART'], gain: 0.82, proc: 'lift_start' },
  [SFX_ID.PSTOP]: { lumps: ['DSPSTOP'], gain: 0.82, proc: 'lift_stop' },
  [SFX_ID.SWTCHN]: { lumps: ['DSSWTCHN'], gain: 0.85, proc: 'switch' },
  [SFX_ID.ITEMUP]: { lumps: ['DSITEMUP'], gain: 0.85, proc: 'pickup', noPitch: true },
  [SFX_ID.WPNUP]: { lumps: ['DSWPNUP'], gain: 0.88, proc: 'wpnup', noPitch: true },
  [SFX_ID.OOF]: { lumps: ['DSOOF', 'DSNOWAY'], gain: 0.84, proc: 'oof' },
  [SFX_ID.TELEPT]: { lumps: ['DSTELEPT'], gain: 0.92, proc: 'teleport' },
  [SFX_ID.PLPAIN]: { lumps: ['DSPLPAIN'], gain: 0.92, proc: 'player_pain' },
  [SFX_ID.PLDETH]: { lumps: ['DSPLDETH', 'DSPDIEHI'], gain: 0.95, proc: 'player_death' },
  [SFX_ID.POSIT1]: { lumps: ['DSPOSIT1'], gain: 0.86, proc: 'monster_sight' },
  [SFX_ID.POSIT2]: { lumps: ['DSPOSIT2', 'DSPOSIT1'], gain: 0.86, proc: 'monster_sight' },
  [SFX_ID.POSIT3]: { lumps: ['DSPOSIT3', 'DSPOSIT1'], gain: 0.86, proc: 'monster_sight' },
  [SFX_ID.POPAIN]: { lumps: ['DSPOPAIN'], gain: 0.84, proc: 'monster_pain' },
  [SFX_ID.PODTH1]: { lumps: ['DSPODTH1'], gain: 0.88, proc: 'monster_death' },
  [SFX_ID.PODTH2]: { lumps: ['DSPODTH2', 'DSPODTH1'], gain: 0.88, proc: 'monster_death' },
  [SFX_ID.PODTH3]: { lumps: ['DSPODTH3', 'DSPODTH1'], gain: 0.88, proc: 'monster_death' },
  [SFX_ID.BGSIT1]: { lumps: ['DSBGSIT1'], gain: 0.86, proc: 'imp_sight' },
  [SFX_ID.BGSIT2]: { lumps: ['DSBGSIT2', 'DSBGSIT1'], gain: 0.86, proc: 'imp_sight' },
  [SFX_ID.BGDTH1]: { lumps: ['DSBGDTH1'], gain: 0.88, proc: 'monster_death' },
  [SFX_ID.BGDTH2]: { lumps: ['DSBGDTH2', 'DSBGDTH1'], gain: 0.88, proc: 'monster_death' },
  [SFX_ID.SGTSIT]: { lumps: ['DSSGTSIT'], gain: 0.88, proc: 'demon_sight' },
  [SFX_ID.SGTATK]: { lumps: ['DSSGTATK'], gain: 0.88, proc: 'demon_bite' },
  [SFX_ID.DMPAIN]: { lumps: ['DSDMPAIN'], gain: 0.85, proc: 'demon_pain' },
  [SFX_ID.SGTDTH]: { lumps: ['DSSGTDTH'], gain: 0.90, proc: 'demon_death' },
  [SFX_ID.CACSIT]: { lumps: ['DSCACSIT', 'DSBGSIT1'], gain: 0.90, proc: 'caco_sight' },
  [SFX_ID.CACDTH]: { lumps: ['DSCACDTH', 'DSBGDTH1'], gain: 0.90, proc: 'demon_death' },
  [SFX_ID.BRSSIT]: { lumps: ['DSBRSSIT'], gain: 0.95, proc: 'baron_sight' },
  [SFX_ID.BRSDTH]: { lumps: ['DSBRSDTH'], gain: 0.95, proc: 'baron_death' },
  [SFX_ID.SKLATK]: { lumps: ['DSSKLATK', 'DSSGTATK'], gain: 0.88, proc: 'skl_atk' },
  [SFX_ID.FIRSHT]: { lumps: ['DSFIRSHT'], gain: 0.84, proc: 'fireball' },
  [SFX_ID.FIRXPL]: { lumps: ['DSFIRXPL'], gain: 0.88, proc: 'firexpl' },
  [SFX_ID.BAREXP]: { lumps: ['DSBAREXP'], gain: 0.98, proc: 'explode' },
});

const SFX_TO_LUMPS = [
  [SFX_BITS.PISTOL, ['DSPISTOL'], 0.88, 'pistol'],
  [SFX_BITS.SHOTGUN, ['DSSHOTGN'], 0.95, 'shotgun'],
  [SFX_BITS.PUNCH, ['DSPUNCH'], 0.85, 'punch'],
  [SFX_BITS.DOOR_OPEN, ['DSDOROPN'], 0.82, 'door_open'],
  [SFX_BITS.DOOR_CLOSE, ['DSDORCLS'], 0.82, 'door_close'],
  [SFX_BITS.LIFT, ['DSPSTART'], 0.8, 'lift_start'],
  [SFX_BITS.SWITCH, ['DSSWTCHN'], 0.85, 'switch'],
  [SFX_BITS.PICKUP, ['DSITEMUP'], 0.85, 'pickup'],
  [SFX_BITS.MONSTER_SIGHT, ['DSPOSIT1', 'DSPOSIT2', 'DSPOSIT3', 'DSBGSIT1'], 0.85, 'monster_sight'],
  [SFX_BITS.MONSTER_PAIN, ['DSPOPAIN', 'DSDMPAIN'], 0.82, 'monster_pain'],
  [SFX_BITS.MONSTER_DEATH, ['DSPODTH1', 'DSPODTH2', 'DSPODTH3', 'DSBGDTH1'], 0.88, 'monster_death'],
  [SFX_BITS.FIREBALL, ['DSFIRSHT'], 0.82, 'fireball'],
  [SFX_BITS.PLAYER_PAIN, ['DSPLPAIN'], 0.9, 'player_pain'],
  [SFX_BITS.BARREL_EXPLODE, ['DSBAREXP'], 0.98, 'explode'],
];

// Ultimate Doom Episode 4 spmus[] track mapping (s_sound.c:218-237)
export const EPISODE4_SPMUS = Object.freeze({
  E4M1: 'D_E3M4',
  E4M2: 'D_E3M2',
  E4M3: 'D_E3M3',
  E4M4: 'D_E1M5',
  E4M5: 'D_E2M7',
  E4M6: 'D_E2M4',
  E4M7: 'D_E2M6',
  E4M8: 'D_E2M5',
  E4M9: 'D_E1M9',
});

const DOOM2_MAP_MUSIC = Object.freeze({
  MAP01: 'D_RUNNIN', MAP02: 'D_STALKS', MAP03: 'D_COUNTD', MAP04: 'D_BETWEE',
  MAP05: 'D_DOOM',   MAP06: 'D_THE_DA', MAP07: 'D_SHAWN',  MAP08: 'D_DDTBLU',
  MAP09: 'D_IN_CIT', MAP10: 'D_DEAD',   MAP11: 'D_STLKS2', MAP12: 'D_THEDA2',
  MAP13: 'D_DOOM2',  MAP14: 'D_DDTBL2', MAP15: 'D_RUNNI2', MAP16: 'D_DEAD2',
  MAP17: 'D_STLKS3', MAP18: 'D_ROMERO', MAP19: 'D_SHAWN2', MAP20: 'D_MESSAG',
  MAP21: 'D_COUNT2', MAP22: 'D_DDTBL3', MAP23: 'D_AMPIE',  MAP24: 'D_THEDA3',
  MAP25: 'D_ADRIAN', MAP26: 'D_MESSG2', MAP27: 'D_ROMER2', MAP28: 'D_TENSE',
  MAP29: 'D_SHAWN3', MAP30: 'D_OPENIN', MAP31: 'D_EVIL',   MAP32: 'D_ULTIMA',
});

export function mapNameToMusicLump(mapName) {
  if (!mapName || typeof mapName !== 'string') return 'D_E1M1';
  const upper = mapName.trim().toUpperCase();
  if (DOOM2_MAP_MUSIC[upper]) return DOOM2_MAP_MUSIC[upper];
  if (EPISODE4_SPMUS[upper]) return EPISODE4_SPMUS[upper];
  if (/^E\dM\d$/.test(upper)) return `D_${upper}`;
  if (upper.startsWith('D_')) return upper;
  return 'D_E1M1';
}

function readU16LE(bytes, off) {
  return bytes[off] | (bytes[off + 1] << 8);
}

function readU32LE(bytes, off) {
  return (bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) >>> 0;
}

function readU16BE(bytes, off) {
  return (bytes[off] << 8) | bytes[off + 1];
}

function readU32BE(bytes, off) {
  return ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0;
}

function readAscii(bytes, off, len) {
  let s = '';
  for (let i = 0; i < len && off + i < bytes.length; i++) {
    const c = bytes[off + i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

/**
 * Extracts all `D_*` music lumps (MUS or MIDI) and `DS*` DMX PCM sound lumps
 * directly from raw IWAD/PWAD `Uint8Array` bytes.
 */
export function parseWadAudioLumps(wadBytes) {
  const music = new Map();
  const sfx = new Map();
  if (!wadBytes || wadBytes.length < 12) {
    return { music, sfx };
  }
  const magic = readAscii(wadBytes, 0, 4);
  if (magic !== 'IWAD' && magic !== 'PWAD') {
    return { music, sfx };
  }
  const numLumps = readU32LE(wadBytes, 4);
  const dirOff = readU32LE(wadBytes, 8);
  if (dirOff + numLumps * 16 > wadBytes.length) {
    return { music, sfx };
  }

  for (let i = 0; i < numLumps; i++) {
    const entry = dirOff + i * 16;
    const fpos = readU32LE(wadBytes, entry);
    const size = readU32LE(wadBytes, entry + 4);
    const name = readAscii(wadBytes, entry + 8, 8).toUpperCase();
    if (size === 0 || fpos + size > wadBytes.length) continue;

    if (name.startsWith('D_') && size >= 16) {
      const m0 = wadBytes[fpos];
      const m1 = wadBytes[fpos + 1];
      const m2 = wadBytes[fpos + 2];
      const m3 = wadBytes[fpos + 3];
      const isMus = m0 === 0x4d && m1 === 0x55 && m2 === 0x53 && m3 === 0x1a; // "MUS\x1a"
      const isMidi = m0 === 0x4d && m1 === 0x54 && m2 === 0x68 && m3 === 0x64; // "MThd"
      if (isMus || isMidi) {
        music.set(name, wadBytes.subarray(fpos, fpos + size));
      }
    } else if (name.startsWith('DS') && size >= 8) {
      const fmt = readU16LE(wadBytes, fpos);
      if (fmt === 3) {
        sfx.set(name, wadBytes.subarray(fpos, fpos + size));
      }
    }
  }
  return { music, sfx };
}

/**
 * Decodes a DOOM DMX 8-bit unsigned PCM lump (`format === 3`).
 * Strips the standard 16-byte DMX pre-pad and post-pad when present.
 */
export function decodeDmxSound(lumpBytes) {
  if (!lumpBytes || lumpBytes.length < 8) return null;
  const format = readU16LE(lumpBytes, 0);
  if (format !== 3) return null;
  const sampleRate = readU16LE(lumpBytes, 2);
  const sampleCount = readU32LE(lumpBytes, 4);
  if (sampleRate < 1000 || sampleRate > 96000 || sampleCount === 0) return null;

  const avail = Math.min(sampleCount, lumpBytes.length - 8);
  let dataStart = 8;
  let len = avail;
  // Standard DMX lumps include 16 silent pre-pad bytes and 16 silent post-pad bytes
  if (avail > 32) {
    dataStart = 8 + 16;
    len = avail - 32;
  }
  const samples = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    samples[i] = (lumpBytes[dataStart + i] - 128) / 128;
  }
  return {
    format,
    sampleRate,
    sampleCount: len,
    rawSampleCount: sampleCount,
    durationSec: len / sampleRate,
    samples,
  };
}

/**
 * Parses a DMX `.MUS` binary lump (`"MUS\x1a"`) at exact 140 Hz tick rate.
 */
export function parseMus(lumpBytes) {
  if (!lumpBytes || lumpBytes.length < 16) {
    throw new Error('MUS lump too short');
  }
  if (
    lumpBytes[0] !== 0x4d ||
    lumpBytes[1] !== 0x55 ||
    lumpBytes[2] !== 0x53 ||
    lumpBytes[3] !== 0x1a
  ) {
    throw new Error('Invalid MUS magic (expected MUS\\x1a)');
  }

  const scoreLen = readU16LE(lumpBytes, 4);
  const scoreStart = readU16LE(lumpBytes, 6);
  const channels = readU16LE(lumpBytes, 8);
  const secChannels = readU16LE(lumpBytes, 10);
  const instrCnt = readU16LE(lumpBytes, 12);
  const dummy = readU16LE(lumpBytes, 14);

  const instruments = [];
  for (let i = 0; i < instrCnt && 16 + i * 2 + 1 < lumpBytes.length; i++) {
    instruments.push(readU16LE(lumpBytes, 16 + i * 2));
  }

  const scoreEnd = Math.min(lumpBytes.length, scoreStart + scoreLen);
  const events = [];
  const lastVol = new Uint8Array(16).fill(127);
  const channelsUsed = new Set();
  const MUS_HZ = 140;

  let pos = scoreStart;
  let tick = 0;
  let noteCount = 0;
  let drumNoteCount = 0;
  let reachedEnd = false;

  while (pos < scoreEnd) {
    const desc = lumpBytes[pos++];
    const hasDelay = (desc & 0x80) !== 0;
    const evType = (desc >> 4) & 0x07;
    const ch = desc & 0x0f;
    const timeSec = tick / MUS_HZ;

    if (evType === 0) {
      // Release Note
      if (pos >= scoreEnd) break;
      const b = lumpBytes[pos++];
      events.push({ timeSec, tick, type: 'noteOff', channel: ch, note: b & 0x7f });
    } else if (evType === 1) {
      // Play Note
      if (pos >= scoreEnd) break;
      const b = lumpBytes[pos++];
      const note = b & 0x7f;
      let vel = lastVol[ch];
      if ((b & 0x80) !== 0) {
        if (pos >= scoreEnd) break;
        vel = lumpBytes[pos++] & 0x7f;
        lastVol[ch] = vel;
      }
      channelsUsed.add(ch);
      noteCount++;
      if (ch === 15) drumNoteCount++;
      events.push({ timeSec, tick, type: 'noteOn', channel: ch, note, velocity: vel });
    } else if (evType === 2) {
      // Pitch Wheel (0..255, 128 = center, ±2 semitones)
      if (pos >= scoreEnd) break;
      const val = lumpBytes[pos++];
      const semitones = ((val - 128) / 128) * 2.0;
      events.push({ timeSec, tick, type: 'pitchWheel', channel: ch, value: val, semitones });
    } else if (evType === 3) {
      // System Event (10 All Sounds Off, 11 All Notes Off, 14 Reset All Controllers)
      if (pos >= scoreEnd) break;
      const sys = lumpBytes[pos++] & 0x7f;
      events.push({ timeSec, tick, type: 'system', channel: ch, controller: sys });
    } else if (evType === 4) {
      // Change Controller (vanilla mus2mid.c:371-376 clamps controller values with bit 7 set to 0x7F)
      if (pos + 1 >= scoreEnd) break;
      const ctrl = lumpBytes[pos++] & 0x7f;
      const rawVal = lumpBytes[pos++];
      const val = (rawVal & 0x80) !== 0 ? 0x7f : rawVal;
      if (ctrl === 0) {
        events.push({ timeSec, tick, type: 'program', channel: ch, patch: val });
      } else {
        events.push({ timeSec, tick, type: 'controller', channel: ch, controller: ctrl, value: val });
      }
    } else if (evType === 5) {
      // End of Measure — no data bytes
    } else if (evType === 6) {
      // End of Score
      reachedEnd = true;
      events.push({ timeSec, tick, type: 'end', channel: ch });
      break;
    } else {
      // Unused (type 7) — skip 1 data byte if present
      if (pos < scoreEnd) pos++;
    }

    if (hasDelay) {
      let delay = 0;
      let guard = 0;
      while (pos < scoreEnd && guard < 8) {
        const b = lumpBytes[pos++];
        delay = (delay << 7) | (b & 0x7f);
        guard++;
        if ((b & 0x80) === 0) break;
      }
      tick += delay;
    }
  }

  return {
    format: 'mus',
    header: { scoreLen, scoreStart, channels, secChannels, instrCnt, dummy },
    instruments,
    events,
    totalTicks: tick,
    durationSec: Math.max(0.1, tick / MUS_HZ),
    channelsUsed: [...channelsUsed].sort((a, b) => a - b),
    noteCount,
    drumNoteCount,
    reachedEnd,
  };
}

/**
 * Parses a Standard MIDI File (`"MThd"`, Format 0 or 1 — used by Freedoom `freedoom1.wad`)
 * into the exact same normalized timed event stream as `parseMus`!
 * MIDI channel 9 (percussion) is normalized to channel 15 to match MUS percussion.
 */
export function parseMidi(lumpBytes) {
  if (!lumpBytes || lumpBytes.length < 14) {
    throw new Error('MIDI lump too short');
  }
  if (readAscii(lumpBytes, 0, 4) !== 'MThd') {
    throw new Error('Invalid MIDI magic (expected MThd)');
  }
  const hdrLen = readU32BE(lumpBytes, 4);
  const smfFormat = readU16BE(lumpBytes, 8);
  const numTracks = readU16BE(lumpBytes, 10);
  const division = readU16BE(lumpBytes, 12);
  const ppqn = (division & 0x8000) ? 120 : Math.max(1, division);

  const rawEvents = [];
  const tempoMap = [{ tick: 0, usPerQuarter: 500000 }]; // 120 BPM default
  let pos = 8 + hdrLen;
  let maxTick = 0;

  function readVlq(bytes, state) {
    let v = 0;
    for (let i = 0; i < 4 && state.pos < state.end; i++) {
      const b = bytes[state.pos++];
      v = (v << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return v;
  }

  function mapMidiCh(ch) {
    // Swap MIDI percussion channel 9 -> 15 and 15 -> 9 so synth uses ch 15 for drums
    if (ch === 9) return 15;
    if (ch === 15) return 9;
    return ch;
  }

  for (let trk = 0; trk < numTracks && pos + 8 <= lumpBytes.length; trk++) {
    const chunkId = readAscii(lumpBytes, pos, 4);
    const chunkLen = readU32BE(lumpBytes, pos + 4);
    pos += 8;
    const trkEnd = Math.min(lumpBytes.length, pos + chunkLen);
    if (chunkId !== 'MTrk') {
      pos = trkEnd;
      continue;
    }

    const st = { pos, end: trkEnd };
    let tick = 0;
    let runningStatus = 0;

    while (st.pos < st.end) {
      const delta = readVlq(lumpBytes, st);
      tick += delta;
      if (tick > maxTick) maxTick = tick;
      if (st.pos >= st.end) break;

      let status = lumpBytes[st.pos];
      if (status >= 0x80) {
        st.pos++;
        if (status < 0xf0) runningStatus = status;
      } else {
        status = runningStatus;
      }
      if (status < 0x80) break;

      if (status === 0xff) {
        // Meta event
        if (st.pos >= st.end) break;
        const metaType = lumpBytes[st.pos++];
        const metaLen = readVlq(lumpBytes, st);
        if (metaType === 0x51 && metaLen === 3 && st.pos + 3 <= st.end) {
          const us = (lumpBytes[st.pos] << 16) | (lumpBytes[st.pos + 1] << 8) | lumpBytes[st.pos + 2];
          if (us > 0) tempoMap.push({ tick, usPerQuarter: us });
        }
        st.pos = Math.min(st.end, st.pos + metaLen);
      } else if (status === 0xf0 || status === 0xf7) {
        // SysEx
        const sysLen = readVlq(lumpBytes, st);
        st.pos = Math.min(st.end, st.pos + sysLen);
      } else {
        const type = status & 0xf0;
        const ch = mapMidiCh(status & 0x0f);
        if (type === 0x80) {
          if (st.pos + 2 > st.end) break;
          const note = lumpBytes[st.pos++] & 0x7f;
          st.pos++; // release vel
          rawEvents.push({ tick, order: rawEvents.length, type: 'noteOff', channel: ch, note });
        } else if (type === 0x90) {
          if (st.pos + 2 > st.end) break;
          const note = lumpBytes[st.pos++] & 0x7f;
          const vel = lumpBytes[st.pos++] & 0x7f;
          if (vel === 0) {
            rawEvents.push({ tick, order: rawEvents.length, type: 'noteOff', channel: ch, note });
          } else {
            rawEvents.push({ tick, order: rawEvents.length, type: 'noteOn', channel: ch, note, velocity: vel });
          }
        } else if (type === 0xa0) {
          st.pos = Math.min(st.end, st.pos + 2);
        } else if (type === 0xb0) {
          if (st.pos + 2 > st.end) break;
          const cc = lumpBytes[st.pos++] & 0x7f;
          const val = lumpBytes[st.pos++] & 0x7f;
          // Map MIDI CCs onto MUS controller indices
          if (cc === 7) rawEvents.push({ tick, order: rawEvents.length, type: 'controller', channel: ch, controller: 3, value: val });
          else if (cc === 10) rawEvents.push({ tick, order: rawEvents.length, type: 'controller', channel: ch, controller: 4, value: val });
          else if (cc === 11) rawEvents.push({ tick, order: rawEvents.length, type: 'controller', channel: ch, controller: 5, value: val });
          else if (cc === 1) rawEvents.push({ tick, order: rawEvents.length, type: 'controller', channel: ch, controller: 2, value: val });
          else if (cc === 64) rawEvents.push({ tick, order: rawEvents.length, type: 'controller', channel: ch, controller: 8, value: val });
          else if (cc === 120) rawEvents.push({ tick, order: rawEvents.length, type: 'system', channel: ch, controller: 10 });
          else if (cc === 123) rawEvents.push({ tick, order: rawEvents.length, type: 'system', channel: ch, controller: 11 });
          else if (cc === 121) rawEvents.push({ tick, order: rawEvents.length, type: 'system', channel: ch, controller: 14 });
        } else if (type === 0xc0) {
          if (st.pos >= st.end) break;
          const patch = lumpBytes[st.pos++] & 0x7f;
          rawEvents.push({ tick, order: rawEvents.length, type: 'program', channel: ch, patch });
        } else if (type === 0xd0) {
          st.pos = Math.min(st.end, st.pos + 1);
        } else if (type === 0xe0) {
          if (st.pos + 2 > st.end) break;
          const lsb = lumpBytes[st.pos++] & 0x7f;
          const msb = lumpBytes[st.pos++] & 0x7f;
          const bend14 = (msb << 7) | lsb; // 0..16383, 8192 center
          const semitones = ((bend14 - 8192) / 8192) * 2.0;
          rawEvents.push({ tick, order: rawEvents.length, type: 'pitchWheel', channel: ch, value: msb << 1, semitones });
        }
      }
    }
    pos = trkEnd;
  }

  rawEvents.sort((a, b) => (a.tick - b.tick) || (a.order - b.order));
  tempoMap.sort((a, b) => a.tick - b.tick);

  // Convert ticks to exact seconds using tempo map
  let tIdx = 0;
  let curTick = 0;
  let curSec = 0;
  let curUsPerQ = 500000;

  function tickToSec(targetTick) {
    while (tIdx + 1 < tempoMap.length && tempoMap[tIdx + 1].tick <= targetTick) {
      const next = tempoMap[tIdx + 1];
      curSec += ((next.tick - curTick) * curUsPerQ) / (ppqn * 1_000_000);
      curTick = next.tick;
      curUsPerQ = next.usPerQuarter;
      tIdx++;
    }
    return curSec + ((targetTick - curTick) * curUsPerQ) / (ppqn * 1_000_000);
  }

  const channelsUsed = new Set();
  const instrumentsSet = new Set();
  let noteCount = 0;
  let drumNoteCount = 0;
  const events = [];

  for (const ev of rawEvents) {
    const timeSec = tickToSec(ev.tick);
    if (ev.type === 'noteOn') {
      channelsUsed.add(ev.channel);
      noteCount++;
      if (ev.channel === 15) drumNoteCount++;
    } else if (ev.type === 'program') {
      instrumentsSet.add(ev.patch);
    }
    events.push({ ...ev, timeSec });
  }

  const totalDur = Math.max(0.1, tickToSec(maxTick));
  events.push({ timeSec: totalDur, tick: maxTick, type: 'end', channel: 0 });

  return {
    format: 'midi',
    header: { smfFormat, numTracks, ppqn },
    instruments: [...instrumentsSet].sort((a, b) => a - b),
    events,
    totalTicks: maxTick,
    durationSec: totalDur,
    channelsUsed: [...channelsUsed].sort((a, b) => a - b),
    noteCount,
    drumNoteCount,
    reachedEnd: true,
  };
}

/**
 * Auto-detects `"MUS\x1a"` vs `"MThd"` and parses into a normalized timed track.
 */
export function parseMusicLump(lumpBytes) {
  if (!lumpBytes || lumpBytes.length < 14) {
    throw new Error('Music lump too short');
  }
  if (lumpBytes[0] === 0x4d && lumpBytes[1] === 0x55 && lumpBytes[2] === 0x53 && lumpBytes[3] === 0x1a) {
    return parseMus(lumpBytes);
  }
  if (lumpBytes[0] === 0x4d && lumpBytes[1] === 0x54 && lumpBytes[2] === 0x68 && lumpBytes[3] === 0x64) {
    return parseMidi(lumpBytes);
  }
  throw new Error('Unsupported music lump format (expected MUS\\x1a or MThd)');
}

function midiNoteToHz(note) {
  return 440 * Math.pow(2, (note - 69) / 12);
}

function makeDistortionCurve(drive = 22) {
  const n = 512;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    // Asymmetric warm tube/OPL2 overdrive curve for crunchy E1M1 power riffs
    curve[i] = Math.tanh(x * drive) * 0.85 + Math.tanh((x + 0.12) * (drive * 0.45)) * 0.15;
  }
  return curve;
}

/**
 * Crunchy OPL2/FM-inspired WebAudio General MIDI Synthesizer & Lookahead Sequencer.
 */
class DoomMusicSequencer {
  constructor(ctx, destination, noiseBuf) {
    this.ctx = ctx;
    this.dest = destination;
    this.noiseBuf = noiseBuf;

    // Dedicated stereo guitar overdrive + cabinet filter bus (makes D_E1M1 guitars crunch!)
    this.guitarIn = ctx.createGain();
    this.guitarIn.channelCount = 2;
    this.guitarIn.channelCountMode = 'explicit';
    this.guitarIn.gain.value = 0.72;
    this.guitarDrive = ctx.createWaveShaper();
    this.guitarDrive.curve = makeDistortionCurve(14);
    this.guitarDrive.oversample = 'none';
    this.guitarCabLow = ctx.createBiquadFilter();
    this.guitarCabLow.type = 'lowpass';
    this.guitarCabLow.frequency.value = 3100;
    this.guitarCabLow.Q.value = 1.1;
    this.guitarCabMid = ctx.createBiquadFilter();
    this.guitarCabMid.type = 'peaking';
    this.guitarCabMid.frequency.value = 1150;
    this.guitarCabMid.Q.value = 1.0;
    this.guitarCabMid.gain.value = 3.5;
    this.guitarOut = ctx.createGain();
    this.guitarOut.gain.value = 0.56;

    this.guitarIn.connect(this.guitarDrive);
    this.guitarDrive.connect(this.guitarCabMid);
    this.guitarCabMid.connect(this.guitarCabLow);
    this.guitarCabLow.connect(this.guitarOut);
    this.guitarOut.connect(this.dest);

    // Clean/bass/synth bus
    this.cleanBus = ctx.createGain();
    this.cleanBus.gain.value = 0.88;
    this.cleanBus.connect(this.dest);

    // Drum punch bus
    this.drumBus = ctx.createGain();
    this.drumBus.gain.value = 0.92;
    this.drumBus.connect(this.dest);

    // Pre-allocated per-channel stereo panners (avoids allocating StereoPannerNode per note!)
    this.chGuitarPanners = [];
    this.chCleanPanners = [];
    for (let i = 0; i < 16; i++) {
      if (ctx.createStereoPanner) {
        const gp = ctx.createStereoPanner();
        gp.connect(this.guitarIn);
        this.chGuitarPanners.push(gp);
        const cp = ctx.createStereoPanner();
        cp.connect(this.cleanBus);
        this.chCleanPanners.push(cp);
      } else {
        this.chGuitarPanners.push(this.guitarIn);
        this.chCleanPanners.push(this.cleanBus);
      }
    }

    this.maxVoices = 24;
    this.voices = [];
    this.channels = this._makeChannels();

    this.track = null;
    this.trackName = null;
    this.playing = false;
    this.timerId = null;
    this.eventIdx = 0;
    this.loopStartTime = 0;
    this.lookaheadSec = 0.35;
    this.scheduleIntervalMs = 40;
    this.lastScheduleMs = 0;
  }

  _makeChannels() {
    const arr = [];
    for (let i = 0; i < 16; i++) {
      arr.push({
        program: 0,
        volume: 100 / 127,
        expression: 1.0,
        pan: 0,
        pitchBendSemitones: 0,
        sustain: false,
      });
    }
    return arr;
  }

  _resetChannelsAt(t = this.ctx.currentTime) {
    this.channels = this._makeChannels();
    for (let i = 0; i < 16; i++) {
      const gp = this.chGuitarPanners[i];
      const cp = this.chCleanPanners[i];
      if (gp && gp.pan) {
        if (typeof gp.pan.cancelScheduledValues === 'function') gp.pan.cancelScheduledValues(t);
        gp.pan.setValueAtTime(0, t);
      }
      if (cp && cp.pan) {
        if (typeof cp.pan.cancelScheduledValues === 'function') cp.pan.cancelScheduledValues(t);
        cp.pan.setValueAtTime(0, t);
      }
    }
  }

  _resetChannels() {
    this._resetChannelsAt(this.ctx.currentTime);
  }

  pump(nowMs) {
    if (!this.playing) return;
    if (nowMs - this.lastScheduleMs >= 30) {
      this._schedule();
    }
  }

  loadAndPlay(track, trackName) {
    this.stop();
    this.track = track;
    this.trackName = trackName;
    if (!track || !track.events || track.events.length === 0) return;
    this.eventIdx = 0;
    this.loopStartTime = this.ctx.currentTime + 0.04;
    this._resetChannelsAt(this.loopStartTime);
    this.playing = true;
    this._schedule();
    this.timerId = setInterval(() => this._schedule(), this.scheduleIntervalMs);
  }

  stop() {
    this.playing = false;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    const now = this.ctx.currentTime;
    for (const v of this.voices) {
      this._killVoiceNow(v, now);
    }
    this.voices.length = 0;
    this._resetChannelsAt(now);
  }

  _schedule() {
    if (!this.playing || !this.track) return;
    this.lastScheduleMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.ctx.state !== 'running') {
      // Hold timeline while suspended/interrupted so we don't fire a storm of catch-up events
      const now = this.ctx.currentTime;
      if (this.eventIdx !== 0 || this.voices.length > 0) {
        this._allNotesOff(now);
        this._resetChannelsAt(now);
      }
      this.loopStartTime = now + 0.06;
      this.eventIdx = 0;
      return;
    }

    const now = this.ctx.currentTime;
    // If tab was backgrounded and loopStartTime fell far behind, re-anchor cleanly
    if (now - (this.loopStartTime + this.track.durationSec) > 0.5) {
      this.loopStartTime = now + 0.06;
      this.eventIdx = 0;
      this._allNotesOff(now);
      this._resetChannelsAt(now);
    }

    const horizon = now + this.lookaheadSec;
    const events = this.track.events;
    let safety = 0;

    while (this.playing && safety < 512) {
      safety++;
      if (this.eventIdx >= events.length) {
        this.loopStartTime += this.track.durationSec;
        this.eventIdx = 0;
        this._allNotesOff(this.loopStartTime);
        this._resetChannelsAt(this.loopStartTime);
        continue;
      }

      const ev = events[this.eventIdx];
      const evTime = this.loopStartTime + ev.timeSec;
      if (evTime > horizon) break;

      this.eventIdx++;
      const t = Math.max(now + 0.005, evTime);

      if (ev.type === 'end') {
        this.loopStartTime += Math.max(0.1, ev.timeSec || this.track.durationSec);
        this.eventIdx = 0;
        this._allNotesOff(t);
        this._resetChannelsAt(t);
        continue;
      }

      this._dispatchEvent(ev, t);
    }

    // Prune dead voices
    if (this.voices.length > 0) {
      let write = 0;
      for (let i = 0; i < this.voices.length; i++) {
        if (this.voices[i].endAt > now) {
          this.voices[write++] = this.voices[i];
        }
      }
      this.voices.length = write;
    }
  }

  _dispatchEvent(ev, t) {
    const ch = this.channels[ev.channel];
    if (!ch) return;

    if (ev.type === 'program') {
      ch.program = ev.patch;
    } else if (ev.type === 'controller') {
      if (ev.controller === 3) ch.volume = ev.value / 127;
      else if (ev.controller === 4) {
        ch.pan = Math.max(-1, Math.min(1, (ev.value - 64) / 64));
        const gp = this.chGuitarPanners[ev.channel];
        const cp = this.chCleanPanners[ev.channel];
        if (gp && gp.pan) gp.pan.setValueAtTime(ch.pan, t);
        if (cp && cp.pan) cp.pan.setValueAtTime(ch.pan, t);
      } else if (ev.controller === 5) ch.expression = ev.value / 127;
      else if (ev.controller === 8) {
        ch.sustain = ev.value >= 64;
        if (!ch.sustain) {
          for (const v of this.voices) {
            if (v.channel === ev.channel && v.sustained) {
              this._releaseVoice(v, t);
            }
          }
        }
      }
    } else if (ev.type === 'pitchWheel') {
      ch.pitchBendSemitones = ev.semitones;
      const ratio = Math.pow(2, ch.pitchBendSemitones / 12);
      for (const v of this.voices) {
        if (v.channel === ev.channel && !v.released) {
          for (const item of v.oscs) {
            try {
              item.osc.frequency.setValueAtTime(item.baseFreq * ratio, t);
            } catch (_) { /* ignore */ }
          }
        }
      }
    } else if (ev.type === 'system') {
      if (ev.controller === 10 || ev.controller === 11) {
        for (const v of this.voices) {
          if (v.channel === ev.channel) this._releaseVoice(v, t, ev.controller === 10 ? 0.01 : 0.04);
        }
      } else if (ev.controller === 14) {
        ch.volume = 100 / 127;
        ch.expression = 1.0;
        ch.pan = 0;
        ch.pitchBendSemitones = 0;
        ch.sustain = false;
        const gp = this.chGuitarPanners[ev.channel];
        const cp = this.chCleanPanners[ev.channel];
        if (gp && gp.pan) gp.pan.setValueAtTime(0, t);
        if (cp && cp.pan) cp.pan.setValueAtTime(0, t);
        for (const v of this.voices) {
          if (v.channel !== ev.channel) continue;
          if (v.sustained) {
            this._releaseVoice(v, t);
          } else if (!v.released) {
            for (const item of v.oscs) {
              try {
                item.osc.frequency.setValueAtTime(item.baseFreq, t);
              } catch (_) { /* ignore */ }
            }
          }
        }
      }
    } else if (ev.type === 'noteOn') {
      if (ev.channel === 15) {
        this._playDrum(ev.note, ev.velocity, ch, t);
      } else {
        this._playNote(ev.channel, ev.note, ev.velocity, ch, t);
      }
    } else if (ev.type === 'noteOff') {
      if (ev.channel === 15) return;
      for (const v of this.voices) {
        if (v.channel === ev.channel && v.note === ev.note && !v.released) {
          if (ch.sustain) {
            v.sustained = true;
          } else {
            this._releaseVoice(v, t);
          }
        }
      }
    }
  }

  _allNotesOff(t) {
    for (const v of this.voices) {
      if (!v.released) this._releaseVoice(v, t, 0.025);
    }
  }

  _holdGainAt(param, t) {
    if (typeof param.cancelAndHoldAtTime === 'function') {
      param.cancelAndHoldAtTime(t);
    } else {
      param.cancelScheduledValues(t);
      param.setValueAtTime(Math.max(0.0001, param.value), t);
    }
  }

  _releaseVoice(v, t, overrideRel = null) {
    if (v.released) return;
    v.released = true;
    const rel = overrideRel !== null ? overrideRel : v.releaseSec;
    const fadeSec = Math.max(0.012, rel);
    try {
      this._holdGainAt(v.env.gain, t);
      v.env.gain.linearRampToValueAtTime(0.0001, t + fadeSec);
      const stopAt = t + fadeSec + 0.015;
      v.endAt = stopAt;
      for (const item of v.oscs) {
        item.osc.stop(stopAt);
      }
    } catch (_) {
      v.endAt = t;
    }
  }

  _killVoiceNow(v, t) {
    v.released = true;
    v.endAt = t + 0.018;
    try {
      this._holdGainAt(v.env.gain, t);
      v.env.gain.linearRampToValueAtTime(0.0001, t + 0.012);
      for (const item of v.oscs) {
        item.osc.stop(t + 0.016);
      }
    } catch (_) { /* ignore */ }
  }

  _stealVoiceIfNeeded(t) {
    if (this.voices.length < this.maxVoices) return;
    // Prefer stealing an already-released voice, else oldest active voice
    let victimIdx = this.voices.findIndex((v) => v.released);
    if (victimIdx < 0) victimIdx = 0;
    const [victim] = this.voices.splice(victimIdx, 1);
    this._killVoiceNow(victim, t);
  }

  _getPatchSpec(prog) {
    // 29-31: Overdriven / Distortion / Harmonics Electric Guitar (signature D_E1M1!)
    if (prog >= 29 && prog <= 31) {
      return {
        bus: 'guitar',
        osc1: 'sawtooth',
        osc2: 'square',
        detune2: 6,
        ratio2: prog === 31 ? 2.0 : 1.0,
        mix2: 0.55,
        attack: 0.004,
        decay: 0.16,
        sustain: 0.68,
        release: 0.06,
        filterHz: prog === 30 ? 3600 : 2800,
        filterPeakHz: 5200,
        gainScale: 0.24,
      };
    }
    // 24-28: Acoustic / Clean / Muted Guitars
    if (prog >= 24 && prog <= 28) {
      return {
        bus: prog === 28 ? 'guitar' : 'clean',
        osc1: 'sawtooth',
        osc2: 'triangle',
        detune2: 4,
        ratio2: 1.0,
        mix2: 0.5,
        attack: 0.005,
        decay: prog === 28 ? 0.09 : 0.22,
        sustain: prog === 28 ? 0.25 : 0.45,
        release: 0.08,
        filterHz: 2200,
        filterPeakHz: 3800,
        gainScale: 0.2,
      };
    }
    // 32-39: Electric / Picked / Slap / Synth Bass
    if (prog >= 32 && prog <= 39) {
      return {
        bus: 'clean',
        osc1: 'sawtooth',
        osc2: 'triangle',
        detune2: -4,
        ratio2: 1.0,
        mix2: 0.78,
        attack: 0.004,
        decay: 0.14,
        sustain: 0.66,
        release: 0.055,
        filterHz: 760,
        filterPeakHz: 2200,
        gainScale: 0.36,
      };
    }
    // 16-23: Organ
    if (prog >= 16 && prog <= 23) {
      return {
        bus: 'clean',
        osc1: 'square',
        osc2: 'sine',
        detune2: 3,
        ratio2: 2.0,
        mix2: 0.45,
        attack: 0.008,
        decay: 0.08,
        sustain: 0.82,
        release: 0.07,
        filterHz: 2600,
        filterPeakHz: 3200,
        gainScale: 0.18,
      };
    }
    // 40-55: Strings / Choir / Ensemble
    if (prog >= 40 && prog <= 55) {
      return {
        bus: 'clean',
        osc1: 'sawtooth',
        osc2: 'sawtooth',
        detune2: 9,
        ratio2: 1.0,
        mix2: 0.65,
        attack: 0.055,
        decay: 0.2,
        sustain: 0.75,
        release: 0.2,
        filterHz: 1900,
        filterPeakHz: 2500,
        gainScale: 0.16,
      };
    }
    // 56-79: Brass / Reed / Pipe
    if (prog >= 56 && prog <= 79) {
      return {
        bus: 'clean',
        osc1: 'sawtooth',
        osc2: 'square',
        detune2: 5,
        ratio2: 1.0,
        mix2: 0.38,
        attack: 0.018,
        decay: 0.15,
        sustain: 0.72,
        release: 0.09,
        filterHz: 2000,
        filterPeakHz: 4200,
        gainScale: 0.2,
      };
    }
    // 80-87: Synth Lead
    if (prog >= 80 && prog <= 87) {
      return {
        bus: 'clean',
        osc1: 'sawtooth',
        osc2: 'square',
        detune2: 7,
        ratio2: 1.0,
        mix2: 0.5,
        attack: 0.006,
        decay: 0.12,
        sustain: 0.74,
        release: 0.08,
        filterHz: 3000,
        filterPeakHz: 4800,
        gainScale: 0.2,
      };
    }
    // 88-103: Synth Pad / FX
    if (prog >= 88 && prog <= 103) {
      return {
        bus: 'clean',
        osc1: 'triangle',
        osc2: 'sawtooth',
        detune2: 11,
        ratio2: 0.5,
        mix2: 0.45,
        attack: 0.08,
        decay: 0.3,
        sustain: 0.7,
        release: 0.28,
        filterHz: 1500,
        filterPeakHz: 2200,
        gainScale: 0.17,
      };
    }
    // 0-15 & 104-127: Piano / Bell / Plucked / Misc
    return {
      bus: 'clean',
      osc1: 'triangle',
      osc2: 'sawtooth',
      detune2: 4,
      ratio2: prog >= 8 && prog <= 15 ? 3.0 : 2.0,
      mix2: 0.32,
      attack: 0.005,
      decay: 0.28,
      sustain: 0.32,
      release: 0.12,
      filterHz: 2400,
      filterPeakHz: 4200,
      gainScale: 0.21,
    };
  }

  _playNote(channel, note, velocity, ch, t) {
    // Re-trigger same note on same channel cleanly
    for (const v of this.voices) {
      if (v.channel === channel && v.note === note && !v.released) {
        this._releaseVoice(v, t, 0.012);
      }
    }
    this._stealVoiceIfNeeded(t);

    const spec = this._getPatchSpec(ch.program);
    const velNorm = Math.max(0.05, velocity / 127);
    const amp = Math.min(0.45, velNorm * ch.volume * ch.expression * spec.gainScale);
    if (amp <= 0.001) return;

    const baseFreq = midiNoteToHz(note);
    const bendRatio = Math.pow(2, ch.pitchBendSemitones / 12);

    const osc1 = this.ctx.createOscillator();
    osc1.type = spec.osc1;
    osc1.frequency.setValueAtTime(baseFreq * bendRatio, t);

    const osc2 = this.ctx.createOscillator();
    osc2.type = spec.osc2;
    const baseFreq2 = baseFreq * spec.ratio2;
    osc2.frequency.setValueAtTime(baseFreq2 * bendRatio, t);
    osc2.detune.setValueAtTime(spec.detune2, t);

    const g2 = this.ctx.createGain();
    g2.gain.value = spec.mix2;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + spec.attack);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp * spec.sustain), t + spec.attack + spec.decay);

    let filt = null;
    if (spec.bus === 'guitar') {
      // Guitar bus already has shared cabinet mid/lowpass filters — skip redundant per-note BiquadFilter
      osc1.connect(env);
      osc2.connect(g2);
      g2.connect(env);
    } else {
      filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(spec.filterPeakHz, t);
      filt.frequency.exponentialRampToValueAtTime(Math.max(120, spec.filterHz), t + spec.decay);
      filt.Q.value = 0.8;
      osc1.connect(filt);
      osc2.connect(g2);
      g2.connect(filt);
      filt.connect(env);
    }

    const targetBus = spec.bus === 'guitar' ? this.chGuitarPanners[channel] : this.chCleanPanners[channel];
    env.connect(targetBus);

    // Disconnect dead voice nodes immediately on end so the audio thread stays lean
    osc1.onended = () => {
      try {
        osc1.disconnect();
        osc2.disconnect();
        g2.disconnect();
        if (filt) filt.disconnect();
        env.disconnect();
      } catch (_) { /* ignore */ }
    };

    const maxDur = 6.0;
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + maxDur);
    osc2.stop(t + maxDur);

    this.voices.push({
      channel,
      note,
      env,
      oscs: [
        { osc: osc1, baseFreq },
        { osc: osc2, baseFreq: baseFreq2 },
      ],
      releaseSec: spec.release,
      released: false,
      sustained: false,
      endAt: t + maxDur,
    });
  }

  _playDrum(note, velocity, ch, t) {
    const gain = Math.min(0.85, (velocity / 127) * ch.volume * ch.expression * 0.72);
    if (gain <= 0.002) return;

    // Bass / Kick Drum (35, 36)
    if (note === 35 || note === 36) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(148, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.095);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain * 1.15, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(g);
      g.connect(this.drumBus);
      osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} };
      osc.start(t);
      osc.stop(t + 0.18);
      // Punchy beater click
      this._drumNoise(t, 0.018, 'bandpass', 1800, 1.2, gain * 0.25);
      return;
    }

    // Acoustic / Electric Snare (38, 40)
    if (note === 38 || note === 40) {
      this._drumNoise(t, 0.16, 'bandpass', 1950, 0.75, gain * 0.85);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(195, t);
      osc.frequency.exponentialRampToValueAtTime(115, t + 0.07);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain * 0.65, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      osc.connect(g);
      g.connect(this.drumBus);
      osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} };
      osc.start(t);
      osc.stop(t + 0.13);
      return;
    }

    // Closed / Pedal / Open Hi-Hat (42, 44, 46)
    if (note === 42 || note === 44 || note === 46) {
      const dur = note === 46 ? 0.26 : (note === 44 ? 0.07 : 0.045);
      this._drumNoise(t, dur, 'highpass', 6800, 0.9, gain * 0.48);
      return;
    }

    // Toms (41, 43, 45, 47, 48, 50)
    if (note === 41 || note === 43 || note === 45 || note === 47 || note === 48 || note === 50) {
      const pitchMap = { 41: 92, 43: 112, 45: 135, 47: 160, 48: 185, 50: 215 };
      const f0 = pitchMap[note] || 130;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.58, t + 0.18);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain * 0.85, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(g);
      g.connect(this.drumBus);
      osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} };
      osc.start(t);
      osc.stop(t + 0.24);
      return;
    }

    // Crash / Ride / Splash / China Cymbals (49, 51, 52, 53, 55, 57, 59)
    if (note === 49 || note === 51 || note === 52 || note === 53 || note === 55 || note === 57 || note === 59) {
      const isRide = note === 51 || note === 53 || note === 59;
      const dur = isRide ? 0.34 : 0.72;
      const freq = isRide ? 5600 : 4200;
      this._drumNoise(t, dur, 'highpass', freq, 0.7, gain * (isRide ? 0.34 : 0.52));
      return;
    }

    // Side stick / Hand clap / Cowbell / Other percussion
    if (note === 37 || note === 39) {
      this._drumNoise(t, 0.08, 'bandpass', 1500, 1.8, gain * 0.55);
      return;
    }
    this._drumNoise(t, 0.06, 'bandpass', 2400 + (note % 12) * 200, 1.5, gain * 0.35);
  }

  _drumNoise(t, dur, filterType, freq, q, gainPeak) {
    if (!this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.setValueAtTime(freq, t);
    filt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gainPeak), t + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.drumBus);
    src.onended = () => { try { src.disconnect(); filt.disconnect(); g.disconnect(); } catch (_) {} };
    src.start(t);
    src.stop(t + dur + 0.02);
  }
}

/**
 * Full DOOM Audio Controller:
 * - Authentic WAD `.MUS` / MIDI music playback via OPL2/FM WebAudio GM synth
 * - Authentic WAD DMX `DS*` PCM SFX playback (with procedural fallback for `demo.wad`)
 * - Independent Music (`N`) and SFX (`M`) toggles
 */
export class DoomAudio {
  constructor(options = {}) {
    this._contextFactory = options.contextFactory || null;
    this.onStateChange = options.onStateChange || null;
    this.ctx = null;
    this.masterComp = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.noiseBuf = null;
    this.sequencer = null;

    this.sfxMuted = false;
    this.musicMuted = false;
    this.unlocked = false;

    this.sfxDebounceMs = options.sfxDebounceMs ?? 30;
    this.maxSfxVoices = options.maxSfxVoices ?? 16;
    this._lastSfxTime = new Map();
    this._activeSfxVoices = [];
    this._originVoices = new Map();

    this.musicLumps = new Map();
    this.parsedTracks = new Map();
    this.sfxRawLumps = new Map();
    this.sfxDecoded = new Map();
    this.sfxBuffers = new Map();

    this.currentMap = null;
    this.currentTrackName = null;
    this._rng = 0x9e3779b9;
  }

  // Backward-compatible property alias
  get muted() {
    return this.sfxMuted;
  }

  isUnlocked() {
    return this.unlocked && this.ctx !== null && this.ctx.state === 'running';
  }

  getCurrentTrackName() {
    return this.currentTrackName;
  }

  getStats() {
    return {
      musicLumps: this.musicLumps.size,
      sfxLumps: this.sfxRawLumps.size,
      currentTrack: this.currentTrackName,
    };
  }

  loadWad(wadBytes) {
    if (this.sequencer) {
      this.sequencer.stop();
    }
    this._stopAllOriginSounds();
    this._lastSfxTime.clear();
    this.musicLumps.clear();
    this.parsedTracks.clear();
    this.sfxRawLumps.clear();
    this.sfxDecoded.clear();
    this.sfxBuffers.clear();
    this.currentTrackName = null;

    if (wadBytes && wadBytes.length >= 12) {
      const { music, sfx } = parseWadAudioLumps(wadBytes);
      for (const [k, v] of music) this.musicLumps.set(k, v);
      for (const [k, v] of sfx) this.sfxRawLumps.set(k, v);
    }

    if (this.currentMap) {
      const m = this.currentMap;
      this.currentMap = null;
      this.setMap(m);
    }
  }

  /** Overlays a PWAD's music & DMX SFX lumps on top of the active IWAD (last-wins). */
  overlayWad(pwadBytes) {
    if (!pwadBytes || pwadBytes.length < 12) return { musicAdded: 0, sfxAdded: 0 };
    const { music, sfx } = parseWadAudioLumps(pwadBytes);
    let currentTrackReplaced = false;
    for (const [k, v] of music) {
      this.musicLumps.set(k, v);
      this.parsedTracks.delete(k);
      if (k === this.currentTrackName) currentTrackReplaced = true;
    }
    for (const [k, v] of sfx) {
      this.sfxRawLumps.set(k, v);
      this.sfxDecoded.delete(k);
      this.sfxBuffers.delete(k);
    }
    if (currentTrackReplaced && this.currentMap) {
      const m = this.currentMap;
      this.currentTrackName = null;
      this._startTrackForMap(m);
    }
    return { musicAdded: music.size, sfxAdded: sfx.size };
  }

  _handleContextStateChange() {
    if (!this.ctx) return;
    const st = this.ctx.state;
    if (st === 'running') {
      this.unlocked = true;
      this._ensureMusicPlaying();
    } else if (st === 'interrupted') {
      // Safari / macOS audio interruption (sleep/wake, AirPods switch, background tab)
      if (this.unlocked && typeof this.ctx.resume === 'function') {
        this.ctx.resume().then(() => {
          if (this.ctx && this.ctx.state === 'running') {
            this.unlocked = true;
            this._ensureMusicPlaying();
          }
          if (typeof this.onStateChange === 'function') this.onStateChange(this.ctx?.state || st);
        }).catch(() => {});
      }
    }
    if (typeof this.onStateChange === 'function') {
      this.onStateChange(st);
    }
  }

  unlock() {
    if (!this.ctx) {
      if (this._contextFactory) {
        this.ctx = this._contextFactory();
      } else {
        const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
        if (!AC) return false;
        try {
          // 'playback' gives CoreAudio/OS mixer a deeper glitch-free buffer (~10-20ms)
          // preventing underrun crackles under light/moderate load
          this.ctx = new AC({ latencyHint: 'playback' });
        } catch (_) {
          this.ctx = new AC();
        }
      }

      if (typeof this.ctx.addEventListener === 'function') {
        this.ctx.addEventListener('statechange', () => this._handleContextStateChange());
      } else {
        this.ctx.onstatechange = () => this._handleContextStateChange();
      }

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 10;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      comp.connect(this.ctx.destination);
      this.masterComp = comp;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxMuted ? 0 : 0.62;
      this.sfxGain.connect(comp);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicMuted ? 0 : 0.36;
      this.musicGain.connect(comp);

      // Shared white noise buffer for drums and procedural SFX fallback
      const len = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let seed = 0x12345678;
      for (let i = 0; i < len; i++) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        data[i] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
      }
      this.noiseBuf = buf;
      this.sequencer = new DoomMusicSequencer(this.ctx, this.musicGain, this.noiseBuf);
    }

    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      this.ctx.resume().then(() => {
        if (this.ctx && this.ctx.state === 'running') {
          this.unlocked = true;
          this._ensureMusicPlaying();
        }
        if (typeof this.onStateChange === 'function') this.onStateChange(this.ctx?.state || 'running');
      }).catch(() => {});
    } else if (this.ctx.state === 'running') {
      this.unlocked = true;
      this._ensureMusicPlaying();
    }
    return true;
  }

  setMap(mapName) {
    if (!mapName) return;
    const upper = mapName.trim().toUpperCase();
    if (this.currentMap === upper && this.sequencer && this.sequencer.playing) return;
    this.currentMap = upper;
    this._startTrackForMap(upper);
  }

  _resolveTrackLump(mapName) {
    const primary = mapNameToMusicLump(mapName);
    if (this.musicLumps.has(primary)) return primary;
    if (this.musicLumps.has('D_E1M1')) return 'D_E1M1';
    if (this.musicLumps.has('D_RUNNIN')) return 'D_RUNNIN';
    const first = this.musicLumps.keys().next();
    return first.done ? null : first.value;
  }

  _getParsedTrack(lumpName) {
    if (!lumpName) return null;
    if (this.parsedTracks.has(lumpName)) return this.parsedTracks.get(lumpName);
    const bytes = this.musicLumps.get(lumpName);
    if (!bytes) return null;
    try {
      const parsed = parseMusicLump(bytes);
      this.parsedTracks.set(lumpName, parsed);
      return parsed;
    } catch (_) {
      return null;
    }
  }

  _startTrackForMap(mapName) {
    const lumpName = this._resolveTrackLump(mapName);
    if (!lumpName) {
      this.currentTrackName = null;
      if (this.sequencer) this.sequencer.stop();
      return;
    }
    if (lumpName === this.currentTrackName && this.sequencer && this.sequencer.playing) {
      return;
    }
    this.currentTrackName = lumpName;
    if (!this.sequencer || this.musicMuted || !this.ctx || this.ctx.state !== 'running') {
      return;
    }
    const track = this._getParsedTrack(lumpName);
    if (track) {
      this.sequencer.loadAndPlay(track, lumpName);
    }
  }

  _ensureMusicPlaying() {
    if (this.musicMuted || !this.sequencer || !this.ctx || this.ctx.state !== 'running') return;
    if (this.sequencer.playing) return;
    const map = this.currentMap || 'E1M1';
    const lumpName = this._resolveTrackLump(map);
    if (!lumpName) return;
    this.currentTrackName = lumpName;
    const track = this._getParsedTrack(lumpName);
    if (track) {
      this.sequencer.loadAndPlay(track, lumpName);
    }
  }

  setSfxMuted(muted) {
    this.sfxMuted = !!muted;
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxMuted ? 0 : 0.62, this.ctx.currentTime, 0.01);
    }
  }

  toggleSfxMute() {
    this.setSfxMuted(!this.sfxMuted);
    return this.sfxMuted;
  }

  // Backward-compatible aliases
  setMuted(muted) { this.setSfxMuted(muted); }
  toggleMute() { return this.toggleSfxMute(); }

  setMusicMuted(muted) {
    this.musicMuted = !!muted;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(this.musicMuted ? 0 : 0.36, this.ctx.currentTime, 0.015);
    }
    if (this.musicMuted) {
      if (this.sequencer) this.sequencer.stop();
    } else {
      this._ensureMusicPlaying();
    }
  }

  toggleMusicMute() {
    this.setMusicMuted(!this.musicMuted);
    return this.musicMuted;
  }

  _nextRand() {
    let x = this._rng | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this._rng = x;
    return x >>> 0;
  }

  _getSfxBuffer(lumpName) {
    if (!this.ctx) return null;
    if (this.sfxBuffers.has(lumpName)) return this.sfxBuffers.get(lumpName);
    const raw = this.sfxRawLumps.get(lumpName);
    if (!raw) return null;
    let decoded = this.sfxDecoded.get(lumpName);
    if (!decoded) {
      decoded = decodeDmxSound(raw);
      if (!decoded) return null;
      this.sfxDecoded.set(lumpName, decoded);
    }
    const buf = this.ctx.createBuffer(1, decoded.samples.length, decoded.sampleRate);
    buf.copyToChannel(decoded.samples, 0);
    this.sfxBuffers.set(lumpName, buf);
    return buf;
  }

  pump(nowMs) {
    if (this.sequencer && this.unlocked && !this.musicMuted) {
      this.sequencer.pump(nowMs);
    }
  }

  _stopAllOriginSounds() {
    if (this._originVoices.size === 0) return;
    const now = this.ctx ? this.ctx.currentTime : 0;
    for (const voice of this._originVoices.values()) {
      if (voice && !voice.ended) {
        voice.ended = true;
        try { voice.kill(now, 0.006); } catch (_) { /* ignore */ }
      }
    }
    this._originVoices.clear();
  }

  _stopOriginSound(origin, now) {
    if (!origin) return;
    const prev = this._originVoices.get(origin);
    if (prev && !prev.ended) {
      prev.ended = true;
      try {
        prev.kill(now, 0.006);
      } catch (_) { /* ignore */ }
    }
    this._originVoices.delete(origin);
  }

  _pruneSfxVoices(now) {
    if (this._activeSfxVoices.length === 0) return;
    let write = 0;
    for (let i = 0; i < this._activeSfxVoices.length; i++) {
      const v = this._activeSfxVoices[i];
      if (!v.ended && v.stopAt > now) {
        this._activeSfxVoices[write++] = v;
      } else if (v.origin && this._originVoices.get(v.origin) === v) {
        this._originVoices.delete(v.origin);
      }
    }
    this._activeSfxVoices.length = write;
  }

  _stealSfxVoiceIfNeeded(now) {
    this._pruneSfxVoices(now);
    while (this._activeSfxVoices.length >= this.maxSfxVoices) {
      const victim = this._activeSfxVoices.shift();
      if (victim && !victim.ended) {
        victim.ended = true;
        if (victim.origin && this._originVoices.get(victim.origin) === victim) {
          this._originVoices.delete(victim.origin);
        }
        try {
          victim.kill(now, 0.006);
        } catch (_) { /* ignore */ }
      }
    }
  }

  _connectSpatialOut(node, panVal, now) {
    let panner = null;
    if (typeof this.ctx.createStereoPanner === 'function') {
      panner = this.ctx.createStereoPanner();
      if (panner.pan) {
        panner.pan.value = panVal;
        if (typeof panner.pan.setValueAtTime === 'function') {
          panner.pan.setValueAtTime(panVal, now);
        }
      }
      node.connect(panner);
      panner.connect(this.sfxGain);
    } else {
      node.connect(this.sfxGain);
    }
    return panner;
  }

  _playWadSfx(candidates, volume = 0.85, pan = 0, origin = 0, preferFirst = false, noPitchOverride = false) {
    let chosen = null;
    if (preferFirst) {
      for (const name of candidates) {
        if (this.sfxRawLumps.has(name)) {
          chosen = name;
          break;
        }
      }
    } else {
      const available = candidates.filter((name) => this.sfxRawLumps.has(name));
      if (available.length > 0) {
        chosen = available[this._nextRand() % available.length];
      }
    }
    if (!chosen) return false;
    const buf = this._getSfxBuffer(chosen);
    if (!buf) return false;

    const now = this.ctx.currentTime;
    if (origin > 0) {
      this._stopOriginSound(origin, now);
    }
    this._stealSfxVoiceIfNeeded(now);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    // Vanilla s_sound.c: no random pitch shift for DSITEMUP / DSWPNUP / DSTINK
    const noPitch = noPitchOverride || NO_PITCH_SHIFT_LUMPS.has(chosen);
    const rate = noPitch ? 1.0 : (0.96 + (this._nextRand() % 80) / 1000);
    src.playbackRate.value = rate;

    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    const panVal = Math.max(-1, Math.min(1, pan || 0));
    const panner = this._connectSpatialOut(g, panVal, now);

    const dur = (typeof buf.duration === 'number' && buf.duration > 0)
      ? buf.duration / rate
      : 0.5;
    const voice = {
      origin,
      lump: chosen,
      stopAt: now + dur + 0.02,
      ended: false,
      kill: (t, fadeSec = 0.006) => {
        try {
          if (typeof g.gain.cancelAndHoldAtTime === 'function') g.gain.cancelAndHoldAtTime(t);
          else g.gain.cancelScheduledValues(t);
          g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
          g.gain.linearRampToValueAtTime(0.0001, t + fadeSec);
          src.stop(t + fadeSec + 0.002);
        } catch (_) { /* ignore */ }
      },
    };
    this._activeSfxVoices.push(voice);
    if (origin > 0) {
      this._originVoices.set(origin, voice);
    }

    src.onended = () => {
      voice.ended = true;
      if (origin > 0 && this._originVoices.get(origin) === voice) {
        this._originVoices.delete(origin);
      }
      try {
        src.disconnect();
        g.disconnect();
        if (panner) panner.disconnect();
      } catch (_) {}
    };
    src.start(now);
    return true;
  }

  // Procedural fallback for demo.wad (which has no DS* lumps)
  _tone(type, f0, f1, dur, gainPeak = 0.25, delay = 0, group = null) {
    if (!this.ctx || !this.sfxGain) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(group ? group.bus : this.sfxGain);
    osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} };
    osc.start(t);
    const stopAt = t + dur + 0.02;
    osc.stop(stopAt);
    if (group) {
      if (stopAt > group.stopAt) group.stopAt = stopAt;
      group.nodes.push({ src: osc, gain: g });
    }
  }

  _noise(dur, filterType, f0, f1, gainPeak = 0.35, q = 1.0, delay = 0, group = null) {
    if (!this.ctx || !this.sfxGain || !this.noiseBuf) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType;
    filt.Q.value = q;
    filt.frequency.setValueAtTime(Math.max(40, f0), t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(group ? group.bus : this.sfxGain);
    src.onended = () => { try { src.disconnect(); filt.disconnect(); g.disconnect(); } catch (_) {} };
    src.start(t);
    const stopAt = t + dur + 0.02;
    src.stop(stopAt);
    if (group) {
      if (stopAt > group.stopAt) group.stopAt = stopAt;
      group.nodes.push({ src, gain: g });
    }
  }

  _playProceduralKind(kind, volume = 1.0, pan = 0, origin = 0) {
    const now = this.ctx.currentTime;
    if (origin > 0) {
      this._stopOriginSound(origin, now);
    }
    this._stealSfxVoiceIfNeeded(now);

    const bus = this.ctx.createGain();
    bus.gain.value = Math.max(0.0001, Math.min(1.5, volume));
    const panVal = Math.max(-1, Math.min(1, pan || 0));
    const panner = this._connectSpatialOut(bus, panVal, now);

    const group = {
      origin,
      bus,
      panner,
      stopAt: now + 0.1,
      ended: false,
      nodes: [],
      kill: (t, fadeSec = 0.006) => {
        try {
          if (typeof bus.gain.cancelAndHoldAtTime === 'function') bus.gain.cancelAndHoldAtTime(t);
          else bus.gain.cancelScheduledValues(t);
          bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), t);
          bus.gain.linearRampToValueAtTime(0.0001, t + fadeSec);
        } catch (_) { /* ignore */ }
        for (const item of group.nodes) {
          try {
            item.src.stop(t + fadeSec + 0.002);
          } catch (_) { /* ignore */ }
        }
      },
    };
    switch (kind) {
      case 'pistol':
        this._noise(0.11, 'bandpass', 1800, 420, 0.45, 0.8, 0, group);
        this._tone('square', 360, 75, 0.09, 0.22, 0, group);
        break;
      case 'shotgun':
        this._noise(0.24, 'lowpass', 1600, 220, 0.6, 0.7, 0, group);
        this._tone('triangle', 145, 36, 0.22, 0.4, 0, group);
        this._noise(0.06, 'bandpass', 2400, 900, 0.16, 2.0, 0.28, group);
        break;
      case 'punch':
        this._tone('triangle', 150, 42, 0.09, 0.35, 0, group);
        this._noise(0.06, 'lowpass', 500, 120, 0.25, 1.0, 0, group);
        break;
      case 'sawup':
        this._tone('sawtooth', 75, 145, 0.22, 0.22, 0, group);
        this._noise(0.2, 'bandpass', 420, 880, 0.18, 1.4, 0, group);
        break;
      case 'sawhit':
        this._tone('sawtooth', 140, 98, 0.14, 0.28, 0, group);
        this._noise(0.14, 'bandpass', 950, 380, 0.28, 1.2, 0, group);
        break;
      case 'rlaunc':
        this._noise(0.28, 'bandpass', 1100, 260, 0.48, 0.9, 0, group);
        this._tone('sawtooth', 260, 72, 0.24, 0.32, 0, group);
        break;
      case 'plasma':
        this._tone('sawtooth', 980, 220, 0.11, 0.28, 0, group);
        this._tone('square', 1420, 340, 0.08, 0.16, 0, group);
        break;
      case 'bfg':
        this._tone('sawtooth', 120, 460, 0.38, 0.32, 0, group);
        this._noise(0.32, 'lowpass', 1500, 160, 0.52, 0.8, 0.22, group);
        this._tone('triangle', 180, 32, 0.38, 0.42, 0.22, group);
        break;
      case 'door_open':
        this._tone('sawtooth', 72, 128, 0.3, 0.16, 0, group);
        this._noise(0.28, 'bandpass', 300, 520, 0.14, 1.8, 0, group);
        break;
      case 'door_close':
        this._tone('sawtooth', 120, 52, 0.26, 0.18, 0, group);
        this._noise(0.12, 'lowpass', 360, 90, 0.22, 1.0, 0.18, group);
        break;
      case 'lift_start':
        this._tone('triangle', 64, 96, 0.18, 0.18, 0, group);
        this._tone('triangle', 96, 62, 0.18, 0.16, 0.18, group);
        break;
      case 'lift_stop':
        this._tone('triangle', 96, 42, 0.14, 0.24, 0, group);
        this._noise(0.08, 'lowpass', 320, 90, 0.18, 1.0, 0, group);
        break;
      case 'switch':
        this._tone('square', 640, 220, 0.06, 0.22, 0, group);
        this._noise(0.04, 'highpass', 1600, 2600, 0.14, 1.0, 0, group);
        break;
      case 'pickup':
        this._tone('square', 523.25, 523.25, 0.055, 0.16, 0, group);
        this._tone('square', 659.25, 659.25, 0.055, 0.16, 0.055, group);
        this._tone('square', 783.99, 1046.5, 0.09, 0.18, 0.11, group);
        break;
      case 'wpnup':
        this._tone('square', 330, 440, 0.07, 0.18, 0, group);
        this._tone('square', 554.37, 880, 0.11, 0.2, 0.07, group);
        break;
      case 'oof':
        this._tone('triangle', 120, 62, 0.11, 0.28, 0, group);
        this._noise(0.06, 'lowpass', 340, 120, 0.16, 1.0, 0, group);
        break;
      case 'teleport':
        this._tone('sine', 240, 1320, 0.26, 0.24, 0, group);
        this._noise(0.26, 'bandpass', 1800, 420, 0.26, 2.2, 0.04, group);
        break;
      case 'player_pain':
        this._tone('sawtooth', 210, 88, 0.17, 0.3, 0, group);
        this._noise(0.11, 'lowpass', 700, 180, 0.25, 1.0, 0, group);
        break;
      case 'player_death':
        this._tone('sawtooth', 240, 52, 0.45, 0.32, 0, group);
        this._noise(0.32, 'lowpass', 820, 120, 0.26, 0.9, 0.05, group);
        break;
      case 'monster_sight':
        this._tone('sawtooth', 105, 168, 0.12, 0.22, 0, group);
        this._tone('sawtooth', 168, 76, 0.18, 0.2, 0.11, group);
        break;
      case 'imp_sight':
        this._tone('sawtooth', 210, 340, 0.11, 0.2, 0, group);
        this._tone('sawtooth', 320, 140, 0.16, 0.18, 0.1, group);
        break;
      case 'demon_sight':
        this._tone('sawtooth', 92, 132, 0.18, 0.26, 0, group);
        this._tone('sawtooth', 125, 58, 0.2, 0.24, 0.14, group);
        break;
      case 'demon_bite':
        this._noise(0.11, 'bandpass', 1100, 320, 0.34, 1.2, 0, group);
        this._tone('sawtooth', 170, 68, 0.12, 0.24, 0, group);
        break;
      case 'demon_pain':
        this._tone('sawtooth', 160, 74, 0.16, 0.24, 0, group);
        break;
      case 'demon_death':
        this._tone('sawtooth', 140, 36, 0.42, 0.28, 0, group);
        this._noise(0.28, 'lowpass', 520, 110, 0.22, 1.0, 0.04, group);
        break;
      case 'caco_sight':
        this._tone('sawtooth', 280, 160, 0.24, 0.26, 0, group);
        this._noise(0.18, 'bandpass', 920, 360, 0.2, 1.4, 0.03, group);
        break;
      case 'baron_sight':
        this._tone('sawtooth', 95, 190, 0.22, 0.34, 0, group);
        this._tone('sawtooth', 180, 62, 0.3, 0.32, 0.16, group);
        break;
      case 'baron_death':
        this._tone('sawtooth', 130, 32, 0.56, 0.36, 0, group);
        this._noise(0.38, 'lowpass', 620, 90, 0.28, 0.8, 0.06, group);
        break;
      case 'skl_atk':
        this._tone('sawtooth', 420, 190, 0.24, 0.24, 0, group);
        this._noise(0.22, 'bandpass', 1500, 480, 0.22, 1.5, 0, group);
        break;
      case 'monster_pain':
        this._tone('sawtooth', 240, 115, 0.13, 0.22, 0, group);
        break;
      case 'monster_death':
        this._tone('sawtooth', 185, 44, 0.36, 0.26, 0, group);
        this._noise(0.24, 'bandpass', 600, 160, 0.18, 1.2, 0.06, group);
        break;
      case 'fireball':
        this._noise(0.22, 'bandpass', 1400, 280, 0.32, 1.5, 0, group);
        this._tone('sine', 340, 130, 0.18, 0.18, 0, group);
        break;
      case 'firexpl':
        this._noise(0.22, 'lowpass', 1200, 160, 0.42, 0.9, 0, group);
        this._tone('triangle', 140, 38, 0.18, 0.28, 0, group);
        break;
      case 'explode':
        this._noise(0.52, 'lowpass', 1100, 95, 0.72, 0.6, 0, group);
        this._tone('triangle', 110, 24, 0.45, 0.5, 0, group);
        break;
    }
    if (group.nodes.length > 0) {
      this._activeSfxVoices.push(group);
      if (origin > 0) {
        this._originVoices.set(origin, group);
      }
    } else {
      try {
        bus.disconnect();
        if (panner) panner.disconnect();
      } catch (_) { /* ignore */ }
    }
  }

  /**
   * Plays an array of 3D spatialized sound events (`[{id, vol, pan, origin}]`):
   * - `vol` (0..255): distance-attenuated volume
   * - `pan` (-100..100): StereoPannerNode left/right panning
   * - `origin` (0 = global/player, >0 = world mobj/sector): stops any active sound
   *   from the same origin with a 6ms anti-click fade (vanilla S_StopSound).
   */
  playSpatialEvents(events) {
    if (!events || events.length === 0 || this.sfxMuted || !this.ctx || this.ctx.state !== 'running') {
      return;
    }
    const nowMs = this.ctx.currentTime * 1000;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ev) continue;
      const spec = SFX_ID_TABLE[ev.id];
      if (!spec) continue;
      const volNorm = Math.max(0, Math.min(1, (ev.vol ?? 255) / 255));
      const gainVal = volNorm * spec.gain;
      if (gainVal <= 0.001) continue;
      const panVal = Math.max(-1, Math.min(1, (ev.pan ?? 0) / 100));
      const origin = ev.origin ? (ev.origin >>> 0) : 0;

      // For global/player sounds (origin === 0), debounce identical IDs within one tic;
      // for positioned origins (origin > 0), per-origin S_StopSound handles replacement cleanly.
      if (origin === 0) {
        const key = `id:${ev.id}`;
        const lastMs = this._lastSfxTime.get(key);
        if (lastMs !== undefined && nowMs >= lastMs && (nowMs - lastMs) < this.sfxDebounceMs) {
          continue;
        }
        this._lastSfxTime.set(key, nowMs);
      }

      if (!this._playWadSfx(spec.lumps, gainVal, panVal, origin, true, !!spec.noPitch)) {
        this._playProceduralKind(spec.proc, volNorm, panVal, origin);
      }
    }
  }

  playMask(mask) {
    if (!mask || this.sfxMuted || !this.ctx || this.ctx.state !== 'running') return;
    const nowMs = this.ctx.currentTime * 1000;
    for (const [bit, lumps, vol, procKind] of SFX_TO_LUMPS) {
      if (mask & bit) {
        const lastMs = this._lastSfxTime.get(bit);
        if (lastMs !== undefined && nowMs >= lastMs && (nowMs - lastMs) < this.sfxDebounceMs) {
          continue;
        }
        this._lastSfxTime.set(bit, nowMs);
        if (!this._playWadSfx(lumps, vol, 0, 0, false, false)) {
          this._playProceduralKind(procKind, 1.0, 0, 0);
        }
      }
    }
  }
}
