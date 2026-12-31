/* 간편 모드 (?mode=mini) — 확장 프로그램이 띄우는 작은 창.
   발췌기의 설정은 읽기만 한다(store.js 의 writeAll). 여기서 바꾼 설정은 확장 프로그램이 따로 기억한다. */

import {
  state, templates, RATIO_ORDER, RATIO_LABEL, normalizeColumns, migrateWeights,
} from './store.js?v=113';
import { stripMarkers } from './markup.js?v=113';
import { SKINS } from './skins.js?v=113';
import { el, toast, fontSelect } from './ui.js?v=113';
import { initHelp } from './mini-help.js?v=113';
import * as Edit from './mini-edit.js?v=113';

const clone = (o) => JSON.parse(JSON.stringify(o));
const $ = (id) => document.getElementById(id);

export function initMini(rerender) {
  document.body.classList.add('is-mini');
  document.title = '발췌 — textshot';
  const reveal = () => document.documentElement.classList.remove('mini-boot');
  document.head.appendChild(el('link', {
    rel: 'stylesheet', href: 'css/mini.css?v=113', onLoad: reveal, onError: reveal,
  }));

  const host = $('stageHost');
  const names = () => state.text.profiles.map(p => p.name).filter(Boolean);

  /* ── 글 바꾸기와 되돌리기 ── */
  const past = [];
  const future = [];
  let cur = null;          // 고른 자리 { s, e } (원문 기준)
  let reselect = false;

  function put(src) {
    state.text.source = src;
    $('src').value = src;
    rerender();
  }
  function commit(src, sel = null) {
    if (src === state.text.source) return;
    past.push(state.text.source);
    future.length = 0;
    cur = sel;
    reselect = !!sel && !sel.block && sel.e > sel.s;
    put(src);
  }
  function step(from, to) {
    if (!from.length) return;
    to.push(state.text.source);
    cur = null;
    put(from.pop());
    repaint();
  }

  /* ── 화면 ↔ 원문 ── */
  function units() {
    const list = [...host.querySelectorAll('.stage-in [data-ln], .stage-in [data-lf]')]
      .filter(n => n.dataset.ln !== undefined || !n.querySelector('[data-ln]'));
    const src = state.text.source;
    const lines = src.split('\n');
    const starts = Edit.lineStarts(src);
    return list.map((node) => {
      const lf = Number(node.dataset.ln ?? node.dataset.lf);
      const lt = Number(node.dataset.ln ?? node.dataset.lt);
      const texts = [];
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        if (!walker.currentNode.parentElement.closest('.mk-sname, .mk-speaker, style')) texts.push(walker.currentNode);
      }
      const shown = texts.map(t => t.data).join('');
      const map = Edit.alignText(lines.slice(lf, lt + 1).join('\n'), shown, names())
        .map(m => m && [m[0] + starts[lf], m[1] + starts[lf]]);
      return { node, lf, lt, texts, map };
    });
  }

  function readSelection(target) {
    const sel = getSelection();
    if (sel.rangeCount && !sel.isCollapsed) {
      const range = sel.getRangeAt(0);
      let s = Infinity, e = -1;
      for (const u of units()) {
        let at = 0;
        for (const t of u.texts) {
          if (range.intersectsNode(t)) {
            const a = t === range.startContainer ? range.startOffset : 0;
            const b = t === range.endContainer ? range.endOffset : t.length;
            for (let i = a; i < b; i++) {
              const m = u.map[at + i];
              if (m) { s = Math.min(s, m[0]); e = Math.max(e, m[1]); }
            }
          }
          at += t.length;
        }
      }
      if (e > s) return { s, e };
    }
    // 고른 글이 없으면 누른 문단을 기억한다
    const node = target?.closest?.('[data-ln], [data-lf]');
    if (!node || !host.contains(node)) return null;
    // 문단만 눌렀을 때는 그 덩어리 전체를 고른 것으로 본다
    const src = state.text.source;
    const starts = Edit.lineStarts(src);
    const lf = Number(node.dataset.ln ?? node.dataset.lf);
    const lt = Number(node.dataset.ln ?? node.dataset.lt);
    return { s: starts[lf], e: starts[lt] + src.split('\n')[lt].length, block: true };
  }

  /* ── 고른 문단 표시 ──
     그림에 찍히지 않도록 미리보기 바깥에 덧씌운다. */
  const marks = el('div', { class: 'mini-marks', 'aria-hidden': 'true' });
  function paintMarks() {
    marks.textContent = '';
    const box = marks.parentElement?.getBoundingClientRect();
    if (!cur || !box) return;
    const starts = Edit.lineStarts(state.text.source);
    const a = Edit.lineOf(starts, cur.s);
    const b = Edit.lineOf(starts, Math.max(cur.s, cur.e - 1));
    for (const u of units()) {
      if (u.lt < a || u.lf > b) continue;
      const r = u.node.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const m = el('div', { class: 'mini-mark' });
      Object.assign(m.style, {
        left: `${r.left - box.left - 4}px`, top: `${r.top - box.top - 3}px`,
        width: `${r.width + 8}px`, height: `${r.height + 6}px`,
      });
      marks.appendChild(m);
    }
  }
  const repaint = () => requestAnimationFrame(paintMarks);

  /* 다시 그린 뒤에도 고른 자리를 살려 둔다 — 이어서 다른 서식을 누를 수 있게 */
  new MutationObserver(() => {
    repaint();
    if (!reselect || !cur) return;
    reselect = false;
    let from = null, to = null;
    for (const u of units()) {
      let at = 0;
      for (const t of u.texts) {
        for (let i = 0; i < t.length; i++) {
          const m = u.map[at + i];
          if (!m || m[0] < cur.s || m[1] > cur.e) continue;
          from ||= [t, i];
          to = [t, i + 1];
        }
        at += t.length;
      }
    }
    if (from) getSelection().setBaseAndExtent(...from, ...to);
  }).observe(host, { childList: true });

  document.addEventListener('pointerup', (e) => {
    if (host.contains(e.target) || (!getSelection().isCollapsed && host.contains(getSelection().anchorNode))) {
      // 선택이 자리 잡은 뒤에 읽는다
      setTimeout(() => { cur = readSelection(e.target); paintMarks(); }, 0);
    }
  });

  /* ── 서식 단추 ── */
  const lineRange = () => {
    const starts = Edit.lineStarts(state.text.source);
    if (!cur) return null;
    return [Edit.lineOf(starts, cur.s), Edit.lineOf(starts, Math.max(cur.s, cur.e - 1))];
  };
  const needLine = () => { const r = lineRange(); if (!r) toast('미리보기에서 문단을 먼저 고르세요'); return r; };

  const mark = (key) => {
    if (!cur || cur.block || cur.e <= cur.s) { toast('미리보기에서 글자를 먼저 드래그하세요'); return; }
    const r = Edit.toggleMark(state.text.source, cur.s, cur.e, key, names());
    commit(r.src, { s: r.s, e: r.e });
  };
  // 줄 단위로 바꾼 뒤에는 그 줄들을 고른 채로 둔다 — 한 번 더 누르면 해제된다
  const commitLines = (src, [a, b]) => {
    const starts = Edit.lineStarts(src);
    commit(src, { s: starts[a], e: starts[b] + src.split('\n')[b].length, block: cur?.block });
  };
  const prefix = (p) => { const r = needLine(); if (r) commitLines(Edit.togglePrefix(state.text.source, ...r, p), r); };
  const rule = (m) => { const r = needLine(); if (r) commitLines(Edit.toggleRule(state.text.source, r[1], m), r); };
  const strip = () => {
    const r = needLine();
    if (!r) return;
    const lines = state.text.source.split('\n');
    lines.splice(r[0], r[1] - r[0] + 1, ...stripMarkers(lines.slice(r[0], r[1] + 1).join('\n')).split('\n'));
    commit(lines.join('\n'));
  };

  const btn = (label, title, onClick, cls = '') => {
    const b = el('button', { type: 'button', class: `fmt-btn ${cls}`.trim(), title, onClick });
    b.innerHTML = label;
    b.addEventListener('mousedown', e => e.preventDefault());   // 선택이 풀리지 않게
    return b;
  };
  const group = (items, cls = '') => el('div', { class: `fmt-group ${cls}`.trim() }, items);
  const dotBtn = (name, color, title, onClick) => {
    const b = btn('<span class="slot-dot"></span><span></span>', title, onClick, 'slot-btn');
    b.firstChild.style.background = color;
    b.lastChild.textContent = name;
    return b;
  };

  const colors = group([]);
  const speakers = group([], 'mini-speakers');
  function buildChoices() {
    colors.textContent = '';
    (state.text.style.slots || []).forEach((slot, i) => {
      colors.appendChild(dotBtn(slot.name, slot.color, `${slot.name} — 다시 누르면 해제`, () => mark(`c${i + 1}`)));
    });
    speakers.textContent = '';
    state.text.profiles.forEach((p) => {
      if (!p.name) return;
      speakers.appendChild(dotBtn(p.name, p.quoteColor || p.textColor, `${p.name} — 고른 줄의 프로필 (다시 누르면 해제)`, () => {
        const r = needLine();
        if (r) commitLines(Edit.toggleSpeaker(state.text.source, ...r, p.name, names()), r);
      }));
    });
  }
  buildChoices();

  const toolbar = el('div', { class: 'fmt-bar' }, [
    el('div', { class: 'fmt-row' }, [
      group([
        btn('<b>B</b>', '굵게', () => mark('bold')),
        btn('<span class="s-action">*행동*</span>', '행동지문', () => mark('action')),
        btn('<span class="s-quote">"대사"</span>', '대사', () => mark('quote')),
        btn('<em>I</em>', '기울임', () => mark('italic')),
        btn('<span class="s-hl">형광펜</span>', '형광펜1', () => mark('hl')),
        btn('<span class="s-hl2">형광펜2</span>', '형광펜2', () => mark('hl2')),
      ]),
      colors,
    ]),
    el('div', { class: 'fmt-row fmt-row-prof' }, [el('span', { class: 'fmt-tag', text: '프로필' }), speakers]),
    el('div', { class: 'fmt-row' }, [
      group([
        btn('제목', '제목', () => prefix('# ')),
        btn('부제', '부제목', () => prefix('## ')),
        btn('인용', '인용구', () => prefix('> ')),
      ]),
      group([
        btn('— 구분', '고른 문단 아래에 구분선 (다시 누르면 삭제)', () => rule('---')),
        btn('✂ 분할', '고른 문단 아래에 분할선 (다시 누르면 삭제)', () => rule('==='), 'fmt-split'),
      ]),
      group([
        btn('서식 삭제', '고른 문단의 서식 걷어내기', strip),
        btn('전체 수정', '글 전체 고치기', () => openEditor(null)),
      ]),
    ]),
  ]);

  /* ── 문단 고치기 ── */
  const area = el('textarea', { class: 'mini-area', spellcheck: 'false' });
  const editor = el('div', { class: 'mini-editor', hidden: true }, [
    area,
    el('div', { class: 'mini-editor-foot' }, [
      el('span', { text: 'Ctrl+Enter 적용 · Esc 취소' }),
      el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: '취소', onClick: () => closeEditor(false) }),
      el('button', { type: 'button', class: 'btn btn-primary btn-sm', text: '적용', onClick: () => closeEditor(true) }),
    ]),
  ]);
  let editing = null;
  function openEditor(range) {
    const lines = state.text.source.split('\n');
    editing = range || [0, lines.length - 1];
    area.value = lines.slice(editing[0], editing[1] + 1).join('\n');
    editor.hidden = false;
    area.focus();
  }
  function closeEditor(apply) {
    if (!editing) return;
    const [a, b] = editing;
    editing = null;
    editor.hidden = true;
    if (!apply) return;
    const lines = state.text.source.split('\n');
    lines.splice(a, b - a + 1, ...(area.value === '' && lines.length > 1 ? [] : area.value.split('\n')));
    commit(lines.join('\n'));
  }
  host.addEventListener('dblclick', (e) => {
    const node = e.target.closest('[data-ln], [data-lf]');
    if (node) openEditor([Number(node.dataset.ln ?? node.dataset.lf), Number(node.dataset.ln ?? node.dataset.lt)]);
  });

  window.addEventListener('keydown', (e) => {
    if (editing) {
      if (e.key === 'Escape') closeEditor(false);
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); closeEditor(true); }
      else if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopImmediatePropagation(); closeEditor(true); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.target.closest?.('input')) {
      e.preventDefault();
      if (e.shiftKey) step(future, past); else step(past, future);
    }
  }, true);

  /* ── 아래 설정 줄 — 드롭다운·스위치는 원래 화면의 것을 그대로 쓴다 ── */
  const number = (min, max, onChange) => el('input', {
    type: 'number', min: String(min), max: String(max),
    onChange: (e) => {
      const v = Math.min(max, Math.max(min, Number(e.target.value) || min));
      e.target.value = v;
      onChange(v);
    },
  });
  /* 이 창에서 바꾼 것만 모아 둔다. 손대지 않은 항목은 계속 발췌기 설정을 따른다. */
  let prefs = {};
  let base = null;   // 발췌기에서 가져온 원래 설정
  const remember = () => window.postMessage({ type: 'textshot:prefs', prefs }, location.origin);
  const set = (key, value) => {
    state.text.style[key] = value;
    prefs[key] = value;
    remember();
    rerender();
  };
  const dropdown = (value, options, onChange) =>
    fontSelect(value, options.map(([v, label]) => ({ value: v, label })), onChange);

  function useTemplate(name) {
    const t = templates[name];
    if (!t) return;
    const style = t.style || t;
    Object.assign(state.text.style, clone(style));
    normalizeColumns(state.text.style);
    migrateWeights(state.text.style, style);
    if (t.style && t.profiles?.length) state.text.profiles = clone(t.profiles);
    state.activeTemplate = name;
  }
  /* 원래 설정 → 고른 템플릿 → 이 창에서 바꾼 값 순서로 다시 입힌다 */
  function applyPrefs() {
    base ||= clone({ style: state.text.style, profiles: state.text.profiles, active: state.activeTemplate ?? null });
    Object.assign(state.text.style, clone(base.style));
    state.text.profiles = clone(base.profiles);
    state.activeTemplate = base.active;
    const { template, ...values } = prefs;
    if (template) useTemplate(template);
    Object.assign(state.text.style, values);
    buildChoices();
    buildSettings();
    rerender();
  }
  function applyTemplate(name) {
    // 템플릿을 고르면 모양은 템플릿 값으로 돌아간다. 서명은 남긴다.
    const { signName, signOrg } = prefs;
    prefs = JSON.parse(JSON.stringify({ template: name || undefined, signName, signOrg }));
    remember();
    applyPrefs();
  }

  const canvas = el('div', { class: 'mini-canvas is-split', hidden: true });
  const signPane = el('div', { class: 'mini-canvas', hidden: true });
  function buildSettings() {
    const st = state.text.style;
    const tpl = dropdown(templates[state.activeTemplate] ? state.activeTemplate : '',
      [['', Object.keys(templates).length ? '지금 설정' : '템플릿 없음'],
        ...Object.keys(templates).sort().map(n => [n, n])],
      applyTemplate);
    // 'script' 는 text-tab.js 의 대본 모양 값. 고르는 칩은 원래 화면의 것과 같다.
    const chips = el('div', { class: 'mini-skins', role: 'group', 'aria-label': '대사 스킨' },
      // 윗줄: 없음·투명·카카오톡 / 아랫줄: 대본·다크·아이메시지
      ['', 'clear', 'kakao', 'script', 'dark', 'imessage']
        .map(id => [id, id === '' ? '없음' : id === 'script' ? '대본' : SKINS.find(k => k.id === id)?.label])
        .filter(([, label]) => label)
        .map(([id, label]) => {
        const on = (st.skin || '') === id;
        return el('button', {
          type: 'button', class: `skin-card${on ? ' is-on' : ''}`, 'aria-pressed': String(on),
          onClick: () => { set('skin', id); buildSettings(); },
        }, [el('span', { class: 'skin-name', text: label })]);
      }));
    const ratio = dropdown(st.ratio, RATIO_ORDER.map(r => [r, RATIO_LABEL[r] || r]),
      (v) => { set('ratio', v); buildSettings(); });
    const width = number(200, 2000, v => set('width', v));
    const size = number(8, 60, v => set('fontSize', v));
    width.value = st.width;
    size.value = st.fontSize;
    st.autoSplit = true;   // 비율을 정했으면 넘치는 만큼 늘 다음 장으로 넘긴다
    const signInput = (key, label) => el('input', {
      type: 'text', value: st[key] || '', placeholder: label, 'aria-label': label,
      onInput: (e) => set(key, e.target.value),
    });
    signPane.textContent = '';
    signPane.append(
      el('div', { class: 'mini-sign-fields' }, [signInput('signName', '이름'), signInput('signOrg', '제작자')]),
    );
    st.signOn = true;   // 간편 창에서는 칸이 채워져 있으면 넣고, 비어 있으면 안 넣는다

    const unit = (input) => el('span', { class: 'mini-num' }, [input, el('span', { class: 'mini-unit', text: 'px' })]);
    const label = (text) => el('span', { class: 'mini-label', text });
    canvas.textContent = '';
    canvas.append(
      el('div', { class: 'mini-grid' }, [
        label('템플릿'), tpl, label('너비'), unit(width),
        label('비율'), ratio, label('글자'), unit(size),
      ]),
      chips,
    );
  }
  buildSettings();
  rerender();

  const icon = (path, title, onClick) => {
    const b = el('button', { type: 'button', class: 'mini-icon', title, 'aria-label': title, onClick });
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
    b.addEventListener('mousedown', e => e.preventDefault());
    return b;
  };
  const history = el('div', { class: 'mini-head-end' }, [
    icon('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>', '되돌리기 (Ctrl+Z)', () => step(past, future)),
    icon('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.500a5.5 5.5 0 0 0 0 11H13"/>', '다시 (Ctrl+Shift+Z)', () => step(future, past)),
    $('saveBtn'),
  ]);

  /* ── 창 짜기 — 원래 화면의 부품을 옮겨 온다 ── */
  const ink = el('span', { class: 'set-ink' });
  const tabIcon = (svg, filled) => {
    const box = el('span', { class: 'mini-tab-ico' });
    box.innerHTML = filled
      ? `<svg class="set-ico is-filled" viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`
      : `<svg class="set-ico" viewBox="0 0 16 16" aria-hidden="true">${svg}</svg>`;
    return box;
  };
  let activeTab = null;   // 기본은 접힘
  const tabs = [
    // 「Aa」
    ['body', '본문', '<path d="M1.5 12.5 5 3.5l3.500 9M2.800 9.3h4.4"/><circle cx="11.8" cy="10" r="2.4"/><path d="M14.200 7.4v5.1"/>', toolbar],
    // 원래 화면의 「캔버스」 그림
    ['canvas', '캔버스', '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.500 10.5l3-2.5 3 2.2 2.500-2 2.500 2"/>', canvas],
    // 연필 (Flaticon)
    ['sign', '서명', '<path d="M9,16h1.59c1.07,0,2.07-.42,2.83-1.17L23.12,5.12c.57-.57,.88-1.32,.88-2.12s-.31-1.55-.88-2.12c-1.17-1.17-3.07-1.17-4.24,0L9.17,10.59c-.76,.76-1.17,1.76-1.17,2.83v1.59c0,.55,.45,1,1,1ZM21.71,2.29c.19,.19,.29,.44,.29,.71s-.1,.52-.29,.71l-1.29,1.29-1.41-1.41,1.29-1.29c.39-.39,1.02-.39,1.41,0ZM10,13.41c0-.53,.21-1.04,.59-1.41l7-7,1.41,1.41-7,7c-.38,.38-.88,.59-1.41,.59h-.59v-.59Zm14,9.59c0,.55-.45,1-1,1-1.54,0-2.29-1.12-2.83-1.95-.5-.75-.75-1.05-1.17-1.05-.51,0-.9,.44-1.51,1.15-.7,.83-1.57,1.85-3.03,1.85s-2.32-1.03-3-1.87c-.58-.7-.96-1.13-1.46-1.13-.39,0-.63,.25-1.16,.91-.72,.88-1.71,2.09-3.84,2.09-2.76,0-5-2.24-5-5s2.24-5,5-5c.55,0,1,.45,1,1s-.45,1-1,1c-1.65,0-3,1.35-3,3s1.35,3,3,3c1.18,0,1.67-.6,2.29-1.36,.6-.73,1.34-1.64,2.71-1.64,1.47,0,2.32,1.03,3,1.87,.58,.7,.96,1.13,1.46,1.13s.9-.44,1.51-1.15c.7-.83,1.57-1.85,3.03-1.85s2.29,1.12,2.83,1.95c.5,.75,.75,1.05,1.17,1.05,.55,0,1,.45,1,1Z"/>', signPane, true],
  ].map(([id, label, svg, pane, filled]) => {
    const b = el('button', { type: 'button', class: 'set-tab', title: label, 'aria-label': label,
      onClick: () => showTab(activeTab === id ? null : id) }, [tabIcon(svg, filled)]);
    return { id, b, pane };
  });
  const tabBar = el('div', { class: 'set-tabs mini-tabs' }, [ink, ...tabs.map(t => t.b)]);
  function moveInk() {
    const on = tabs.find(t => t.id === activeTab)?.b;
    if (!on) { ink.style.opacity = '0'; return; }
    ink.style.width = `${on.offsetWidth}px`;
    ink.style.transform = `translateX(${on.offsetLeft}px)`;
    ink.style.opacity = '1';
  }
  function showTab(id) {
    activeTab = id;
    for (const t of tabs) {
      t.b.classList.toggle('is-active', t.id === id);
      t.b.setAttribute('aria-expanded', String(t.id === id));
      t.pane.hidden = t.id !== id;
    }
    moveInk();
  }

  const status = document.querySelector('.preview-status');
  status.append(el('div', { class: 'mini-zoom' }, [$('zoomSeg'), $('zoomRange')]));

  document.body.appendChild(el('div', { class: 'mini-root' }, [
    el('div', { class: 'mini-head' }, [tabBar, history]),
    toolbar,
    canvas,
    signPane,
    el('div', { class: 'mini-stage' }, [$('previewScroll'), marks, editor]),
    el('div', { class: 'mini-status' }, [$('splitSeg'), status]),
  ]));
  showTab(null);
  // 글꼴이 늦게 오면 탭 폭이 바뀐다. 그때마다 청록 판을 다시 맞춘다.
  const inkFit = new ResizeObserver(moveInk);
  tabs.forEach(t => inkFit.observe(t.b));
  $('previewScroll').addEventListener('scroll', paintMarks);
  window.addEventListener('resize', repaint);
  $('zoomSeg').addEventListener('click', repaint);
  $('zoomRange').addEventListener('input', repaint);

  // 칸 크기나 글꼴이 바뀌면 「맞춤」배율을 다시 잡는다
  const refit = new ResizeObserver(() => window.dispatchEvent(new Event('resize')));
  refit.observe($('previewScroll'));
  refit.observe(host);

  initHelp({
    head: () => document.querySelector('.mini-head'),
    tab: (id) => tabs.find(t => t.id === id).b,
    save: () => $('saveBtn'),
  });

  /* ── 확장 프로그램이 보낸 글 ── */
  function receive({ text, append }) {
    const old = state.text.source;
    const add = append && old.trim() !== '';
    const piece = text.replace(/\r\n?/g, '\n');
    commit(add ? `${old}\n\n${piece}` : piece);
    toast(add ? '이어 넣었습니다' : '글을 넣었습니다');
  }
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    if (e.data?.type === 'textshot:text') e.data.items.forEach(receive);
    if (e.data?.type === 'textshot:prefs-data' && e.data.prefs) {
      prefs = e.data.prefs;
      applyPrefs();
    }
    if (e.data?.type === 'textshot:hello') window.postMessage({ type: 'textshot:ready' }, location.origin);
  });
  window.postMessage({ type: 'textshot:ready' }, location.origin);
  window.postMessage({ type: 'textshot:need-prefs' }, location.origin);
}
