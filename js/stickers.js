/* 스티커 — 글 위에 자유롭게 얹는 사진

   본문 사진은 글 사이에 자리를 잡고 들어가지만, 스티커는 판 위 어디에나
   놓이고 늘 글자보다 위에 그려진다. 몇 번째 장에 붙었는지와 그 장 안의
   자리만 기억한다. 자동 분할로 글이 다음 장으로 밀려도 스티커는 그대로다.

   자리·크기는 판 너비를 1 로 본 비율로 담는다. 캔버스 너비를 바꾸면
   스티커도 같은 비율로 따라 커지고 작아진다.

   외곽선과 그림자는 그림에 직접 구워 넣지 않고 따로 다룬다.
   - 외곽선: 그림의 알파를 둥글게 불려 그 색으로 칠한 판을 깔고 원래 그림을
     얹는다. 배경이 비치는 그림은 피사체 윤곽을, 꽉 찬 사진은 둥근 모서리
     네모를 따라간다. 화면과 저장 결과가 똑같도록 캔버스에서 구워 둔다.
   - 그림자: 돌리지 않은 바깥 칸에 drop-shadow 를 건다. 그림을 돌려도
     그림자는 늘 아래로 떨어진다. */

import { state } from './store.js?v=102';
import * as U from './ui.js?v=102';

const SRC_MAX = 1600;                 // 담아 둘 원본의 긴 변
const MIN_W = 0.03;                   // 판 너비 대비 가장 작은 크기
const MAX_W = 3;

export const STICKER_DEFAULT = {
  line: true, lineColor: '#FFFFFF', lineW: 6,
  shadow: true, opacity: 100,
};

const SHADOW = 'drop-shadow(0 3px 7px rgba(0,0,0,.28))';

const canvasW = () => state.text.style.width || 800;
const list = () => state.text.stickers;
const find = (id) => list().find(s => s.id === id);

/* ── 고른 스티커 ────────────────────────────── */
let selected = null;
let onSelect = () => {};
let notify = () => {};

export const selectedId = () => (find(selected) ? selected : null);
export function setHandlers({ select, change }) {
  if (select) onSelect = select;
  if (change) notify = change;
}

export function select(id) {
  if (selected === id) return;
  selected = id;
  repaintFrames();
  onSelect();
}

/* ── 그림 불러오기 · 굽기 ───────────────────── */
const loaded = new Map();             // data → Promise<Image>
const natural = new Map();            // data → { w, h }

function loadImg(data) {
  if (!loaded.has(data)) {
    loaded.set(data, new Promise((done) => {
      const im = new Image();
      im.onload = () => { natural.set(data, { w: im.naturalWidth, h: im.naturalHeight }); done(im); };
      im.onerror = () => done(null);
      im.src = data;
    }));
  }
  return loaded.get(data);
}

/* 외곽선 두께를 원본 그림의 픽셀로 바꾼다. 화면에 보이는 두께가 스티커
   크기와 상관없이 같도록, 작게 줄인 스티커일수록 그림 위에서는 굵게 칠한다. */
function lineInImage(s, nat) {
  if (!s.line || !(s.lineW > 0)) return 0;
  return Math.max(1, Math.round(s.lineW * nat.w / (s.w * canvasW())));
}

const keyOf = (s, t) => `${s.data.length}:${s.data.slice(-24)}|${t ? `${s.lineColor}:${t}` : '-'}`;

/* 스티커마다 마지막으로 구운 것 하나만 둔다. 굽는 동안에는 이걸 보여 준다. */
const baked = new Map();              // id → { key, url, pad, nw, nh }
const pending = new Map();            // id → key

function bakeNow(im, s, t) {
  const nw = im.naturalWidth;
  const nh = im.naturalHeight;
  if (!t) return { url: s.data, pad: 0, nw, nh };
  const cv = document.createElement('canvas');
  cv.width = nw + t * 2;
  cv.height = nh + t * 2;
  const g = cv.getContext('2d');
  /* 둥글게 둘러 찍어 알파를 불린다. 바깥 고리 하나로는 얇은 부분 안쪽에
     빈틈이 남을 수 있어 반지름을 몇 겹으로 나눠 찍는다. */
  const rings = Math.max(1, Math.ceil(t / 6));
  for (let r = 1; r <= rings; r++) {
    const rad = t * r / rings;
    const steps = Math.max(12, Math.min(72, Math.ceil(rad * 2 * Math.PI / 1.5)));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      g.drawImage(im, t + Math.cos(a) * rad, t + Math.sin(a) * rad);
    }
  }
  g.drawImage(im, t, t);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = s.lineColor || '#FFFFFF';
  g.fillRect(0, 0, cv.width, cv.height);
  g.globalCompositeOperation = 'source-over';
  g.drawImage(im, t, t);
  let url = cv.toDataURL('image/webp', 0.95);
  // webp 를 못 만드는 브라우저는 png 를 돌려준다. 그것도 괜찮다.
  if (!url.startsWith('data:image/')) url = cv.toDataURL('image/png');
  return { url, pad: t, nw, nh };
}

async function bake(s) {
  const im = await loadImg(s.data);
  if (!im) return null;
  const nat = { w: im.naturalWidth, h: im.naturalHeight };
  const t = lineInImage(s, nat);
  const key = keyOf(s, t);
  const have = baked.get(s.id);
  if (have?.key === key) return have;
  const out = { key, ...bakeNow(im, s, t) };
  baked.set(s.id, out);
  return out;
}

/* 지금 값으로 구운 게 있으면 그걸, 없으면 있는 것(또는 원본)을 주고
   뒤에서 구운 다음 다시 그려 달라고 한다. */
function bakedFor(s) {
  const nat = natural.get(s.data);
  const have = baked.get(s.id);
  if (nat) {
    const key = keyOf(s, lineInImage(s, nat));
    if (have?.key === key) return have;
  }
  const want = nat ? keyOf(s, lineInImage(s, nat)) : 'load';
  if (pending.get(s.id) !== want) {
    pending.set(s.id, want);
    bake(s).then(() => {
      if (pending.get(s.id) === want) pending.delete(s.id);
      notify();
    });
  }
  if (have && have.nw) return have;
  return { url: s.data, pad: 0, nw: nat?.w || 1, nh: nat?.h || 1 };
}

/* 저장하기 전에 — 모든 스티커가 지금 값으로 구워질 때까지 기다린다 */
export async function ready() {
  await Promise.all(list().map(s => bake(s)));
}

/* ── 판 위에 그리기 ─────────────────────────── */

/* 그림 상자의 크기(판 위 px). 외곽선만큼 바깥으로 넓어진다. */
function boxSize(s, b) {
  const W = canvasW();
  const inner = s.w * W;
  const k = inner / (b.nw || 1);
  return { w: (b.nw + b.pad * 2) * k, h: (b.nh + b.pad * 2) * k };
}

function place(node, s, size) {
  const W = canvasW();
  node.style.left = `${s.x * W}px`;
  node.style.top = `${s.y * W}px`;
  node.style.width = `${size.w}px`;
  node.style.height = `${size.h}px`;
}

function paintOne(s, edit) {
  const b = bakedFor(s);
  const size = boxSize(s, b);
  const img = U.el('img', { class: 'stk-img', alt: '', draggable: 'false' });
  img.src = b.url;
  img.style.transform = s.rot ? `rotate(${s.rot}deg)` : '';
  const box = U.el('div', {
    class: 'stk' + (s.lock ? ' is-locked' : ''),
    'data-stk': s.id,
  }, [img]);
  place(box, s, size);
  box.style.opacity = String((s.opacity ?? 100) / 100);
  box.style.filter = s.shadow ? SHADOW : '';
  if (!edit) box.style.pointerEvents = 'none';
  return box;
}

/* 고른 스티커를 감싸는 틀과 손잡이. 미리보기에만 그린다. */
function frameOf(s) {
  const b = bakedFor(s);
  const size = boxSize(s, b);
  const handles = s.lock ? [] : [
    ...['nw', 'ne', 'sw', 'se'].map(h => U.el('span', { class: `stk-h stk-${h}`, 'data-h': h })),
    U.el('span', { class: 'stk-stem' }),
    U.el('span', { class: 'stk-h stk-rot', 'data-h': 'rot', title: '돌리기 — Shift 를 누르면 15° 씩' }),
  ];
  const f = U.el('div', { class: 'stk-frame' + (s.lock ? ' is-locked' : ''), 'data-frame': s.id }, handles);
  place(f, s, size);
  f.style.transform = `translate(-50%, -50%) rotate(${s.rot || 0}deg)`;
  return f;
}

const pageOf = (s, total) => Math.min(Math.max(1, s.page || 1), Math.max(1, total));

/* 한 장에 그 장의 스티커를 얹는다. total 은 저장할 때 나뉘는 장 수 —
   장이 줄어 없는 장에 붙은 스티커는 마지막 장에 보여 준다. */
export function paintStage(stage, page, total, edit = false) {
  stage.querySelector(':scope > .stk-layer')?.remove();
  const mine = list().filter(s => pageOf(s, total) === page);
  if (!mine.length) return;
  const layer = U.el('div', { class: 'stk-layer', 'data-page': String(page) },
    mine.map(s => paintOne(s, edit)));
  if (edit) {
    const s = find(selected);
    if (s && pageOf(s, total) === page) layer.appendChild(frameOf(s));
  }
  stage.appendChild(layer);
}

/* 고른 것이 바뀌면 틀만 다시 단다. 판 전체를 다시 그릴 것까지는 없다. */
function repaintFrames() {
  const host = document.getElementById('stageHost');
  if (!host) return;
  host.querySelectorAll('.stk-frame').forEach(n => n.remove());
  const s = find(selected);
  if (!s) return;
  const box = host.querySelector(`.stk[data-stk="${s.id}"]`);
  box?.parentElement.appendChild(frameOf(s));
}

/* ── 미리보기에서 다루기 ────────────────────── */

const isTyping = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

/* 미리보기에 배율이 걸려 있으면 화면 거리를 판 위의 거리로 되돌려야 한다 */
function stageScale(stage) {
  const w = stage.offsetWidth;
  return w ? stage.getBoundingClientRect().width / w : 1;
}

export function bindStickers(host, onChange) {
  let drag = null;

  const nodesOf = (id) => ({
    box: host.querySelector(`.stk[data-stk="${id}"]`),
    frame: host.querySelector(`.stk-frame[data-frame="${id}"]`),
  });

  const live = (s) => {
    const { box, frame } = nodesOf(s.id);
    const b = bakedFor(s);
    const size = boxSize(s, b);
    if (box) {
      place(box, s, size);
      box.querySelector('.stk-img').style.transform = s.rot ? `rotate(${s.rot}deg)` : '';
    }
    if (frame) {
      place(frame, s, size);
      frame.style.transform = `translate(-50%, -50%) rotate(${s.rot || 0}deg)`;
    }
  };

  /* 글보다 먼저 잡아야 본문 사진 끌기·배경 끌기가 끼어들지 않는다 */
  host.addEventListener('pointerdown', (e) => {
    if (state.tab !== 'text' || e.button > 0) return;
    const handle = e.target.closest?.('.stk-h');
    const box = handle ? null : e.target.closest?.('.stk:not(.is-locked)');
    if (!handle && !box) {
      // 빈 곳을 누르면 고른 것을 놓는다. 글을 누르는 일은 그대로 일어난다.
      if (selected && !e.target.closest?.('.stk-frame')) select(null);
      return;
    }
    const id = handle ? handle.closest('.stk-frame').dataset.frame : box.dataset.stk;
    const s = find(id);
    if (!s || s.lock) return;
    e.preventDefault();
    e.stopImmediatePropagation();

    select(id);
    const stage = (box || handle).closest('.stage');
    const k = stageScale(stage);
    const r = stage.getBoundingClientRect();
    const W = canvasW();
    // 판 위 좌표(px)
    const at = (ev) => ({ x: (ev.clientX - r.left) / k, y: (ev.clientY - r.top) / k });
    const p0 = at(e);
    const c = { x: s.x * W, y: s.y * W };
    drag = {
      s, kind: handle ? handle.dataset.h : 'move', at, p0, c,
      x0: s.x, y0: s.y, w0: s.w, rot0: s.rot || 0,
      d0: Math.hypot(p0.x - c.x, p0.y - c.y) || 1,
      a0: Math.atan2(p0.y - c.y, p0.x - c.x),
      maxY: stage.offsetHeight / W,
      moved: false, pointer: e.pointerId,
    };
    host.setPointerCapture?.(e.pointerId);
    host.dataset.stkDrag = drag.kind;           // 끄는 동안 커서를 손잡이 모양 그대로 둔다
  }, true);

  host.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const { s, at, p0, c } = drag;
    const p = at(e);
    const W = canvasW();
    if (drag.kind === 'move') {
      s.x = Math.min(1, Math.max(0, drag.x0 + (p.x - p0.x) / W));
      s.y = Math.min(drag.maxY, Math.max(0, drag.y0 + (p.y - p0.y) / W));
    } else if (drag.kind === 'rot') {
      let deg = drag.rot0 + (Math.atan2(p.y - c.y, p.x - c.x) - drag.a0) * 180 / Math.PI;
      deg = ((deg + 180) % 360 + 360) % 360 - 180;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      s.rot = Math.round(deg * 10) / 10;
    } else {
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      s.w = Math.min(MAX_W, Math.max(MIN_W, drag.w0 * d / drag.d0));
    }
    drag.moved = true;
    live(s);
  });

  const end = (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const moved = drag.moved;
    drag = null;
    delete host.dataset.stkDrag;
    if (moved) onChange();
  };
  host.addEventListener('pointerup', end);
  host.addEventListener('pointercancel', end);

  /* 스티커를 누른 뒤 따라오는 click 이 「편집기 줄로 가기」를 부르지 않게 한다 */
  host.addEventListener('click', (e) => {
    if (e.target.closest?.('.stk, .stk-frame')) e.stopImmediatePropagation();
  }, true);

  /* 고른 스티커 — 지우기·놓기·한 칸씩 옮기기 */
  document.addEventListener('keydown', (e) => {
    if (state.tab !== 'text' || isTyping(document.activeElement)) return;
    const s = find(selected);
    if (!s) return;
    if (e.key === 'Escape') { select(null); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      remove(s.id, onChange);
      return;
    }
    const step = (e.shiftKey ? 10 : 1) / canvasW();
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!mv || s.lock) return;
    e.preventDefault();
    s.x = Math.min(1, Math.max(0, s.x + mv[0]));
    s.y = Math.max(0, s.y + mv[1]);
    live(s);
    onChange();
  });
}

/* ── 넣기 · 빼기 ────────────────────────────── */

function shrink(dataUrl) {
  return new Promise((done) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, SRC_MAX / Math.max(im.naturalWidth, im.naturalHeight));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(im.naturalWidth * k));
      cv.height = Math.max(1, Math.round(im.naturalHeight * k));
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      // webp 는 투명한 곳을 그대로 지킨다. 못 만들면 png 가 온다 — 더 작은 쪽을 쓴다.
      const out = cv.toDataURL('image/webp', 0.95);
      done(out.length < dataUrl.length || k < 1 ? out : dataUrl);
    };
    im.onerror = () => done(null);
    im.src = dataUrl;
  });
}

const readFile = (file) => new Promise((done) => {
  const fr = new FileReader();
  fr.onload = () => done(fr.result);
  fr.onerror = () => done(null);
  fr.readAsDataURL(file);
});

/* 지금 화면에 가장 많이 보이는 장과, 그 장에서 보이는 부분의 한가운데 */
function landingSpot() {
  const host = document.getElementById('stageHost');
  const stages = host ? [...host.querySelectorAll('.stage')] : [];
  const view = document.getElementById('previewScroll') || document.documentElement;
  const vr = view.getBoundingClientRect();
  let best = { page: 1, y: 0.4, seen: -1 };
  stages.forEach((st, i) => {
    const r = st.getBoundingClientRect();
    const top = Math.max(r.top, vr.top, 0);
    const bot = Math.min(r.bottom, vr.bottom, window.innerHeight);
    const seen = bot - top;
    if (seen <= best.seen) return;
    const k = r.height / (st.offsetHeight || 1);
    const mid = seen > 0 ? ((top + bot) / 2 - r.top) / k : st.offsetHeight / 2;
    best = { page: Number(st.dataset.page) || i + 1, y: mid / canvasW(), seen };
  });
  return best;
}

export async function addFiles(files, onChange, after) {
  const imgs = [...files].filter(f => f && f.type.startsWith('image/'));
  if (!imgs.length) return;
  const spot = landingSpot();
  let n = 0;
  for (const f of imgs) {
    const raw = await readFile(f);
    const data = raw && await shrink(raw);
    if (!data) continue;
    const id = 's' + Math.random().toString(36).slice(2, 9);
    list().push({
      id, data, page: spot.page,
      x: Math.min(0.9, 0.5 + n * 0.04), y: spot.y + n * 0.04,
      w: 0.3, rot: 0, lock: false, ...STICKER_DEFAULT,
    });
    selected = id;
    n++;
  }
  if (!n) { U.toast('그림 파일을 읽지 못했습니다'); return; }
  after?.();
  onChange();
}

let pickerEl = null;
export function pick(onChange, after) {
  if (!pickerEl) {
    pickerEl = U.el('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
    document.body.appendChild(pickerEl);
  }
  pickerEl.onchange = () => {
    const files = [...(pickerEl.files || [])];
    pickerEl.value = '';
    addFiles(files, onChange, after);
  };
  pickerEl.click();
}

export function remove(id, onChange) {
  const i = list().findIndex(s => s.id === id);
  if (i < 0) return;
  const [gone] = list().splice(i, 1);
  baked.delete(id);
  if (selected === id) selected = null;
  onSelect();
  onChange();
  U.toast('스티커를 뺐습니다', 4000, {
    label: '되돌리기',
    onClick: () => { list().splice(i, 0, gone); selected = gone.id; onSelect(); onChange(); },
  });
}

/* 겹치는 순서 — 목록 뒤쪽일수록 위에 그려진다 */
export function raise(id, top) {
  const i = list().findIndex(s => s.id === id);
  if (i < 0) return;
  const [s] = list().splice(i, 1);
  if (top) list().push(s); else list().unshift(s);
}
