/* =========================================================
   风型测试 / 核心逻辑
   ========================================================= */

(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  const state = {
    idx: 0,
    answers: [],
    lock: false,
  };

  /* 定制链接：?i=类型 —— 无论怎么答，结果都锁到这个类型。
     普通链接不带这个参数，是真算的。 */
  const LOCKED = (() => {
    try {
      const k = new URLSearchParams(location.search).get('i');
      return k && TYPES[k] ? k : null;
    } catch (e) {
      return null;
    }
  })();

  function withLock(url) {
    return LOCKED ? url + '&i=' + LOCKED : url;
  }

  /* ---------------- 工具 ---------------- */
  /* file:// 下 replaceState / origin 会出问题，统一兜底 */
  function safeHistory(url) {
    try {
      history.replaceState(null, '', url || location.pathname);
    } catch (e) {
      /* 本地双击打开时忽略即可 */
    }
  }

  function baseUrl() {
    if (location.protocol === 'file:') return location.href.split('?')[0];
    return location.origin + location.pathname;
  }

  function isLocalFile() {
    return location.protocol === 'file:';
  }

  /* ---------------- 计分 ---------------- */
  const DIM_KEYS = ['vis', 'dir', 'temp', 'den'];

  function computeScores() {
    const sum = { vis: 0, dir: 0, temp: 0, den: 0 };
    const lo = { vis: 0, dir: 0, temp: 0, den: 0 };
    const hi = { vis: 0, dir: 0, temp: 0, den: 0 };
    state.answers.forEach((optIdx, qIdx) => {
      const opts = QUESTIONS[qIdx].o;
      DIM_KEYS.forEach((k, i) => {
        sum[k] += opts[optIdx].v[i];
        lo[k] += Math.min.apply(null, opts.map((o) => o.v[i]));
        hi[k] += Math.max.apply(null, opts.map((o) => o.v[i]));
      });
    });
    const out = {};
    DIM_KEYS.forEach((k) => {
      const span = hi[k] - lo[k];
      out[k] = span > 0 ? Math.round(((sum[k] - lo[k]) / span) * 100) : 50;
    });
    return out;
  }

  /* 用「气质特征」打分：每种风型有自己的偏置，取吻合度最高的那个 */
  function classify(scores) {
    let best = null;
    let bestS = -Infinity;
    TYPE_ORDER.forEach((key) => {
      const p = TYPES[key].profile;
      let s = 0;
      DIM_KEYS.forEach((k, i) => {
        s += p.w[i] * p.f[i] * (scores[k] - 50);
      });
      s += TYPES[key].bias || 0;
      if (s > bestS) {
        bestS = s;
        best = key;
      }
    });
    return { key: best, score: bestS };
  }

  /* 契合度：两个原型的距离 → 百分比 */
  function affinity(typeKey, partnerKey) {
    const a = TYPES[typeKey].center;
    const b = TYPES[partnerKey].center;
    let d = 0;
    DIM_KEYS.forEach((k) => {
      const diff = (a[k] - b[k]) / 100;
      d += diff * diff;
    });
    d = Math.sqrt(d) / 2; // 归一：最大对角距离 ~2
    const pct = Math.round((1 - d) * 100);
    return Math.max(58, Math.min(97, pct));
  }

  /* ---------------- 结果编码 ---------------- */
  function encode(scores) {
    return DIM_KEYS.map((k) =>
      Math.max(0, Math.min(100, Math.round(scores[k]))).toString(36).padStart(2, '0')
    ).join('');
  }

  function decode(str) {
    if (!str || str.length !== 8) return null;
    const out = {};
    for (let i = 0; i < 4; i++) {
      const v = parseInt(str.slice(i * 2, i * 2 + 2), 36);
      if (isNaN(v)) return null;
      out[DIM_KEYS[i]] = v;
    }
    return out;
  }

  /* ---------------- 界面切换 ---------------- */
  function show(id) {
    $$('.screen').forEach((el) => el.classList.remove('active'));
    const el = document.getElementById(id);
    if (el) el.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  /* ---------------- 答题 ---------------- */
  function renderQuestion() {
    const q = QUESTIONS[state.idx];
    const n = QUESTIONS.length;
    const pct = Math.round((state.idx / n) * 100);

    $('#q-index').textContent = String(state.idx + 1).padStart(2, '0') + ' / ' + n;
    $('#progress-fill').style.width = pct + '%';
    $('#q-text').textContent = q.q;

    const box = $('#options');
    box.innerHTML = '';
    q.o.forEach((opt, i) => {
      const btn = document.createElement('button');
      btn.className = 'option';
      btn.type = 'button';
      btn.style.animationDelay = i * 45 + 'ms';
      btn.innerHTML = '<span class="opt-mark">' + 'ABCD'[i] + '</span><span class="opt-text"></span>';
      btn.querySelector('.opt-text').textContent = opt.t;
      btn.addEventListener('click', () => pick(i));
      box.appendChild(btn);
    });
  }

  function pick(i) {
    if (state.lock) return;
    state.lock = true;
    const btns = $$('#options .option');
    btns[i].classList.add('chosen');

    setTimeout(() => {
      state.answers[state.idx] = i;
      if (state.idx < QUESTIONS.length - 1) {
        state.idx++;
        state.lock = false;
        renderQuestion();
      } else {
        $('#progress-fill').style.width = '100%';
        finish();
      }
    }, 260);
  }

  function finish() {
    setTimeout(() => {
      const scores = computeScores();
      const { key } = classify(scores);
      renderResult(LOCKED || key, scores);
      safeHistory(withLock('?r=' + encode(scores)));
      show('screen-result');
      state.lock = false;
    }, 220);
  }

  /* ---------------- 雷达图 ---------------- */
  function radarSVG(scores, color) {
    const cx = 110, cy = 110, R = 82;
    const ang = { vis: -90, dir: 0, temp: 90, den: 180 };
    const pt = (k, r) => {
      const a = (ang[k] * Math.PI) / 180;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    };

    let rings = '';
    [0.25, 0.5, 0.75, 1].forEach((f) => {
      const p = DIM_KEYS.map((k) => pt(k, R * f).join(',')).join(' ');
      rings += `<polygon points="${p}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="1"/>`;
    });
    let axes = '';
    DIM_KEYS.forEach((k) => {
      const [x, y] = pt(k, R);
      axes += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="rgba(255,255,255,.10)" stroke-width="1"/>`;
    });
    const poly = DIM_KEYS.map((k) => pt(k, (R * scores[k]) / 100).join(',')).join(' ');

    let labels = '';
    DIM_KEYS.forEach((k) => {
      const d = DIMENSIONS.find((x) => x.key === k);
      const [lx, ly] = pt(k, R + 16);
      labels += `<text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle"
        font-size="11" fill="rgba(255,255,255,.42)">${d.high}${scores[k] < 50 ? '·' : ''}</text>`;
    });

    return `<svg viewBox="0 0 220 220" class="radar">
      <defs>
        <linearGradient id="rg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity=".55"/>
          <stop offset="100%" stop-color="${color}" stop-opacity=".18"/>
        </linearGradient>
      </defs>
      ${rings}${axes}
      <polygon points="${poly}" fill="url(#rg)" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>
      ${DIM_KEYS.map((k) => {
        const [x, y] = pt(k, (R * scores[k]) / 100);
        return `<circle cx="${x}" cy="${y}" r="3" fill="${color}"/>`;
      }).join('')}
      ${labels}
    </svg>`;
  }

  /* ---------------- 结果页 ---------------- */
  let CURRENT = null;

  function renderResult(key, scores) {
    const t = TYPES[key];
    CURRENT = { key, scores };

    document.documentElement.style.setProperty('--accent', t.color);
    document.documentElement.style.setProperty('--accent2', t.color2);

    $('#res-glyph').textContent = t.glyph;
    $('#res-name').textContent = t.name;
    $('#res-en').textContent = 'THE ' + t.en.toUpperCase();
    $('#res-tagline').textContent = t.tagline;
    $('#res-code').textContent = t.code + '-' + encode(scores).slice(0, 2).toUpperCase();
    $('#res-rarity').textContent = t.rarity + '%';
    $('#res-radar').innerHTML = radarSVG(scores, t.color);

    $('#res-tags').innerHTML = t.tags.map((x) => `<span class="tag">${x}</span>`).join('');
    $('#res-long').innerHTML = t.long
      .split('\n\n')
      .map((p) => `<p>${p}</p>`)
      .join('');

    $('#res-strengths').innerHTML = t.strengths.map((x) => `<li>${x}</li>`).join('');
    $('#res-weaknesses').innerHTML = t.weaknesses.map((x) => `<li>${x}</li>`).join('');
    $('#res-redflags').innerHTML = t.redflags.map((x) => `<li>${x}</li>`).join('');
    $('#res-love').textContent = t.love;

    /* 最佳伴侣 */
    const p = TYPES[t.partner];
    const pct = affinity(key, t.partner);
    $('#match-glyph').textContent = p.glyph;
    $('#match-name').textContent = p.name;
    $('#match-en').textContent = p.en;
    $('#match-pct').textContent = pct + '%';
    $('#match-line').textContent = t.matchLine;
    $('#match-reason').innerHTML = t.partnerReason
      .split('\n\n')
      .map((x) => `<p>${x}</p>`)
      .join('');

    const portrait = t.partnerPortrait || '';
    const wrap = $('.match-portrait-wrap');
    if (portrait) {
      $('#match-portrait').innerHTML = portrait
        .split('\n\n')
        .filter(Boolean)
        .map((x) => `<p>${x}</p>`)
        .join('');
      wrap.style.display = '';
    } else {
      wrap.style.display = 'none';
    }
    $('#match-stats').innerHTML = DIM_KEYS.map((k) => {
      const d = DIMENSIONS.find((x) => x.key === k);
      const a = t.center[k];
      const b = p.center[k];
      const same = Math.round(100 - Math.abs(a - b));
      return `<div class="mstat">
        <span class="mstat-k">${d.desc}</span>
        <span class="mstat-v">${same}%</span>
        <div class="mstat-bar"><i style="width:${same}%"></i></div>
      </div>`;
    }).join('');

    /* 维度条 */
    $('#res-dims').innerHTML = DIM_KEYS.map((k) => {
      const d = DIMENSIONS.find((x) => x.key === k);
      const v = scores[k];
      return `<div class="dimrow">
        <span class="dimrow-l">${d.low}</span>
        <div class="dimrow-bar"><i style="left:${v}%"></i></div>
        <span class="dimrow-r">${d.high}</span>
      </div>`;
    }).join('');

    $('#share-url').value = withLock(baseUrl() + '?r=' + encode(scores));

    if (isLocalFile()) {
      $('.share-sub').textContent = '本地预览模式：部署到线上之后，这里会生成可以直接发给别人的链接。';
    }

    /* 定制链接才显示的那颗小点 */
    const egg = $('#easter');
    if (egg) egg.style.display = LOCKED ? '' : 'none';
  }

  /* ---------------- 分享 ---------------- */
  function share() {
    const url = withLock(baseUrl() + '?r=' + encode(CURRENT.scores));
    const done = () => {
      const b = $('#btn-share');
      const old = b.textContent;
      b.textContent = '已复制 ✓';
      setTimeout(() => (b.textContent = old), 1600);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(url).then(done).catch(() => fallbackCopy(url, done));
    } else {
      fallbackCopy(url, done);
    }
  }

  function fallbackCopy(text, cb) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      cb();
    } catch (e) {
      alert('复制失败，手动复制这个链接：\n' + text);
    }
    document.body.removeChild(ta);
  }

  /* ---------------- 启动 ---------------- */
  function start() {
    state.idx = 0;
    state.answers = [];
    state.lock = false;
    document.documentElement.style.removeProperty('--accent');
    document.documentElement.style.removeProperty('--accent2');
    safeHistory(LOCKED ? '?i=' + LOCKED : undefined);
    show('screen-quiz');
    renderQuestion();
  }

  function init() {
    $('#btn-start').addEventListener('click', start);
    $('#btn-restart').addEventListener('click', start);
    $('#btn-share').addEventListener('click', share);

    $$('.back-home').forEach((b) =>
      b.addEventListener('click', () => {
        safeHistory(LOCKED ? '?i=' + LOCKED : undefined);
        show('screen-intro');
      })
    );

    const dot = $('#easter-dot');
    if (dot) {
      dot.addEventListener('click', () => {
        $('#easter-body').classList.toggle('open');
      });
    }

    /* 直接打开分享链接 → 展示对方的结果 */
    const params = new URLSearchParams(location.search);
    const r = params.get('r');
    if (r) {
      const scores = decode(r);
      if (scores) {
        const { key } = classify(scores);
        renderResult(LOCKED || key, scores);
        show('screen-result');
        $('#res-shared-banner').style.display = 'flex';
        return;
      }
    }
    show('screen-intro');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
