/**
 * BloodQuake Dedicated Web Worker (`web/bloodquake-worker.js`)
 * Runs zero-import Wasm simulation (`bq_step`) + 3D software rasterization (`bq_render`)
 * off the browser main thread, transferring pre-allocated 256 KB RGBA framebuffers zero-copy.
 */

import { BloodQuakeWasm, FB_BYTES } from './bloodquake.js';

let engine = null;
let lastStatusTs = 0;

function ensureFbBuf(buf) {
  if (buf instanceof ArrayBuffer && buf.byteLength === FB_BYTES) {
    return buf;
  }
  return new ArrayBuffer(FB_BYTES);
}

function copyFrame(pixels, fbBuf) {
  const buf = ensureFbBuf(fbBuf);
  new Uint8Array(buf).set(pixels);
  return buf;
}

function postError(op, id, err, fbBuf) {
  const message = err && err.message ? err.message : String(err);
  if (fbBuf instanceof ArrayBuffer && fbBuf.byteLength === FB_BYTES) {
    self.postMessage({ type: 'error', op, id, message, fbBuf }, [fbBuf]);
  } else {
    self.postMessage({ type: 'error', op, id, message });
  }
}

self.addEventListener('message', async (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  switch (msg.type) {
    case 'boot': {
      const id = msg.id;
      const fbBuf = ensureFbBuf(msg.fbBuf);
      try {
        if (engine) {
          engine.dispose();
          engine = null;
        }
        engine = await BloodQuakeWasm.load(msg.wasmUrl || './bloodquake.wasm');
        const initRes = engine.init(null);
        const hud = engine.hud();
        const outBuf = copyFrame(initRes.pixels, fbBuf);
        lastStatusTs = performance.now();
        self.postMessage(
          {
            type: 'booted',
            id,
            fbBuf: outBuf,
            status: hud,
            maps: initRes.maps,
          },
          [outBuf],
        );
      } catch (err) {
        postError('boot', id, err, fbBuf);
      }
      break;
    }

    case 'loadPak': {
      const id = msg.id;
      const fbBuf = ensureFbBuf(msg.fbBuf);
      try {
        if (!engine) throw new Error('Wasm worker engine not initialized');
        const t0 = performance.now();
        const pakBytes = msg.pakBuf instanceof ArrayBuffer ? new Uint8Array(msg.pakBuf) : null;
        const res = engine.loadPak(pakBytes);
        const hud = engine.hud();
        const loadMs = performance.now() - t0;
        const outBuf = copyFrame(res.pixels, fbBuf);
        lastStatusTs = performance.now();
        self.postMessage(
          {
            type: 'pakLoaded',
            id,
            fbBuf: outBuf,
            status: hud,
            maps: res.maps,
            loadMs,
          },
          [outBuf],
        );
      } catch (err) {
        postError('loadPak', id, err, fbBuf);
      }
      break;
    }

    case 'loadMap': {
      const id = msg.id;
      const fbBuf = ensureFbBuf(msg.fbBuf);
      try {
        if (!engine || !engine.isActive()) throw new Error('No active bloodquake engine handle');
        const t0 = performance.now();
        const res = engine.loadMap(msg.mapName);
        const hud = engine.hud();
        const loadMs = performance.now() - t0;
        const outBuf = copyFrame(res.pixels, fbBuf);
        lastStatusTs = performance.now();
        self.postMessage(
          {
            type: 'mapLoaded',
            id,
            fbBuf: outBuf,
            status: hud,
            loadMs,
          },
          [outBuf],
        );
      } catch (err) {
        postError('loadMap', id, err, fbBuf);
      }
      break;
    }

    case 'frame': {
      const seq = msg.seq | 0;
      const epoch = msg.epoch | 0;
      const fbBuf = ensureFbBuf(msg.fbBuf);
      if (!engine || !engine.isActive()) {
        self.postMessage({ type: 'frameDone', seq, epoch, skipped: true, fbBuf }, [fbBuf]);
        return;
      }
      try {
        engine.setInput(
          msg.buttons >>> 0,
          msg.moveFwd | 0,
          msg.moveSide | 0,
          msg.yawMrad | 0,
          msg.pitchMrad | 0,
          msg.weaponSlot >>> 0,
        );
        const tStep0 = performance.now();
        const sfx = engine.step(msg.dtMs >>> 0);
        const tRend0 = performance.now();
        const pixels = engine.render();
        const renderMs = performance.now() - tRend0;
        const stepMs = tRend0 - tStep0;
        const outBuf = copyFrame(pixels, fbBuf);

        let status = null;
        const now = performance.now();
        if (msg.wantStatus || now - lastStatusTs >= 80) {
          lastStatusTs = now;
          status = engine.hud();
        }

        self.postMessage(
          {
            type: 'frameDone',
            seq,
            epoch,
            skipped: false,
            fbBuf: outBuf,
            sfx,
            status,
            stepMs,
            renderMs,
          },
          [outBuf],
        );
      } catch (err) {
        postError('frame', seq, err, fbBuf);
      }
      break;
    }

    case 'pause': {
      if (engine && engine.isActive()) {
        engine.setInput(0, 0, 0, 0, 0, 0);
      }
      break;
    }

    case 'resume': {
      lastStatusTs = 0;
      break;
    }

    case 'dispose': {
      if (engine) {
        engine.dispose();
        engine = null;
      }
      break;
    }

    default:
      break;
  }
});
