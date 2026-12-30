/* 부팅 · 탭 전환 · 미리보기 갱신 · 저장 */

import { state, loadAll, saveSoon, fontById, MINI } from './store.js?v=107';
import * as TextTab from './text-tab.js?v=107';
import * as HtmlTab from './html-tab.js?v=107';
import * as Capture from './capture.js?v=107';
import { nodeToBlob, downloadMany, copyToClipboard, shareBlobs, buildName } from './capture.js?v=107';
import { buildPayload, buildHtmlPayload } from './doc-io.js?v=107';
import * as SaveDir from './savedir.js?v=107';
import { ensureFont } from './fonts.js?v=107';
import { initDrawer, initDrawerModes, isMobile } from './drawer.js?v=107';
import { toast } from './ui.js?v=107';
import * as Stickers from './stickers.js?v=107';
import { initMini } from './mini.js?v=107';

/* index.html 의 app-version 과 짝을 이룬다. 브라우저가 둘 중 하나만 새로
   받으면 화면은 새것인데 동작은 옛것인 상태가 되어 원인 찾기가 어렵다.
   어긋나면 하단에 알려 준다. 고칠 때 두 값을 같이 올릴 것. */
const APP_VERSION = '107';

const $ = (id) => document.getElementById(id);

const host = () => $('stageHost');
const sizer = () => $('stageSizer');
const scroller = () => $('previewScroll');

/* 지금 배율. transform 으로 줄이므로 DOM 에서 읽지 않고 여기에 들고 있는다. */
let zoomLevel = 1;

/* 화면에 보이는 것을 그대로 줄인다.
   zoom 을 쓰면 레이아웃을 다시 계산해 글줄이 다시 접히지만,
   transform 은 이미 그려진 것을 그대로 줄이므로 줄바꿈이 바뀌지 않는다. */
function applyScale(z) {
  const h = host();
  zoomLevel = z;
  h.style.transform = z === 1 ? '' : `scale(${z})`;
  h.style.setProperty('--zinv', String(1 / z));   // 손잡이처럼 화면에서 크기가 일정해야 하는 것들
  // transform 은 자리를 원래 크기대로 차지하므로 스크롤 범위를 따로 맞춰 준다
  const s = sizer();
  s.style.width = Math.ceil(h.offsetWidth * z) + 'px';
  s.style.height = Math.ceil(h.offsetHeight * z) + 'px';
}

let renderTimer = null;

/* ── 미리보기 ───────────────────────────────── */
function setDims(w, h, count = 1) {
  const s = outOpts().scale;
  const label = `${Math.round(w * s)} × ${Math.round(h * s)} px`;
  $('dims').textContent = count > 1 ? `${label} · ${count}장` : label;
}

/* 「맞춤」배율 — 가로세로 모두 들어와야 한다. 너비만 맞추면 세로로 긴 글에서
   100% 와 다를 바가 없어진다. 모바일에서는 아래를 서랍이 덮으므로
   안쪽 여백을 빼고 재야 실제로 보이는 만큼에 맞는다. */
function fitScale() {
  const h = host();
  const keep = zoomLevel;
  applyScale(1);                        // 원래 크기를 재기 위해 잠시 되돌린다
  const box = scroller();
  const cs = getComputedStyle(box);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const availW = (box.clientWidth - padX) * 0.96;
  const availH = (box.clientHeight - padY) * 0.98;
  const natW = h.offsetWidth || 1;
  const natH = h.offsetHeight || 1;
  const z = Math.min(1, availW / natW, availH / natH);
  if (keep !== 1) applyScale(keep);
  return Math.max(0.05, z);
}

function applyZoom() {
  if (state.zoom !== 'fit') { applyScale(state.zoom); showZoom(state.zoom); paintZoomRange(state.zoom); return; }
  const z = fitScale();
  applyScale(z);
  showZoom(z);
  paintZoomRange(z);
}

/* ── 배율 ────────────────────────────────────
   미끄럼대로 조절한다. 왼쪽 끝(0)은 화면에 맞춤, 오른쪽 끝(100)이 100% 다.
   100% 위로는 올리지 않는다. 그 이상은 또렷해지지 않고 뿌옇게 커지기만 한다. */
const ZOOM_MIN = 0.05;
const ZOOM_MAX = 1;

/* 미끄럼대 — 왼쪽 끝(0)이 맞춤, 오른쪽 끝(100)이 100%.
   그 사이는 맞춤 배율에서 100% 까지를 고르게 나눈다. 맞춤보다 작게는
   줄지 않는다 — 그보다 작으면 글자가 뭉개져 볼 것이 없다. */
function zoomOfSlider(v, fit) {
  return Math.min(1, fit + (1 - fit) * (v / 100));
}

function sliderOfZoom(z, fit) {
  if (1 - fit < 0.001) return 100;
  return Math.round(Math.max(0, Math.min(1, (z - fit) / (1 - fit))) * 100);
}

function paintZoomRange(z, fit) {
  const el = $('zoomRange');
  if (!el) return;
  const v = state.zoom === 'fit' ? 0 : sliderOfZoom(z, fit ?? fitScale());
  el.value = String(v);
  el.style.setProperty('--fill', `${v}%`);
}

function currentZoom() {
  return zoomLevel;
}

function showZoom(z) {
  const el = $('zoomLabel');
  el.textContent = state.zoom === 'fit' ? '' : `${Math.round(z * 100)}%`;
}

function setZoom(z, fit) {
  const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
  state.zoom = clamped;
  applyScale(clamped);
  document.querySelectorAll('#zoomSeg .seg-btn').forEach((b) => {
    b.classList.toggle('is-active', parseFloat(b.dataset.zoom) === clamped);
  });
  showZoom(clamped);
  paintZoomRange(clamped, fit);
}

/* 맞춤으로 되돌린다 — 미끄럼대 왼쪽 끝과 같은 자리다. */
function setFit() {
  state.zoom = 'fit';
  document.querySelectorAll('#zoomSeg .seg-btn')
    .forEach(b => b.classList.toggle('is-active', b.dataset.zoom === 'fit'));
  applyZoom();
}

/* 두 손가락으로 오므리고 펴서 배율을 바꾼다. 그냥 두면 브라우저 제 줌이
   끼어들어 화면 전체가 커져 버리므로, 이 손짓은 여기서 가로챈다.
   맞춤 배율에서 100% 까지 — 미끄럼대와 같은 범위 안에서만 움직인다. */
function bindPinchZoom(box) {
  const gap = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  let base = 0;   // 손을 댄 순간의 두 손가락 사이
  let from = 1;   // 그때의 배율
  let fit = 1;    // 그때의 맞춤 배율 — 손짓 도중에는 다시 재지 않는다

  box.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2) { base = 0; return; }
    base = gap(e.touches);
    from = currentZoom();
    fit = fitScale();
  }, { passive: true });

  box.addEventListener('touchmove', (e) => {
    if (!base || e.touches.length !== 2) return;
    e.preventDefault();
    const z = Math.min(ZOOM_MAX, Math.max(fit, from * (gap(e.touches) / base)));
    if (z <= fit + 0.002) { if (state.zoom !== 'fit') setFit(); } else setZoom(z, fit);
  }, { passive: false });

  const done = (e) => { if (e.touches.length < 2) base = 0; };
  box.addEventListener('touchend', done, { passive: true });
  box.addEventListener('touchcancel', done, { passive: true });

  /* 사파리는 touch-action 을 무시하고 제 줌을 밀어붙인다. 그 손짓만 막는다. */
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) {
    box.addEventListener(t, (e) => e.preventDefault());
  }
}

/* HTML 탭의 미리보기는 iframe 안에 있다. 손가락은 그 안쪽 문서가 먼저 받으므로
   미리보기 칸에 걸어 둔 손짓이 닿지 않아, 브라우저 제 줌이 끼어들었다.
   iframe 은 그릴 때마다 새로 만들어지니 새 문서마다 한 번씩 걸어 준다. */
const pinched = new WeakSet();
function bindPinchToFrame() {
  const doc = HtmlTab.getShotDoc();
  if (!doc || pinched.has(doc)) return;
  pinched.add(doc);
  bindPinchZoom(doc);
}

async function renderNow() {
  host().classList.toggle('is-checker', state.checker);
  applyScale(1);

  if (state.tab === 'text') {
    const stages = TextTab.renderPreview(host());
    const first = stages[0];
    setDims(first.offsetWidth, first.offsetHeight, stages.length);
    $('statusMsg').textContent = '';
    $('statusMsg').className = 'status-msg';
  } else {
    const shot = await HtmlTab.renderPreview(host());
    bindPinchToFrame();
    if (shot) {
      const r = shot.getBoundingClientRect();
      setDims(Math.ceil(r.width), Math.ceil(r.height), 1);
    } else {
      $('dims').textContent = '—';
    }
  }
  applyZoom();
}

function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(renderNow, 220);
  saveSoon((err) => {
    const hint = $('saveHint');
    if (err) {
      // 사진을 여러 장 넣으면 브라우저 저장 한도를 넘긴다
      hint.textContent = '자동 저장 안 됨 — 사진 용량 초과';
      hint.classList.add('is-warn');
      return;
    }
    hint.classList.remove('is-warn');
    hint.textContent = '저장됨';
    setTimeout(() => { hint.textContent = ''; }, 1200);
  });
}

/* ── 내보내기 ───────────────────────────────── */

/* 저장 설정 — 배율·포맷·품질은 탭마다 따로다. 파일 이름과 저장 폴더는
   「어디에 어떤 이름으로」의 문제라 두 탭이 함께 쓴다. */
function outOpts() {
  if (state.tab === 'text') {
    const o = state.output;
    return { scale: o.scale, format: o.format, quality: o.quality };
  }
  const o = state.html.opts;
  return { scale: o.scale ?? 2, format: o.format || 'png', quality: o.quality ?? 0.92 };
}

function offscreen() {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:-100000px;top:0;z-index:-1;';
  document.body.appendChild(box);
  return box;
}

/* 배율이 캔버스 한계를 넘으면 조용히 빈 이미지가 나온다. 미리 낮추고 알린다. */
function safeScale(node, wanted) {
  const s = Capture.fitScale(node, wanted);
  if (s !== wanted) toast(`이미지가 너무 커서 배율을 ${s}x 로 낮춰 저장합니다`);
  return s;
}

async function collectBlobs(over = {}) {
  const { scale, format, quality } = { ...outOpts(), ...over };

  if (state.tab === 'text') {
    const st = state.text.style;
    const background = (format !== 'png' && st.transparent) ? '#FFFFFF' : null;
    const box = offscreen();
    try {
      await Stickers.ready();             // 외곽선을 지금 값으로 다 구운 뒤에 찍는다
      const parts = TextTab.buildExportStages();
      // 각주는 자리를 재야 앉으므로 판을 붙인 뒤에 부른다
      parts.forEach((p) => {
        box.appendChild(p.stage);
        TextTab.layoutFootnotes(p.stage);
        TextTab.sizeBgLayers(p.stage);
      });
      // HTML 배경은 판 크기대로 찍어 깔아야 하므로 다 채워질 때까지 기다린다
      await TextTab.paintHtmlBg(parts.map(p => p.stage));
      const blobs = [];
      let s = scale;
      for (const p of parts) s = Math.min(s, Capture.fitScale(p.stage, scale));
      if (s !== scale) toast(`이미지가 너무 커서 배율을 ${s}x 로 낮춰 저장합니다`);
      // 원본 정보는 PNG 에만 심을 수 있다. 장마다 그 장의 글만 담는다.
      const embed = state.output.embedSource && format === 'png';
      for (const p of parts) {
        blobs.push(await nodeToBlob(p.stage, {
          scale: s, format, quality, background,
          meta: embed ? buildPayload(p.source) : null,
        }));
      }
      return blobs;
    } finally { box.remove(); }
  }

  const shot = HtmlTab.getShotNode();
  if (!shot) throw new Error('미리보기가 아직 준비되지 않았습니다');
  const o = state.html.opts;
  const background = (format !== 'png' && o.transparent) ? '#FFFFFF' : null;
  // 축소된 상태 그대로 찍으면 크기가 어긋나므로 잠시 원래대로 돌린다
  const prev = zoomLevel;
  applyScale(1);
  try {
    const s = safeScale(shot, scale);
    // PNG 에는 코드와 이 탭 설정을 심어 둔다. 나중에 이 그림을 도로 끌어다 놓으면 되살린다.
    const meta = o.embedSource !== false && format === 'png' ? buildHtmlPayload() : null;
    return [await nodeToBlob(shot, { scale: s, format, quality, background, trim: o.trim, meta })];
  } finally { applyScale(prev); }
}

function busy(on, msg = '') {
  document.querySelectorAll('[data-act="save"], [data-act="copy"]').forEach((b) => { b.disabled = on; });
  $('statusMsg').textContent = msg;
  $('statusMsg').className = 'status-msg';
}

/* 직접 넣은 폰트는 파일 전체를 이미지에 심어야 해서 처음 한 번이 오래 걸린다.
   그 뒤로는 캐시가 돌아 곧바로 끝난다. */
function workingMessage() {
  if (state.tab !== 'text') return '이미지를 만드는 중…';
  const f = fontById(state.text.style.font);
  return f.source === 'local'
    ? `${f.label} 폰트를 이미지에 심는 중… 처음 한 번만 오래 걸립니다`
    : '이미지를 만드는 중…';
}

async function doSave() {
  /* 폴더 권한을 다시 받는 창은 누른 직후에만 열린다. 이미지를 만드느라
     시간이 흐르면 거절되므로 맨 먼저 묻는다. */
  const wanted = SaveDir.current();
  const dir = wanted && await SaveDir.ready() ? wanted : null;
  if (wanted && !dir) toast('폴더를 쓸 수 없어 다운로드 폴더로 저장합니다');

  busy(true, workingMessage());
  try {
    const blobs = await collectBlobs();
    const fmt = outOpts().format;
    const ext = fmt === 'jpg' ? 'jpg' : fmt;

    // 폰에서는 공유 시트가 먼저다. 사진첩 저장도 거기서 고른다.
    let msg;
    let wrote = null;
    if (dir) {
      const files = blobs.map((b, i) => ({
        name: buildName(state.output.filename, ext, blobs.length > 1 ? i + 1 : null),
        blob: b,
      }));
      // 폴더가 그새 지워졌거나 쓰지 못하면 다운로드로 돌아간다
      try { wrote = await SaveDir.writeFiles(files); }
      catch (e) { console.warn('폴더에 쓰지 못했습니다', e); toast('폴더에 쓰지 못해 다운로드 폴더로 저장합니다'); }
    }
    if (wrote) {
      msg = `${dir.name} 폴더에 ${wrote.length}장 저장`;
    } else if (isMobile() && await shareBlobs(blobs, state.output.filename, ext)) {
      msg = blobs.length > 1 ? `${blobs.length}장 저장했습니다` : '저장했습니다';
    } else {
      msg = await downloadMany(blobs, state.output.filename, ext);
    }
    toast(msg);
    busy(false, '');
    // 잘라내기가 걸리면 저장된 크기가 미리보기와 다를 수 있어 실제 값을 보여 준다
    const sz = Capture.lastSize;
    if (sz) $('dims').textContent = `${sz.w} × ${sz.h} px`
      + (blobs.length > 1 ? ` · ${blobs.length}장` : '');
  } catch (e) {
    console.error(e);
    busy(false, '');
    $('statusMsg').textContent = `저장 실패: ${e.message}`;
    $('statusMsg').className = 'status-msg is-warn';
  }
}

async function doCopy() {
  busy(true, workingMessage());
  try {
    // 클립보드는 PNG 만 안정적이라 그 한 번만 포맷을 덮어쓴다
    const blobs = await collectBlobs({ format: 'png' });
    await copyToClipboard(blobs[0]);
    toast(blobs.length > 1 ? '첫 장을 클립보드에 복사했습니다' : '클립보드에 복사했습니다');
    busy(false, '');
  } catch (e) {
    console.error(e);
    busy(false, '');
    $('statusMsg').textContent = `복사 실패: ${e.message}`;
    $('statusMsg').className = 'status-msg is-warn';
  }
}

/* ── 탭 ─────────────────────────────────────── */
function moveThumb() {
  const active = document.querySelector('.toggle-opt.is-active');
  if (!active) return;
  const thumb = $('toggleThumb');
  thumb.style.width = active.offsetWidth + 'px';
  thumb.style.transform = `translateX(${active.offsetLeft}px)`;
}

function setTab(name) {
  state.tab = name;
  document.querySelectorAll('.toggle-opt').forEach(t => {
    const on = t.dataset.tab === name;
    t.classList.toggle('is-active', on);
    t.setAttribute('aria-selected', String(on));
  });
  moveThumb();
  document.querySelectorAll('.tabpane').forEach(p => p.classList.toggle('is-active', p.dataset.pane === name));
  $('splitSeg').hidden = name !== 'text';
  scheduleRender();
}

/* ── 시작 ───────────────────────────────────── */
function boot() {
  loadAll();
  ensureFont('pretendard');            // 화면 UI 용. 스테이지 폰트와 같은 파일을 쓴다.

  TextTab.bindEditor(scheduleRender);
  TextTab.buildSlotBar(scheduleRender);
  TextTab.buildProfileBar(scheduleRender);
  TextTab.buildSettings($('textSettings'), scheduleRender);
  Stickers.setHandlers({ change: scheduleRender });
  Stickers.bindStickers(host(), scheduleRender);
  TextTab.bindBgDrag(host(), scheduleRender);
  TextTab.bindImageDrag(host(), scheduleRender);
  if (!MINI) TextTab.bindPreviewJump(host());
  bindPinchZoom(scroller());
  TextTab.bindDropImport(scheduleRender, () => TextTab.buildSettings($('textSettings'), scheduleRender));
  HtmlTab.bindEditor(scheduleRender);
  HtmlTab.buildSettings($('htmlSettings'), scheduleRender);

  // 지난번에 고른 저장 폴더가 있으면 되살려 「출력」 칸에 보여 준다
  SaveDir.load().then((dir) => {
    if (dir) TextTab.buildSettings($('textSettings'), scheduleRender);
  });

  // 사진을 통째로 담아 두던 시절의 저장물은 한 번 다시 담아 자리를 줄인다
  setTimeout(() => TextTab.compactPhotos(() => {
    TextTab.buildProfileBar(scheduleRender);
    TextTab.buildSettings($('textSettings'), scheduleRender);
    scheduleRender();
  }), 1200);

  document.querySelectorAll('.toggle-opt').forEach(t => t.addEventListener('click', () => setTab(t.dataset.tab)));
  // UI 폰트가 들어오면 글자 폭이 달라지므로 손잡이를 다시 맞춘다
  document.fonts?.ready.then(moveThumb).catch(() => {});
  window.addEventListener('resize', moveThumb);

  $('resetBtn').addEventListener('click', () => {
    const where = state.tab === 'text' ? '텍스트 발췌' : 'HTML';
    if (!confirm(`${where} 설정을 전부 기본값으로 되돌릴까요? 써 둔 글은 그대로 남습니다.`)) return;
    if (state.tab === 'text') {
      TextTab.resetSettings();
      TextTab.buildSlotBar(scheduleRender);
      TextTab.buildProfileBar(scheduleRender);
      TextTab.buildSettings($('textSettings'), scheduleRender);
    } else {
      HtmlTab.resetSettings();
      HtmlTab.buildSettings($('htmlSettings'), scheduleRender);
    }
    toast('설정을 기본값으로 되돌렸습니다');
    scheduleRender();
  });

  $('collapseBtn').addEventListener('click', () => {
    state.collapsed = !state.collapsed;
    $('workspace').classList.toggle('is-collapsed', state.collapsed);
    $('collapseBtn').textContent = state.collapsed ? '편집기 열기' : '편집기 닫기';
    setTimeout(applyZoom, 0);
  });

  $('zoomSeg').addEventListener('click', (e) => {
    const b = e.target.closest('.seg-btn');
    if (!b) return;
    [...$('zoomSeg').children].forEach(c => c.classList.remove('is-active'));
    b.classList.add('is-active');
    state.zoom = b.dataset.zoom === 'fit' ? 'fit' : parseFloat(b.dataset.zoom);
    applyZoom();
    if (state.zoom !== 'fit') showZoom(state.zoom);
  });

  $('zoomRange').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    if (v <= 0) { setFit(); return; }
    setZoom(zoomOfSlider(v, fitScale()));
  });

  $('splitSeg').addEventListener('click', (e) => {
    const b = e.target.closest('.seg-btn');
    if (!b) return;
    [...$('splitSeg').children].forEach(c => c.classList.remove('is-active'));
    b.classList.add('is-active');
    state.splitView = b.dataset.split;
    renderNow();
  });

  $('checkerBg').addEventListener('change', (e) => {
    state.checker = e.target.checked;
    host().classList.toggle('is-checker', state.checker);
  });

  // 미리보기 막대와 이름줄, 두 자리에 같은 단추가 있다
  document.querySelectorAll('[data-act="save"]').forEach(b => b.addEventListener('click', doSave));
  document.querySelectorAll('[data-act="copy"]').forEach(b => b.addEventListener('click', doCopy));

  window.addEventListener('resize', () => { if (state.zoom === 'fit') applyZoom(); });

  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === 's') { e.preventDefault(); doSave(); }
    else if (e.key.toLowerCase() === 'c' && e.shiftKey) { e.preventDefault(); doCopy(); }
    else if (e.key === 'Enter') { e.preventDefault(); renderNow(); }
  });

  // 화면과 코드가 서로 다른 판인지 확인해 둔다
  const pageVer = document.querySelector('meta[name="app-version"]')?.content;
  const verEl = $('appVersion');
  if (pageVer && pageVer !== APP_VERSION) {
    verEl.textContent = `옛 버전이 남아 있습니다 (화면 ${pageVer} · 코드 ${APP_VERSION}) — 새로고침하세요`;
    verEl.classList.add('is-warn');
  } else {
    verEl.textContent = `v${APP_VERSION}`;
  }

  initDrawer({ onChange: () => { if (state.zoom === 'fit') applyZoom(); } });
  initDrawerModes();

  // 폰에서는 다운로드보다 공유 시트가 자연스럽다
  const labelSave = () => { $('saveBtn').textContent = isMobile() ? '공유' : '이미지 저장'; };
  labelSave();
  window.matchMedia('(max-width: 768px)').addEventListener('change', labelSave);

  // 탭 표시·손잡이 위치·첫 렌더를 한 경로로 처리한다
  setTab(state.tab);

  if (MINI) initMini(scheduleRender);
}

/* 시작하다 넘어지면 화면이 통째로 비어 무엇이 잘못됐는지 알 길이 없다.
   막대에 적어 두고, 자세한 것은 콘솔로 넘긴다. */
/* 패널(iframe) 안의 간편 모드는 확장 프로그램이 설정을 가져다 놓은 뒤에 시작한다.
   다른 사이트 안에서는 브라우저가 저장 공간을 따로 주기 때문이다. */
function settingsFromExtension() {
  return new Promise((resolve) => {
    const done = (found) => { clearTimeout(timer); window.removeEventListener('message', on); resolve(found); };
    const on = (e) => {
      if (e.source === window && e.data?.type === 'textshot:settings') done(e.data.found);
    };
    const timer = setTimeout(() => done(false), 3000);
    window.addEventListener('message', on);
    window.postMessage({ type: 'textshot:need-settings' }, location.origin);
  });
}
const embedded = MINI && window.parent !== window;
const found = embedded ? await settingsFromExtension() : true;

try {
  boot();
  if (!found) toast('발췌기 사이트를 한 번 열면 저장된 설정을 가져옵니다');
} catch (e) {
  console.error(e);
  const el = document.getElementById('statusMsg');
  if (el) {
    el.textContent = `시작하지 못했습니다: ${e.message} — 새로고침(Ctrl+Shift+R)해 보세요`;
    el.className = 'status-msg is-warn';
  }
}
