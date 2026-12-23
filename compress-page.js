'use strict';
const h = (t, p, ...k) => { const e = document.createElement(t); for (const [a, v] of Object.entries(p || {})) a.startsWith('on') ? e.addEventListener(a.slice(2), v) : v != null && e.setAttribute(a, v); e.append(...k.filter((x) => x != null && x !== false)); return e; };
const $ = (s) => document.querySelector(s), REPO = 'https://github.com/zaka33333-hash/kiwi-films';
const mb = (n) => n < 1e6 ? `${Math.round(n / 1e3)} KB` : `${(n / 1e6).toFixed(n < 1e8 ? 1 : 0)} MB`;
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'film';
const nice = (s) => { const t = s.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim(); return t[0] ? t[0].toUpperCase() + t.slice(1) : 'Film'; };
const drop = $('#drop'), pick = $('#files'), queue = []; let busy = false;

drop.onclick = () => pick.click();
pick.onchange = () => { add(pick.files); pick.value = ''; };
for (const e of ['dragenter', 'dragover']) addEventListener(e, (x) => { x.preventDefault(); drop.classList.add('over'); });
for (const e of ['dragleave', 'drop']) addEventListener(e, (x) => { x.preventDefault(); if (e === 'drop' || !x.relatedTarget) drop.classList.remove('over'); });
addEventListener('drop', (e) => add(e.dataTransfer.files));
addEventListener('beforeunload', (e) => { if (busy) e.preventDefault(); });

function add(files) {
  const limit = +$('[name=size]:checked').value;
  const jobs = [...files].map((f) => card(f, limit)); $('#jobs').prepend(...jobs.map((j) => j.box)); queue.push(...jobs);
  next();
}
async function next() {
  if (busy) return; const j = queue.shift(); if (!j) return;
  busy = true; try { await j.run(); } finally { busy = false; next(); }
}

function card(file, limit) {
  const view = h('div', { class: 'view', hidden: '' }), say = h('div', { class: 'say' }), stop = { aborted: false };
  const bar = h('i'), note = h('p', {}, 'Waiting for its turn.'), cancel = h('button', { class: 'btn', onclick: () => { stop.aborted = true; if (queue.includes(me)) { queue.splice(queue.indexOf(me), 1); me.box.remove(); } } }, 'Stop');
  say.append(h('h2', {}, file.name), h('div', { class: 'line', role: 'progressbar', 'aria-label': 'Progress' }, bar), note, h('div', { class: 'row' }, cancel));
  const me = { box: h('section', { class: 'job' }, view, say), run };
    async function run() {
    const began = performance.now();
    try {
      const r = await Shrink.run(file, limit, (x, n) => { bar.style.width = `${Math.min(100, x * 100)}%`; note.textContent = n === 1 ? `Working, ${Math.round(x * 100)}%` : `Fitting it closer to the size, round ${n}, ${Math.round(x * 100)}%`; }, stop);
      note.textContent = 'Checking the new film';
      await done(r, Math.round((performance.now() - began) / 1000));
    } catch (e) {
      if (stop.aborted) return me.box.remove();
      console.error(e);
      say.replaceChildren(h('h2', {}, file.name), h('p', { role: 'alert' }, e instanceof Shrink.Sorry ? e.message : 'This film could not be made smaller here. Try Chrome or Edge on a computer, or export it again as MP4 (H.264).'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => me.box.remove() }, 'Close')));
    }
  }
  async function done(r, secs) {
    const now = await still(r.blob, r.length * .3), was = r.same ? null : await still(file, now.time);
    const url = URL.createObjectURL(r.blob), wide = now.w > now.h, title = h('input', { value: nice(file.name), maxlength: 80 });
    const cover = await new Promise((ok) => now.cover.toBlob(ok, 'image/jpeg', .88)), pic = URL.createObjectURL(cover), code = h('pre');
    const film = h('a', { class: 'btn main', href: url }, `Save the film, ${mb(r.blob.size)}`), jpg = h('a', { class: 'btn', href: pic }, 'Save the cover');
    const names = () => { const id = slug(title.value); film.download = `${id}.mp4`; jpg.download = `${id}.jpg`; code.textContent = `\n   ${JSON.stringify({ id, title: title.value.trim() || 'Film', state: 'Final', version: 'final', length: Math.round(r.length), ...(wide ? { wide: true } : {}) }, null, 1).replace(/\n\s*/g, ' ')},`; };
    title.addEventListener('input', names); names();
    view.hidden = false; view.style.aspectRatio = `${now.w}/${now.h}`;
    const tag = h('em', {}, r.same ? 'Your film' : 'Smaller'); view.replaceChildren(now.full, tag);
    if (was) {
      was.full.style.visibility = 'hidden'; const b = h('button', { type: 'button' }, 'Hold to see the original');
      const flip = (on) => { was.full.style.visibility = on ? '' : 'hidden'; tag.textContent = on ? 'Original' : 'Smaller'; };
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); flip(true); }); for (const x of ['pointerup', 'pointercancel', 'blur']) b.addEventListener(x, () => flip(false));
      b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') flip(true); }); b.addEventListener('keyup', () => flip(false)); b.addEventListener('contextmenu', (e) => e.preventDefault());
      view.append(was.full, tag, b);
    }
    const low = Math.min(r.outW, r.outH), from = Math.min(r.w, r.h);
    say.replaceChildren(h('h2', {}, file.name), r.same ? h('div', { class: 'big' }, `${mb(file.size)}, already fits`) : h('div', { class: 'big' }, h('s', {}, `${mb(file.size)} → `), mb(r.blob.size)),
      h('p', {}, r.same ? 'It was small enough, so the film was not changed at all.' : `${low === from ? `Same size of picture, ${low}p.` : `The picture went from ${from}p to ${low}p, so it stays clean at this file size.`}${r.sound ? ' The sound was not touched.' : ''} Took ${secs} s. Compare one moment here, then watch the saved film once before you share it.`),
      h('label', { class: 'name' }, 'Title on the page', title), h('div', { class: 'row' }, film, jpg),
      h('details', {}, h('summary', {}, 'Put it on the films page'), h('ol', {},
        h('li', {}, 'Save the film and the cover with the buttons above.'),
        h('li', {}, h('a', { href: `${REPO}/upload/main/v`, target: '_blank', rel: 'noopener' }, 'Open the upload page'), ', drop both files in and press Commit changes.', limit > 3e7 && r.blob.size > 26e6 ? ' This one is over 25 MB, so use GitHub Desktop.' : ''),
        h('li', {}, h('a', { href: `${REPO}/edit/main/films.js`, target: '_blank', rel: 'noopener' }, 'Open the film list'), '. Find the section you want, paste this right after its [ and commit. The film shows first in that section.', code, h('button', { class: 'btn', style: 'margin-top:10px', onclick: async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText(code.textContent); b.textContent = 'Copied'; } catch { b.textContent = 'Select the text and copy it'; } } }, 'Copy')),
        h('li', {}, 'The page shows it after a few minutes. Everything there is public.'))));
  }
  return me;
}

// one frame, full size for comparing and small for the cover. It also proves the new film plays.
async function still(blob, at) {
  const v = document.createElement('video'), url = URL.createObjectURL(blob); v.muted = true; v.playsInline = true; v.preload = 'auto';
  const wait = (name) => new Promise((ok, no) => { const t = setTimeout(() => no(new Shrink.Sorry('The film was made but does not play in this browser. Try Chrome or Edge.')), 20000); v.addEventListener(name, () => { clearTimeout(t); ok(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(t); no(new Shrink.Sorry('The film does not play in this browser. Try Chrome or Edge.')); }, { once: true }); });
  const ready = wait('loadeddata'); v.src = url; await ready;
  const there = wait('seeked'); v.currentTime = Math.min(at, v.duration - .1); await there;
  const draw = (w, hh) => { const c = h('canvas', { width: w, height: hh }), p = c.getContext('2d'); p.imageSmoothingQuality = 'high'; p.drawImage(v, 0, 0, w, hh); return c; };
  const w = v.videoWidth, hh = v.videoHeight, out = { w, h: hh, time: v.currentTime, full: draw(w, hh), cover: draw(480, Math.round(480 * hh / w)) };
  v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url);
  return out;
}
