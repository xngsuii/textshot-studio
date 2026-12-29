/* 간편 모드 (?mode=mini) — 확장 프로그램이 띄우는 작은 창.
   저장된 설정을 읽기만 하고, 여기서 바꾼 것은 저장하지 않는다(store.js 의 writeAll). */

import {
  state, templates, RATIOS, RATIO_ORDER, RATIO_LABEL, normalizeColumns, migrateWeights,
} from './store.js?v=103';
import * as TextTab from './text-tab.js?v=103';
import { SKINS } from './skins.js?v=103';
import { el, toast } from './ui.js?v=103';

const clone = (o) => JSON.parse(JSON.stringify(o));
const MODE_KEY = 'textshot-mini:append';   // 바꾸기/이어붙이기 선택만 기억한다

export function initMini(rerender) {
  document.body.classList.add('is-mini');
  document.title = '발췌 — textshot';
  const link = el('link', { rel: 'stylesheet', href: 'css/mini.css?v=103' });
  document.head.appendChild(link);

  const ta = document.getElementById('src');
  const select = (options, onChange) => {
    const s = el('select', { onChange: () => onChange(s.value) });
    for (const [v, label] of options) s.appendChild(el('option', { value: v, text: label }));
    return s;
  };
  const number = (min, max, onChange) => el('input', {
    type: 'number', min: String(min), max: String(max),
    onChange: (e) => {
      const v = Math.min(max, Math.max(min, Number(e.target.value) || min));
      e.target.value = v;
      onChange(v);
    },
  });
  const field = (label, control) => el('label', { class: 'mini-field' }, [el('span', { text: label }), control]);
  const set = (key, value) => { state.text.style[key] = value; rerender(); };

  const tpl = select(
    [['', Object.keys(templates).length ? '지금 설정' : '템플릿 없음'],
      ...Object.keys(templates).sort().map(n => [n, n])],
    (name) => {
      if (!name) return;
      const t = templates[name];
      const style = t.style || t;
      Object.assign(state.text.style, clone(style));
      normalizeColumns(state.text.style);
      migrateWeights(state.text.style, style);
      if (t.style && t.profiles?.length) state.text.profiles = clone(t.profiles);
      TextTab.buildSlotBar(rerender);
      TextTab.buildProfileBar(rerender);
      sync();
      rerender();
    },
  );
  // 'script' 는 text-tab.js 의 대본 모양 값
  const skin = select([['', '내 색 그대로'], ['script', '대본'], ...SKINS.map(k => [k.id, k.label])],
    v => set('skin', v));
  const ratio = select(RATIO_ORDER.map(r => [r, RATIO_LABEL[r] || r]), v => set('ratio', v));
  const width = number(200, 2000, v => set('width', v));
  const size = number(8, 60, v => set('fontSize', v));
  const split = el('input', { type: 'checkbox', onChange: (e) => set('autoSplit', e.target.checked) });

  function sync() {
    const st = state.text.style;
    skin.value = st.skin || '';
    ratio.value = st.ratio;
    width.value = st.width;
    size.value = st.fontSize;
    split.checked = !!st.autoSplit;
    split.disabled = !RATIOS[st.ratio];
  }
  ratio.addEventListener('change', sync);
  tpl.value = templates[state.activeTemplate] ? state.activeTemplate : '';
  sync();

  const append = el('select', {
    onChange: (e) => { try { localStorage.setItem(MODE_KEY, e.target.value); } catch {} },
  }, [el('option', { value: '1', text: '이어붙이기' }), el('option', { value: '0', text: '바꾸기' })]);
  try { append.value = localStorage.getItem(MODE_KEY) || '1'; } catch { append.value = '1'; }

  const bar = el('div', { class: 'mini-bar' }, [
    field('템플릿', tpl), field('대사 스킨', skin), field('비율', ratio),
    field('너비', width), field('글자', size), field('넘치면 다음 장', split),
    field('새로 드래그하면', append),
  ]);
  document.querySelector('.topbar').appendChild(bar);

  function receive(text) {
    const add = append.value === '1' && ta.value.trim() !== '';
    ta.focus();
    if (add) ta.setSelectionRange(ta.value.length, ta.value.length);
    else ta.select();
    const piece = (add ? '\n\n' : '') + text;
    // execCommand 로 넣어야 Ctrl+Z 로 되돌릴 수 있다
    if (!document.execCommand('insertText', false, piece)) {
      ta.setRangeText(piece, ta.selectionStart, ta.selectionEnd, 'end');
    }
    state.text.source = ta.value;
    rerender();
    toast(add ? '이어붙였습니다' : '글을 넣었습니다');
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    if (e.data?.type === 'textshot:text') e.data.texts.forEach(receive);
    if (e.data?.type === 'textshot:hello') window.postMessage({ type: 'textshot:ready' }, location.origin);
  });
  window.postMessage({ type: 'textshot:ready' }, location.origin);
}
