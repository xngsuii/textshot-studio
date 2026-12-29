/* 간편 모드의 편집 계산 — 화면(DOM)과 상관없이 원문 문자열만 다룬다 */

export const MARKS = {
  bold:   { open: '**',  close: '**',  re: () => /\*\*([^*]+)\*\*/g },
  action: { open: '*',   close: '*',   re: () => /(?<!\*)\*(?!\*)([^*]+)(?<!\*)\*(?!\*)/g },
  quote:  { open: '"',   close: '"',   re: () => /"[^"]*"|“[^“”]*”/g },
  italic: { open: '_',   close: '_',   re: () => /_([^_]+)_/g },
  hl:     { open: '==',  close: '==',  re: () => /(?<!=)==(?!=)([^=]+)==(?!=)/g },
  hl2:    { open: '===', close: '===', re: () => /===([^=]+)===/g },
};
for (let n = 1; n <= 5; n++) {
  MARKS[`c${n}`] = { open: `{c${n} `, close: '}', color: true, re: () => /\{c[1-5]\s+[^{}]*\}/g };
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* 줄 머리의 「이름 | 」·#·> 길이 */
export function headLength(line, names) {
  for (const n of names) {
    const m = line.match(new RegExp(`^\\s*${escRe(n)}\\s*\\|\\s?`));
    if (m) return m[0].length;
  }
  const m = line.match(/^\s*(#{1,2}\s+|>[1-5]?\s?)/);
  return m ? m[0].length : 0;
}

/* 화면에 보이는 글자 하나하나가 원문 몇 번째 자리인지. 마커는 건너뛴다. */
export function alignText(segment, shown, names) {
  const masked = new Uint8Array(segment.length);
  const hide = (from, len) => masked.fill(1, from, from + len);
  let at = 0;
  for (const line of segment.split('\n')) { hide(at, headLength(line, names)); at += line.length + 1; }
  for (const m of segment.matchAll(/\{c[1-5]\s+|\[\[(?:fn|img):[a-z0-9]+\]\]/g)) hide(m.index, m[0].length);

  const same = (src, ch) => src === ch
    || (src === '"' && (ch === '“' || ch === '”'))
    || (src === "'" && (ch === '‘' || ch === '’'));
  const map = [];
  let j = 0;
  for (const ch of shown) {
    let k = j;
    while (k < segment.length && (masked[k]
      || !(ch === '⋯' ? segment.startsWith('...', k) : same(segment[k], ch)))) k++;
    if (k >= segment.length) { map.push(null); continue; }
    const len = ch === '⋯' ? 3 : 1;
    map.push([k, k + len]);
    j = k + len;
  }
  return map;
}

export const lineStarts = (src) => {
  const out = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') out.push(i + 1);
  return out;
};
export const lineOf = (starts, pos) => {
  let i = 0;
  while (i + 1 < starts.length && starts[i + 1] <= pos) i++;
  return i;
};

/* 고른 범위에 서식을 입히거나 벗긴다. 여러 줄이면 줄마다 따로 한다. */
export function toggleMark(src, s, e, key, names) {
  const mark = MARKS[key];
  const starts = lineStarts(src);
  const lines = src.split('\n');
  const parts = [];
  for (let i = lineOf(starts, s); i <= lineOf(starts, Math.max(s, e - 1)); i++) {
    const line = lines[i];
    let a = Math.max(s - starts[i], headLength(line, names));
    let b = Math.min(e - starts[i], line.length);
    while (a < b && /\s/.test(line[a])) a++;
    while (b > a && /\s/.test(line[b - 1])) b--;
    if (a >= b) continue;
    const pairs = [...line.matchAll(mark.re())].map((m) => {
      const open = mark.color ? m[0].match(/^\{c[1-5]\s+/)[0].length : mark.open.length;
      const close = mark.close.length;
      return { from: m.index, to: m.index + m[0].length, open, close, text: m[0] };
    });
    const around = pairs.find(p => a >= p.from && b <= p.to);
    const on = !!around && (!mark.color || around.text.startsWith(mark.open));
    parts.push({ i, a, b, pairs, around, on });
  }
  if (!parts.length) return { src, s, e };

  const removing = parts.every(p => p.on);
  let first = null;
  let last = null;
  for (const p of parts) {
    const line = lines[p.i];
    let { a, b } = p;
    let next;
    if (removing) {
      const q = p.around;
      next = line.slice(0, q.from) + line.slice(q.from + q.open, q.to - q.close) + line.slice(q.to);
      a = q.from; b = q.to - q.open - q.close;
    } else {
      // 겹치는 같은 종류의 서식은 걷어내고 한 번만 두른다
      const hit = p.pairs.filter(q => q.from < b && q.to > a);
      if (hit.length) { a = Math.min(a, hit[0].from); b = Math.max(b, hit[hit.length - 1].to); }
      let body = line.slice(a, b);
      for (const q of [...hit].reverse()) {
        const x = q.from - a, y = q.to - a;
        body = body.slice(0, x) + body.slice(x + q.open, y - q.close) + body.slice(y);
      }
      next = line.slice(0, a) + mark.open + body + mark.close + line.slice(b);
      a += mark.open.length; b = a + body.length;
    }
    lines[p.i] = next;
    if (!first) first = [p.i, a];
    last = [p.i, b];
  }
  const out = lines.join('\n');
  const ns = lineStarts(out);
  return { src: out, s: ns[first[0]] + first[1], e: ns[last[0]] + last[1] };
}

/* 줄 머리 — 제목·부제목·인용 */
export function togglePrefix(src, from, to, prefix) {
  const lines = src.split('\n');
  const pick = lines.slice(from, to + 1).filter(l => l.trim());
  const all = pick.length && pick.every(l => l.startsWith(prefix));
  for (let i = from; i <= to; i++) {
    if (!lines[i].trim()) continue;
    lines[i] = all ? lines[i].slice(prefix.length)
      : prefix + lines[i].replace(/^\s*(#{1,2}\s+|>[1-5]?\s?)/, '');
  }
  return lines.join('\n');
}

export function toggleSpeaker(src, from, to, name, names) {
  const lines = src.split('\n');
  const label = (n) => new RegExp(`^\\s*${escRe(n)}\\s*\\|\\s?`);
  const pick = lines.slice(from, to + 1).filter(l => l.trim());
  const all = name && pick.every(l => label(name).test(l));
  for (let i = from; i <= to; i++) {
    if (!lines[i].trim()) continue;
    let body = lines[i];
    for (const n of names) if (label(n).test(body)) { body = body.replace(label(n), ''); break; }
    lines[i] = !name || all ? body : `${name} | ${body}`;
  }
  return lines.join('\n');
}

/* 구분선·분할선 — 그 줄 아래에 넣고, 이미 있으면 뺀다 */
export function toggleRule(src, after, mark) {
  const lines = src.split('\n');
  let j = after + 1;
  while (j < lines.length && !lines[j].trim()) j++;
  if (lines[j]?.trim() === mark) lines.splice(j, 1);
  else lines.splice(after + 1, 0, mark);
  return lines.join('\n');
}
