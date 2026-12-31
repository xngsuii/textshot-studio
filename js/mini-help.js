/* 간편 창 안내문 — 패널 윗줄의 (?) 를 누르면 검은 말풍선으로 한 장씩 보여 준다.
   말풍선 모양은 원래 화면의 도움말(.help-pop)을 그대로 쓰고, 꼬리가 해당 자리를 가리킨다. */
import { el } from './ui.js?v=113';

/* `…` 는 단추 이름 */
const PAGES = [
  { at: 'help', title: '1. 가져오기', lines: [
    '글을 드래그하고 `✂ 발췌` 누르기',
    '창이 열린 상태에서 새롭게 드래그: `교체`(새 글로 바꾸기) / `이어서`(현재 글 뒤에 붙이기)'] },
  { at: 'body', title: '2. 서식', lines: [
    '미리보기에서 글을 드래그하고 서식 버튼 누르기 (다시 누르면 해제)',
    '제목·인용·구분선·프로필은 문단을 클릭한 뒤 누르기',
    '문단을 더블클릭하면 글 수정'] },
  { at: 'canvas', title: '3. 캔버스', lines: [
    '고정 비율 선택 시 글이 캔버스보다 길어질 경우 자동으로 분할',
    '지정 불가능한 항목(폰트, 자간, 행간 등)은 본 사이트의 설정을 가져옴',
    '이 창에서 바꾼 설정은 확장 프로그램에 따로 저장되며, 본 사이트 설정에는 영향 없음'] },
  { at: 'sign', title: '4. 서명', lines: [
    '칸을 채우면 사용, 비우면 미사용',
    '세부 설정은 본 사이트에서 조정 가능'] },
  { at: 'save', title: '5. 저장', lines: [
    '`이미지 저장` 누르기 → 다운로드 폴더에 저장',
    '⚠️ 창을 닫으면 작업한 글은 사라집니다'] },
];

export function initHelp({ head, tab, save }) {
  let pop = null;
  let page = 0;
  let helpX = 0;   // 패널 윗줄의 (?) 가로 위치

  const close = () => { pop?.remove(); pop = null; };

  const line = (text) => el('p', {}, text.split('`').map((s, i) => (i % 2 ? el('b', { text: s }) : document.createTextNode(s))));
  const nav = (label, onClick) => el('button', { type: 'button', text: label, onClick });

  function show(n) {
    close();
    page = n;
    const p = PAGES[n];
    pop = el('div', { class: 'help-pop is-list is-below mini-help', role: 'dialog', 'aria-label': p.title }, [
      el('strong', { text: p.title }),
      ...p.lines.map(line),
      el('div', { class: 'mini-help-foot' }, [
        n ? nav('이전', () => show(page - 1)) : null,
        n < PAGES.length - 1 ? nav('다음', () => show(page + 1)) : nav('닫기', close),
      ]),
    ]);
    document.body.appendChild(pop);
    place();
  }

  /* 꼬리는 늘 위에 — 1~4장은 왼쪽 위, 5장은 오른쪽 위 */
  function place() {
    if (!pop) return;
    const { at } = PAGES[page];
    const edge = 8;
    const w = pop.offsetWidth;
    let x = helpX;
    let top = 7;   // (?) 는 이 화면 바로 위(패널 윗줄)에 있다
    if (at !== 'help') {
      const r = (at === 'save' ? save() : tab(at)).getBoundingClientRect();
      x = r.left + r.width / 2;
      top = head().getBoundingClientRect().bottom + 3;
    }
    const want = at === 'save' ? x - w + 24 : x - 24;
    const left = Math.max(edge, Math.min(want, window.innerWidth - w - edge));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    pop.style.setProperty('--tail', `${Math.max(14, Math.min(w - 14, x - left))}px`);
  }

  // 말풍선 밖을 누르면 닫는다
  document.addEventListener('pointerdown', (e) => { if (pop && !pop.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', place);

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.origin.startsWith('chrome-extension://')) return;
    if (e.data?.type === 'textshot:help') {
      helpX = e.data.x;
      if (pop) close(); else show(0);
    }
    if (e.data?.type === 'textshot:help-close') close();
  });
}
