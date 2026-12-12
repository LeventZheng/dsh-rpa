// POC-03 纯逻辑层：文本事件替换、Manual Input Event、采集策略判定（A 阶段，无 IO、无注入）
// 这些函数只用于验证「语义是否自洽」，不是产品实现。

export const KEYCODES = {
  a: 30, b: 48, c: 46, d: 32, e: 18, f: 33, g: 34, h: 35, i: 23, j: 36, k: 37, l: 38, m: 50,
  n: 49, o: 24, p: 25, q: 16, r: 19, s: 31, t: 20, u: 22, v: 47, w: 17, x: 45, y: 21, z: 44,
  '1': 2, '2': 3, '3': 4, '4': 5, '5': 6, '6': 7, '7': 8, '8': 9, '9': 10, '0': 11,
};

export const MANUAL_REASONS = ['password', 'privacy-pause', 'unreliable-text'];

/** 生成一段按键事件（每个字符 = KEY_DOWN + KEY_UP），用于替换语义实验 */
export function buildKeyEvents(text, startMs = 0, gapMs = 30) {
  const out = [];
  let t = startMs;
  for (const ch of text) {
    const kc = KEYCODES[ch];
    if (kc === undefined) throw new Error('no-keycode:' + ch);
    out.push({ type: 'KEY_DOWN', keycode: kc, rel: t, char: ch });
    out.push({ type: 'KEY_UP', keycode: kc, rel: t + 8, char: ch });
    t += gapMs;
  }
  return out;
}

/** 回放语义的字符展开：TEXT 事件取 text，KEY_DOWN 取 char —— 用来检查是否重复出字 */
export function replayChars(events) {
  let s = '';
  for (const e of events) {
    if (e.type === 'TEXT') s += e.text;
    else if (e.type === 'KEY_DOWN' && e.char) s += e.char;
  }
  return s;
}

/**
 * 把 events[start,end) 这段按键折叠为一个 TEXT 事件。
 * 拒绝条件（任一 → ok:false）：范围未对齐到完整 down/up 对；按键字符与文本不一致（不可靠，禁止强行替换）。
 */
export function applyTextReplacement(events, start, end, text, t) {
  if (start < 0 || end > events.length || start >= end) return { ok: false, reason: 'bad-range' };
  const slice = events.slice(start, end);
  if (slice.length % 2 !== 0) return { ok: false, reason: 'range-not-aligned' };
  for (let i = 0; i < slice.length; i += 2) {
    if (slice[i].type !== 'KEY_DOWN' || slice[i + 1].type !== 'KEY_UP') {
      return { ok: false, reason: 'range-not-aligned' };
    }
    if (slice[i].keycode !== slice[i + 1].keycode) return { ok: false, reason: 'range-not-aligned' };
  }
  const typed = slice.filter((e) => e.type === 'KEY_DOWN').map((e) => e.char || '').join('');
  if (typed !== text) return { ok: false, reason: 'text-mismatch' };
  const firstRel = slice[0].rel;
  const out = events.slice(0, start).concat(
    [{ type: 'TEXT', text, rel: t === undefined ? firstRel : t, durMs: 0, replaces: slice.length }],
    events.slice(end),
  );
  return { ok: true, events: out, removed: slice.length };
}

/** Manual Input Event：三原因的最小模型；password/privacy-pause 禁止携带任何文本或按键载荷 */
export function manualEvent(reason, at, note) {
  if (!MANUAL_REASONS.includes(reason)) throw new Error('bad-reason:' + reason);
  const ev = { type: 'MANUAL_INPUT', reason, at, note: note || '' };
  if (reason === 'password' || reason === 'privacy-pause') ev.redacted = true;
  return ev;
}

export function validateManualEvent(ev) {
  const errs = [];
  if (ev.type !== 'MANUAL_INPUT') errs.push('type');
  if (!MANUAL_REASONS.includes(ev.reason)) errs.push('reason');
  if (typeof ev.at !== 'number') errs.push('at');
  if (ev.reason === 'password' || ev.reason === 'privacy-pause') {
    if (ev.text !== undefined) errs.push('payload-text-forbidden');
    if (ev.keys !== undefined) errs.push('payload-keys-forbidden');
    if (ev.redacted !== true) errs.push('redacted-required');
  }
  if (ev.reason === 'unreliable-text' && ev.text !== undefined) errs.push('no-fake-text');
  return { ok: errs.length === 0, errors: errs };
}

/**
 * 采集策略判定（评审第 7/8 条）：
 * - 密码 / 隐私暂停 → 直接 Manual Input Event，绝不降级为原始按键录制
 * - 普通输入：可靠文本 > 物理按键 > unreliable-text
 */
export function decideCapturePlan({ isPassword, privacyPause, textReliable, textKnown }) {
  if (isPassword) return { plan: 'manual:password', injectText: false };
  if (privacyPause) return { plan: 'manual:privacy-pause', injectText: false };
  if (textReliable && textKnown) return { plan: 'text', injectText: true };
  if (textKnown && !textReliable) return { plan: 'manual:unreliable-text', injectText: false };
  return { plan: 'keys', injectText: false };
}

/** 坐标/目标合法性（评审第 7 条坐标侧的同类规则，供回放侧复用） */
export function targetAllowed(point, monitors) {
  if (!point || !monitors || !monitors.length) return { ok: false, reason: 'no-monitors' };
  for (const m of monitors) {
    const [x, y, w, h] = m.rect;
    if (point.x >= x && point.x < x + w && point.y >= y && point.y < y + h) return { ok: true, monitor: m.id };
  }
  return { ok: false, reason: 'target-outside-displays' };
}

export function runSelfTests() {
  const results = [];
  const check = (name, cond, detail) => results.push({ name, ok: !!cond, detail: detail === undefined ? '' : String(detail) });

  // 1. 正常折叠：不重复出字
  const ev = buildKeyEvents('abc');
  const r1 = applyTextReplacement(ev, 0, 6, 'abc');
  check('replace-ok', r1.ok);
  check('replace-no-duplicate', r1.ok && replayChars(r1.events) === 'abc', r1.ok ? replayChars(r1.events) : r1.reason);
  check('replace-shrinks', r1.ok && r1.removed === 6 && r1.events.length === 1);

  // 2. 文本与按键不一致 → 拒绝（不可靠，禁止强行替换）
  const r2 = applyTextReplacement(buildKeyEvents('abc'), 0, 6, 'abd');
  check('reject-text-mismatch', !r2.ok && r2.reason === 'text-mismatch', r2.reason);

  // 3. 范围切在 down/up 中间 → 拒绝
  const r3 = applyTextReplacement(buildKeyEvents('abc'), 0, 5, 'abc');
  check('reject-range-not-aligned', !r3.ok && r3.reason === 'range-not-aligned', r3.reason);

  // 4. 部分替换（只折叠前 2 个字符）后仍不重复、顺序不变
  const r4 = applyTextReplacement(buildKeyEvents('abc'), 0, 4, 'ab');
  check('partial-replace', r4.ok && replayChars(r4.events) === 'abc', r4.ok ? replayChars(r4.events) : r4.reason);

  // 5. Manual Input Event 三原因
  for (const reason of MANUAL_REASONS) {
    const m = manualEvent(reason, 1000, 'test');
    const v = validateManualEvent(m);
    check('manual-' + reason, v.ok, v.errors.join(','));
  }
  const badPayload = { type: 'MANUAL_INPUT', reason: 'password', at: 1, text: 'secret', redacted: true };
  check('manual-password-rejects-text', !validateManualEvent(badPayload).ok);
  const fakeText = { type: 'MANUAL_INPUT', reason: 'unreliable-text', at: 1, text: 'guessed' };
  check('manual-unreliable-rejects-text', !validateManualEvent(fakeText).ok);
  let threw = false;
  try { manualEvent('bogus', 1); } catch { threw = true; }
  check('manual-bad-reason-throws', threw);

  // 6. 策略表：密码/隐私暂停直接 Manual，普通输入可靠文本优先
  check('plan-password', decideCapturePlan({ isPassword: true, textReliable: true, textKnown: true }).plan === 'manual:password');
  check('plan-privacy-pause', decideCapturePlan({ privacyPause: true, textReliable: true, textKnown: true }).plan === 'manual:privacy-pause');
  check('plan-text', decideCapturePlan({ textReliable: true, textKnown: true }).plan === 'text');
  check('plan-unreliable', decideCapturePlan({ textReliable: false, textKnown: true }).plan === 'manual:unreliable-text');
  check('plan-keys', decideCapturePlan({ textReliable: false, textKnown: false }).plan === 'keys');
  check('plan-password-no-inject', decideCapturePlan({ isPassword: true, textReliable: true, textKnown: true }).injectText === false);

  // 7. 坐标合法性：显示空洞必须拒绝
  const monitors = [{ id: 'A', rect: [0, 0, 1920, 1080] }, { id: 'B', rect: [1920, 0, 1920, 1080] }];
  check('target-inside', targetAllowed({ x: 100, y: 100 }, monitors).ok);
  check('target-gap-rejected', targetAllowed({ x: 100, y: 2000 }, monitors).reason === 'target-outside-displays');

  const passed = results.filter((r) => r.ok).length;
  return { total: results.length, passed, failed: results.length - passed, results };
}
