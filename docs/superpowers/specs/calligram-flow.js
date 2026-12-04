/* Chữ chạy theo nét: bộ máy dùng chung cho các bản mẫu (lấy từ 2026-12-04-calligram-mockup-flow.html, giữ nguyên thuật toán và các con số).
   window.CalligramFlow = { analyse(nguồn, {inkFromBright}), build(phân_tích, chữ, N, {hand}), draw(ctx, bộ_chữ, phân_tích, view, {background, glow, noText}), FLOW_MAX }
   Phông Amatic SC phải được trang nạp trước (xem @font-face trong từng bản mẫu); đo chữ phải đợi phông nạp xong. */
(function () {
  const FONT = '"Avenir Next Condensed","Arial Narrow","Roboto Condensed","Helvetica Neue",sans-serif';
  const HAND_FONT = '"Amatic SC",cursive';                    // phông kèm theo, đủ chữ tiếng Việt, giống nhau trên mọi máy
  const THR = .035;                                            // sáng hơn mức này thì để giấy trống
  const FLOW_MAX = 128000;                                     // thiết kế cho tới khoảng 128 nghìn chữ; cỡ lớn hơn thì dựng ở mức này

  function blur(a, r, passes, AW, AH) {
    let s = a;
    for (let p = 0; p < passes; p++) {
      const t = new Float32Array(a.length), u = new Float32Array(a.length);
      for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
        let sum = 0, n = 0;
        for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < AW) { sum += s[y * AW + xx]; n++; } }
        t[y * AW + x] = sum / n;
      }
      for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
        let sum = 0, n = 0;
        for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < AH) { sum += t[yy * AW + x]; n++; } }
        u[y * AW + x] = sum / n;
      }
      s = u;
    }
    return s;
  }

  // Phân tích ảnh: lượng mực D, và hướng nét (vuông góc với hướng đổi sáng), làm mượt để dòng chữ cong đều.
  // Mực lấy từ độ tối (1 - L) khi nền sáng; khi nền đen chữ phát sáng thì mực lấy từ độ sáng L: chỗ sáng chữ dày, chỗ tối để trống.
  function analyse(source, opt) {
    const bright = !!(opt && opt.inkFromBright);
    const AW = source.width, AH = source.height, n = AW * AH;
    const d = source.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, AW, AH).data, L = new Float32Array(n);
    for (let i = 0; i < n; i++) L[i] = (.2126 * d[i * 4] + .7152 * d[i * 4 + 1] + .0722 * d[i * 4 + 2]) / 255;
    const Lb = blur(L, 1, 2, AW, AH), D = new Float32Array(n);
    let E = new Float32Array(n), F = new Float32Array(n), G = new Float32Array(n);
    for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
      const i = y * AW + x, xl = Math.max(0, x - 1), xr = Math.min(AW - 1, x + 1), yu = Math.max(0, y - 1), yd = Math.min(AH - 1, y + 1);
      D[i] = Math.min(1, Math.max(0, ((bright ? L[i] : 1 - L[i]) - .06) / .86));
      const gx = Lb[y * AW + xr] - Lb[y * AW + xl], gy = Lb[yd * AW + x] - Lb[yu * AW + x];
      E[i] = gx * gx; F[i] = gx * gy; G[i] = gy * gy;
    }
    E = blur(E, 4, 3, AW, AH); F = blur(F, 4, 3, AW, AH); G = blur(G, 4, 3, AW, AH);
    const TX = new Float32Array(n), TY = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const th = .5 * Math.atan2(2 * F[i], E[i] - G[i] - 1e-4) + Math.PI / 2;   // 1e-4: chỗ phẳng thì chữ nằm ngang
      TX[i] = Math.cos(th); TY[i] = Math.sin(th);
    }
    return { AW, AH, D, TX, TY, SRC: d, fields: {}, memo: new Map() };
  }

  // Bảng màu của chữ: sắc màu của ảnh, đẩy xa khỏi màu xám; trên nền đen thì sáng rực, trên nền sáng thì đậm như mực.
  // Bảng này chỉ được tô vào bên trong nét chữ, nên bỏ chữ đi thì không còn màu nào.
  function fieldFor(an, glow) {
    if (an.fields[glow]) return an.fields[glow];
    const { AW, AH, SRC } = an, f = document.createElement('canvas'); f.width = AW; f.height = AH;
    const fg = f.getContext('2d'), im = fg.createImageData(AW, AH), o = im.data;
    for (let p = 0; p < o.length; p += 4) {
      const v = [SRC[p], SRC[p + 1], SRC[p + 2]], m = Math.max(v[0], v[1], v[2], 1), lo = Math.min(v[0], v[1], v[2]), k = m - lo < 8 ? 0 : .6;
      for (let c = 0; c < 3; c++) { const h = Math.max(0, Math.min(1, (v[c] - lo * k) / (m - lo * k))); o[p + c] = glow ? 40 + h * 217 : h * 107; }
      o[p + 3] = 255;
    }
    fg.putImageData(im, 0, 0);
    return (an.fields[glow] = f);
  }

  // Rải dòng chữ: hạt giống quét từ trên xuống, mỗi dòng đi theo hướng nét cho tới khi chạm dòng khác, ra khỏi vùng tối hoặc quá dài.
  function trace(an, s0, HAND) {
    const { AW, AH, D, TX, TY } = an;
    const idx = (x, y) => (Math.min(AH - 1, Math.max(0, y | 0))) * AW + Math.min(AW - 1, Math.max(0, x | 0));
    const dark = (x, y) => D[idx(x, y)];
    const sepAt = (x, y) => s0 * (.5 + 1.5 * Math.pow(1 - dark(x, y), 1.6));
    let seed = 3; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const cell = .5 * s0, gw = Math.ceil(AW / cell), gh = Math.ceil(AH / cell), grid = new Array(gw * gh);
    const add = (x, y) => { const k = ((y / cell) | 0) * gw + ((x / cell) | 0); (grid[k] || (grid[k] = [])).push(x, y); };
    const near = (x, y, r) => {
      const c0 = Math.max(0, ((x - r) / cell) | 0), c1 = Math.min(gw - 1, ((x + r) / cell) | 0);
      const r0 = Math.max(0, ((y - r) / cell) | 0), r1 = Math.min(gh - 1, ((y + r) / cell) | 0), rr = r * r;
      for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
        const b = grid[cy * gw + cx]; if (!b) continue;
        for (let j = 0; j < b.length; j += 2) { const dx = b[j] - x, dy = b[j + 1] - y; if (dx * dx + dy * dy < rr) return true; }
      }
      return false;
    };
    function walk(x, y, sx, sy) {
      const out = []; let len = 0, px = sx, py = sy;
      const maxLen = sepAt(x, y) * (HAND ? 22 + rnd() * 18 : 90);
      for (let k = 0; k < 4000 && len < maxLen; k++) {
        const sep = sepAt(x, y), h = sep * .4;
        let i = idx(x, y), tx = TX[i], ty = TY[i]; if (tx * px + ty * py < 0) { tx = -tx; ty = -ty; }
        const mx = x + tx * h / 2, my = y + ty * h / 2;
        i = idx(mx, my); let ux = TX[i], uy = TY[i]; if (ux * tx + uy * ty < 0) { ux = -ux; uy = -uy; }
        const nx = x + ux * h, ny = y + uy * h;
        if (nx < 0 || ny < 0 || nx >= AW || ny >= AH || dark(nx, ny) < THR || near(nx, ny, sepAt(nx, ny) * (HAND ? .72 - .32 * dark(nx, ny) : .75))) break;
        out.push(nx, ny); x = nx; y = ny; px = ux; py = uy; len += h;
      }
      return out;
    }
    const lines = [], sd = .5 * s0;
    for (let y0 = sd / 2; y0 < AH; y0 += sd) for (let x0 = sd / 2; x0 < AW; x0 += sd) {
      const x = HAND ? Math.min(AW - 1, x0 + (rnd() - .5) * sd) : x0, y = HAND ? Math.min(AH - 1, y0 + (rnd() - .5) * sd) : y0;
      if (dark(x, y) < THR) continue;
      const sep = sepAt(x, y);
      if (near(x, y, sep * .9)) continue;
      const i = idx(x, y), f = walk(x, y, TX[i], TY[i]), b = walk(x, y, -TX[i], -TY[i]);
      const pts = [];
      for (let j = b.length - 2; j >= 0; j -= 2) pts.push(b[j], b[j + 1]);
      pts.push(x, y); for (let j = 0; j < f.length; j++) pts.push(f[j]);
      let len = 0; for (let j = 2; j < pts.length; j += 2) len += Math.hypot(pts[j] - pts[j - 2], pts[j + 1] - pts[j - 1]);
      if (len < sep * 3) continue;
      for (let j = 0; j < pts.length; j += 2) add(pts[j], pts[j + 1]);
      lines.push(pts);
    }
    return { lines, sepAt };
  }

  // Đặt chữ dọc từng dòng, theo thứ tự thời gian; dòng nào cũng đọc từ trái sang phải.
  const mg = document.createElement('canvas').getContext('2d'), advCache = new Map();
  const adv = (c, HAND) => { const key = (HAND ? 'h' : 'm') + c; let w = advCache.get(key); if (w === undefined) { mg.font = '700 100px ' + (HAND ? HAND_FONT : FONT); w = mg.measureText(c).width / 100; advCache.set(key, w); } return w; };
  function layout(an, lines, sepAt, T, HAND) {
    const X = [], Y = [], A = [], S = [], C = [], B = [];
    const idx = (x, y) => (Math.min(an.AH - 1, Math.max(0, y | 0))) * an.AW + Math.min(an.AW - 1, Math.max(0, x | 0));
    const dark = (x, y) => an.D[idx(x, y)];
    let ti = 0, seed = 5, ws = 1;
    const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let pts of lines) {
      if (pts[pts.length - 2] < pts[0]) { const r = []; for (let j = pts.length - 2; j >= 0; j -= 2) r.push(pts[j], pts[j + 1]); pts = r; }
      const cum = [0];
      for (let j = 2; j < pts.length; j += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[j] - pts[j - 2], pts[j + 1] - pts[j - 1]));
      const total = cum[cum.length - 1];
      let seg = 0;
      const at = s => {                                        // điểm và hướng tại độ dài s dọc dòng
        while (seg < cum.length - 2 && cum[seg + 1] < s) seg++;
        while (seg > 0 && cum[seg] > s) seg--;
        const j = seg * 2, t = (s - cum[seg]) / ((cum[seg + 1] - cum[seg]) || 1);
        const dx = pts[j + 2] - pts[j], dy = pts[j + 3] - pts[j + 1];
        return [pts[j] + dx * t, pts[j + 1] + dy * t, Math.atan2(dy, dx)];
      };
      let s = 0;
      for (;;) {
        const c = T[ti % T.length];
        if (HAND && c === ' ') ws = .72 + rnd() * .7;           // mỗi từ một cỡ, như người viết tay
        const p = at(s), f = sepAt(p[0], p[1]) * (HAND ? 1.25 * ws * (.9 + rnd() * .2) : 1.15), w = adv(c, HAND) * f;
        if (s + w > total) break;
        const m = at(s + w / 2);
        if (c !== ' ') {
          const a = m[2] + (HAND ? (rnd() - .5) * .22 : 0), off = HAND ? (rnd() - .5) * .16 * f : 0;
          X.push(m[0] - Math.sin(m[2]) * off); Y.push(m[1] + Math.cos(m[2]) * off); A.push(a); S.push(f); C.push(c); B.push(dark(m[0], m[1]));
        }
        ti++; s += w * (HAND ? .98 : 1.03);
      }
    }
    return { X, Y, A, S, C, B, count: ti, lines: lines.length };
  }

  // Dựng bộ chữ: chỉnh khoảng cách dòng cho tới khi số chữ khớp N trong 3%. text: chuỗi gốc; chữ hoa chỉ là cách hiển thị.
  function build(an, text, N, opt) {
    const HAND = !(opt && opt.hand === false), t0 = performance.now();
    const TXT = Array.from(text.normalize('NFC').replace(/\s+/g, ' ').trim() + ' ');
    const T = HAND ? TXT.map(c => c.toUpperCase().normalize('NFC')) : TXT;
    let ink = 0; for (let i = 0; i < an.D.length; i++) if (an.D[i] >= THR) ink++;
    const key = N + '|' + HAND + '|' + text.length;
    let s0 = an.memo.get(key) || Math.sqrt(ink / (N * 1.1)), r;
    for (let it = 0; it < 5; it++) {
      const t = trace(an, s0, HAND); r = layout(an, t.lines, t.sepAt, T, HAND);
      if (Math.abs(r.count - N) / N < .03) break;
      s0 *= Math.sqrt(r.count / N);
    }
    an.memo.set(key, s0);
    r.ms = Math.round(performance.now() - t0); r.target = N; r.hand = HAND;
    return r;
  }

  // Mỗi chữ cái được vẽ sẵn một lần thành hình trắng (vẽ chữ xoay trực tiếp rất chậm), rồi chỉ dán lại.
  const sprites = new Map();
  function sprite(c, wt, P, HAND) {                             // wt: 0 thường, 1 đậm, 2 và 3 đậm có viền dày dần
    const key = (HAND ? 'h' : 'm') + wt + P + c; let sp = sprites.get(key); if (sp) return sp;
    const t = document.createElement('canvas'), tg = t.getContext('2d'), font = (HAND || wt ? '700 ' : '500 ') + P + 'px ' + (HAND ? HAND_FONT : FONT);
    tg.font = font;
    const w = Math.ceil(tg.measureText(c).width + P * .4), h = Math.ceil(P * 1.6);
    t.width = w; t.height = h;
    tg.font = font; tg.textAlign = 'center'; tg.textBaseline = 'middle'; tg.fillStyle = tg.strokeStyle = '#fff'; tg.lineJoin = 'round';
    tg.fillText(c, w / 2, h / 2);
    if (wt >= 2) { tg.lineWidth = P * (wt === 3 ? .1 : .05); tg.strokeText(c, w / 2, h / 2); }   // chỗ càng tối nét mực càng dày
    sp = { t, w, h, P }; sprites.set(key, sp); return sp;
  }
  const layer = document.createElement('canvas'), lg = layer.getContext('2d');
  const pyr = [0, 0, 0].map(() => document.createElement('canvas'));

  // view: { ox, oy, s, px } — toạ độ của phép phân tích nhân s rồi cộng (ox, oy); px: tỉ lệ điểm ảnh của màn hình.
  function draw(g, gs, an, view, opt) {
    const cv = g.canvas, { ox, oy, s } = view, px = view.px || 1, { background, glow, noText } = opt;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.fillStyle = background; g.fillRect(0, 0, cv.width, cv.height);
    if (noText || !gs) return;
    layer.width = cv.width; layer.height = cv.height;
    const { X, Y, A, S, C, B } = gs, HAND = gs.hand, m = 40 * px;
    lg.imageSmoothingEnabled = true;
    for (let i = 0; i < X.length; i++) {
      const x = ox + X[i] * s, y = oy + Y[i] * s;
      if (x < -m || y < -m || x > cv.width + m || y > cv.height + m) continue;
      const em = S[i] * s, wt = HAND ? (B[i] > .7 ? 3 : B[i] > .45 ? 2 : 1) : (B[i] > .55 ? 1 : 0);
      const sp = sprite(C[i], wt, em < 12 ? 16 : em < 36 ? 48 : 128, HAND);
      const k = em / sp.P, ca = Math.cos(A[i]) * k, sa = Math.sin(A[i]) * k;
      lg.setTransform(ca, sa, -sa, ca, x, y);
      lg.drawImage(sp.t, -sp.w / 2, -sp.h / 2);
    }
    lg.setTransform(1, 0, 0, 1, 0, 0);
    lg.globalCompositeOperation = 'source-in';                  // tô màu chỉ vào bên trong nét chữ
    lg.drawImage(fieldFor(an, !!glow), ox, oy, an.AW * s, an.AH * s);
    lg.globalCompositeOperation = 'source-over';
    g.drawImage(layer, 0, 0);
    if (glow) {                                                 // quầng sáng: lớp chữ thu nhỏ một nửa mỗi bước rồi cộng sáng trở lại
      let from = cv;
      for (const t of pyr) { t.width = Math.ceil(from.width / 2); t.height = Math.ceil(from.height / 2); t.getContext('2d').drawImage(from, 0, 0, t.width, t.height); from = t; }
      g.globalCompositeOperation = 'lighter'; g.imageSmoothingEnabled = true;
      g.globalAlpha = .55; g.drawImage(pyr[1], 0, 0, cv.width, cv.height);
      g.globalAlpha = .4; g.drawImage(pyr[2], 0, 0, cv.width, cv.height);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    }
  }

  window.CalligramFlow = { analyse, build, draw, FLOW_MAX };
})();
