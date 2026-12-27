(() => {
  'use strict';
  const root = document.getElementById('redactor');
  if (!root) return;
  const byId = id => root.querySelector('#' + id);
  const paper = byId('paper'), stage = byId('stage'), file = byId('file');
  const ctx = paper.getContext('2d'), base = document.createElement('canvas');
  const turkish = /^tr(?:-|$)/i.test(document.documentElement.lang);
  const say = (en, tr) => { byId('status').textContent = turkish ? tr : en; };
  const limit = 12_000_000;
  const covers = [], undone = [];
  let revision = 0, loaded = false, busy = false;
  let anchor = null, cursor = null, pointer = null;
  const ready = () => loaded && !busy;
  const idle = () => ready() && !anchor;

  paper.tabIndex = 0;
  paper.style.touchAction = 'none';
  paper.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight Space Escape');
  if (!paper.hasAttribute('aria-label') && !paper.hasAttribute('aria-labelledby')) {
    paper.setAttribute('aria-label', turkish
      ? 'Görsel. Ok tuşlarıyla hareket edin. Kutuyu başlatmak ve bitirmek için boşluk tuşuna basın.'
      : 'Image. Move with arrow keys. Press Space to start and finish a cover.');
  }

  function controls() {
    paper.hidden = !loaded;
    byId('empty').hidden = loaded;
    stage.classList.toggle('loaded', loaded);
    byId('count').textContent = String(covers.length);
    byId('undo').disabled = !idle() || !covers.length;
    byId('redo').disabled = !idle() || !undone.length;
    byId('reset').disabled = !loaded && !busy;
    byId('download').disabled = !idle() || !covers.length;
  }

  function release() {
    const id = pointer;
    pointer = anchor = null;
    if (id !== null && paper.hasPointerCapture(id)) paper.releasePointerCapture(id);
  }

  function clear() {
    revision++;
    release();
    cursor = null;
    loaded = busy = false;
    covers.length = undone.length = 0;
    // Drop the original pixels, including the undrawn backing image.
    paper.width = paper.height = base.width = base.height = 1;
    file.value = '';
    controls();
  }

  function hint() {
    say('Drag over private details. Check every cover before downloading.',
        'Gizlemek istediğiniz alanları sürükleyerek kapatın. İndirmeden önce tüm kutuları kontrol edin.');
  }

  // Round outwards. The last covered pixel must stay hidden even at fractional zoom.
  function box(a, b) {
    const x = Math.floor(Math.min(a.x, b.x)), y = Math.floor(Math.min(a.y, b.y));
    return [x, y, Math.ceil(Math.max(a.x, b.x)) - x, Math.ceil(Math.max(a.y, b.y)) - y];
  }

  function draw() {
    if (!loaded) return;
    ctx.clearRect(0, 0, paper.width, paper.height);
    ctx.drawImage(base, 0, 0);
    ctx.fillStyle = '#000';
    for (const rect of covers) ctx.fillRect(...rect);
    if (anchor) ctx.fillRect(...box(anchor, cursor));
    if (!cursor || pointer !== null || busy) return;
    const unit = paper.width / (paper.getBoundingClientRect().width || paper.width);
    const { x, y } = cursor;
    ctx.beginPath();
    ctx.moveTo(x - 13 * unit, y); ctx.lineTo(x + 13 * unit, y);
    ctx.moveTo(x, y - 13 * unit); ctx.lineTo(x, y + 13 * unit);
    ctx.strokeStyle = '#000'; ctx.lineWidth = 4 * unit; ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * unit; ctx.stroke();
  }

  async function open(imageFile, sample = false) {
    // A new selection invalidates any earlier decode or pending PNG download.
    const token = ++revision;
    release();
    cursor = null;
    busy = true;
    controls();
    draw();
    say('Opening image…', 'Görsel açılıyor…');
    let url;
    const image = new Image();
    try {
      if (sample) {
        const path = new URL(byId('sample').dataset.src, document.baseURI);
        if (path.origin !== location.origin || path.protocol !== location.protocol) throw Error();
        image.src = path.href;
      } else {
        if (!imageFile || imageFile.size > 32_000_000) {
          say('Choose a file up to 32 MB.', 'En fazla 32 MB boyutunda bir dosya seçin.');
          return;
        }
        // Check the header instead of trusting the extension or clipboard MIME type.
        const bytes = new Uint8Array(await imageFile.slice(0, 12).arrayBuffer());
        if (token !== revision) return;
        const head = String.fromCharCode(...bytes);
        const type = head.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png'
          : head.startsWith('\xff\xd8\xff') ? 'image/jpeg'
          : head.startsWith('RIFF') && head.slice(8) === 'WEBP' ? 'image/webp' : '';
        if (!type) throw Error();
        url = URL.createObjectURL(imageFile.slice(0, imageFile.size, type));
        image.src = url;
      }
      await new Promise((resolve, reject) => {
        if (image.complete) return image.naturalWidth ? resolve() : reject();
        image.onload = resolve;
        image.onerror = reject;
      });
      if (token !== revision) return;
      const w = image.naturalWidth, h = image.naturalHeight;
      if (!w || !h) throw Error();
      if (w * h > limit || Math.max(w, h) > 16384) {
        say('Choose a smaller image, up to 12 MP and 16,384 pixels per side.',
            'En fazla 12 MP ve her kenarı en çok 16.384 piksel olan bir görsel seçin.');
        return;
      }
      // A single browser-oriented frame is shared by the editor and the export.
      loaded = false;
      covers.length = undone.length = 0;
      base.width = paper.width = w;
      base.height = paper.height = h;
      base.getContext('2d').drawImage(image, 0, 0);
      loaded = true;
      hint();
    } catch {
      if (token === revision) say('Could not open this image. Try a PNG, JPG or WebP.',
                                  'Görsel açılamadı. PNG, JPG veya WebP deneyin.');
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (token === revision) {
        busy = false;
        controls();
        draw();
      }
    }
  }

  byId('choose').onclick = () => file.click();
  file.onchange = () => {
    const next = file.files[0];
    file.value = '';
    if (next) open(next);
  };
  byId('sample').onclick = () => open(null, true);
  root.ondragover = e => {
    e.preventDefault();
    stage.classList.add('dragover');
  };
  root.ondragleave = e => {
    if (!root.contains(e.relatedTarget)) stage.classList.remove('dragover');
  };
  root.ondrop = e => {
    e.preventDefault();
    stage.classList.remove('dragover');
    if (e.dataTransfer.files.length) open(e.dataTransfer.files[0]);
  };
  document.addEventListener('paste', e => {
    if (e.target.isContentEditable || e.target.matches?.('input,textarea')) return;
    const next = Array.from(e.clipboardData?.files || []).find(f => f.type.startsWith('image/'));
    if (next) { e.preventDefault(); open(next); }
  });

  const clamp = (n, max) => Math.max(0, Math.min(n, max));
  function point(e) {
    const r = paper.getBoundingClientRect();
    return {
      x: clamp((e.clientX - r.left) * paper.width / r.width, paper.width),
      y: clamp((e.clientY - r.top) * paper.height / r.height, paper.height)
    };
  }

  function finish() {
    if (cursor.x !== anchor.x && cursor.y !== anchor.y) {
      covers.push(box(anchor, cursor));
      undone.length = 0;
      say('Cover added. Check the edges before saving.', 'Kutu eklendi. Kaydetmeden önce kenarlarını kontrol edin.');
    } else {
      say('Drag diagonally to cover an area.', 'Bir alanı kapatmak için çapraz sürükleyin.');
    }
    if (pointer !== null) cursor = null;
    release();
    controls();
    draw();
  }

  function cancel() {
    if (!anchor && !cursor) return;
    if (anchor) say('Unfinished cover cancelled.', 'Yarım kalan kutu iptal edildi.');
    release();
    cursor = null;
    controls();
    draw();
  }
  paper.onpointerdown = e => {
    if (!idle() || e.button !== 0 || e.isPrimary === false) return;
    e.preventDefault();
    paper.focus({preventScroll: true});
    paper.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    cursor = anchor = point(e);
    controls();
    draw();
  };
  paper.onpointermove = e => {
    if (e.pointerId !== pointer) return;
    cursor = point(e);
    draw();
  };
  paper.onpointerup = e => {
    if (e.pointerId !== pointer) return;
    cursor = point(e);
    finish();
  };
  paper.onpointercancel = paper.onlostpointercapture = e => {
    if (e.pointerId === pointer) cancel();
  };
  paper.onblur = cancel;
  paper.onfocus = () => {
    if (!ready() || !paper.matches(':focus-visible')) return;
    cursor = {x: Math.floor(paper.width / 2), y: Math.floor(paper.height / 2)};
    draw();
  };
  paper.onkeydown = e => {
    if (!ready()) return;
    if (e.key === 'Escape') { e.preventDefault(); cancel(); return; }
    if (pointer !== null || e.altKey || e.ctrlKey || e.metaKey) return;
    const movement = {ArrowUp: [0,-1], ArrowDown: [0,1], ArrowLeft: [-1,0], ArrowRight: [1,0]}[e.key];
    if (!movement && e.key !== ' ') return;
    e.preventDefault();
    if (!cursor) cursor = {x: Math.floor(paper.width / 2), y: Math.floor(paper.height / 2)};
    if (movement) {
      const step = e.shiftKey ? Math.max(10, Math.round(Math.max(paper.width, paper.height) / 40)) : 1;
      cursor.x = clamp(cursor.x + movement[0] * step, paper.width);
      cursor.y = clamp(cursor.y + movement[1] * step, paper.height);
      draw();
    } else if (!e.repeat) {
      if (anchor) finish();
      else {
        anchor = {...cursor};
        controls();
        say('Move to the opposite corner. Space finishes, Escape cancels.',
            'Karşı köşeye geçin. Boşluk tuşuyla bitirin, Esc ile iptal edin.');
      }
    }
  };

  function history(from, to) {
    if (!idle() || !from.length) return;
    to.push(from.pop());
    controls();
    draw();
    hint();
  }
  byId('undo').onclick = () => history(covers, undone);
  byId('redo').onclick = () => history(undone, covers);
  byId('reset').onclick = () => {
    clear();
    say('Image cleared.', 'Görsel temizlendi.');
  };
  byId('download').onclick = async () => {
    if (!idle() || !covers.length) return;
    const token = revision;
    busy = true;
    controls();
    try {
      // Only committed, opaque covers are drawn. No original file, metadata or editor state.
      draw();
      const png = await new Promise(resolve => paper.toBlob(resolve, 'image/png'));
      if (token !== revision) return;
      if (!png || png.type !== 'image/png') throw Error();
      const link = document.createElement('a');
      const url = URL.createObjectURL(png);
      link.href = url;
      link.download = 'inkveil-redacted.png';
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      link.click();
      say('PNG ready. Check the downloaded copy before sharing.', 'PNG hazır. Paylaşmadan önce indirdiğiniz kopyayı kontrol edin.');
    } catch {
      if (token === revision) say('Could not save the PNG. Try a smaller image.', 'PNG kaydedilemedi. Daha küçük bir görsel deneyin.');
    } finally {
      if (token === revision) { busy = false; controls(); draw(); }
    }
  };
  clear();
})();

