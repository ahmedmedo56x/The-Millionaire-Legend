/* قص دائري للصورة الشخصية + نافذة التعديل + إظهار الصورة في الرئيسية */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const $ = (q) => document.querySelector(q);

  ML.cropAvatar = (file) => new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type || '')) { reject(new Error('not-image')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read-failed'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('decode-failed'));
      img.onload = () => {
        const S = 280;
        const box = document.createElement('div');
        box.className = 'sheet crop';
        box.innerHTML = '<div class="sheet-card"><h3>حرّك الصورة وكبّرها</h3><div class="stage"><canvas width="' + S + '" height="' + S + '"></canvas><i></i></div>' +
          '<div class="zoom" dir="ltr"><button type="button" data-z="-1" aria-label="تصغير">−</button><input type="range" min="0.5" max="4" step="0.01" value="1" aria-label="تكبير وتصغير"><button type="button" data-z="1" aria-label="تكبير">+</button></div><button type="button" class="btn gold">تم</button><button type="button" class="btn">إلغاء</button></div>';
        document.body.appendChild(box);
        const cv = box.querySelector('canvas'), zoom = box.querySelector('input'), [ok, no] = box.querySelectorAll('button.btn');
        const base = S / Math.min(img.width, img.height);
        let z = 1, x = 0, y = 0;
        const points = new Map();
        const draw = () => {
          const w = img.width * base * z, h = img.height * base * z;
          const lx = Math.abs(w - S) / 2, ly = Math.abs(h - S) / 2;
          x = Math.min(lx, Math.max(-lx, x));
          y = Math.min(ly, Math.max(-ly, y));
          const c = cv.getContext('2d');
          c.fillStyle = '#fff';
          c.fillRect(0, 0, S, S);
          c.drawImage(img, (S - w) / 2 + x, (S - h) / 2 + y, w, h);
        };
        const gap = () => { const [a, b] = [...points.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
        cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); points.set(e.pointerId, [e.clientX, e.clientY]); };
        cv.onpointerup = cv.onpointercancel = (e) => points.delete(e.pointerId);
        cv.onpointermove = (e) => {
          const prev = points.get(e.pointerId);
          if (!prev) return;
          const before = points.size === 2 ? gap() : 0;
          points.set(e.pointerId, [e.clientX, e.clientY]);
          if (points.size === 2) { if (before) z = Math.min(4, Math.max(0.5, z * gap() / before)); zoom.value = z; }
          else { x += e.clientX - prev[0]; y += e.clientY - prev[1]; }
          draw();
        };
        zoom.oninput = () => { z = Number(zoom.value); draw(); };
        box.querySelectorAll('[data-z]').forEach((btn) => {
          btn.onclick = () => { z = Math.min(4, Math.max(0.5, z * (btn.dataset.z > 0 ? 1.2 : 1 / 1.2))); zoom.value = z; draw(); };
        });
        cv.onwheel = (e) => { e.preventDefault(); z = Math.min(4, Math.max(0.5, z * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); zoom.value = z; draw(); };
        const done = (value) => { box.remove(); resolve(value); };
        ok.onclick = () => {
          const out = document.createElement('canvas');
          out.width = out.height = 200;
          out.getContext('2d').drawImage(cv, 0, 0, 200, 200);
          done(out.toDataURL('image/jpeg', 0.85));
        };
        no.onclick = () => done(null);
        draw();
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

  function paint() {
    const src = (ML.storage && ML.storage.profile && ML.storage.profile.avatar) || '';
    const home = $('#home .hello-av');
    if (home && home.dataset.src !== src) {
      home.dataset.src = src;
      if (!home.dataset.icon) home.dataset.icon = home.innerHTML;
      if (src) { const i = new Image(); i.src = src; i.alt = ''; home.replaceChildren(i); }
      else home.innerHTML = home.dataset.icon;
    }
    const pick = $('#sheetAvatar');
    if (pick) { pick.hidden = !src; if (src && pick.getAttribute('src') !== src) pick.src = src; }
  }
  document.addEventListener('click', (e) => {
    const sheet = $('#profileSheet');
    if (!sheet) return;
    if (e.target.closest('#editProfileBtn')) sheet.hidden = false;
    if (e.target.closest('#closeProfileBtn') || e.target === sheet) sheet.hidden = true;
    setTimeout(paint, 0);
  });
  document.addEventListener('ml:screen', () => { const s = $('#profileSheet'); if (s) s.hidden = true; paint(); });
  setInterval(paint, 1000);
})();
