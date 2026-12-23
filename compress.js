'use strict';
// Makes a video smaller inside the browser. Nothing is uploaded. The picture is encoded again, the sound is copied as it is.
const Shrink = (() => {
  class Sorry extends Error {}
  const u4 = (d, o) => d.getUint32(o), u8 = (d, o) => d.getUint32(o) * 4294967296 + d.getUint32(o + 4);
  const four = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
  const hex = (n) => n.toString(16).padStart(2, '0');

  // ---- reading an MP4 or MOV

  function kids(d, a, b) {
    const out = [];
    while (a + 8 <= b) {
      let size = u4(d, a), head = 8; const type = four(d, a + 4);
      if (size === 1) { size = u8(d, a + 8); head = 16; } else if (size === 0) size = b - a;
      if (size < head || a + size > b) break;
      out.push({ type, at: a, a: a + head, b: a + size }); a += size;
    }
    return out;
  }
  const get = (d, box, ...path) => path.reduce((x, t) => x && kids(d, x.a, x.b).find((k) => k.type === t), box);

  async function open(file) {
    let at = 0, moov = null;
    while (at + 8 <= file.size) {
      const d = new DataView(await file.slice(at, at + 16).arrayBuffer());
      let size = u4(d, 0); const type = four(d, 4);
      if (size === 1) size = u8(d, 8); else if (size === 0) size = file.size - at;
      if (at === 0 && !/^(ftyp|moov|mdat|wide|free|skip|pnot)$/.test(type)) throw new Sorry('This is not an MP4 or MOV video.');
      if (type === 'moof') throw new Sorry('This MP4 is a streaming recording. Open it in QuickTime or CapCut, export it again, then try the new file.');
      if (type === 'moov') moov = new DataView(await file.slice(at, at + size).arrayBuffer());
      if (size < 8) break;
      at += size;
    }
    if (!moov) throw new Sorry('This is not a complete MP4 or MOV video.');
    const root = kids(moov, 0, moov.byteLength)[0], mvhd = get(moov, root, 'mvhd');
    const scale = u4(moov, mvhd.a + (moov.getUint8(mvhd.a) ? 20 : 12));
    const tracks = kids(moov, root.a, root.b).filter((k) => k.type === 'trak').map((t) => track(moov, t, scale));
    const video = tracks.find((t) => t.kind === 'vide' && t.count), audio = tracks.find((t) => t.kind === 'soun' && t.count);
    if (!video) throw new Sorry('There is no picture in this file.');
    return { file, scale, video, audio };
  }

  function track(d, t, movie) {
    const mdia = get(d, t, 'mdia'), mdhd = get(d, mdia, 'mdhd'), v1 = d.getUint8(mdhd.a), stbl = get(d, mdia, 'minf', 'stbl');
    const o = { kind: four(d, get(d, mdia, 'hdlr').a + 8), scale: u4(d, mdhd.a + (v1 ? 20 : 12)), count: 0 };
    if (!stbl || !/^(vide|soun)$/.test(o.kind)) return o;
    const tk = get(d, t, 'tkhd'), m = tk.a + (d.getUint8(tk.a) ? 52 : 40);
    o.matrix = [...Array(9)].map((_, i) => d.getInt32(m + i * 4));
    // samples: size, place in the file, time
    const z = get(d, stbl, 'stsz'), same = u4(d, z.a + 4), n = o.count = u4(d, z.a + 8);
    o.size = new Uint32Array(n); for (let i = 0; i < n; i++) o.size[i] = same || u4(d, z.a + 12 + i * 4);
    const c4 = get(d, stbl, 'stco'), c = c4 || get(d, stbl, 'co64'), chunks = u4(d, c.a + 4), sc = get(d, stbl, 'stsc'), rows = u4(d, sc.a + 4);
    o.pos = new Float64Array(n);
    for (let i = 0, r = 0, s = 0; i < chunks; i++) {
      while (r + 1 < rows && u4(d, sc.a + 8 + (r + 1) * 12) <= i + 1) r++;
      let p = c4 ? u4(d, c.a + 8 + i * 4) : u8(d, c.a + 8 + i * 8);
      for (let k = u4(d, sc.a + 12 + r * 12); k > 0 && s < n; k--, s++) { o.pos[s] = p; p += o.size[s]; }
    }
    const ts = get(d, stbl, 'stts'); o.time = new Float64Array(n); o.dur = new Uint32Array(n);
    for (let i = 0, s = 0, now = 0; i < u4(d, ts.a + 4); i++) for (let k = u4(d, ts.a + 8 + i * 8), x = u4(d, ts.a + 12 + i * 8); k > 0 && s < n; k--, s++) { o.time[s] = now; o.dur[s] = x; now += x; }
    const ct = get(d, stbl, 'ctts'); o.show = Float64Array.from(o.time);
    if (ct) for (let i = 0, s = 0; i < u4(d, ct.a + 4); i++) for (let k = u4(d, ct.a + 8 + i * 8), x = d.getInt32(ct.a + 12 + i * 8); k > 0 && s < n; k--, s++) o.show[s] += x;
    const ss = get(d, stbl, 'stss'); o.key = new Uint8Array(n).fill(ss ? 0 : 1);
    if (ss) for (let i = 0; i < u4(d, ss.a + 4); i++) o.key[u4(d, ss.a + 8 + i * 4) - 1] = 1;
    // the edit list: where the track really starts
    o.skip = 0; o.wait = 0;
    const el = get(d, t, 'edts', 'elst');
    if (el) for (let i = 0, w = d.getUint8(el.a) ? 20 : 12; i < u4(d, el.a + 4); i++) {
      const p = el.a + 8 + i * w, len = w === 20 ? u8(d, p) : u4(d, p), from = w === 20 ? d.getInt32(p + 8) * 4294967296 + u4(d, p + 12) : d.getInt32(p + 4);
      if (from < 0) o.wait += len / movie; else { o.skip = from; break; }
    }
    let last = 0; for (let i = 0; i < n; i++) last = Math.max(last, o.show[i] + o.dur[i]);
    o.length = (last - o.skip) / o.scale + o.wait;
    // what it is made with
    const sd = get(d, stbl, 'stsd'), e = kids(d, sd.a + 8, sd.b)[0], bytes = (x) => new Uint8Array(d.buffer.slice(d.byteOffset + x.a, d.byteOffset + x.b));
    if (o.kind === 'vide') {
      o.w = d.getUint16(e.a + 24); o.h = d.getUint16(e.a + 26);
      const conf = kids(d, e.a + 78, e.b), pick = (x) => conf.find((k) => k.type === x), a = pick('avcC'), h = pick('hvcC'), v = pick('av1C');
      if (a) { o.info = bytes(a); o.codec = 'avc1.' + hex(o.info[1]) + hex(o.info[2]) + hex(o.info[3]); }
      else if (h) {
        const b = o.info = bytes(h); let r = 0, f = new DataView(b.buffer).getUint32(2);
        for (let i = 0; i < 32; i++) { r = (r << 1 | f & 1) >>> 0; f >>>= 1; }
        const tail = [...b.slice(6, 12)]; while (tail.length && !tail[tail.length - 1]) tail.pop();
        o.codec = ['hvc1', ['', 'A', 'B', 'C'][b[1] >> 6] + (b[1] & 31), r.toString(16), (b[1] & 32 ? 'H' : 'L') + b[12], ...tail.map((x) => x.toString(16))].join('.');
      } else if (v) { const b = bytes(v); o.codec = `av01.${b[1] >> 5}.${String(b[1] & 31).padStart(2, '0')}${b[2] & 128 ? 'H' : 'M'}.${b[2] & 64 ? (b[2] & 32 ? 12 : 10) : '08'}`; }
      else throw new Sorry(`The picture format “${e.type.trim()}” is made for editing, not sharing. Export the film as MP4 (H.264) first.`);
    } else {
      const ver = d.getUint16(e.a + 8), inner = kids(d, e.a + 28 + (ver === 1 ? 16 : ver === 2 ? 36 : 0), e.b);
      const es = inner.find((k) => k.type === 'esds') || get(d, inner.find((k) => k.type === 'wave'), 'esds');
      if (e.type !== 'mp4a' || !es) throw new Sorry(`The sound format “${e.type.trim()}” is not AAC. Export the film as MP4 with AAC sound first.`);
      const last = bytes(es), pair = d.getUint16(e.a + 16);
      o.sound = box('mp4a', zero(6), n2(1), zero(8), n2(ver === 2 ? 2 : pair), n2(16), zero(4), n4(ver === 2 ? 48000 * 65536 : d.getUint32(e.a + 24)), box('esds', last));
    }
    return o;
  }

  // ---- writing an MP4

  const zero = (n) => new Uint8Array(n), n2 = (x) => new Uint8Array([x >> 8 & 255, x & 255]);
  const n4 = (...x) => { const b = new Uint8Array(x.length * 4), d = new DataView(b.buffer); x.forEach((v, i) => d.setInt32(i * 4, v | 0)); x.forEach((v, i) => { if (v > 2147483647) d.setUint32(i * 4, v); }); return b; };
  const text = (s) => new TextEncoder().encode(s);
  function join(parts) { const b = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { b.set(p, o); o += p.length; } return b; }
  const box = (type, ...parts) => { const b = join(parts); return join([n4(b.length + 8), text(type), b]); };
  const runs = (list) => { const out = []; for (const x of list) { const l = out[out.length - 1]; if (l && l[1] === x) l[0]++; else out.push([1, x]); } return out.flat(); };

  function trak(id, t, movie, sec) {
    const media = t.durs.reduce((a, b) => a + b, 0), snd = t.kind === 'soun';
    const edit = t.skip || t.wait ? [box('edts', box('elst', n4(0, t.wait ? 2 : 1), ...(t.wait ? [n4(Math.round(t.wait * movie), -1, 65536)] : []), n4(Math.round((media - t.skip) / t.scale * movie), t.skip, 65536)))] : [];
    return box('trak',
      box('tkhd', n4(3, 0, 0, id, 0, Math.round(sec * movie), 0, 0, 0, snd ? 0x01000000 : 0, ...(t.matrix), snd ? 0 : t.w * 65536, snd ? 0 : t.h * 65536)), ...edit,
      box('mdia', box('mdhd', n4(0, 0, 0, t.scale, media, 0x55c40000)), box('hdlr', n4(0, 0), text(t.kind), zero(12), text(snd ? 'Sound\0' : 'Video\0')),
        box('minf', snd ? box('smhd', zero(8)) : box('vmhd', n4(1), zero(8)), box('dinf', box('dref', n4(0, 1), box('url ', n4(1)))),
          box('stbl', box('stsd', n4(0, 1), t.entry), box('stts', (() => { const r = runs(t.durs); return n4(0, r.length / 2, ...r); })()),
            ...(t.keys ? [box('stss', n4(0, t.keys.length, ...t.keys))] : []),
            box('stsc', n4(0, t.chunks.length), join(t.chunks.map((c, i) => n4(i + 1, c.n, 1)))), box('stsz', n4(0, 0, t.sizes.length), join(t.sizes.map((s) => n4(s)))),
            box('stco', n4(0, t.chunks.length), join(t.chunks.map((c) => n4(c.at))))))));
  }

  function write(src, pic) {
    const v = src.video, a = src.audio, sec = Math.max(v.length, a ? a.length : 0), tracks = [];
    const col = pic.color, P = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 }, T = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13, linear: 8, pq: 16, hlg: 18 }, M = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 };
    const colr = col && P[col.primaries] && T[col.transfer] && M[col.matrix] != null ? [box('colr', text('nclx'), n2(P[col.primaries]), n2(T[col.transfer]), n2(M[col.matrix]), new Uint8Array([col.fullRange ? 128 : 0]))] : [];
    tracks.push({ kind: 'vide', scale: v.scale, matrix: v.matrix, w: pic.w, h: pic.h, skip: 0, wait: pic.first, durs: pic.durs, sizes: pic.data.map((x) => x.length), keys: pic.keys, chunks: [],
      entry: box('avc1', zero(6), n2(1), zero(16), n2(pic.w), n2(pic.h), n4(0x480000, 0x480000, 0), n2(1), zero(32), n2(24), n2(65535), box('avcC', pic.info), ...colr), body: (i, j) => pic.data.slice(i, j) });
    if (a) tracks.push({ kind: 'soun', scale: a.scale, matrix: a.matrix, skip: a.skip, wait: a.wait, durs: [...a.dur], sizes: [...a.size], chunks: [], entry: a.sound,
      body: (i, j) => { const out = []; for (let s = i; s < j;) { let e = s + 1; while (e < j && a.pos[e] === a.pos[e - 1] + a.size[e - 1]) e++; out.push(src.file.slice(a.pos[s], a.pos[e - 1] + a.size[e - 1])); s = e; } return out; } });
    // half a second of picture, half a second of sound, and so on, so it starts at once on a slow line
    const body = []; let size = 0;
    const at = tracks.map(() => ({ i: 0, t: 0 }));
    for (let half = .5; at.some((x, k) => x.i < tracks[k].sizes.length); half += .5) tracks.forEach((t, k) => {
      const x = at[k], from = x.i, c = { n: 0, at: size };
      while (x.i < t.sizes.length && x.t / t.scale < half) { x.t += t.durs[x.i]; size += t.sizes[x.i]; x.i++; c.n++; }
      if (c.n) { t.chunks.push(c); body.push(...t.body(from, x.i)); }
    });
    const head = box('ftyp', text('isom'), n4(512), text('isomiso2avc1mp41'));
    const moov = () => box('moov', box('mvhd', n4(0, 0, 0, src.scale, Math.round(sec * src.scale), 65536, 0x01000000, 0, 0, 65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000, 0, 0, 0, 0, 0, 0, tracks.length + 1)), ...tracks.map((t, i) => trak(i + 1, t, src.scale, sec)));
    const start = head.length + moov().length + 8;
    tracks.forEach((t) => t.chunks.forEach((c) => { c.at += start; }));
    return new Blob([head, moov(), n4(size + 8), text('mdat'), ...body], { type: 'video/mp4' });
  }

  // ---- the picture, encoded again

  const pause = () => new Promise((r) => setTimeout(r, 4));
  // rate is { bitrate } or { q }: with q every scene gets the bytes it needs, instead of an even share
  async function encoderFor(w, h, fps, rate) {
    for (const c of ['avc1.640028', 'avc1.64002a', 'avc1.640033', 'avc1.4d0028', 'avc1.4d002a', 'avc1.42002a']) for (const hw of ['prefer-hardware', 'no-preference']) {
      const conf = { codec: c, width: w, height: h, framerate: fps, ...(rate.q ? { bitrateMode: 'quantizer' } : { bitrateMode: 'variable', bitrate: Math.round(rate.bitrate) }), latencyMode: 'quality', hardwareAcceleration: hw, avc: { format: 'avc' } };
      if ((await VideoEncoder.isConfigSupported(conf).catch(() => ({}))).supported) return conf;
    }
    throw new Sorry('This browser cannot make MP4 videos. Open the page in Chrome or Edge on a computer.');
  }

  async function pass(src, w, h, fps, rate, tick, stop, room = Infinity) {
    const v = src.video, dconf = { codec: v.codec, codedWidth: v.w, codedHeight: v.h, ...(v.info ? { description: v.info } : {}) };
    if (!(await VideoDecoder.isConfigSupported(dconf).catch(() => ({}))).supported) throw new Sorry('This browser cannot read this film. Open the page in Chrome or Edge, or export the film as MP4 (H.264).');
    const out = { w, h, data: [], keys: [], ticks: [] }, when = new Map(); let bad = null, n = 0, lastKey = -1e9, spent = 0, carry = .5;
    const canvas = w === v.w && h === v.h ? null : new OffscreenCanvas(w, h), pen = canvas && canvas.getContext('2d', { alpha: false });
    if (pen) { pen.imageSmoothingEnabled = true; pen.imageSmoothingQuality = 'high'; }
    const enc = new VideoEncoder({ error: (e) => { bad = e; }, output: (c, meta) => {
      if (meta && meta.decoderConfig) { if (meta.decoderConfig.description) out.info = new Uint8Array(ArrayBuffer.isView(meta.decoderConfig.description) ? meta.decoderConfig.description.buffer.slice(meta.decoderConfig.description.byteOffset, meta.decoderConfig.description.byteOffset + meta.decoderConfig.description.byteLength) : meta.decoderConfig.description); out.color = meta.decoderConfig.colorSpace; }
      const b = new Uint8Array(c.byteLength); c.copyTo(b); out.data.push(b); spent += b.length; if (c.type === 'key') out.keys.push(out.data.length); out.ticks.push(when.get(c.timestamp));
    } });
    enc.configure(await encoderFor(w, h, fps, rate));
    const dec = new VideoDecoder({ error: (e) => { bad = e; }, output: (f) => {
      try {
        if (bad || f.timestamp < 0) return;
        let g = f; if (pen) { pen.drawImage(f, 0, 0, w, h); g = new VideoFrame(canvas, { timestamp: f.timestamp }); }
        const key = f.timestamp - lastKey >= 4e6; if (key) lastKey = f.timestamp;
        const how = { keyFrame: key };
        if (rate.q) { // whole steps only, so q = 27.4 means four frames in ten at 28 and the rest at 27
          let q = Math.floor(rate.q); carry += rate.q - q; if (carry >= 1) { carry--; q++; }
          how.avc = { quantizer: Math.max(10, Math.min(51, key ? q - 3 : q)) };
        }
        enc.encode(g, how); if (g !== f) g.close();
        n++; if (n % 15 === 0) tick(n / v.count);
      } catch (e) { bad = e; } finally { f.close(); }
    } });
    dec.configure(dconf);
    let buf = null, from = 0, to = 0;
    for (let i = 0; i < v.count && !bad; i++) {
      if (stop.aborted) { dec.close(); enc.close(); throw new Sorry('Stopped.'); }
      const p = v.pos[i], z = v.size[i];
      if (p < from || p + z > to) { from = p; to = Math.min(src.file.size, p + Math.max(z, 8 << 20)); buf = new Uint8Array(await src.file.slice(from, to).arrayBuffer()); }
      const ticks = v.show[i] - v.skip, us = Math.round(ticks / v.scale * 1e6); when.set(us, ticks);
      dec.decode(new EncodedVideoChunk({ type: v.key[i] ? 'key' : 'delta', timestamp: us, data: buf.subarray(p - from, p - from + z) }));
      if (spent > room) { dec.close(); enc.close(); return { over: spent / ((i + 1) / v.count) }; }
      while (!bad && (dec.decodeQueueSize > 12 || enc.encodeQueueSize > 12)) await pause();
    }
    if (!bad) await dec.flush().catch((e) => { bad = bad || e; });
    if (!bad) await enc.flush().catch((e) => { bad = bad || e; });
    if (dec.state !== 'closed') dec.close(); if (enc.state !== 'closed') enc.close();
    if (bad) throw bad;
    if (!out.info || !out.data.length) throw new Sorry('This browser did not return a film. Try Chrome or Edge.');
    if (out.ticks.some((t, i) => i && t <= out.ticks[i - 1])) throw new Sorry('This browser mixed up the frames. Try Chrome or Edge.');
    const end = Math.max(...v.show.slice(-20).map((s, i, a) => s + v.dur[v.count - a.length + i])) - v.skip;
    out.durs = out.ticks.map((t, i) => Math.max(1, (i + 1 < out.ticks.length ? out.ticks[i + 1] : end) - t));
    out.first = v.wait + out.ticks[0] / v.scale;
    return out;
  }

  // bits per pixel and frame. Measured on our own films: above this, keeping 1080p scores better than going down to 720p.
  const ENOUGH = .025;
  function shape(v, fps, bitrate) {
    const short = Math.min(v.w, v.h);
    for (const s of [Math.min(short, 1080), 720, 540, 360]) {
      if (s > short) continue;
      const k = s / short, w = Math.round(v.w * k / 2) * 2, h = Math.round(v.h * k / 2) * 2;
      if (bitrate / (w * h * fps) >= ENOUGH || s === 360) return { w, h };
    }
    return { w: v.w & ~1, h: v.h & ~1 };
  }

  async function run(file, limit, tick = () => {}, stop = {}) {
    if (!('VideoEncoder' in window)) throw new Sorry('This browser cannot do it. Open the page in Chrome or Edge on a computer.');
    const src = await open(file), v = src.video, fps = Math.min(120, Math.max(1, v.count / v.length));
    const base = { w: v.w, h: v.h, length: v.length, fps, turned: v.matrix[0] === 0 };
    if (file.size <= limit) return { ...base, blob: file, same: true, outW: v.w, outH: v.h };
    const sound = src.audio ? src.audio.size.reduce((a, b) => a + b, 0) : 0, room = limit * .985 - sound - v.count * 16 - (src.audio ? src.audio.count * 12 : 0) - 4000;
    if (room < v.length * 60e3 / 8) throw new Sorry('This film is too long to fit in that size. Pick the bigger size, or cut the film in two.');
    const best = room * 8 / v.length, { w, h } = shape(v, fps, best);
    let good = null;
    const keep = (pic) => { const got = pic.data ? pic.data.reduce((a, b) => a + b.length, 0) : pic.over; if (pic.data && got <= room && (!good || got > good.got)) good = { pic, got }; return got; };
    const even = await encoderFor(w, h, fps, { q: 28 }).then(() => true, () => false);
    if (even) {
      // six steps of q double or halve the size, more or less: learn the real slope from the last two tries
      let q = 27, slope = 6, last = null;
      for (let i = 0; i < 5; i++) {
        const got = keep(await pass(src, w, h, fps, { q }, (x) => tick(x, i + 1), stop, room * 1.02));
        if (good && good.got > room * .96) break;
        if (last && Math.abs(last.q - q) > .3 && got !== last.got) slope = Math.max(3, Math.min(12, (q - last.q) / Math.log2(last.got / got)));
        last = { q, got };
        const next = Math.max(14, Math.min(48, q + slope * Math.log2(got / (room * .98))));
        if (Math.abs(next - q) < .05) break;
        q = next;
      }
    }
    if (!good) for (let i = 0, ask = best; i < 4; i++) {
      const got = keep(await pass(src, w, h, fps, { bitrate: ask }, (x) => tick(x, i + 1), stop));
      if (good && (good.got > room * .93 || i > 1)) break; // close enough to the limit: more would not be visible
      ask *= Math.min(1.6, room * (got > room ? .955 : .97) / got);
    }
    if (!good) throw new Sorry('It did not fit this time. Pick the bigger size.');
    const blob = write(src, good.pic);
    return { ...base, blob, same: false, outW: w, outH: h, sound: !!src.audio };
  }
  return { run, open, Sorry };
})();
