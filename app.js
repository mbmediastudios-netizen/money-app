'use strict';
/* ข้อมูลเงินอยู่ใน Google Sheet ของเจ้าของ ไฟล์นี้ไม่มีข้อมูลส่วนตัวหรือรหัสใด ๆ */

const VERSION = '1.47';
/* ---------- เก็บในเครื่อง ---------- */
const P = 'money.';
const get = (k, d) => { try { const v = localStorage.getItem(P + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); return true; } catch { return false; } };
const del = k => { try { localStorage.removeItem(P + k); } catch {} };

const CATS = { 'จ่าย': ['อาหาร', 'เดินทาง', 'ที่พัก', 'ของใช้', 'ช้อปปิ้ง', 'บิลค่าน้ำไฟ', 'สุขภาพ', 'บันเทิง', 'อื่น ๆ'], 'รับ': ['เงินเดือน', 'ฟรีแลนซ์', 'ขายของ', 'โบนัส', 'อื่น ๆ'] };
let cardMemo = null; // ผลคิดบัตรเครดิตของจังหวะนี้ ล้างเมื่อข้อมูลเปลี่ยน
const blank = () => ({ tx: [], slips: [], goals: [], me: [], fixed: [], plan: {}, bank: { acc: {}, pp: '' }, cats: Object.entries(CATS).flatMap(([type, xs]) => xs.map((name, i) => ({ type, name, budget: null, order: i + 1 }))) });

let S = { ...blank(), ...get('cache', {}) };
let queue = get('queue', []);
let sync = { busy: false, error: '', again: false, run: 0, at: 0, start: 0 };
let V = { page: 'home', month: '', q: '', f: 'ทั้งหมด' };
let locked = !!get('pin', null), hiddenAt = 0;

/* ---------- เครื่องมือเล็ก ๆ ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => p + '-' + Date.now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(16).padStart(2, '0')).join('');
const round = n => Math.round(n * 100) / 100;
const num = n => { n = round(Math.abs(n)); return n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
const baht = n => (round(n) < 0 ? '−' : '') + '฿' + num(n);
const M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const MF = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const WD = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const p2 = n => String(n).padStart(2, '0');
let now = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const thisMonth = () => now().slice(0, 7);
const monthName = m => `${MF[+m.slice(5) - 1]} ${+m.slice(0, 4) + 543}`;
const prevMonth = m => { const d = new Date(+m.slice(0, 4), +m.slice(5) - 2, 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`; };
const shortDate = s => s ? `${+s.slice(8, 10)} ${M[+s.slice(5, 7) - 1]}` : 'ไม่มีวันที่';
const dayName = s => s ? `${WD[new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)).getDay()]} ${shortDate(s)} ${+s.slice(0, 4) + 543}` : 'ไม่มีวันที่';
const svg = (d, s = 24, w = 1.8) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const I = { sync: 'M20 11a8 8 0 00-14.3-4L3 10M3 4v6h6M4 13a8 8 0 0014.3 4l2.7-3M21 20v-6h-6', back: 'M15 5l-7 7 7 7', next: 'M9 6l6 6-6 6', down: 'M6 9l6 6 6-6', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', list: 'M5 6h14M5 12h14M5 18h9', plus: 'M12 5v14M5 12h14', flag: 'M5 21V4M5 5h13l-3 4 3 4H5', chart: 'M6 20v-7M12 20V5M18 20v-10', slip: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M18 7a2 2 0 11-4 0 2 2 0 014 0zM10 17a2 2 0 11-4 0 2 2 0 014 0z' };

/* ---------- ข้อมูลและการซิงก์ ---------- */
function apply(s, o) {
  cardMemo = null;
  const put = (xs, row, same) => { const i = xs.findIndex(same); i < 0 ? xs.push({ ...row }) : (xs[i] = { ...xs[i], ...row }); };
  const r = o.row;
  if (o.op === 'tx') put(s.tx, r, x => x.id === r.id);
  else if (o.op === 'txdel') s.tx = s.tx.filter(x => x.id !== o.id);
  else if (o.op === 'slip') { s.slips = s.slips.filter(x => x.id !== o.id); if (o.status === 'รอตรวจ' && o.slip) s.slips.push(o.slip); }
  else if (o.op === 'goal') put(s.goals, r, x => x.id === r.id);
  else if (o.op === 'goaldel') s.goals = s.goals.filter(x => x.id !== o.id);
  else if (o.op === 'cat') put(s.cats, r, x => x.type === r.type && x.name === r.name);
  else if (o.op === 'fixed') put(s.fixed, r, x => x.id === r.id);
  else if (o.op === 'fixeddel') s.fixed = s.fixed.filter(x => x.id !== o.id);
  else if (o.op === 'plan') s.plan = o.plan;
  else if (o.op === 'bank') s.bank = o.bank;
  else if (o.op === 'me') s.me = o.names;
}
function commit(...ops) {
  ops.forEach(o => apply(S, o));
  queue.push(...ops);
  const ok = set('queue', queue) && set('cache', S);
  if (!ok) toast('พื้นที่ในเครื่องเต็ม รายการนี้อาจไม่ถูกบันทึก');
  pull();
}
async function call(url, body) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 45000);
  try {
    const r = await fetch(url, { method: 'POST', body: JSON.stringify(body), signal: ctl.signal, redirect: 'follow', credentials: 'omit' });
    const text = await r.text();
    try { return JSON.parse(text); } catch { return { ok: false, error: 'not_app' }; }
  } finally { clearTimeout(t); }
}
const ERR = { bad_key: 'รหัสเชื่อมต่อไม่ถูกต้อง', busy: 'ชีตกำลังถูกใช้งาน ลองใหม่อีกครั้ง', not_app: 'ลิงก์ตัวกลางยังเปิดไม่ถูกแบบ ตอน Deploy ต้องเลือก Who has access เป็น Anyone', offline: 'ต่อเน็ตไม่ได้ รายการรอส่งอยู่ในเครื่อง' };
const errText = r => ERR[r.error] || r.message || 'เชื่อมต่อไม่สำเร็จ ลองใหม่อีกครั้ง';
const LIVE = ['home', 'slips', 'list', 'savings', 'summary', 'settings', 'fixed', 'income', 'debts', 'debt', 'card', 'inst', 'catList', 'banks', 'ahead', 'safe', 'canada', 'billPick'];
// ไม่วาดทับหน้าที่กำลังพิมพ์อยู่
const canDraw = () => !locked && LIVE.includes(V.page) && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName);
// แสดงสถานะเฉพาะตอนเปิดแอปหรือสั่งเอง รอบที่เช็กเบื้องหลังทำเงียบ ๆ
const showing = () => sync.busy && !sync.quiet;
const status = () => !get('url', '') ? '' : showing() ? 'กำลังดึงข้อมูลล่าสุด' : sync.at && !sync.error ? `อัปเดตแล้ว ${now().slice(11)}` : '';
function spin() {
  $('#load').className = showing() ? 'on' : '';
  const e = $('#status'); if (e) e.textContent = status();
}
async function pull(quiet) {
  const url = get('url', ''), key = get('key', '');
  if (!url || !key) return;
  if (sync.busy) { sync.again = true; if (!quiet) { sync.quiet = false; spin(); } return; }
  const run = ++sync.run, ops = queue.slice(0, 40), before = JSON.stringify(S) + sync.error + queue.length;
  sync.busy = true; sync.quiet = !!quiet; sync.again = false; sync.start = Date.now(); spin();
  let r;
  try { r = await call(url, { key, action: 'sync', ops }); } catch { r = { ok: false, error: 'offline' }; }
  if (run !== sync.run) return; // มีรอบใหม่กว่าทำงานแทนแล้ว
  sync.busy = false; sync.at = Date.now();
  if (get('url', '') !== url || get('key', '') !== key) return;
  if (r.ok) {
    queue = queue.slice(ops.length);
    const mine = S.bank, theirs = r.state.bank, pays = S.plan?.pays;
    S = { ...blank(), ...r.state, bank: theirs || mine };
    // ตัวกลางรุ่นเก่าไม่เก็บเงินเดือนรายเดือน ให้ใช้ค่าในเครื่องไว้ก่อน พอรองรับแล้วส่งขึ้นไปครั้งเดียว
    if (pays && !r.state.plan?.pays && (!r.state.planV || !get('paysUp', 0))) {
      S.plan = { ...S.plan, pays };
      if (r.state.planV && !queue.some(o => o.op === 'plan')) queue.push({ op: 'plan', plan: S.plan });
    }
    if (r.state.planV) set('paysUp', 1);
    // ตัวกลางยังไม่เคยเก็บยอดธนาคาร (null) ให้ส่งค่าที่ตั้งไว้ในเครื่องขึ้นไป
    if (theirs === null && Object.keys(mine.acc).length && !queue.some(o => o.op === 'bank')) queue.push({ op: 'bank', bank: mine });
    queue.forEach(o => apply(S, o));
    set('queue', queue); set('cache', S); sync.error = '';
  } else sync.error = errText(r);
  if (canDraw() && JSON.stringify(S) + sync.error + queue.length !== before) render();
  spin();
  if (r.ok && (queue.length || sync.again)) pull(); else if (r.ok) {
    hubSync(); autoPay(); fixCats();
    const g = S.goals.find(x => x.id === 'g-safe' && x.name === 'สำรองตกงาน'); // ชื่อเดิมก่อน 1.28
    if (g) { commit({ op: 'goal', row: { ...g, name: 'สำรองโดน Layoff' } }); if (canDraw()) render(); }
  }
}
/* อัปเดตเองระหว่างเปิดแอป: ถี่ช่วง 3 นาทีแรกเพราะสลิปทยอยเข้าตอนชาร์จ */
let swReg = null, hasNew = false, asked = false, checkedAt = 0;
function checkVersion() {
  if (!swReg || hasNew) return;
  checkedAt = Date.now(); swReg.update().catch(() => {});
  swReg.active?.postMessage('check');
}
// แถบค้างไว้จนกว่าจะกด ไม่หายไปเอง
function foundNew() { hasNew = true; $('#new').hidden = false; }
let openedAt = Date.now();
function wake() {
  if (document.hidden || locked) return;
  openedAt = Date.now();
  if (Date.now() - checkedAt > 30000) checkVersion();
  // iPhone พักแอปไว้กลางคัน คำขอเดิมอาจค้าง ให้เริ่มใหม่
  if (sync.busy && Date.now() - sync.start > 4000) { sync.run++; sync.busy = false; }
  if (!sync.busy && Date.now() - sync.at > 1500) pull();
}
setInterval(() => {
  if (document.hidden || locked || sync.busy || !canDraw()) return;
  const gap = Date.now() - openedAt < 180000 ? 6000 : 30000;
  if (Date.now() - sync.at > gap) pull(true);
}, 2000);

/* ---------- คำนวณ ---------- */
// เงินเดือนออกปลายเดือนใช้ของเดือนถัดไป เดือนที่แสดงทั้งแอปจึงนับจากวันเงินเดือน ไม่ใช่วันที่ 1
const lateMonth = () => payOn() && S.plan.day > 15;
const viewMonth = date => lateMonth() ? roundOn(date) : date.slice(0, 7);
const curMonth = () => viewMonth(now());
const inMonth = m => lateMonth() ? inRound(m) : S.tx.filter(t => t.date.startsWith(m));
const sum = (xs, type) => round(xs.filter(t => t.type === type).reduce((a, t) => a + (type === 'จ่าย' ? netOf(t) : t.amount || 0), 0));
function totals(m) { const x = inMonth(m), inn = sum(x, 'รับ'), out = sum(x, 'จ่าย'), save = svBank() ? svMoves(x) : sum(x, 'เก็บ'); return { inn, out, save, left: round(inn - out - save) }; }
function months() { const s = new Set([...new Set(S.tx.map(t => t.date.slice(0, 10)).filter(Boolean))].map(viewMonth)); s.add(curMonth()); s.add(V.month); return [...s].filter(Boolean).sort().reverse(); }
const catsOf = type => S.cats.filter(c => c.type === type).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
// บัญชีเงินเก็บ: ยอดในบัญชีนี้คือเงินเก็บ โอนเข้า = เก็บ โอนออก = ถอน
const svBank = () => S.bank.sv && S.bank.acc[S.bank.sv] ? S.bank.sv : '';
/** หน้าที่ของบัญชี: เงินเก็บที่ตั้งไว้, ใช้จ่าย = บัญชีที่จ่ายของบ่อยสุด, จ่ายบิล = บัญชีที่มีบิลหักหรือจ่ายออก */
function bankRole(b) {
  if (b === svBank()) return 'เงินเก็บ';
  const auto = new Set(S.fixed.map(f => f.auto).filter(Boolean)), from = t => String(t.bank || '').split('>')[0], n = {};
  S.tx.forEach(t => { if (t.type === 'จ่าย' && S.bank.acc[from(t)]) n[from(t)] = (n[from(t)] || 0) + 1; });
  const main = Object.keys(n).filter(x => x !== svBank() && !auto.has(x)).sort((x, y) => n[y] - n[x])[0];
  return b === main ? 'ใช้จ่าย' : auto.has(b) || S.tx.some(t => from(t) === b && /^bill:[^-]/.test(t.note || '')) ? 'จ่ายบิล' : '';
}
const svMoves = xs => round(xs.filter(t => t.type === 'ย้ายเงิน').reduce((a, t) => a + bankMove(t, svBank()), 0));
const svDue = st => svBank() ? round(st.rows.filter(r => !r.hit && r.f.auto === svBank()).reduce((a, r) => a + r.f.amount, 0)) : 0; // บิลที่จะหักจากบัญชีเงินเก็บ
const svTotal = () => Math.max(0, round(bankBal(svBank()) - svDue(fixedStatus(nextPay()))));
/** เงินของแต่ละเป้า มีบัญชีเงินเก็บแล้ว: ที่แบ่งให้เป้าเองมาก่อน ที่เหลือเติมเป้าตามลำดับ */
function saved(id) {
  const own = g => round(S.tx.filter(t => t.type === 'เก็บ' && t.goal === g).reduce((a, t) => a + t.amount, 0));
  if (!svBank()) return own(id);
  const gs = goalsSorted(), mine = {}; let left = svTotal();
  gs.forEach(g => { mine[g.id] = Math.min(left, Math.max(0, own(g.id))); left = round(left - mine[g.id]); });
  gs.forEach((g, i) => { const add = i === gs.length - 1 ? left : Math.min(left, Math.max(0, round((g.target || 0) - mine[g.id]))); mine[g.id] = round(mine[g.id] + add); left = round(left - add); });
  return mine[id] || 0;
}
const goalsSorted = () => S.goals.slice().sort((a, b) => (a.order ?? 99) - (b.order ?? 99));

// บิลเฉพาะเดือน เก็บเดือนไว้ในรหัส 'm2027-03-...' จึงใช้กับชีตเดิมได้โดยไม่ต้องเพิ่มคอลัมน์
// หลายเดือนคั่นด้วย + เช่น 'm2027-02+2027-05-...'
const onlyMonth = f => /^m(\d{4}-\d\d(?:\+\d{4}-\d\d)*)-/.exec(f.id)?.[1] || '';
// บิลทุกเดือนที่เริ่มเดือนหลัง รหัส 's2027-02-...' ค่าที่เลือกในช่องเดือน: '' ทุกเดือน, '2027-02' เฉพาะเดือน, '>2027-02' ตั้งแต่เดือนนั้น
const startOf = f => /^s(\d{4}-\d\d)-/.exec(f.id)?.[1] || '';
const whenOf = f => onlyMonth(f) || (startOf(f) && '>' + startOf(f));
const fixedId = m => m ? `${m[0] === '>' ? 's' : 'm'}${m.replace('>', '')}-${uid('f')}` : uid('f');
/* รอบบิล: ตั้งวันเงินเดือนไว้ รอบ m คือวันเงินเดือนของเดือนก่อน ถึงก่อนวันเงินเดือนของเดือน m ไม่ได้ตั้งไว้ใช้เดือนปฏิทิน */
const payOn = () => S.plan?.income > 0 && S.plan.day > 0;
const dayGap = (a, b) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5);
/** วันเริ่มรอบหลังเงินเดือนเดือน m ถ้าเงินเข้าก่อนกำหนดไม่เกิน 7 วัน เริ่มตามวันที่เข้าจริง */
function roundStart(m) {
  const d = payDate(m).slice(0, 10);
  return S.tx.filter(t => t.date && t.date < d && dayGap(t.date, d) <= 7 && isSalary(t) && t.amount >= payFor(m) * .5).map(t => t.date.slice(0, 10)).sort()[0] || d;
}
const roundOf = m => payOn() ? [roundStart(addMonth(m, -1)), roundStart(m)] : [`${m}-01`, `${addMonth(m, 1)}-01`];
const roundOn = date => { let m = date.slice(0, 7); if (payOn()) while (date.slice(0, 10) >= roundStart(m)) m = addMonth(m, 1); return m; };
const curRound = () => roundOn(now());
const inRound = m => { const [a, b] = roundOf(m); return S.tx.filter(t => t.date >= a && t.date < b); };
const dayBefore = d => new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10);
// เดือนที่รอบนี้ใช้จ่ายเป็นหลัก เช่น เงินเดือนออก 30 ธ.ค. ใช้ของเดือนมกราคม
const useName = m => MF[+(payOn() && S.plan.day <= 15 ? addMonth(m, -1) : m).slice(5) - 1];
const roundName = m => { const [a, b] = roundOf(m); return `เดือน${useName(m)}${payOn() ? ` (${shortDate(a)} – ${shortDate(dayBefore(b))})` : ''}`; };
// บิลที่ครบกำหนดตั้งแต่วันเงินเดือนเป็นต้นไป จ่ายด้วยเงินเดือนก้อนนั้น จึงอยู่ในรอบถัดไป
const lateBill = f => payOn() && (f.day || 15) >= S.plan.day;
const billMonth = (f, m) => lateBill(f) ? addMonth(m, -1) : m;
const monthRound = (f, o) => lateBill(f) ? addMonth(o, 1) : o;
function dueDate(f, m) {
  const o = billMonth(f, m), d = `${o}-${p2(Math.min(f.day, monthDays(o)))}`, end = roundOf(m)[1];
  // กำหนดก่อนเดือนที่เริ่มใช้แอป ไม่ถือว่าเลยกำหนด
  return d >= end || (payOn() && o < (S.plan.from || '')) ? dayBefore(end) : d;
}
const fixedOf = m => fixedSorted().filter(f => { const o = billMonth(f, m); return onlyMonth(f) ? onlyMonth(f).split('+').includes(o) : startOf(f) <= o; });
const mShort = m => M[+m.slice(5) - 1] + (m.slice(0, 4) === thisMonth().slice(0, 4) ? '' : ` ${(+m.slice(0, 4) + 543) % 100}`);
// เดือนติดกันตั้งแต่ 3 เดือนย่อเป็น ก.พ. – ธ.ค.
const monthsText = ms => { const out = []; for (let i = 0; i < ms.length;) { let j = i; while (ms[j + 1] === addMonth(ms[j], 1)) j++; if (j - i >= 2) out.push(`${mShort(ms[i])} – ${mShort(ms[j])}`); else out.push(...ms.slice(i, j + 1).map(mShort)); i = j + 1; } return out.join(', '); };
const whenText = v => !v ? 'ทุกเดือน' : v[0] === '>' ? `ทุกเดือน ตั้งแต่ ${monthName(v.slice(1))}` : v.includes('+') ? `เฉพาะ ${monthsText(v.split('+'))}` : `เฉพาะ ${monthName(v)}`;
/** เลือกเดือนที่ต้องจ่าย: ทุกเดือน ตั้งแต่เดือน หรือติ๊กหลายเดือน (12 เดือนข้างหน้า) */
const monthPicker = (k, v) => {
  const mode = !v ? 'all' : v[0] === '>' ? 'from' : 'pick', on = v.replace('>', '').split('+').filter(Boolean), chip = (act, val, l, p) => `<button class="chip" data-act="${act}" data-k="${k}" data-v="${val}" aria-pressed="${p}">${l}</button>`;
  const ms = [...new Set([...on, ...Array.from({ length: 12 }, (_, i) => addMonth(thisMonth(), i))])].sort();
  return `<div class="grid">${[['all', 'ทุกเดือน'], ['from', 'ตั้งแต่เดือน'], ['pick', 'เลือกเดือน']].map(([a, l]) => chip('mo-mode', a, l, a === mode)).join('')}</div>${mode === 'all' ? '' : `<p class="sm mut" style="margin-top:12px">${mode === 'from' ? 'เริ่มเดือนไหน แล้วจ่ายทุกเดือนต่อไป' : 'ติ๊กได้หลายเดือน'}</p><div class="grid" style="margin-top:8px">${ms.map(m => { const p = mode === 'from' ? m >= on[0] : on.includes(m); return chip('mo-tick', m, `${p && mode === 'pick' ? '✓ ' : ''}${mShort(m)}`, p); }).join('')}</div>`}`;
};
const fixedSorted = () => S.fixed.slice().sort((a, b) => (a.day || 99) - (b.day || 99) || (a.order ?? 99) - (b.order ?? 99));
// เดาหมวดจากชื่อร้านหรือชื่อบิล ใช้เมื่อหมวดยังเป็น อื่น ๆ
const CAT_RULES = [['เดินทาง', /รถไฟฟ้า/], ['บิลค่าน้ำไฟ', /ไฟฟ้า|ประปา|^(ค่า)?(น้ำ|ไฟ)($|\s)|ค่าน้ำ(?!มัน)|ค่าไฟ|เน็ต|โทรศัพท์|มือถือ|ไฟเบอร์|บรอดแบนด์|3bb|\bais\b|เอไอเอส|ทรูมูฟ|\bdtac\b|ดีแทค|internet/i], ['เดินทาง', /อีซี่พาส|easy ?pass|m-flow|\bbts\b|\bmrt\b|ปตท|บางจาก|น้ำมัน|ทางด่วน|แท็กซี่/i], ['ที่พัก', /ค่าเช่า|ผ่อนบ้าน|คอนโด|^(ค่า)?บ้าน$/], ['ของใช้', /แอ็กซ์ตร้า|แม็คโคร|makro|โลตัส|lotus|บิ๊กซี|big ?c|cp all|ซีพี ออลล์|ซี\.?\s?เจ\.?\s?(เอ็กซ์เพรส|มอร์)|\bcj\b/i]];
// ชื่อบิลบอกหมวดได้ละเอียดกว่าชื่อร้าน ใช้กับบิลประจำเท่านั้น
const BILL_RULES = [['หนี้และผ่อน', /บัตรเครดิต|เงินกู้|สินเชื่อ|กยศ|ผ่อน(?!บ้าน)/], ['ครอบครัว', /พ่อ|แม่|ลูก|ครอบครัว|เนอ.{0,2}เซอ|เนอส|โรงเรียน|ค่าเทอม/]];
const NEW_CATS = BILL_RULES.map(x => x[0]);
// ชื่อหมวดที่แสดง แยกจากชื่อที่ใช้เก็บข้อมูล จึงเปลี่ยนได้โดยข้อมูลเดิมไม่ขยับ
const LABELS = { 'บิลค่าน้ำไฟ': 'น้ำ ไฟ เน็ต', 'อื่น ๆ': 'ใช้จ่ายทั่วไป' };
const catLabel = (name, type = 'จ่าย') => S.cats.find(c => c.type === type && c.name === name)?.label || (type === 'จ่าย' && LABELS[name]) || name || '';
const plainCat = c => !c || c === 'อื่น ๆ';
function guessCat(name, bill) { const c = (CAT_RULES.find(x => x[1].test(name || '')) || (bill && BILL_RULES.find(x => x[1].test(name || ''))))?.[0]; return c && catsOf('จ่าย').some(x => x.name === c) ? c : ''; }
const billCat = f => plainCat(f.cat) ? guessCat(f.name, true) : f.cat;
const withCat = (row, f) => plainCat(row.cat) && (billCat(f) || guessCat(row.name)) ? { ...row, cat: billCat(f) || guessCat(row.name) } : row;
/** ครั้งเดียว: บิลและสลิปที่ตกไปอยู่ อื่น ๆ ทั้งที่รู้หมวดจากชื่อ */
function fixCats() {
  if (get('catFix', 0) >= 2 || !S.tx.length) return;
  set('catFix', 2);
  const add = NEW_CATS.filter(n => !catsOf('จ่าย').some(c => c.name === n)); if (add.length) commit(...add.map((name, i) => ({ op: 'cat', row: { type: 'จ่าย', name, budget: null, order: catsOf('จ่าย').length + 1 + i } })));
  const of = {}, ops = [], undo = [], put = (op, old, cat) => { ops.push({ op, row: { ...old, cat } }); undo.push({ op, row: old }); };
  S.fixed.forEach(f => { if (plainCat(f.cat) && billCat(f)) put('fixed', f, billCat(f)); });
  [...new Set(S.tx.map(t => roundOn(t.date)))].forEach(m => fixedStatus(m).rows.forEach(r => r.hits.forEach(h => { of[h.id] = r.f; })));
  S.tx.filter(t => t.type === 'จ่าย' && plainCat(t.cat)).forEach(t => { const c = (of[t.id] && billCat(of[t.id])) || guessCat(t.name); if (c) put('tx', t, c); });
  if (!ops.length) return;
  commit(...ops); if (canDraw()) { render(); toast(`จัดหมวดให้ใหม่ ${undo.filter(o => o.op === 'tx').length} รายการ`, undo); }
}
const plainName = x => String(x || '').toLowerCase().replace(/[\s.,()\-_/]/g, '');
// ชื่อที่ขึ้นในสลิปของบิล มีได้หลายชื่อ คั่นด้วย |
const slipNames = f => String(f.slip || '').split('|').map(x => x.trim()).filter(Boolean);
/** คะแนนว่ารายจ่าย t คือบิล f แค่ไหน: 4 ผูกไว้ตรง ๆ, 3 ชื่อตรง, 2 รู้จากประเภทบิล, 1 ชื่อคล้ายและยอดใกล้กัน, 0 ไม่ใช่ */
function billScore(f, t) {
  if (/^bill:/.test(t.note || '')) return t.note === 'bill:' + f.id ? 4 : 0;
  const b = plainName(t.name), n = plainName(f.name);
  if (!b) return 0;
  if (b === n || slipNames(f).map(plainName).some(a => a.length > 2 && (b.includes(a) || (b.length > 5 && a.includes(b))))) return 3;
  if ((/ไฟ(?!เบอร์)/.test(n) && /การไฟฟ้า/.test(b)) || (/น้ำ(?!มัน)/.test(n) && /การประปา/.test(b))) return 2;
  const near = Math.abs(t.amount - f.amount) <= f.amount * .4;
  return near && n.length > 2 && (b.includes(n) || (b.length > 3 && n.includes(b))) ? 1 : 0;
}
// บัตรเครดิตบางเดือนจ่ายแค่ขั้นต่ำ ยอดจึงน้อยกว่าที่ประมาณได้มาก
/** ยอดเข้ากับบิลพอจะติ๊กเองไหม: ครึ่งหนึ่งถึงสองเท่า หรือต่างไม่เกิน 5% ถ้าชื่อนี้ใช้กับหลายบิล */
function billFits(f, t, fs) {
  const s = billScore(f, t);
  if (s === 4 || s === 1 || plainName(t.name) === plainName(f.name)) return s > 0;
  return s > 0 && (fs.some(o => o.id !== f.id && billScore(o, t) >= 2) ? Math.abs(t.amount - f.amount) <= f.amount * .05 : isCardBill(f) ? t.amount <= f.amount * 2 : t.amount >= f.amount * .5 && t.amount <= f.amount * 2);
}
/** บิลที่ยังไม่ถึงเดือนเริ่ม ต่อท้ายรายการของเดือน m โดยไม่รวมในยอด */
const laterBills = m => { const now_ = new Set(fixedOf(m).map(f => f.id)); return fixedSorted().filter(f => !now_.has(f.id)).map(f => ({ f, o: onlyMonth(f).split('+').find(o => o && monthRound(f, o) > m) || (startOf(f) && monthRound(f, startOf(f)) > m ? startOf(f) : '') })).filter(x => x.o).sort((a, b) => a.o.localeCompare(b.o)); };
/** จับคู่บิลกับรายจ่ายจริงของรอบ: ที่ผูกไว้รวมได้หลายรายการ ที่จับเองได้บิลละหนึ่ง คู่ที่มั่นใจที่สุดได้ก่อน
    est ยอดประมาณทั้งหมด, total ยอดจริงของที่จ่ายแล้วรวมยอดประมาณของที่เหลือ, left ที่ยังไม่จ่าย */
function fixedStatus(m) {
  const fs = fixedOf(m), hits = new Map(), used = new Set(), add = (f, t) => { hits.set(f.id, [...(hits.get(f.id) || []), t]); used.add(t.id); }, xs = inRound(m).filter(t => t.type === 'จ่าย');
  xs.forEach(t => { const f = fs.find(x => t.note === 'bill:' + x.id); if (f) add(f, t); });
  xs.filter(t => !used.has(t.id)).flatMap(t => fs.filter(f => !(onCard(t) && isCardBill(f)) && billFits(f, t, fs)).map(f => ({ f, t, s: billScore(f, t), d: Math.abs(t.amount - f.amount) })))
    .sort((a, b) => b.s - a.s || a.d - b.d).forEach(({ f, t }) => { if (!hits.has(f.id) && !used.has(t.id)) add(f, t); });
  const rows = fs.map(f => { const h = (hits.get(f.id) || []).sort(newest); return { f, hits: h, hit: h[0], real: round(h.reduce((a, t) => a + t.amount, 0)), slip: h.some(t => t.src === 'จากสลิป') }; }), sum = (xs, k) => round(xs.reduce((a, x) => a + k(x), 0));
  return { rows, used, est: sum(rows, x => x.f.amount), total: sum(rows, x => x.hit ? x.real : x.f.amount), left: sum(rows.filter(x => !x.hit), x => x.f.amount), paid: rows.filter(x => x.hit).length };
}
const byHand = h => h.src === 'จดเอง' || h.src === 'หักอัตโนมัติ'; // ยอดที่ยังไม่มีสลิปยืนยัน
const handOnly = (r, t) => r.hits.every(h => byHand(h) && h.id !== t.id); // ยังไม่จ่าย หรือกดเองไว้โดยไม่มีสลิป
/** เดาว่ารายจ่ายจากสลิปเป็นบิลไหน sure = ติ๊กให้เลย ไม่ sure = ต้องถาม */
function billGuess(t, st, taken = new Set()) {
  if (t.type !== 'จ่าย' || !(t.amount > 0) || /^bill:/.test(t.note || '') || isMe(t.name)) return null;
  const fs = st.rows.map(r => r.f), no = S.tx.some(x => x.note === 'bill:-' && plainName(x.name) === plainName(t.name)), shop = SHOPS.find(x => x[0].test(t.name || ''));
  return st.rows.filter(r => !taken.has(r.f.id)).map(r => {
    const { f } = r, s = billScore(f, t), open = handOnly(r, t), d = Math.abs(t.amount - f.amount) / f.amount, o = { r, f, s, d, sure: open && billFits(f, t, fs) };
    if (o.sure || (s >= 2 && (open || r.real < f.amount * .9 || billFits(f, t, fs)))) return o; // จ่ายสองงวดในเดือนเดียวก็ถาม
    // ไม่รู้จักชื่อ แต่ยอดใกล้เคียง ถามเฉพาะบิลที่ยังไม่เคยจำชื่อ
    return open && !s && !no && !slipNames(f).length && (!shop || shop[1] === 'POWER') && (f.amount >= 300 ? d <= .15 : d === 0) ? o : null;
  }).filter(Boolean).sort((a, b) => b.sure - a.sure || b.s - a.s || a.d - b.d)[0] || null;
}
/** บิลของสลิปรอตรวจแต่ละใบ: ที่เลือกเองมาก่อน แล้วค่อยเดา ไม่ให้สองใบได้บิลเดียวกันเอง */
function slipBills() {
  const out = new Map(), taken = {}, sts = {}, q = S.slips.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')), pick = V.sb || {};
  const of = s => { const t = { id: 't-' + s.id, src: 'จากสลิป', note: '', ...slipDraft(s) }, m = roundOn(t.date); return { t, m, st: sts[m] ||= fixedStatus(m), had: taken[m] ||= new Set() }; };
  q.forEach(s => { const x = of(s), r = x.st.rows.find(r => r.f.id === pick[s.id]); if (x.t.type === 'จ่าย' && r) { out.set(s.id, { r, f: r.f, picked: true, sure: true }); x.had.add(r.f.id); } });
  [true, false].forEach(sure => q.forEach(s => { if (out.has(s.id) || pick[s.id]) return; const x = of(s), g = billGuess(x.t, x.st, x.had); if (g && g.sure === sure) { out.set(s.id, g); x.had.add(g.f.id); } }));
  return out;
}
/** สลิปที่ยืนยันแล้วแต่ยังไม่แน่ใจว่าเป็นบิลไหน */
function billAsks() {
  const st = fixedStatus(curRound()), taken = new Set();
  return inRound(curRound()).filter(t => t.src === 'จากสลิป' && !st.used.has(t.id)).sort(newest).map(t => { const g = billGuess(t, st, taken); if (g) taken.add(g.f.id); return g && { t, ...g }; }).filter(Boolean);
}
/** บิลหักบัญชีอัตโนมัติไม่มีสลิป ถึงวันหักแล้วจดให้เองตามยอดที่ตั้ง รหัสคงที่ต่อรอบจึงไม่ซ้ำแม้เปิดหลายเครื่อง */
function autoPay() {
  const m = curRound(), no = get('autoNo', []), xs = fixedStatus(m).rows.filter(({ f, hit }) => f.auto && f.day && !hit).map(({ f }) => ({ id: `auto-${m}-${f.id}`, date: `${dueDate(f, m)} 06:00`, type: 'จ่าย', amount: f.amount, cat: f.cat || '', name: f.name, goal: '', src: 'หักอัตโนมัติ', ref: '', note: 'bill:' + f.id, bank: f.auto === '-' ? '' : f.auto })).filter(t => t.date <= now() && !no.includes(t.id) && !S.tx.some(x => x.id === t.id));
  if (!xs.length) return;
  commit(...xs.map(row => ({ op: 'tx', row }))); if (canDraw()) { render(); toast(`หักอัตโนมัติ ${xs.map(t => `${t.name} ${num(t.amount)}`).join(', ')}`); }
}
const autoText = f => `หักอัตโนมัติ${BANKS[f.auto] ? `จาก${BANKS[f.auto][1]}` : ''}`;
/** คำสั่งผูกรายจ่ายกับบิล: แทนที่รายการที่กดเองไว้ และจำชื่อผู้รับเมื่อผู้ใช้เป็นคนบอก */
function tieOps(row, f, r, learn) {
  const ops = [], undo = [], old = row.src === 'จากสลิป' ? (r?.hits || []).filter(h => byHand(h) && h.id !== row.id) : [], name = (row.name || '').trim().replace(/\|/g, ' ');
  old.forEach(h => { ops.push({ op: 'txdel', id: h.id }); undo.push({ op: 'tx', row: h }); });
  const now_ = S.fixed.find(x => x.id === f.id);
  if (learn && row.src === 'จากสลิป' && now_ && plainName(name).length > 2 && billScore(now_, { ...row, note: '' }) < 2) { ops.push({ op: 'fixed', row: { ...now_, slip: [...slipNames(now_), name].slice(-6).join(' | ') } }); undo.push({ op: 'fixed', row: now_ }); }
  return { ops, undo };
}
const oldPaid = r => (r?.hits || []).filter(byHand).reduce((a, h) => round(a + h.amount), 0);
// อ่านจากช่องที่พิมพ์อยู่เสมอ เพราะการซิงก์อาจเพิ่งทับค่าเดิม
function readPlan() { const f = k => { const e = $(`[data-input=plan-${k}]`); if (!e) return S.plan?.[k] || 0; const n = money(e.value); return n > 0 ? n : 0; }; S.plan = { ...S.plan, income: f('income'), save: f('save') }; }
const billView = () => V.bm || curRound(); // เดือนที่เปิดดูในหน้าบิล
/** รายรับที่ใช้ได้ในรอบ m: เงินเดือน (ถ้ายังไม่เข้าใช้ยอดที่คาดไว้) + รายรับอื่นที่เข้ามาแล้ว เดือนหน้านับแค่เงินเดือน */
function incomeOf(m) {
  const cur = curRound(), p = S.plan || {}, from = addMonth(m, -1), plan = payOn() ? payFor(from) : p.income || 0;
  if (m > cur) return { pay: plan, more: 0, wait: true, total: round(plan) };
  const xs = inRound(m).filter(t => t.type === 'รับ'), pays = xs.filter(isSalary), wait = !pays.length && m === cur && !(payOn() && p.skip >= from);
  const pay = pays.length ? sum(pays, 'รับ') : wait ? plan : 0, more = sum(xs.filter(t => !isSalary(t)), 'รับ');
  return { pay, more, wait, total: round(pay + more) };
}
const incomeText = r => `เงินเดือน ${num(r.pay)}${r.wait ? ' (คาดไว้)' : ''}${r.more ? ` · รายรับอื่น ${num(r.more)}` : ''}`;
function payNote() {
  const p = S.plan || {}, r = incomeOf(curRound());
  return !p.income ? 'ใช้คำนวณเงินใช้ต่อวันและแผนเดือนต่อไป' : !r.wait && r.pay && r.pay !== p.income ? `เดือนนี้เข้าจริง ${num(r.pay)} เดือนต่อไปคิดจาก ${num(p.income)}` : 'เดือนต่อไปคิดจากยอดนี้';
}
function planResult() {
  const m = billView(), st = fixedStatus(m), { total } = st, off = cardOff(m, st), p = S.plan || {}, inn = incomeOf(m).total, rest = round(inn - total + off - (p.save || 0)), days = dayGap(...roundOf(m));
  if (!inn) return '<p class="sm mut" style="margin-top:12px">ใส่เงินเดือนก่อน เพื่อดูว่าใช้ได้วันละเท่าไร</p>';
  return `${off ? `<div class="row between sm mut" style="margin-top:14px"><span>บิลบัตรส่วนที่นับไปแล้วตอนรูด</span><span>+${num(off)}</span></div>` : ''}<div class="row between" style="margin-top:16px"><span>${rest < 0 ? 'ขาด' : 'เหลือใช้'}เดือน${useName(m)}</span><b class="${rest < 0 ? 'over' : ''}" style="font-size:20px;font-weight:600">${num(rest)}</b></div>${rest > 0 ? `<div class="row between" style="margin-top:6px"><span>ใช้ได้เฉลี่ยวันละ</span><b class="in" style="font-size:24px;font-weight:600">${num(Math.floor(rest / days))}</b></div>` : '<p class="sm over" style="margin-top:6px">รายจ่ายประจำรวมเงินเก็บมากกว่ารายรับ</p>'}`;
}

/* ---------- รูดบัตรเครดิต: นับเป็นรายจ่ายวันที่รูด เงินในธนาคารลดตอนจ่ายบิล จึงต้องกันเงินไว้และไม่นับซ้ำ ---------- */
const onCard = t => t.type === 'จ่าย' && /^CARD(>|$)/.test(t.bank || '');
const isCardBill = f => /บัตร|credit/i.test(f.name) && !/เน็ต|โดยสาร|สมาชิก/.test(f.name);
const cardBill = () => S.fixed.find(isCardBill);
/** บิลที่จ่ายวันนี้ รวมรายการรูดถึงเมื่อไร ไม่ตั้งวันตัดรอบ = ทุกรายการก่อนจ่าย */
function cutOf(date) {
  const c = S.plan?.cut; if (!c) return date;
  const on = m => `${m}-${p2(Math.min(c, monthDays(m)))} 23:59`, m = date.slice(0, 7);
  return date.slice(0, 10) >= on(m).slice(0, 10) ? on(m) : on(addMonth(m, -1));
}
/** off = ส่วนของบิลบัตรที่นับเป็นรายจ่ายไปแล้วตอนรูด, due = รอจ่ายในบิลนี้, next = ไปอยู่บิลหน้า, last = บิลล่าสุดที่จ่าย */
function cardCalc() {
  const xs = S.tx.filter(t => onCard(t) && t.date).sort((a, b) => a.date.localeCompare(b.date)), off = {}, f = cardBill();
  if (!xs.length) return { off, due: 0, next: 0, owed: 0, open: [], last: null };
  const pays = new Map(), from = xs[0].date;
  if (f) for (let m = roundOn(from), n = 0; m <= curRound() && n < 120; m = addMonth(m, 1), n++) fixedStatus(m).rows.filter(r => isCardBill(r.f)).forEach(r => r.hits.forEach(t => { if (t.date >= from) pays.set(t.id, t); }));
  let i = 0, carry = 0, last = null;
  [...pays.values()].sort((a, b) => a.date.localeCompare(b.date)).forEach(t => {
    const c = cutOf(t.date); while (i < xs.length && xs[i].date <= c) carry = round(carry + xs[i++].amount);
    off[t.id] = Math.min(carry, t.amount); carry = round(carry - off[t.id]); last = t;
  });
  const c = cutOf(now()), add = ys => round(ys.reduce((a, t) => a + t.amount, 0)), open = xs.slice(i), due = round(carry + add(S.plan?.cut ? open.filter(t => t.date <= c) : open)), next = S.plan?.cut ? add(open.filter(t => t.date > c)) : 0;
  return { off, due, next, owed: round(due + next), open, last };
}
const card = () => { if (!cardMemo) { cardMemo = cardCalc(); queueMicrotask(() => { cardMemo = null; }); } return cardMemo; };
const netOf = t => round((t.amount || 0) - (t.type === 'จ่าย' ? card().off[t.id] || 0 : 0));
/* ของที่ผ่อนผ่านบัตร: งวดละเท่ากัน อยู่ในบิลบัตรเดือนละงวด นับเป็นรายจ่ายตอนจ่ายบิล */
const insts = () => S.plan?.inst || [];
const monthDiff = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + +b.slice(5) - +a.slice(5);
const instPay = m => round(insts().reduce((a, x) => { const k = monthDiff(x.from, m); return a + (k >= 0 && k < x.n ? x.pay : 0); }, 0));
/** เดือนของบิลบัตรใบถัดไปที่ยังไม่จ่าย */
const nextCard = () => { const m = curRound(); return fixedStatus(m).rows.some(r => isCardBill(r.f) && r.hit) ? addMonth(m, 1) : m; };
const instDone = (x, m = nextCard()) => Math.min(x.n, Math.max(0, monthDiff(x.from, m)));
const instLeft = () => { const m = nextCard(); return round(insts().reduce((a, x) => a + x.pay * (x.n - instDone(x, m)), 0)); };
const instOpen = () => { const m = nextCard(); return insts().filter(x => instDone(x, m) < x.n); };
const instLink = () => `<button class="set" style="border-bottom:1px solid var(--line)" data-go="inst"><span class="grow">ของที่ผ่อนผ่านบัตร<small>${instOpen().length ? `${instOpen().length} รายการ · บิลหน้า ${num(instPay(nextCard()))}` : 'แยกทีละชิ้น ดูว่าเหลือกี่งวด'}</small></span>${instLeft() ? `<b style="font-weight:600;font-size:17px">${num(instLeft())}</b>` : ''}${svg(I.next, 18, 2)}</button>`;
/** ที่ว่างในยอดประมาณของบิลบัตร หลังหักค่างวด ใช้รองรับรายการที่รูด */
const cardRoom = (f, m) => Math.max(0, round(f.amount - instPay(m)));
/** ยอดรูดที่ต้องกันเงินเพิ่ม นอกจากบิลบัตรรอบนี้ที่หักไว้แล้ว */
function cardHold(st, m = curRound()) { const c = card(), r = st.rows.find(x => isCardBill(x.f) && !x.hit); return r ? round(Math.max(0, c.due - cardRoom(r.f, m)) + c.next) : c.owed; }
/** บิลบัตรรอบหน้าส่วนที่กันเงินไว้แล้ว ไม่ต้องหักจากเงินเดือนหน้าอีก */
const cardAhead = m => { const f = fixedOf(m).find(isCardBill); return f ? Math.min(cardRoom(f, m), cardHold(fixedStatus(addMonth(m, -1)), addMonth(m, -1))) : 0; };
/** ส่วนของบิลบัตรในเดือน m ที่นับเป็นรายจ่ายไปแล้ว */
function cardOff(m, st) {
  const r = st.rows.find(x => isCardBill(x.f)); if (!r || m > addMonth(curRound(), 1)) return 0;
  return m > curRound() ? cardAhead(m) : r.hit ? round(r.hits.reduce((a, t) => a + (card().off[t.id] || 0), 0)) : m === curRound() ? Math.min(cardRoom(r.f, m), card().due) : 0;
}
const cardLink = () => { const c = card(); return cardBill() || c.owed ? `<button class="set" style="border-bottom:1px solid var(--line)" data-go="card"><span class="grow">บัตรเครดิต<small>${c.owed ? 'รูดแล้วรอจ่าย กันเงินไว้ให้แล้ว' : 'จดตอนรูด แอปกันเงินไว้จ่ายบิลให้'}</small></span>${c.owed ? `<b style="font-weight:600;font-size:17px">${num(c.owed)}</b>` : ''}${svg(I.next, 18, 2)}</button>` : ''; };

/* ---------- หนี้สิน: ดอกเบี้ยลดต้นลดดอก ---------- */
const DEBTS = { home: 'บ้าน', loan: 'เงินกู้', card: 'บัตรเครดิต' };
const debts = () => S.plan?.debts || [];
const debtKind = name => /บัตร|card/i.test(name) ? 'card' : /บ้าน|คอนโด|home/i.test(name) ? 'home' : 'loan';
/** บิลที่น่าจะเป็นหนี้แต่ยังไม่ได้ใส่ยอด */
const debtBills = () => S.fixed.filter(f => /บ้าน|คอนโด|กู้|บัตรเครดิต|สินเชื่อ|ผ่อน|หนี้/.test(f.name) && !/เน็ต|ไฟ|น้ำ|เช่า|ประกัน|ส่วนกลาง/.test(f.name) && !debts().some(d => d.bill === f.id));
/** ยอดคงเหลือวันนี้ = ยอดที่ใส่ไว้ + ดอกเบี้ยรายวัน − บิลที่จ่ายหลังจากนั้น */
function debtNow(d) {
  // บัตร: ยอดที่ใส่คือยอดเรียกเก็บทั้งใบ มีค่างวดของที่ผ่อนรวมอยู่ หักออกเพราะนับแยกในของที่ผ่อนแล้ว
  const inBill = () => { const m = roundOn(d.at); return instPay(fixedStatus(m).rows.some(r => isCardBill(r.f) && r.hits.some(t => t.date <= d.at)) ? addMonth(m, 1) : m); };
  let left = d.kind === 'card' && insts().length ? Math.max(0, round(d.left - inBill())) : d.left, at = d.at, seen = new Set(), pays = [];
  if (d.bill) for (let m = roundOn(d.at), n = 0; m <= curRound() && n < 120; m = addMonth(m, 1), n++) fixedStatus(m).rows.filter(r => r.f.id === d.bill).forEach(r => r.hits.forEach(t => { if (t.date > d.at && !seen.has(t.id)) { seen.add(t.id); pays.push(t); } }));
  const cut = new Set(), paid = t => { const m = roundOn(t.date); if (d.kind !== 'card' || cut.has(m)) return t.amount; cut.add(m); return Math.max(0, round(t.amount - instPay(m))); }; // บิลบัตรมีค่างวดรวมอยู่
  const plus = d.kind === 'card' ? S.tx.filter(t => onCard(t) && t.date > d.at) : []; // รูดเพิ่มหลังใส่ยอด
  [...pays, ...plus].sort((a, b) => a.date.localeCompare(b.date)).forEach(t => {
    if (onCard(t)) { left = round(left + t.amount); return; }
    const i = d.kind === 'card' ? 0 : left * d.rate / 36500 * Math.max(0, dayGap(at, t.date));
    left = Math.max(0, round(left + i - paid(t))); at = t.date;
  });
  return { left, n: pays.length };
}
/** ผ่อนเดือนละ pay จนหมด คืนจำนวนงวดและดอกรวม ถ้าผ่อนไม่พอดอกคืน null */
function debtSim(left, rate, pay) {
  let n = 0, int = 0;
  while (left > 0) { const i = round(left * rate / 1200); if (pay <= i || ++n > 1200) return null; int += i; left = round(left + i - pay); }
  return { n, int: round(int) };
}
const MIN_PCT = 8, MIN_BAHT = 500; // ธปท. ให้ขั้นต่ำ 8% ถึงสิ้นปี 2571 ส่วนยอดบาทต่ำสุดแต่ละธนาคารไม่เท่ากัน ค่านี้เป็นค่าสมมติ
const minPay = left => Math.min(left, Math.max(MIN_BAHT, Math.ceil(left * MIN_PCT / 100)));
/** จ่ายขั้นต่ำทุกเดือนและไม่รูดเพิ่มจนหมด */
function minSim(left, rate) {
  let n = 0, int = 0;
  while (left > 0) { const i = round(left * rate / 1200), pay = minPay(round(left + i)); if (pay <= i || ++n > 1200) return null; int += i; left = round(left + i - pay); }
  return { n, int: round(int) };
}
function minCard(d, left) {
  const it = instPay(nextCard()), m = minSim(left, d.rate), row = (l, s, v) => `<div class="tx"><span class="grow"><span class="n" style="display:block">${l}</span><span class="xs mut">${s}</span></span><span class="a">${num(v)}</span></div>`;
  return `<h2 style="margin-top:26px">งวดนี้จ่ายเท่าไรดี</h2><p class="sm mut" style="margin:4px 0 8px">จ่ายแบบไหนก็ได้ตามปกติ แอปใช้ยอดจากสลิปจริง ส่วนที่เหลือยกไปบิลหน้าให้เอง</p>${row('จ่ายเต็ม', `ไม่เสียดอกเบี้ย${it ? ` · รวมค่างวด ${num(it)}` : ''}`, round(left + it))}${row(`จ่ายขั้นต่ำ ${MIN_PCT}%`, m ? `ถ้าจ่ายขั้นต่ำทุกเดือน หมดใน ${spanText(m.n)} ดอกรวม ${num(m.int)}` : 'ไม่พอดอกเบี้ย', round(minPay(left) + it))}<p class="xs mut" style="margin-top:8px">ขั้นต่ำคิดเป็น ${MIN_PCT}% ของยอดค้าง แต่ไม่ต่ำกว่า ${MIN_BAHT} บาท${it ? ' บวกค่างวดของที่ผ่อนเต็มงวด' : ''} ยอดจริงดูในใบแจ้งหนี้ ถ้าจ่ายไม่เต็ม ธนาคารอาจคิดดอกย้อนถึงวันที่รูด ดอกจริงจึงอาจมากกว่านี้</p>`;
}
const payOf = d => d.kind === 'card' ? Math.max(0, round(d.pay - instPay(nextCard()))) : d.pay; // บัตร: หักค่างวดก่อน ที่เหลือไปตัดยอดค้าง
const debtRun = (d, left, extra = 0) => d.kind === 'card' && payOf(d) + extra >= left ? { n: left ? 1 : 0, int: 0 } : debtSim(left, d.rate, payOf(d) + extra);
const spanText = n => n < 12 ? `${n} เดือน` : `${Math.floor(n / 12)} ปี${n % 12 ? ` ${n % 12} เดือน` : ''}`;
const dayYear = d => `${+d.slice(8, 10)} ${M[+d.slice(5, 7) - 1]} ${(+d.slice(0, 4) + 543) % 100}`;
const monthsTo = (a, b) => Math.max(0, (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + +b.slice(5, 7) - +a.slice(5, 7) - (b.slice(8, 10) < a.slice(8, 10) ? 1 : 0));
const debtEnd = n => mShort(addMonth(thisMonth(), n));
function debtMore(d, left, extra) {
  const a = debtRun(d, left), b = debtRun(d, left, extra);
  return !b ? 'ยังไม่พอดอกเบี้ย' : !a ? `หมดใน ${spanText(b.n)} ดอกรวม ${num(b.int)}` : `ดอกลด ${num(a.int - b.int)} · หมดเร็วขึ้น ${spanText(a.n - b.n)}`;
}
function debtTry() {
  const d = debts().find(x => x.id === V.debt), x = money(V.dx || '');
  return d && x > 0 ? `<p class="in" style="margin-top:10px;font-weight:600">${debtMore(d, debtNow(d).left, x)}</p>` : '';
}
/** การ์ดหนี้สินบนหน้าแรก แถบ = จ่ายเงินต้นไปแล้ว (บัตร = วงเงินที่ใช้) */
function debtCard() {
  const xs = debts(); if (!xs.length) return debtLink();
  const it = instLeft(), row = (name, sub, v, pc) => `<span style="display:block;margin-top:14px"><span class="row between"><span>${name}</span><b style="font-weight:600">${num(v)}</b></span>${pc === null ? '' : `<span class="meter" style="display:block;height:8px;border-radius:4px;margin-top:6px"><i style="width:${Math.min(100, pc)}%"></i></span>`}<span class="xs mut" style="display:block;margin-top:5px">${sub}</span></span>`;
  const list = xs.map(d => {
    const { left } = debtNow(d), r = debtRun(d, left), card = d.kind === 'card', used = round(left + it), pc = d.full ? Math.round((card ? used : Math.max(0, d.full - left)) / d.full * 100) : null;
    return { left, h: row(esc(d.name), card ? (d.full ? `ใช้วงเงิน ${pc}% · ${used > d.full ? 'เกินวงเงิน' : 'เหลือ'} ${num(d.full - used)}` : 'ยอดที่ต้องจ่าย') : `${pc === null ? '' : `จ่ายแล้ว ${pc}% · `}${!left ? 'หมดแล้ว' : r ? `อีก ${r.n} งวด หมดราว ${debtEnd(r.n)}` : 'ผ่อนไม่พอดอกเบี้ย'}`, left, pc) };
  });
  return `<button class="card bankcard" data-go="debts"><span class="row between"><span style="font-weight:600">หนี้สิน</span><b style="font-size:20px;font-weight:600">${num(round(list.reduce((a, x) => a + x.left, it)))}</b></span>${list.map(x => x.h).join('')}${it ? row('ของที่ผ่อนผ่านบัตร', `${instOpen().length} รายการ · บิลหน้า ${num(instPay(nextCard()))}`, it, null) : ''}</button>`;
}
const debtLink = () => { const xs = debts(); return `<button class="set" style="border-bottom:1px solid var(--line)" data-go="debts"><span class="grow">หนี้สิน<small>${xs.length ? `คงเหลือรวม ${num(xs.reduce((a, d) => a + debtNow(d).left, instLeft()))}` : 'เหลือเท่าไร อีกกี่งวด โปะแล้วดอกลดเท่าไร'}</small></span>${svg(I.next, 18, 2)}</button>`; };

/* ยอดแต่ละธนาคาร = ยอดจริงที่ตั้งไว้ + เงินเข้า − เงินออก หลังเวลาที่ตั้ง */
const accs = () => Object.keys(BANKS).filter(b => S.bank.acc[b]);
function bankMoves(t) {
  const [x, y] = String(t.bank || '').split('>'), to = y === 'PROMPTPAY' ? S.bank.pp : y;
  return t.type === 'จ่าย' ? [[x, -t.amount]] : t.type === 'รับ' ? [[to, t.amount]] : t.type === 'ย้ายเงิน' ? [[x, -t.amount], [to, t.amount]] : [];
}
/* สลิปบอกเวลาแค่นาที รายการที่เกิดติดกับตอนใส่ยอดจึงไม่รู้ว่ายอดนั้นรวมแล้วหรือยัง
   inc = รวมแล้ว (แอปเห็นก่อนกดบันทึก หรือผู้ใช้ตอบ), add = ยังไม่รวม ต้องนับเพิ่ม */
const minBefore = (at, n) => new Date(Date.parse(at.replace(' ', 'T') + ':00Z') - n * 6e4).toISOString().slice(0, 16).replace('T', ' ');
const nearSet = b => { const a = S.bank.acc[b], from = minBefore(a.at, a.inc ? 5 : 0), known = [...(a.inc || []), ...(a.add || [])]; return S.tx.filter(t => t.date >= from && t.date <= a.at && !known.includes(t.id) && bankMove(t, b)); };
/** เงินเข้ามากกว่ายอดที่ใส่ไว้ (บวกเงินออกหลังจากนั้น) ยอดนั้นย่อมยังไม่รวม ไม่ต้องถาม */
const sureNew = (t, b) => { const a = S.bank.acc[b], m = bankMove(t, b); return m > 0 && m > a.bal + S.tx.reduce((s, x) => s + (x.date >= t.date && x.date <= a.at ? Math.max(0, -bankMove(x, b)) : 0), 0); };
const bankTx = b => { const a = S.bank.acc[b], near = nearSet(b).filter(t => sureNew(t, b)); return S.tx.filter(t => (t.date > a.at || (a.add || []).includes(t.id) || near.includes(t)) && bankMoves(t).some(m => m[0] === b)); };
const bankMove = (t, b) => round(bankMoves(t).reduce((a, m) => a + (m[0] === b ? m[1] : 0), 0));
const bankBal = b => round(bankTx(b).reduce((a, t) => a + bankMove(t, b), S.bank.acc[b].bal));
const bankSum = () => round(accs().reduce((a, b) => a + bankBal(b), 0));
function isMe(name) {
  const core = s => String(s || '').toLowerCase().replace(/^(นางสาว|นาย|นาง|น\.\s?ส\.|mrs\.?\s|mr\.?\s|ms\.?\s|miss\s)\s*/i, '').trim().split(/\s+/), a = core(name);
  return !!a[0] && S.me.some(m => { const b = core(m), s = (a[1] || '').replace(/[.*x]+$/, ''); return a[0] === b[0] && (!s || !b[1] || b[1].startsWith(s) || s.startsWith(b[1])); });
}
// โอนหาตัวเองที่ยืนยันเป็นรายจ่ายไปแล้ว
const selfPaid = () => S.tx.filter(t => t.type === 'จ่าย' && t.src === 'จากสลิป' && isMe(t.name));

/** งบใช้ต่อวัน: ไม่นับบิลประจำเดือน (หักไว้แล้ว) และการโอนหาตัวเอง */
function dayBudget() {
  const m = curRound(), [start, end] = roundOf(m), st = fixedStatus(m), p = S.plan || {}, rest = incomeOf(m).total - st.total + cardOff(m, st) - (p.save || 0), days = dayGap(start, end);
  if (!p.income || rest <= 0) return null;
  const skip = new Set([...st.used, ...selfPaid().map(t => t.id)]), day = now().slice(0, 10), ahead = dayGap(day, end) - 1;
  const all = inRound(m).filter(t => t.type === 'จ่าย' && !skip.has(t.id) && t.date.slice(0, 10) <= day), add = xs => round(xs.reduce((a, t) => a + t.amount, 0));
  const mine = all.filter(t => t.date.startsWith(day)), used = add(mine), c = billCheck(), real = c && c.days > 0;
  // เงินจริงตอนเริ่มวัน = ที่เหลือตอนนี้ + ที่จ่ายจากธนาคารวันนี้ เฉลี่ยถึงวันก่อนเงินเดือนออก
  const cap = (n, d) => real && d > 0 ? Math.max(0, Math.min(n, Math.floor((c.free + (d === c.days ? add(mine.filter(t => t.bank && String(t.bank).split('>')[0] !== (svBank() || '-'))) : 0)) / d))) : n;
  const limit = cap(Math.floor(rest / days), real && c.days);
  return { limit, used, over: round(used - limit), ahead: real ? c.days - 1 : ahead, next: cap(ahead ? Math.floor((rest - add(all)) / ahead) : Math.floor(rest / days), real && c.days - 1) };
}
const monthDays = m => new Date(+m.slice(0, 4), +m.slice(5), 0).getDate();
const payFor = m => S.plan?.pays?.[m] ?? S.plan?.income ?? 0; // เงินเดือนที่คาดไว้ของเดือนนั้น
const addMonth = (m, n) => { const d = new Date(+m.slice(0, 4), +m.slice(5) - 1 + n, 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`; };
const payDate = m => `${m}-${p2(Math.min(S.plan.day, monthDays(m)))} 06:00`;
/** รายรับนี้คือเงินเดือนไหม: หมวดเงินเดือน หรือยอดเกินครึ่งของปกติและเข้าห่างจากวันเงินเดือนไม่เกิน 5 วัน */
function isSalary(t) {
  const p = S.plan || {};
  if (t.type !== 'รับ') return false;
  return /^pay-/.test(t.id) || t.cat === 'เงินเดือน' || (p.income > 0 && (t.amount === p.income || (!!t.date && t.amount > 0 && t.amount === payFor(t.date.slice(0, 7))) || (!!p.day && !!t.date && t.amount >= p.income * .5 && Math.abs(Date.parse(t.date.slice(0, 10)) - Date.parse(payDate(t.date.slice(0, 7)).slice(0, 10))) <= 5 * 864e5)));
}
const gotSalary = m => S.tx.some(t => t.date && (t.date.startsWith(m) || Math.abs(dayGap(t.date, payDate(m))) <= 5) && isSalary(t));
// ถึงวันเงินเดือนเดือน m แล้วแต่ยังไม่เห็นเงินเข้า
const payLate = m => payOn() && m >= (S.plan.from || thisMonth()) && !(S.plan.skip >= m) && now() >= payDate(m) && !gotSalary(m);
/** เดือนของเงินเดือนก้อนถัดไปที่รออยู่ */
const nextPay = () => { const m = curRound(), b = addMonth(m, -1); return payLate(b) ? b : m; };
/** เดือนที่ถึงวันเงินเดือนแล้วแต่ยังไม่ได้บอกยอดที่เข้าจริง */
function payDue() {
  // เดือนแรกที่เริ่มใช้แอป ถามเงินเดือนก้อนที่เอามาใช้เดือนนั้นด้วย
  const first = m => lateMonth() && !!S.plan.from && m === addMonth(S.plan.from, -1) && m === addMonth(curRound(), -1) && !(S.plan.skip >= m) && !gotSalary(m);
  return [prevMonth(thisMonth()), thisMonth()].find(m => (payLate(m) || first(m)) && !S.slips.some(isSalary)) || null;
}
/** รายการที่จดเองซ้ำ: ชื่อ ยอด ประเภทเดียวกัน ห่างกันไม่เกิน 10 นาที คืนอันที่จดทีหลัง */
function doubled() {
  const ok = get('notdup', []), min = t => Date.parse(t.date.replace(' ', 'T')) / 6e4, xs = S.tx.filter(t => t.src === 'จดเอง' && t.name && t.type !== 'เก็บ').sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return xs.find((t, i) => !ok.includes(t.id) && xs.slice(0, i).some(o => o.name === t.name && o.type === t.type && o.amount === t.amount && min(t) - min(o) <= 10));
}
/** บิลที่เลยกำหนดหรือครบใน 3 วัน รวมบิลต้นรอบหน้าเมื่อใกล้ขึ้นรอบใหม่ */
function dueSoon() {
  const m = curRound(), n = addMonth(m, 1), today = now();
  return [...fixedStatus(m).rows.filter(x => !x.hit).map(x => [x.f, m]), ...(dayGap(today, roundOf(m)[1]) <= 3 ? fixedOf(n).map(f => [f, n]) : [])]
    .filter(([f]) => f.day).map(([f, k]) => ({ f, n: dayGap(today, dueDate(f, k)) })).filter(x => x.n <= 3).sort((a, b) => a.n - b.n);
}
/** เงินที่ใช้ได้จริง = เงินในธนาคาร − บิลที่ยังไม่จ่ายของรอบนี้ − เงินที่กันไว้เก็บ */
function billCheck() {
  const m = nextPay(), p = S.plan || {}, st = fixedStatus(m), today = now().slice(0, 10), pay = payOn();
  if (!accs().length || !(st.rows.length || p.income > 0)) return null;
  const until = pay ? payDate(m).slice(0, 10) : '', round2 = round(fixedOf(addMonth(m, 1)).reduce((a, f) => a + f.amount, 0) - cardAhead(addMonth(m, 1))), hold = cardHold(st, m);
  const last = S.tx.filter(isSalary).map(t => t.date).sort().pop(), since = last && dayGap(last, today) <= 35 ? last : '';
  const sv = svBank(), svBal = sv ? bankBal(sv) : 0, [rs] = roundOf(curRound());
  // มีบัญชีเงินเก็บ: กันเฉพาะส่วนที่ยังไม่ได้โอนเข้า ถ้าเพิ่งตั้งยอดในเดือนนี้ถือว่าเงินที่เก็บรวมอยู่ในยอดแล้ว
  const keep = sv ? (S.bank.acc[sv].at >= rs ? 0 : Math.max(0, round((p.save || 0) - svMoves(inRound(curRound()))))) : since ? Math.max(p.save || 0, round(S.tx.filter(t => t.type === 'เก็บ' && t.date >= since).reduce((a, t) => a + t.amount, 0))) : 0;
  const bank = bankSum(), bills = st.left, free = round(bank - svBal + svDue(st) - bills - keep - hold), days = until ? dayGap(today, until) : 0;
  return { bank, sv, svBal: round(svBal - svDue(st)), bills, keep, hold, free, until, days, per: days > 0 ? Math.max(0, Math.floor(free / days)) : null, income: pay ? payFor(m) : 0, save: p.save || 0, round2, then: round(payFor(m) - round2 - (p.save || 0)) };
}
const dayWarn = () => { const b = dayBudget(); return b && b.over > 0 ? ` วันนี้เกินงบ ${num(b.over)} บาท` : ''; };

const cameFrom = {};
const backTo = (page, d) => cameFrom[page] || d;

/* ---------- ชิ้นส่วนหน้าจอ ---------- */
const TABS = [['home', 'หน้าแรก', I.home], ['list', 'รายการ', I.list], null, ['savings', 'เงินเก็บ', I.flag], ['summary', 'สรุป', I.chart]];
const nav = () => `<nav aria-label="เมนูหลัก"><div>${TABS.map(t => t ? `<button data-go="${t[0]}" ${V.page === t[0] ? 'aria-current="page"' : ''}>${svg(t[2], 24, V.page === t[0] ? 2.2 : 1.8)}${t[1]}</button>` : `<button class="add" data-act="add" aria-label="จดรายการ">${svg(I.plus, 28, 2.4)}</button>`).join('')}</div></nav>`;
const tabPage = h => `<div class="page tabs">${h}</div>${nav()}`;
const sub = (title, h, to = 'home') => `<div class="page sheet"><div class="grab" aria-hidden="true"></div><div class="head"><button class="icon back" data-go="${to}" aria-label="กลับ">${svg(I.back, 24, 2)}</button><h1>${title}</h1><span></span></div>${h}</div>`;
const monthPick = () => `<label class="month">${monthName(V.month)}${svg(I.down, 18, 2)}<select data-change="month" aria-label="เลือกเดือน">${months().map(m => `<option value="${m}" ${m === V.month ? 'selected' : ''}>${monthName(m)}</option>`).join('')}</select></label>`;
const big = s => `<div class="big ${s.length > 13 ? 's' : s.length > 9 ? 'm' : ''}">${s}</div>`;
const amt = t => t.type === 'รับ' ? '+' + num(t.amount) : t.type === 'จ่าย' ? '−' + num(t.amount) : (t.amount < 0 ? '−' : '') + num(t.amount);
// ป้ายธนาคาร วาดจากสีกับชื่อย่อ ไม่มีไฟล์รูป
const BANKS = { CARD: ['#5B6472', 'บัตรเครดิต', '', 'บัตรเครดิต'], KBANK: ['#12802B', 'กสิกรไทย'], SCB: ['#4E2E7F', 'ไทยพาณิชย์'], BBL: ['#1E4598', 'กรุงเทพ'], KTB: ['#0A6F9E', 'กรุงไทย'], BAY: ['#FEC43B', 'กรุงศรี', '#3B2F2F'], TTB: ['#0A3D91', 'ทีทีบี'], GSB: ['#C2177A', 'ออมสิน'], BAAC: ['#3F6B1E', 'ธ.ก.ส.'], GHB: ['#B04A00', 'ธอส.'], UOB: ['#0B3979', 'ยูโอบี'], CIMB: ['#9E1B1E', 'ซีไอเอ็มบี'], KKP: ['#5A4B81', 'เกียรตินาคินภัทร'], LHB: ['#5B6670', 'แลนด์ แอนด์ เฮ้าส์'], TISCO: ['#1F4E8C', 'ทิสโก้'], PROMPTPAY: ['#113566', '', '#fff', 'พร้อมเพย์'], SEVEN: ['#B23A0E', '', '#fff', '7-11', 'shop'], CJ: ['#0B6660', '', '#fff', 'CJ', 'shop'], MAKRO: ['#8C2332', '', '#fff', 'Makro', 'shop'], LOTUS: ['#1B6B78', '', '#fff', "Lotus's", 'shop'], TMN: ['#A34700', '', '#fff', 'TrueMoney', 'wallet'], SPFOOD: ['#B3361B', '', '#fff', 'ShopeeFood', 'food'], POWER: ['#6B4FA0', '', '#fff', 'การไฟฟ้า', 'bolt'] };
// ไอคอนทั่วไปที่วาดเอง ไม่ใช่โลโก้ร้านใด
const TAG_ICON = Object.fromEntries(Object.entries({ shop: 'M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5', wallet: 'M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 7l12-4v4M16 13.5h1', food: 'M3 12h18a9 8 0 01-18 0zM8 8V4M12 8V4M16 8V4', bolt: 'M13 3L5 14h6l-1 7 8-11h-6z' }).map(([k, d]) => [k, svg(d, 12, 2.4)]));
// ร้านที่มีป้ายของตัวเอง ดูจากชื่อร้าน ใช้เมื่อสลิปไม่บอกธนาคารผู้รับ
const SHOPS = [[/(^|\D)7-11(\D|$)|7-?eleven|เซเว่น|counter service/i, 'SEVEN'], [/ซี\.?\s?เจ\.?\s?(เอ็กซ์เพรส|มอร์)|\bcj\b/i, 'CJ'], [/lotus|โลตัส/i, 'LOTUS'], [/makro|แม็คโคร|แมคโคร|แอ็กซ์ตร้า|axtra/i, 'MAKRO'], [/shopee ?food|ช้อปปี้ ?ฟู้ด/i, 'SPFOOD'], [/true ?money|ทรูมันนี่/i, 'TMN'], [/การไฟฟ้า/, 'POWER']];
const bankOne = b => BANKS[b] ? `<span class="bank" role="img" aria-label="${BANKS[b][3] || 'ธนาคาร' + BANKS[b][1]}" style="background:${BANKS[b][0]};color:${BANKS[b][2] || '#fff'}">${TAG_ICON[BANKS[b][4]] || ''}${BANKS[b][3] || b}</span>` : '';
const bankTag = (v, type, name) => { // v = 'ผู้โอน>ผู้รับ'
  let [x, y] = String(v || '').split('>');
  if (!y && type === 'จ่าย') y = SHOPS.find(s => s[0].test(name || ''))?.[1];
  const a = bankOne(x), b = bankOne(y);
  return a || b ? `<span class="banks">${a}${a && b ? '<span role="img" aria-label="ไปยัง">→</span>' : ''}${b}</span>` : '';
};
function txRow(t, withDate) {
  const label = t.type === 'เก็บ' ? (t.amount < 0 ? 'ถอนจากเงินเก็บ' : 'เงินเก็บ') : t.type === 'ย้ายเงิน' ? 'ย้ายเงิน' : catLabel(t.cat, t.type);
  return `<button class="tx" data-act="edit" data-id="${esc(t.id)}"><span class="grow"><span class="n" style="display:block">${esc(t.name || catLabel(t.cat, t.type) || t.type)}</span><span class="xs mut">${bankTag(t.bank, t.type, t.name)}<span class="meta">${[label, withDate ? `${shortDate(t.date)} ${t.date.slice(11)}` : t.date.slice(11), t.bank ? '' : t.src, card().off[t.id] ? `นับตอนรูดแล้ว ${num(card().off[t.id])}` : ''].filter(Boolean).map(esc).join(' · ')}</span></span></span><span class="a ${t.type === 'รับ' ? 'in' : ''}">${amt(t)}</span></button>`;
}
const newest = (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id);
function notice() {
  if (!get('url', '')) return `<button class="set sm" data-go="connect" style="margin-top:12px"><span class="grow">ข้อมูลอยู่ในเครื่องนี้เท่านั้น<small>แตะเพื่อเชื่อมกับ Google Drive</small></span>${svg(I.next, 18, 2)}</button>`;
  if (sync.error) return `<button class="set sm" data-act="retry" style="margin-top:12px"><span class="grow"><span class="over">${esc(sync.error)}</span><small>${queue.length ? `รอส่ง ${queue.length} รายการ · ` : ''}แตะเพื่อลองใหม่</small></span></button>`;
  return '';
}

const minus = n => (n < 0 ? '−' : '') + num(n);
function dayCard() {
  const b = V.month === curMonth() && dayBudget();
  if (!b) return '';
  const near = b.over <= 0 && b.used >= b.limit * .8, pc = b.limit ? Math.min(100, Math.round(b.used / b.limit * 100)) : 100;
  return `<button class="card bankcard" data-go="fixed"><span class="row between"><span style="font-weight:600">ใช้วันนี้</span><span><b class="${b.over > 0 ? 'over' : ''}" style="font-size:20px;font-weight:600">${num(b.used)}</b> <span class="sm mut">จาก ${num(b.limit)}</span></span></span><span class="meter" style="display:block;height:10px"><i style="width:${pc}%;${b.over > 0 || near ? 'background:var(--spend)' : ''}"></i></span><span class="sm ${b.over > 0 ? 'over' : 'mut'}" style="display:block;margin-top:8px;font-weight:${b.over > 0 ? 600 : 400}">${b.over > 0 ? `เกินงบวันนี้ ${num(b.over)} บาท` : near ? `ใกล้ครบงบแล้ว เหลือ ${num(b.over)} บาท` : `วันนี้ใช้ได้อีก ${num(b.over)} บาท`}</span>${b.ahead && b.over > 0 ? `<span class="xs mut" style="display:block;margin-top:2px">${b.next > 0 ? `จากพรุ่งนี้ใช้ได้เฉลี่ยวันละ ${num(b.next)} บาท` : 'เงินที่ใช้ได้ก่อนเงินเดือนออกหมดแล้ว'}</span>` : ''}</button>`;
}
function billCard() {
  const b = V.month === curMonth() && billCheck();
  if (!b) return '';
  const row = (l, v) => `<span class="row between sm mut" style="margin-top:6px"><span>${l}</span><span>${v}</span></span>`, d = b.until && shortDate(b.until), head = (l, n, size) => `<span class="row between"><span style="font-weight:600">${l}</span><b class="${n < 0 ? 'over' : 'in'}" style="font-size:${size}px;font-weight:600">${n < 0 ? 'ขาด ' : ''}${num(n)}</b></span>`;
  return `<button class="card bankcard" data-go="fixed">${head('เงินคงเหลือใช้ได้จริง', b.free, 20)}${row('เงินในธนาคาร', num(b.bank))}${b.sv ? row(`หักเงินเก็บใน${BANKS[b.sv][1]}`, '−' + num(b.svBal)) : ''}${row('หักบิลที่ต้องจ่าย', '−' + num(b.bills))}${b.hold ? row('กันไว้จ่ายบัตรเครดิต', '−' + num(b.hold)) : ''}${b.keep ? row(b.sv ? 'กันไว้โอนเก็บเดือนนี้' : 'หักเงินเก็บ', '−' + num(b.keep)) : ''}${d ? `<span class="sm ${b.free < 0 ? 'over' : ''}" style="display:block;margin-top:10px;font-weight:500">${b.free < 0 ? `เงินไม่พอถึงวันเงินเดือน ${d}` : `ใช้ได้จนถึงเงินเดือนออก ${d}`}</span>` : ''}${b.income ? `<span style="display:block;margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">${head(`เดือน${useName(addMonth(nextPay(), 1))} ใช้ได้`, b.then, 17)}${row(`เงินเดือนออก ${d}`, num(b.income))}${row('หักบิลรอบใหม่', '−' + num(b.round2))}${b.save ? row('หักเงินเก็บ', '−' + num(b.save)) : ''}</span>` : ''}</button>`;
}
/** 12 รอบเงินเดือนข้างหน้า แต่ละรอบ: เงินเดือน − บิลทั้งรอบ − เงินเก็บ − ที่ขาดจากรอบก่อน */
function aheadRounds() {
  const p = S.plan || {}, b = billCheck(), first = payOn() && nextPay(), sum = xs => round(xs.reduce((a, f) => a + f.amount, 0));
  if (!first) return [];
  let owe = b && b.free < 0 ? b.free : 0;
  return Array.from({ length: 12 }, (_, i) => {
    const k = addMonth(first, i), from = payDate(k).slice(0, 10), to = payDate(addMonth(k, 1)).slice(0, 10), days = dayGap(from, to), fs = fixedOf(addMonth(k, 1)), extra = fs.filter(onlyMonth), bills = round(sum(fs.filter(f => !onlyMonth(f))) - (i ? 0 : cardAhead(addMonth(k, 1))));
    const pay = payFor(k), free = round(pay - bills - sum(extra) - (p.save || 0) + owe), r = { k, from, end: dayBefore(to), days, pay, bills, extra, save: p.save || 0, owe, free, per: Math.max(0, Math.floor(free / days)) };
    owe = free < 0 ? free : 0;
    return r;
  });
}
/* แผนสำรองโดน Layoff: ประกันสังคมกรณีถูกเลิกจ้าง 60% ของค่าจ้าง เพดาน 17,500 ไม่เกิน 180 วัน (ใช้ถึงปี 2571) */
const SSO = { rate: .6, cap: 17500, months: 6 };
const TENURE = [[0, 'ไม่นับค่าชดเชย'], [30, '120 วัน – ไม่ถึง 1 ปี'], [90, '1 – ไม่ถึง 3 ปี'], [180, '3 – ไม่ถึง 6 ปี'], [240, '6 – ไม่ถึง 10 ปี'], [300, '10 – ไม่ถึง 20 ปี'], [400, '20 ปีขึ้นไป']];
function safePlan() {
  const p = S.plan || {}, c = p.safe || {}, all = round(S.fixed.filter(f => !onlyMonth(f)).reduce((a, f) => a + f.amount, 0)), spare = round((p.income || 0) - all);
  const n = c.n || 6, live = c.live ?? Math.max(0, round(spare - (p.save || 0))), cut = Math.min(c.cut || 0, all), need = round(all - cut + live);
  const sso = c.sso ? Math.round(Math.min(p.income || 0, SSO.cap) * SSO.rate) : 0, lump = Math.round((p.income || 0) / 30 * (c.days || 0));
  const target = Math.max(0, Math.ceil((need * n - sso * Math.min(n, SSO.months) - lump) / 100) * 100), have = S.goals.some(g => g.id === 'g-safe') ? saved('g-safe') : 0;
  // ถ้าตกงานวันนี้: เงินที่ใช้ได้จริง + ค่าชดเชย + ประกันสังคม อยู่ได้กี่เดือน
  let pool = Math.max(0, billCheck()?.free ?? 0) + (svBank() ? svTotal() : 0) + lump, last = 0;
  if (need > 0) for (let i = 0; i < 60; i++) { pool += i < SSO.months ? sso : 0; if (pool < need) { last = i + pool / need; break; } pool -= need; last = i + 1; }
  return { c, n, all, live, cut, need, sso, lump, target, have, gap: Math.max(0, round(target - have)), last: Math.floor(last * 10) / 10, spare, save: p.save || 0 };
}
/** ตารางเก็บเดือนละเท่าไรถึงครบ gap */
const savePlans = (gap, spare, save) => gap > 0 ? `<h2 style="margin-top:28px">เก็บเดือนละเท่าไร</h2>${[...new Set([save, ...[12, 24, 36].map(m => Math.ceil(gap / m / 100) * 100)])].filter(x => x > 0).sort((a, b) => a - b).map(x => { const d = Math.floor((spare - x) / 30), t = Math.ceil(gap / x); return `<div class="tx"><span class="grow"><span class="n" style="display:block">เดือนละ ${num(x)}${x === save ? ' (แผนตอนนี้)' : ''}</span><span class="xs ${d < 0 ? 'over' : 'mut'}">${d < 0 ? 'เกินเงินที่เหลือหลังจ่ายบิล' : `เหลือใช้วันละ ${num(d)} บาท`}</span></span><span class="a">${t > 11 ? `${Math.floor(t / 12)} ปี${t % 12 ? ` ${t % 12} ด.` : ''}` : `${t} เดือน`}</span></div>`; }).join('')}` : '';
/* เงินไปแคนาดา: เงินขั้นต่ำที่ต้องแสดงตามจำนวนคน (ดอลลาร์แคนาดา) จาก canada.ca
   pr = Express Entry ตารางปรับ 7 ก.ค. 2025, study = ค่าครองชีพนักเรียนนอกควิเบก ตั้งแต่ 1 ก.ย. 2026 */
const CANADA = {
  pr: { name: 'ขอ PR (Express Entry)', need: [15263, 19001, 23360, 28362, 32168, 36280, 40392], more: 4112, note: 'นับทุกคนในครอบครัว แม้ไม่ได้ไปด้วย' },
  study: { name: 'เรียนต่อ', need: [23448, 29192, 35888, 43572, 49419, 55736, 62054], more: 6318, note: 'นับผู้เรียนและครอบครัวที่ไปด้วย ยังไม่รวมค่าเรียนและค่าเดินทาง' },
  work: { name: 'มีนายจ้างจ้างแล้ว', note: 'เส้นทางนี้มักไม่ต้องแสดงเงินตามตาราง แต่ควรมีค่าตั๋วและค่าอยู่ช่วงแรก' }
};
function canadaPlan() {
  const c = { route: '', n: 0, rate: 24, extra: 0, ...get('canada', {}) }, w = CANADA[c.route], cad = w?.need && c.n ? w.need[c.n - 1] : 0, base = Math.ceil(cad * c.rate), target = Math.ceil((base + c.extra) / 1000) * 1000;
  const g = S.goals.find(x => x.id === 'g-canada'), have = g ? saved('g-canada') : 0, p = S.plan || {}, bills = S.fixed.filter(f => !onlyMonth(f)).reduce((a, f) => a + f.amount, 0);
  return { c, w, cad, base, target, g, have, gap: Math.max(0, round(target - have)), spare: round((p.income || 0) - bills), save: p.save || 0, ready: !!w && (!w.need || c.n > 0) && target > 0 };
}
/** เปอร์เซ็นต์ของเป้าไปแคนาดา ส่งให้แอปอื่นได้เฉพาะตัวนี้ ไม่ส่งยอดเงิน */
const canadaPct = () => { const g = S.goals.find(x => x.id === 'g-canada'); return g?.target > 0 ? Math.max(0, Math.min(100, Math.floor(saved('g-canada') / g.target * 100))) : null; };
/* การ์ดเปิดแอปหากัน ตัวเลขมาจากไฟล์สรุปรวมใน Drive ถ้าไม่มีแสดงคำอธิบายแทน */
const APPS = [['memory_photo', 'สมุดภาพลูก', 'รูปและพัฒนาการของลูก', '#0A84FF', 'album/'], ['money-app', 'เงินของฉัน', 'รายรับรายจ่ายและเงินเก็บ', '#30C35A', 'money-app/'], ['khunthong-english', 'ขุนทองพูดอังกฤษ', 'ฝึกภาษาอังกฤษ', '#FF9500', 'khunthong-english/']];
function appNews(id, o) {
  const days = o ? (Date.now() - Date.parse(o.at)) / 864e5 : NaN, ok = v => typeof v === 'number' && v >= 0 && isFinite(v);
  if (!(days >= -1 && days < 2)) return '';
  if (id === 'memory_photo') return ok(o.newPhotos7d) ? `รูปใหม่ใน 7 วัน ${Math.floor(o.newPhotos7d)} รูป` : '';
  if (id !== 'khunthong-english' || !ok(o.streakDays)) return '';
  return `${o.practicedToday === true && new Date(o.at).toDateString() === new Date().toDateString() ? 'วันนี้ฝึกแล้ว' : 'วันนี้ยังไม่ได้ฝึก'} · ต่อเนื่อง ${Math.floor(o.streakDays)} วัน`;
}
function appsCard() {
  const h = get('hub', null), by = h?.v === 1 && h.apps || {}, pct = canadaPct();
  return `<h2 style="margin:30px 0 10px">แอปของฉัน</h2>${APPS.map(([id, name, about, color, path]) => { const me = id === 'money-app', t = `<i class="dot" style="background:${color}"></i><span class="grow">${name}<small>${me ? `กำลังเปิดอยู่${pct === null ? '' : ` · เงินไปแคนาดา ${pct}%`}` : esc(appNews(id, by[id]) || about)}</small></span>`; return me ? `<div class="set" aria-current="page" style="opacity:.7">${t}</div>` : `<a class="set" href="https://mbmediastudios-netizen.github.io/${path}" target="_blank" rel="noopener">${t}${svg(I.next, 18, 2)}</a>`; }).join('')}`;
}
/** แลกสรุปกับแอปอื่นไม่ถี่กว่า 15 นาที ใช้ได้เมื่อตัวกลางรองรับ พลาดก็ไม่กระทบอะไร */
async function hubSync() {
  const pct = canadaPct(), last = get('hubAt', { t: 0, pct: null });
  if (!S.hub || hubSync.busy || (Date.now() - last.t < 9e5 && last.pct === pct)) return;
  hubSync.busy = true; set('hubAt', { t: Date.now(), pct });
  try { const r = await call(get('url', ''), { key: get('key', ''), action: 'hub', goalPct: pct }); if (r.ok && r.hub?.v === 1) { set('hub', r.hub); if (V.page === 'settings' && canDraw()) render(); } } catch { /* รอบหน้าลองใหม่ */ }
  hubSync.busy = false;
}
const canadaLink = () => `<button class="set" style="border-bottom:1px solid var(--line)" data-go="canada"><span class="grow">เงินไปแคนาดา<small>คำนวณเป้า แยกจากเงินครอบครัวและเงินสำรอง</small></span>${svg(I.next, 18, 2)}</button>`;
const safeLink = () => `<button class="set" style="border-bottom:1px solid var(--line)" data-go="safe"><span class="grow">แผนสำรองโดน Layoff<small>ต้องมีเท่าไร และเก็บเดือนละเท่าไรถึงพอ</small></span>${svg(I.next, 18, 2)}</button>`;
const aheadLink = () => `<button class="set" style="border-bottom:1px solid var(--line);margin-top:12px" data-go="ahead"><span class="grow">วางแผน 12 เดือน<small>ใส่เงินเดือนแต่ละเดือน ดูว่าเหลือใช้เท่าไร</small></span>${svg(I.next, 18, 2)}</button>`;
const dueText = n => n < 0 ? `เลยกำหนด ${-n} วัน` : n === 0 ? 'ครบกำหนดวันนี้' : n === 1 ? 'พรุ่งนี้' : `อีก ${n} วัน`;
function payCard() {
  const m = payDue(), p = S.plan;
  return m ? `<section class="card due"><b style="font-weight:600">เงินเดือนที่ออก ${shortDate(payDate(m))} เข้าเท่าไร</b><p class="sm mut" style="margin:4px 0 10px">${lateMonth() ? `ใช้สำหรับเดือน${useName(addMonth(m, 1))} · ` : ''}คาดไว้ ${num(payFor(m))} แก้ให้ตรงกับที่เข้าจริง${p.bank ? ` เข้าบัญชี${BANKS[p.bank][1]}` : ''}</p><div class="row" style="gap:8px"><input class="input grow" style="min-width:0" inputmode="decimal" data-input="pay-amt" aria-label="ยอดเงินเดือนที่เข้าจริง" value="${esc(V.payAmt ?? String(payFor(m)))}"><button class="btn" style="width:96px" data-act="pay-save" data-v="${m}">บันทึก</button></div><button class="plain sm" style="margin-top:6px" data-act="pay-skip" data-v="${m}">เดือนนี้ไม่มีเงินเดือน</button></section>` : '';
}
function dupCard() {
  const t = doubled();
  return t ? `<section class="card due"><b style="font-weight:600">จดซ้ำหรือเปล่า</b><p class="sm" style="margin:4px 0 12px">${esc(t.name)} ${num(t.amount)} บาท มี 2 รายการใกล้กัน อันหลังเวลา ${t.date.slice(11)} น.</p><div class="row" style="gap:8px"><button class="btn grow" data-act="dup-del" data-id="${esc(t.id)}">ลบอันที่ซ้ำ</button><button class="btn line" style="width:110px" data-act="dup-ok" data-id="${esc(t.id)}">ไม่ซ้ำ</button></div></section>` : '';
}
const sureBill = g => g.s > 0 || g.f.amount >= 300;
/** สลิปก่อนวันเริ่มข้อมูลที่น่าจะเป็นบิลของรอบนี้ ถามรวดเดียว on = ติ๊กไว้ให้ */
function oldBills() {
  if (!S.old?.length) return [];
  const m = curRound(), [a, b] = roundOf(m), st = fixedStatus(m), taken = new Set(), pick = V.oldPick || {};
  return S.old.filter(s => s.date >= a && s.date < b && !S.tx.some(t => t.id === 't-' + s.id)).map(s => { const t = { id: 't-' + s.id, goal: '', src: 'จากสลิป', note: '', ...slipDraft(s) }; return { t, g: billGuess(t, st) }; })
    .filter(x => x.g).sort((x, y) => y.g.sure - x.g.sure || y.g.s - x.g.s || x.g.d - y.g.d).filter(x => !taken.has(x.g.f.id) && taken.add(x.g.f.id)).map(x => ({ ...x, on: pick[x.t.id] ?? sureBill(x.g) })).filter(x => !get('oldNo', []).includes(x.t.id) && (sureBill(x.g) || !get('oldDone', 0))); // oldDone = กดไม่ใช้ก่อน 1.30
}
function oldCard() {
  const xs = oldBills(), n = xs.filter(x => x.on).length;
  return xs.length ? `<section class="card due"><b style="font-weight:600">พบสลิปบิลของรอบนี้ ${xs.length} ใบ</b><p class="sm mut" style="margin:4px 0 8px">ติ๊กใบที่ใช่ แอปจะใช้ยอดจริงแทนที่กดเองไว้</p>${xs.map(({ t, g, on }) => `<button class="tx" role="checkbox" aria-checked="${on}" data-act="old-pick" data-id="${esc(t.id)}" data-v="${on ? '' : 1}"><i class="tick">${on ? svg('M5 12.5l4.5 4.5L19 7', 14, 3) : ''}</i><span class="grow"><span class="n" style="display:block">${esc(g.f.name)}</span><span class="xs mut">${esc(t.name)} · ${shortDate(t.date)}</span></span><span class="a">${num(t.amount)}</span></button>`).join('')}<div class="row" style="gap:8px;margin-top:12px">${n ? `<button class="btn grow" data-act="old-yes">ใช้ยอดจริง ${n} บิล</button>` : ''}<button class="btn line ${n ? '' : 'grow'}" style="${n ? 'width:110px' : ''}" data-act="old-no">ไม่ใช้</button></div></section>` : '';
}
/** โอนหาตัวเองที่ไม่รู้ว่าเข้าธนาคารไหน เงินก้อนนั้นจะหายไปจากยอดรวม จึงต้องถาม */
const lostMove = () => S.tx.filter(t => { const [x, y] = String(t.bank || '').split('>'); return t.type === 'ย้ายเงิน' && S.bank.acc[x] && t.date > S.bank.acc[x].at && (!y || (y === 'PROMPTPAY' && !S.bank.pp)); }).sort(newest)[0];
function lostCard() {
  const t = lostMove(); if (!t) return '';
  const [x, y] = t.bank.split('>');
  return `<section class="card due"><b style="font-weight:600">โอนให้ตัวเอง ${num(t.amount)} เข้าธนาคารไหน</b><p class="sm mut" style="margin:4px 0 10px">จาก${BANKS[x][1]} ${shortDate(t.date)} ${t.date.slice(11)}${y ? ' ผ่านพร้อมเพย์ เลือกครั้งเดียว แอปจำไว้' : ' สลิปไม่บอกธนาคารปลายทาง'}</p><div class="grid" style="margin-top:0">${accs().filter(b => b !== x).map(b => `<button class="chip" data-act="lost-to" data-id="${esc(t.id)}" data-v="${b}">${BANKS[b][1]}</button>`).join('')}</div></section>`;
}
/** รายการที่เกิดพร้อมกับตอนใส่ยอด ถามว่ายอดนั้นรวมแล้วหรือยัง */
function nearCard() {
  for (const b of accs()) {
    const a = S.bank.acc[b], t = nearSet(b).filter(x => !sureNew(x, b)).sort(newest)[0];
    if (t) return `<section class="card due"><b style="font-weight:600">ยอด ${BANKS[b][1]} รวมรายการนี้แล้วหรือยัง</b><p class="sm mut" style="margin:4px 0 12px">${bankMove(t, b) > 0 ? 'เงินเข้า' : 'เงินออก'} ${num(t.amount)} เวลา ${t.date.slice(11)} · ${esc(t.name || t.type)}<br>คุณใส่ยอด ${num(a.bal)} ไว้ตอน ${a.at.slice(11)} ใกล้กันมาก</p><div class="row" style="gap:8px"><button class="btn line grow" data-act="near" data-id="${esc(t.id)}" data-b="${b}" data-v="inc">รวมแล้ว</button><button class="btn line grow" data-act="near" data-id="${esc(t.id)}" data-b="${b}" data-v="add">ยังไม่รวม</button></div></section>`;
  }
  return '';
}
/** ยอดติดลบ = มีเงินเข้าที่แอปไม่เห็น */
function minusCard() {
  const b = accs().find(x => bankBal(x) < 0);
  return b ? `<section class="card due"><b style="font-weight:600">ยอด ${BANKS[b][1]} ไม่น่าถูก</b><p class="sm mut" style="margin:4px 0 12px">คิดแล้วติดลบ ${num(-bankBal(b))} น่าจะมีเงินเข้าที่ไม่มีสลิป</p><button class="btn" data-act="bank-edit" data-v="${b}">ใส่ยอดจริง</button></section>` : '';
}
/** แจ้งยอดที่แอปตัดให้เอง ค้างไว้จนกว่าจะกด */
function autoCard() {
  const seen = get('autoSeen', []), t = inRound(curRound()).filter(x => x.src === 'หักอัตโนมัติ' && !seen.includes(x.id)).sort(newest)[0];
  return t ? `<section class="card due"><b style="font-weight:600">ตัดยอด${esc(t.name)} ${num(t.amount)} แล้ว</b><p class="sm mut" style="margin:4px 0 12px">หักอัตโนมัติ${BANKS[t.bank] ? `จาก${BANKS[t.bank][1]}` : ''} ${shortDate(t.date)} ตามที่ตั้งไว้ เช็กในแอปธนาคารว่าตรงกันไหม</p><div class="row" style="gap:8px"><button class="btn grow" data-act="auto-ok" data-id="${esc(t.id)}">รับทราบ</button><button class="btn line" style="width:120px" data-act="auto-no" data-id="${esc(t.id)}">ยังไม่หัก</button></div></section>` : '';
}
/** ถามว่าสลิปที่ยืนยันแล้วเป็นบิลไหน */
function askCard(max = 3) {
  return billAsks().slice(0, max).map(({ t, f, r }) => { const o = oldPaid(r); return `<section class="card due"><b style="font-weight:600;overflow-wrap:anywhere">ใช่บิล${esc(f.name)}ไหม</b><p class="sm" style="margin:4px 0 12px;overflow-wrap:anywhere">${esc(t.name || 'ไม่มีชื่อ')} ${num(t.amount)} · สลิป ${shortDate(t.date)}<span class="mut"> · ${o ? `จะแทนที่กดเองไว้ ${num(o)}` : `ประมาณไว้ ${num(f.amount)}`}</span></p><div class="row" style="gap:8px"><button class="btn grow" data-act="ask-yes" data-id="${esc(t.id)}" data-v="${esc(f.id)}">ใช่</button><button class="btn line" style="width:110px" data-act="ask-no" data-id="${esc(t.id)}">ไม่ใช่</button></div></section>`; }).join('');
}
/** ช่องเลือกบิลของรายจ่าย */
function billSelect(rows, v, attr) {
  return rows.length ? `<label class="field"><span>เป็นบิลประจำ</span><select class="input" ${attr}><option value="-">ไม่ใช่บิล</option>${rows.map(({ f }) => `<option value="${esc(f.id)}" ${f.id === v ? 'selected' : ''}>${esc(f.name)} (~${num(f.amount)})</option>`).join('')}</select></label>` : '';
}
function draftBill(d) { // บิลของรายการที่กำลังแก้
  const st = fixedStatus(roundOn(d.date)), id = /^bill:/.test(d.note || '') ? d.note.slice(5) : d.id ? st.rows.find(r => r.hits.some(h => h.id === d.id))?.f.id : d.slip ? (g => g?.sure && g.f.id)(slipBills().get(d.slip)) : '';
  return { st, id: id || '' };
}
function dueCard() {
  const xs = V.month === curMonth() ? dueSoon() : [];
  if (!xs.length) return '';
  const sum = round(xs.reduce((a, x) => a + x.f.amount, 0)), sv = svBank(), short = accs().length ? round(sum - xs.reduce((a, x) => a + (sv && x.f.auto === sv ? x.f.amount : 0), 0) - bankSum() + (sv ? bankBal(sv) : 0)) : null;
  return `<button class="card bankcard due" data-go="fixed"><span class="row between"><span style="font-weight:600">บิลที่ต้องจ่าย</span>${xs.length > 1 ? `<b style="font-size:20px;font-weight:600">${num(sum)}</b>` : ''}</span>${xs.slice(0, 4).map(({ f, n }) => `<span class="row between" style="margin-top:8px"><span class="grow"><span class="n" style="display:block">${esc(f.name)}</span><span class="xs ${n <= 0 ? 'over' : 'mut'}">${f.auto ? `${autoText(f)} · ` : ''}${dueText(n)}${f.auto && S.bank.acc[f.auto] && bankBal(f.auto) < f.amount ? ` <b class="over">เงินในบัญชีขาด ${num(round(f.amount - bankBal(f.auto)))}</b>` : ''}</span></span><span>${num(f.amount)}</span></span>`).join('')}${xs.length > 4 ? `<span class="xs mut" style="display:block;margin-top:8px">และอีก ${xs.length - 4} บิล</span>` : ''}${short === null ? '' : `<span class="sm ${short > 0 ? 'over' : 'in'}" style="display:block;margin-top:10px;font-weight:500">${short > 0 ? `เงินในธนาคารไม่พอ ขาด ${num(short)}` : 'เงินในธนาคารพอจ่าย'}</span>`}</button>`;
}
function bankCard() {
  const bs = accs();
  if (!bs.length) return `<button class="set" style="margin-top:18px;border-bottom:1px solid var(--line)" data-go="banks"><span class="grow">ดูยอดเงินแต่ละธนาคาร<small>ใส่ยอดครั้งแรก แล้วระบบบวกลบให้จากสลิป</small></span>${svg(I.next, 18, 2)}</button>`;
  return `<button class="card bankcard" data-go="banks"><span class="row between"><span style="font-weight:600">เงินในธนาคาร</span><b style="font-size:20px;font-weight:600">${minus(bankSum())}</b></span>${bs.map(b => `<span class="row between" style="margin-top:8px"><span>${bankOne(b)}${bankRole(b) ? ` <span class="xs mut">${bankRole(b)}</span>` : ''}</span><span class="${bankBal(b) < 0 ? 'over' : ''}">${minus(bankBal(b))}</span></span>`).join('')}</button>`;
}
/** ช่องเลือกธนาคารในหน้าจดรายการ */
function bankPick(d) {
  const [x, y] = String(d.bank || '').split('>'), has = [...accs(), ...(d.type === 'จ่าย' && cardBill() && !d.bill ? ['CARD'] : [])];
  if (d.type === 'เก็บ' || (!has.length && !d.bank)) return '';
  const one = (side, label, v) => `<label class="field grow" style="margin-top:8px"><span>${label}</span><select class="input" data-change="bank-${side}"><option value="">${d.type === 'ย้ายเงิน' ? 'ไม่ระบุ' : 'เงินสดหรือไม่ระบุ'}</option>${[...new Set([...has, v].filter(b => BANKS[b]))].map(b => `<option value="${b}" ${b === v ? 'selected' : ''}>${BANKS[b][3] || BANKS[b][1]}</option>`).join('')}</select></label>`;
  return `<div class="row" style="gap:8px">${d.type !== 'รับ' ? one('from', d.type === 'จ่าย' ? 'จ่ายจาก' : 'จากธนาคาร', x) : ''}${d.type !== 'จ่าย' ? one('to', d.type === 'รับ' ? 'เข้าบัญชี' : 'ไปธนาคาร', y) : ''}</div>`;
}

/* ---------- หน้าต่าง ๆ ---------- */
const PAGES = {
  home() {
    const t = totals(V.month), base = Math.max(t.inn, t.out + Math.max(t.save, 0)), rows = inMonth(V.month).sort(newest).slice(0, 5);
    const seg = (v, c) => v > 0 ? `<i style="flex:${v} 1 0;background:var(--${c})"></i>` : '';
    return tabPage(`<div class="row between">${monthPick()}<span class="grow"></span><button class="icon" style="margin-right:-10px" data-go="settings" aria-label="ตั้งค่า">${svg(I.gear)}</button></div>
<div class="row between" style="margin-top:8px"><h1 class="mut" style="font-size:15px;font-weight:400">${t.left < 0 ? 'ใช้เกินรายรับ' : 'เงินที่ใช้ได้'}</h1><span id="status" class="xs mut" role="status">${status()}</span></div>${big(baht(t.left))}
<div class="bar" role="img" aria-label="รายรับ ${num(t.inn)} ใช้ไป ${num(t.out)} ${t.save < 0 ? 'ถอนเงินเก็บ' : 'เก็บ'} ${num(t.save)}">${base ? seg(t.out, 'spend') + seg(t.save, 'main') + seg(Math.max(t.left, 0), 'rest') : ''}</div>
<div class="three"><button data-go="income"><span class="xs mut">รายรับ ${svg(I.next, 12, 2.4)}</span><b>${num(t.inn)}</b></button><div><span class="xs over">ใช้ไป</span><b>${num(t.out)}</b></div><div><span class="xs">${t.save < 0 ? 'ถอนเงินเก็บ' : 'เก็บ'}</span><b>${num(t.save)}</b></div></div>
${S.slips.length ? `<button class="banner" data-go="slips">${svg(I.slip)}<span class="grow">สลิปรอตรวจ ${S.slips.length} ใบ</span><span>ตรวจเลย</span></button>` : ''}${notice()}
${payCard()}${dupCard()}${lostCard() || nearCard() || minusCard()}${autoCard()}${V.month === curMonth() ? askCard(1) : ''}${dueCard()}${dayCard()}${bankCard()}${billCard()}${debts().length ? debtCard() : ''}${S.plan?.income ? aheadLink() + safeLink() : ''}${cardLink()}${debts().length ? '' : debtLink()}
<div class="row between" style="margin-top:16px"><h2>ล่าสุด</h2>${rows.length ? '<button class="plain" data-go="list">ดูทั้งหมด</button>' : ''}</div>
${rows.map(r => txRow(r, true)).join('') || '<p class="empty">ยังไม่มีรายการในเดือนนี้ แตะปุ่ม + เพื่อจดรายการแรก</p>'}`);
  },
  list() {
    return tabPage(`<div class="row between"><h1 class="title">รายการ</h1>${monthPick()}</div>
<input class="input" type="search" style="margin-top:10px" aria-label="ค้นหารายการ" placeholder="ค้นหาร้าน หมวด หรือยอดเงิน" value="${esc(V.q)}" data-input="q">
<div class="chips">${['ทั้งหมด', 'จ่าย', 'รับ', 'เก็บ'].map(f => `<button class="chip" data-act="filter" data-v="${f}" aria-pressed="${V.f === f}">${f}</button>`).join('')}</div><div id="rows">${listRows()}</div>`);
  },
  slips() {
    const q = S.slips.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (!q.length) return sub('สลิปรอตรวจ', `<div style="margin-top:30vh;text-align:center"><div style="font-size:24px;font-weight:600">ตรวจครบแล้ว</div><p class="mut" style="margin-top:6px">สลิปใหม่จะมาเมื่อเสียบชาร์จครั้งหน้า</p></div>`);
    const bills = slipBills();
    return sub('สลิปรอตรวจ', `<p class="sm mut" style="margin-top:6px">รายการเหล่านี้ยังไม่นับรวมในยอด</p>${q.map(s => {
      const d = slipDraft(s), ready = slipReady(d), g = bills.get(s.id), rows = d.type === 'จ่าย' ? fixedStatus(roundOn(d.date)).rows : [], o = g?.sure ? oldPaid(g.r) : 0;
      return `<section class="card"><div class="row between" style="align-items:baseline"><h2 style="overflow-wrap:anywhere">${esc(d.name || 'ไม่พบชื่อ')}</h2><span class="${d.type === 'รับ' ? 'in' : ''}" style="font-size:24px;font-weight:600;white-space:nowrap">${d.amount ? amt(d) : 'ไม่พบยอด'}</span></div>
<div class="xs mut">${bankTag(s.bank, d.type, d.name)}${s.date ? `${shortDate(s.date)} ${s.date.slice(11)} น.` : 'ไม่พบวันที่ จะใช้วันเวลาปัจจุบัน'}</div>
<div class="sm" style="margin-top:8px"><b style="font-weight:600">${esc(d.type === 'ย้ายเงิน' ? 'ย้ายเงิน' : catLabel(d.cat, d.type))}</b> <span class="mut">${d.type === 'ย้ายเงิน' ? 'โอนระหว่างบัญชีคุณ ไม่นับเป็นรายจ่าย' : s.cat ? 'ระบบเลือกให้ แตะแก้ไขถ้าไม่ตรง' : d.type === 'รับ' ? 'เงินเข้าบัญชีคุณ' : 'ยังไม่รู้จักร้านนี้'}</span></div>
${g && !g.sure ? `<div class="ask"><b>ใช่บิล${esc(g.f.name)}ไหม</b> <span class="sm mut">ประมาณไว้ ${num(g.f.amount)}</span><div class="row" style="gap:8px;margin-top:8px"><button class="chip grow" data-act="sb" data-id="${esc(s.id)}" data-v="${esc(g.f.id)}">ใช่ จำไว้เลย</button><button class="chip" style="width:96px" data-act="sb" data-id="${esc(s.id)}" data-v="-">ไม่ใช่</button></div></div>` : ''}${g && !g.sure ? '' : billSelect(rows, g?.sure ? g.f.id : '', `data-change="slip-bill" data-id="${esc(s.id)}"`)}${g?.sure ? `<p class="xs mut" style="margin-top:6px">ยืนยันแล้วบิล${esc(g.f.name)}จะขึ้นว่าจ่ายแล้ว${o ? ` แทนที่กดเองไว้ ${num(o)}` : ''}</p>` : ''}
<div class="row" style="margin-top:12px;gap:8px">${ready ? `<button class="btn grow" data-act="slip-ok" data-id="${esc(s.id)}">ยืนยัน</button>` : ''}<button class="btn line ${ready ? '' : 'grow'}" style="${ready ? 'width:88px' : ''}" data-act="slip-edit" data-id="${esc(s.id)}">แก้ไข</button><button class="btn line" style="width:80px" data-act="slip-skip" data-id="${esc(s.id)}">ข้าม</button></div></section>`;
    }).join('')}${q.filter(s => slipReady(slipDraft(s))).length > 1 ? '<button class="plain" style="width:100%;margin-top:14px;font-weight:600" data-act="slip-all">ยืนยันทั้งหมด</button>' : ''}`, backTo('slips', 'home'));
  },
  add() {
    const d = V.draft, types = ['จ่าย', 'รับ', 'เก็บ'].concat(d.id || d.slip || accs().length > 1 ? ['ย้ายเงิน'] : []), goals = goalsSorted();
    const opts = d.type === 'เก็บ' ? goals.map(g => [g.id, g.name, d.goal === g.id]) : d.type === 'ย้ายเงิน' ? [] : catsOf(d.type).map(c => [c.name, catLabel(c.name, d.type), d.cat === c.name]);
    return sub(d.id ? 'แก้รายการ' : d.slip ? 'แก้สลิป' : d.out ? 'ถอนเงินเก็บ' : d.bill ? 'บันทึกว่าจ่ายบิลแล้ว' : 'จดรายการ', `${d.out ? '' : `<div class="seg">${types.map(t => `<button data-act="type" data-v="${t}" aria-pressed="${d.type === t}">${t}</button>`).join('')}</div>`}
<div id="amount" aria-live="polite" style="text-align:center;margin-top:10px">${big(draftAmount())}</div>
<input class="input" style="margin-top:6px" maxlength="80" aria-label="ชื่อร้านหรือบันทึก" placeholder="ชื่อร้าน (ไม่ใส่ก็ได้)" value="${esc(d.name)}" data-input="name"><input class="input" style="margin-top:8px" type="datetime-local" aria-label="วันเวลา" value="${d.date.replace(' ', 'T')}" data-input="date">${bankPick(d)}${d.type === 'จ่าย' ? (x => billSelect(x.st.rows, x.id, 'data-change="draft-bill"'))(draftBill(d)) : ''}
<div class="grid">${opts.map(o => `<button class="chip" data-act="pick" data-v="${esc(o[0])}" aria-pressed="${o[2]}">${esc(o[1])}</button>`).join('')}</div>
${d.type === 'เก็บ' && !goals.length ? '<p class="sm mut" style="margin:4px 0 10px">ยังไม่มีเป้าเงินเก็บ</p><button class="btn line" data-act="goal-new">ตั้งเป้าแรก</button>' : ''}${d.type === 'ย้ายเงิน' ? '<p class="sm mut">โอนระหว่างบัญชีตัวเอง ไม่นับเป็นรายรับหรือรายจ่าย</p>' : ''}
<div class="keys">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map(k => `<button data-act="key" data-v="${k}" ${k === '⌫' ? 'aria-label="ลบ"' : k === '.' ? 'aria-label="จุดทศนิยม"' : ''}>${k}</button>`).join('')}</div>
<button class="btn save" style="margin-top:10px" data-act="save">${d.slip ? 'ยืนยัน' : 'บันทึก'}</button>${d.id ? '<button class="btn warn" style="margin-top:10px" data-act="delete">ลบรายการนี้</button>' : ''}`, d.from);
  },
  savings() {
    const gs = goalsSorted(), sv = svBank(), all = sv ? svTotal() : round(S.tx.filter(t => t.type === 'เก็บ').reduce((a, t) => a + t.amount, 0)), m = curMonth(), add = totals(m).save;
    return tabPage(`<h1 class="title">เงินเก็บ</h1>${sv ? `<div class="mut" style="margin-top:6px;font-size:15px">เงินในบัญชี${BANKS[sv][1]}</div>` : ''}${big(baht(all))}<div class="${add > 0 ? 'in' : 'mut'}" style="font-size:15px;font-weight:500">${add > 0 ? `เก็บเพิ่ม ${num(add)} ในเดือนนี้` : add < 0 ? `ถอนออก ${num(add)} ในเดือนนี้` : 'เดือนนี้ยังไม่ได้เก็บเพิ่ม'}</div><div style="margin-top:22px">
${gs.map(g => { const h = saved(g.id), pc = g.target ? Math.max(0, Math.min(100, Math.floor(h / g.target * 100))) : 0; return `<button class="goal" data-act="goal" data-id="${esc(g.id)}"><span class="row between" style="align-items:baseline"><span style="font-size:18px;font-weight:600">${esc(g.name)}</span><span style="font-size:22px;font-weight:600">${pc}%</span></span><span class="meter" style="display:block"><i style="width:${pc}%"></i></span><span class="row between sm mut" style="margin-top:8px"><span>${h < 0 ? '−' : ''}${num(h)} จาก ${num(g.target || 0)}</span><span>${eta(g, h)}</span></span></button>`; }).join('') || '<p class="empty">ตั้งเป้าแรก เช่น เงินฉุกเฉิน หรือเที่ยว แล้วค่อย ๆ เก็บทีละนิด</p>'}</div>
<div class="row" style="gap:8px;margin-top:8px">${gs.length ? `<button class="btn grow" data-act="save-more">${sv ? 'แบ่งเงินให้เป้า' : 'เก็บเพิ่ม'}</button>` : ''}<button class="btn ${gs.length ? 'line' : ''} grow" data-act="goal-new">ตั้งเป้าใหม่</button></div><div style="margin-top:24px">${canadaLink()}${safeLink()}</div>`);
  },
  goal() {
    const g = V.goal;
    return sub(g.isNew ? 'ตั้งเป้าใหม่' : 'เป้าเงินเก็บ', `<label class="field"><span>ชื่อเป้า</span><input class="input" maxlength="40" value="${esc(g.name)}" data-input="goalName" placeholder="เช่น เงินฉุกเฉิน"></label>
<label class="field"><span>อยากเก็บให้ได้ (บาท)</span><input class="input" inputmode="decimal" value="${esc(g.target)}" data-input="goalTarget" placeholder="เช่น 20000"></label>
<button class="btn" style="margin-top:20px" data-act="goal-save">บันทึกเป้า</button>
${g.isNew ? '' : `<div class="row between" style="margin-top:28px"><h2>เก็บได้แล้ว</h2><b style="font-size:20px;font-weight:600">${baht(saved(g.id))}</b></div><div class="row" style="gap:8px;margin-top:12px"><button class="btn line grow" data-act="goal-in">เก็บเพิ่ม</button><button class="btn line grow" data-act="goal-out">ถอนออก</button></div><button class="btn warn" style="margin-top:28px" data-act="goal-del">ลบเป้านี้</button><p class="sm mut" style="margin-top:8px">รายการเงินเก็บที่เคยจดไว้จะยังอยู่</p>`}`, g.from);
  },
  summary() {
    const fx = fixedStatus(curRound()), m = V.month, pm = prevMonth(m), t = totals(m), p = totals(pm), by = mo => inMonth(mo).filter(x => x.type === 'จ่าย').reduce((a, x) => (a[x.cat] = round((a[x.cat] || 0) + netOf(x)), a), {});
    const a = by(m), b = by(pm), budget = Object.fromEntries(catsOf('จ่าย').map(c => [c.name, c.budget])), names = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort((x, y) => (a[y] || 0) - (a[x] || 0)), max = Math.max(1, ...Object.values(a), ...Object.values(b)), diff = round(t.out - p.out);
    // แยกแถบของแต่ละบิลในหมวด ที่เหลือรวมเป็นรายการอื่น
    const bill = {}; fixedStatus(lateMonth() || !payOn() ? m : roundOn(`${m}-15`)).rows.forEach(r => r.hits.forEach(h => { bill[h.id] = r.f.name; }));
    const parts = n => {
      const g = {}; inMonth(m).filter(x => x.type === 'จ่าย' && x.cat === n).forEach(x => { const k = bill[x.id] || ''; g[k] = round((g[k] || 0) + netOf(x)); });
      const ks = Object.keys(g).filter(Boolean).sort((x, y) => g[y] - g[x]); if (!ks.length || (ks.length === 1 && !g[''])) return '';
      if (g['']) ks.push(''); const top = Math.max(...Object.values(g));
      return `<div class="parts">${ks.map(k => `<div class="row between sm"><span>${esc(k || 'รายการอื่น')}</span><span>${num(g[k])}</span></div><i aria-hidden="true" style="width:${g[k] / top * 100}%"></i>`).join('')}</div>`;
    };
    return tabPage(`<div class="row between"><h1 class="title">สรุป</h1>${monthPick()}</div><div class="mut" style="margin-top:6px;font-size:15px">ใช้ไป</div>${big(baht(t.out))}
<div class="mut" style="font-size:15px">${!p.out ? 'ยังไม่มีข้อมูลเดือนก่อนให้เทียบ' : diff > 0 ? `มากกว่าเดือนก่อน ${num(diff)}` : diff < 0 ? `น้อยกว่าเดือนก่อน ${num(diff)}` : 'เท่ากับเดือนก่อน'}</div>
<button class="set" style="margin-top:14px;border-bottom:1px solid var(--line)" data-go="fixed"><span class="grow">รายจ่ายประจำเดือน<small>${fx.rows.length ? `รวม ${num(fx.total)} · ${fx.left ? `เหลือต้องจ่าย ${num(fx.left)}` : 'รอบนี้จ่ายครบแล้ว'}` : 'รวมบิลทุกเดือน และคำนวณเงินใช้ต่อวัน'}</small></span>${svg(I.next, 18, 2)}</button>
${names.length ? `<div class="key row xs mut" style="gap:18px;margin:14px 0 10px"><span><i></i>${MF[+m.slice(5) - 1]}</span><span><i class="p"></i>${MF[+pm.slice(5) - 1]}</span></div>` : ''}
${names.map(n => { const v = a[n] || 0, w = b[n] || 0, bu = budget[n], over = bu && v > bu; return `<div class="cmp"><div class="row between"><button class="catname" data-act="cat-name" data-v="${esc(n)}" ${n ? '' : 'disabled'} aria-label="${esc(catLabel(n) || 'ไม่ระบุหมวด')} แตะเพื่อเปลี่ยนชื่อ">${esc(catLabel(n) || 'ไม่ระบุหมวด')}${n ? svg('M4 20h4L19 9l-4-4L4 16zM13 7l4 4', 14, 2) : ''}</button><button class="catname" style="font-size:17px;font-weight:600" data-act="cat-open" data-v="${esc(n)}" aria-label="ดูรายการในหมวดนี้">${num(v)}${svg(I.next, 14, 2)}</button></div><i aria-hidden="true" style="width:${v / max * 100}%"></i><i aria-hidden="true" style="width:${w / max * 100}%"></i><div class="xs ${over ? 'over' : 'mut'}" style="margin-top:4px;${over ? 'font-weight:600' : ''}">${bu ? (over ? `เกินงบ ${num(v - bu)} (งบ ${num(bu)})` : v === bu ? `ตามงบ ${num(bu)}` : `เหลืองบ ${num(bu - v)}`) : p.out ? `เดือนก่อน ${num(w)}` : ''}</div>${parts(n)}</div>`; }).join('') || '<p class="empty" style="margin-top:16px">ยังไม่มีรายจ่ายในเดือนนี้</p>'}
<button class="btn line" style="margin-top:14px" data-go="budget">ตั้งงบรายหมวด</button>`);
  },
  fixed() {
    const cur = curRound(), m = billView(), is = m === cur, st = fixedStatus(m), p = S.plan || {}, pc = st.total ? Math.round((st.total - st.left) / st.total * 100) : 0;
    return sub('รายจ่ายประจำเดือน', `<div class="row between" style="margin-top:8px"><button class="icon" data-act="bm" data-v="-1" aria-label="เดือนก่อน" ${m <= (S.plan?.from || cur) ? 'disabled' : ''}>${svg(I.back, 22, 2)}</button><b style="font-weight:600;font-size:17px" aria-live="polite">เดือน${useName(m)}</b><button class="icon" data-act="bm" data-v="1" aria-label="เดือนถัดไป" ${m >= addMonth(cur, 12) ? 'disabled' : ''}>${svg(I.next, 22, 2)}</button></div>${is ? `${payCard()}${dupCard()}${oldCard()}${askCard()}` : ''}<div class="mut" style="margin-top:12px;font-size:15px">รวม${roundName(m)}${payOn() ? `<br>ใช้เงินเดือนที่ออก ${shortDate(payDate(addMonth(m, -1)))}` : ''}</div>${big(baht(st.total))}
${st.rows.length && m <= cur ? `<div class="meter" role="img" aria-label="จ่ายแล้ว ${pc}%"><i style="width:${pc}%"></i></div><div class="row between sm mut" style="margin-top:8px"><span>จ่ายแล้ว ${st.paid} จาก ${st.rows.length}</span><span>${st.left ? `เหลือต้องจ่าย ~${num(st.left)}` : 'จ่ายครบแล้ว'}</span></div>${st.est !== st.total ? `<p class="sm mut" style="margin-top:4px">ประมาณไว้ ${num(st.est)} ${st.total > st.est ? `จริงมากกว่า ${num(st.total - st.est)}` : `จริงน้อยกว่า ${num(st.est - st.total)}`}</p>` : ''}` : ''}
<div style="margin-top:18px">${st.rows.map(({ f, hit, hits, real, slip }) => {
      const n = !hit && is && f.day ? dayGap(now(), dueDate(f, m)) : 99, only = onlyMonth(f);
      const text = hit ? `${slip ? 'จากสลิป' : hit.src === 'หักอัตโนมัติ' ? 'หักอัตโนมัติ' : 'กดเอง'}${hits.length > 1 ? ` ${hits.length} รายการ` : ''} ${shortDate(hit.date)}${real !== f.amount ? ` · ประมาณ ${num(f.amount)}` : ''}` : (f.day ? (n < 0 ? `เลยกำหนดวันที่ ${f.day}` : n === 0 ? 'ครบกำหนดวันนี้' : `${only ? 'วันที่' : 'ทุกวันที่'} ${f.day}`) : 'ไม่ได้กำหนดวัน') + (f.auto ? ` · ${autoText(f)}` : '') + (only ? ` · ${only.includes('+') ? esc(whenText(only)) : 'เฉพาะรอบนี้'}` : '');
      return `<div class="tx"><button class="grow" style="border:0;background:none;padding:0;text-align:left;min-height:46px" data-act="fixed-edit" data-id="${esc(f.id)}"><span class="n" style="display:block">${esc(f.name)}</span><span class="xs ${n <= 3 ? 'over' : 'mut'}">${text}</span></button><span class="a ${hit ? '' : 'est'}">${hit ? num(real) : `~${num(f.amount)}`}</span>${hit ? `<button class="chip paid" style="width:76px;padding:4px;font-size:14px" data-act="edit" data-id="${esc(hit.id)}" aria-label="จ่ายแล้ว ดูรายการ">${svg('M5 12.5l4.5 4.5L19 7', 12, 3)}จ่ายแล้ว</button>` : `<button class="chip" style="width:76px;padding:4px;font-size:14px" data-act="fixed-pay" data-id="${esc(f.id)}" ${is ? '' : 'hidden'}>จ่ายแล้ว</button>`}</div>`;
    }).join('') + laterBills(m).map(({ f, o }) => `<button class="tx later" data-act="fixed-edit" data-id="${esc(f.id)}"><span class="grow"><span class="n" style="display:block">${esc(f.name)}</span><span class="xs mut">${onlyMonth(f) ? whenText(whenOf(f)) : 'ทุกเดือน'}${f.day ? ` · วันที่ ${f.day}` : ''}</span></span><span class="a est">~${num(f.amount)}</span><span class="from">เริ่ม ${mShort(o)}</span></button>`).join('') || '<p class="empty" style="padding-bottom:12px">พิมพ์หัวข้อกับจำนวนเงินที่ต้องจ่ายทุกเดือน แล้วกดเพิ่ม</p>'}</div>
${st.rows.length ? '<p class="xs mut" style="margin-top:10px">ตัวเลขที่มี ~ คือยอดประมาณ เปลี่ยนเป็นยอดจริงเมื่อสลิปเข้า</p>' : ''}
<div class="row" style="gap:8px;margin-top:12px"><input class="input grow" id="fq-name" maxlength="60" data-input="fq-name" value="${esc(V.fq?.name || '')}" aria-label="หัวข้อรายจ่าย" placeholder="หัวข้อ เช่น ให้พ่อ" enterkeyhint="next"><input class="input" id="fq-amount" style="width:104px" inputmode="decimal" data-input="fq-amount" value="${esc(V.fq?.amount || '')}" aria-label="จำนวนเงิน" placeholder="3000"></div>
<div class="row" style="gap:8px;margin-top:8px"><button class="input grow row between" style="min-width:0;text-align:left;gap:8px" data-act="mo-open" aria-expanded="${!!V.fq?.open}" aria-label="จ่ายเดือนไหน"><span>${whenText(V.fq?.month || '')}</span>${svg(I.down, 18, 2)}</button><button class="btn" style="width:104px;padding:8px" data-act="fixed-add">เพิ่ม</button></div>${V.fq?.open ? monthPicker('fq', V.fq.month || '') : ''}
<p class="xs mut" style="margin-top:8px">แตะที่รายการเพื่อใส่วันที่จ่าย หมวด หรือชื่อในสลิป</p>
<h2 style="margin-top:28px">คำนวณเงินใช้ต่อวัน</h2>${(r => `<button class="set" style="margin-top:8px;border-bottom:1px solid var(--line)" data-go="${m > cur ? 'ahead' : 'income'}"><span class="grow">รายรับเดือน${useName(m)}<small>${r.total ? incomeText(r) : 'แตะเพื่อใส่เงินเดือน'}</small></span><b style="font-weight:600;font-size:17px">${num(r.total)}</b>${svg(I.next, 18, 2)}</button>`)(incomeOf(m))}
<label class="field"><span>อยากเก็บต่อเดือน</span><input class="input" inputmode="decimal" data-input="plan-save" value="${p.save || ''}" placeholder="0"></label>
<div id="plan" aria-live="polite">${planResult()}</div>
${p.income ? aheadLink() + safeLink() : ''}${debtLink()}`, backTo('fixed', 'summary'));
  },
  card() {
    const c = card(), f = cardBill(), p = S.plan || {}, xs = [...c.open].reverse(), line = (l, v) => `<div class="row between" style="margin-top:8px"><span class="mut">${l}</span><span style="font-weight:600">${v}</span></div>`, off = c.last && c.off[c.last.id], it = c.last ? instPay(roundOn(c.last.date)) : 0, nx = nextCard(), now1 = instPay(nx), sw = p.cut && nx > curRound() ? c.owed : c.due, db = debts().find(x => x.kind === 'card'), dn = db && debtNow(db), old = dn ? round(Math.max(0, dn.left - c.owed)) : 0, oi = old && dn.n ? round(old * db.rate / 1200) : 0, bill = round(now1 + sw + old + oi);
    return sub('บัตรเครดิต', `<div class="mut" style="margin-top:12px;font-size:15px">รูดแล้วรอจ่าย</div>${big(baht(c.owed))}<p class="sm mut" style="margin-top:4px">นับเป็นรายจ่ายแล้วตั้งแต่วันที่รูด เงินส่วนนี้กันไว้จ่ายบิล ไม่นับซ้ำตอนจ่าย</p>${p.cut && c.owed ? line('อยู่ในบิลที่ตัดรอบแล้ว', num(c.due)) + line('ไปอยู่บิลหน้า', num(c.next)) : ''}
${(d => d?.full ? (left => `<section class="card"><b style="font-weight:600">วงเงิน ${num(d.full)}</b><div class="meter" aria-hidden="true"><i style="width:${Math.min(100, left / d.full * 100)}%"></i></div>${line('ใช้ไปแล้ว', num(left))}${line(left > d.full ? 'เกินวงเงิน' : 'วงเงินเหลือ', num(d.full - left))}</section>`)(round(debtNow(d).left + instLeft())) : '<button class="set" style="border-bottom:1px solid var(--line);margin-top:12px" data-go="debts"><span class="grow">ใส่วงเงินบัตร<small>แล้วจะเห็นว่าใช้ไปเท่าไร เหลือเท่าไร</small></span>' + svg(I.next, 18, 2) + '</button>')(debts().find(x => x.kind === 'card'))}
<button class="btn" style="margin-top:16px" data-act="card-add">จดรายการที่รูด</button>
${c.last ? `<section class="card"><b style="font-weight:600">บิลล่าสุดที่จ่าย ${num(c.last.amount)}</b>${line('จดไว้ตอนรูดแล้ว', num(off))}${it ? line('ค่างวดของที่ผ่อน', num(it)) : ''}${line('ไม่ได้จด นับเพิ่มวันที่จ่าย', num(Math.max(0, c.last.amount - off - it)))}</section>` : ''}
<section class="card"><div class="row between"><b style="font-weight:600">บิลหน้าประมาณ</b><b style="font-size:20px;font-weight:600">${num(bill)}</b></div>${line('ค่างวดของที่ผ่อน', num(now1))}${line('รายการที่รูด', num(sw))}${old ? line(dn.n ? 'ยอดค้างจากบิลก่อน' : 'ยอดเรียกเก็บที่ใส่ไว้', num(old)) : ''}${oi ? line('ดอกเบี้ยประมาณ', num(oi)) : ''}${f && bill > f.amount ? `<p class="sm over" style="margin-top:10px">มากกว่ายอดประมาณในบิลประจำ ${num(f.amount)} ควรแก้ยอดบิลให้ตรง</p>` : ''}</section>
<div style="margin-top:14px">${instLink()}</div>
<h2 style="margin-top:26px">รายการที่รูด</h2>${xs.map(t => txRow(t, true)).join('') || '<p class="sm mut" style="margin-top:8px">ยังไม่มีรายการรอจ่าย ตอนจดให้เลือก "จ่ายจาก" เป็นบัตรเครดิต</p>'}
<button class="set" style="border-bottom:1px solid var(--line);margin-top:22px" data-go="debts"><span class="grow">จ่ายเต็มหรือจ่ายขั้นต่ำ<small>ดูยอดขั้นต่ำและดอกเบี้ยในหน้าหนี้สิน</small></span>${svg(I.next, 18, 2)}</button><label class="field" style="margin-top:22px"><span>วันตัดรอบบัตร</span><select class="input" data-change="card-cut"><option value="">ไม่รู้ นับทุกรายการก่อนวันจ่าย</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${p.cut === i + 1 ? 'selected' : ''}>วันที่ ${i + 1}</option>`).join('')}</select></label><p class="xs mut" style="margin-top:8px">ดูได้ในใบแจ้งหนี้ ใส่แล้วแอปแยกได้ว่ารายการไหนอยู่บิลไหน</p>${f ? '' : '<p class="sm over" style="margin-top:12px">ยังไม่มีบิลบัตรเครดิตในรายจ่ายประจำ เพิ่มก่อน แอปจึงจะรู้ว่าจ่ายบัตรแล้ว</p>'}`, backTo('card', 'home'));
  },
  catList() {
    const xs = inMonth(V.month).filter(t => t.type === 'จ่าย' && (t.cat || '') === V.co).sort(newest);
    return sub(esc(catLabel(V.co) || 'ไม่ระบุหมวด'), `<div class="mut" style="margin-top:12px;font-size:15px">${monthName(V.month)}</div>${big(baht(round(xs.reduce((a, t) => a + netOf(t), 0))))}<div style="margin-top:16px">${xs.map(t => txRow(t, true)).join('') || '<p class="empty">ไม่มีรายการในเดือนนี้</p>'}</div><p class="xs mut" style="margin-top:12px">แตะรายการเพื่อแก้หมวดหรือลบ</p>`, 'summary');
  },
  inst() {
    const m = nextCard(), xs = insts().map(x => ({ x, k: instDone(x, m) })), open = xs.filter(o => o.k < o.x.n).sort((a, b) => (a.x.n - a.k) - (b.x.n - b.k)), done = xs.filter(o => o.k >= o.x.n), end = Math.max(0, ...open.map(o => monthDiff(m, addMonth(o.x.from, o.x.n))));
    const row = ({ x, k }) => `<button class="tx" data-act="inst-edit" data-id="${esc(x.id)}"><span class="grow"><span class="n" style="display:block">${esc(x.name)}</span><span class="xs mut">${k >= x.n ? `ผ่อนครบ ${x.n} งวดแล้ว` : `จ่ายแล้ว ${k} จาก ${x.n} งวด · เหลือ ${num(x.pay * (x.n - k))} · งวดสุดท้าย ${mShort(addMonth(x.from, x.n - 1))}`}${x.price && x.pay * x.n > x.price ? `<br>ดอกเบี้ยรวม ${num(x.pay * x.n - x.price)}` : ''}</span></span><span class="a">${num(x.pay)}</span>${svg(I.next, 18, 2)}</button>`;
    return sub('ของที่ผ่อนผ่านบัตร', `<div class="mut" style="margin-top:12px;font-size:15px">เหลือต้องผ่อนทั้งหมด</div>${big(baht(instLeft()))}${open.length ? `<p class="sm mut" style="margin-top:4px">ค่างวดในบิลเดือน${useName(m)} ${num(instPay(m))}</p>` : '<p class="sm mut" style="margin-top:6px">ใส่ทีละชิ้น ตัวเลขดูได้จากใบแจ้งหนี้บัตร เช่น งวดที่ 3/10</p>'}
<div style="margin-top:16px">${open.map(row).join('')}</div><button class="btn ${open.length ? 'line' : ''}" style="margin-top:16px" data-act="inst-new">เพิ่มของที่ผ่อน</button>
${end > 1 ? `<h2 style="margin-top:26px">ค่างวดแต่ละเดือน</h2>${Array.from({ length: Math.min(end, 24) }, (_, i) => addMonth(m, i)).map(k => { const last = open.filter(o => addMonth(o.x.from, o.x.n - 1) === k); return `<div class="tx"><span class="grow"><span class="n" style="display:block">${mShort(k)}</span>${last.length ? `<span class="xs in">งวดสุดท้ายของ ${last.map(o => esc(o.x.name)).join(', ')}</span>` : ''}</span><span class="a">${num(instPay(k))}</span></div>`; }).join('')}` : ''}
${done.length ? `<h2 style="margin-top:26px">ผ่อนครบแล้ว</h2>${done.map(row).join('')}` : ''}<p class="xs mut" style="margin-top:16px">ของที่ผ่อนไม่ต้องจดว่ารูดบัตรอีก ค่างวดนับเป็นรายจ่ายตอนจ่ายบิล งวดนับเพิ่มเองเมื่อจ่ายบิลบัตร</p>`, backTo('inst', 'card'));
  },
  instEdit() {
    const d = V.di, f = (k, l, ph, mode = 'decimal') => `<label class="field grow"><span>${l}</span><input class="input" inputmode="${mode}" data-input="di-${k}" value="${esc(d[k])}" placeholder="${ph}"></label>`;
    return sub(d.id ? 'แก้ของที่ผ่อน' : 'เพิ่มของที่ผ่อน', `<label class="field"><span>ผ่อนอะไร</span><input class="input" maxlength="60" data-input="di-name" value="${esc(d.name)}" placeholder="เช่น โทรศัพท์"></label>
${f('pay', 'ค่างวดต่อเดือน (บาท)', 'เช่น 990')}<div class="row" style="gap:8px;align-items:flex-start">${f('n', 'ทั้งหมดกี่งวด', 'เช่น 10', 'numeric')}${f('k', 'จ่ายไปแล้วกี่งวด', 'เช่น 3', 'numeric')}</div>${f('price', 'ราคาเงินสด (ไม่ใส่ก็ได้)', 'ใส่แล้วเห็นดอกเบี้ยรวม')}
<button class="btn" style="margin-top:18px" data-act="inst-save">บันทึก</button>${d.id ? '<button class="btn warn" style="margin-top:10px" data-act="inst-del">ลบรายการนี้</button>' : ''}`, 'inst');
  },
  debts() {
    const xs = debts().map(d => { const { left } = debtNow(d); return { d, left, r: debtRun(d, left), m: d.kind === 'card' && payOf(d) >= left ? 0 : round(left * d.rate / 1200) }; }), add = f => round(xs.reduce((a, x) => a + f(x), 0)), wait = debtBills(), loans = xs.filter(x => x.d.kind !== 'card'), full = round(loans.reduce((a, x) => a + x.d.full, 0)), paid = round(loans.reduce((a, x) => a + Math.max(0, x.d.full - x.left), 0));
    const line = (l, v) => `<div class="row between" style="margin-top:8px"><span class="mut">${l}</span><span style="font-weight:600">${v}</span></div>`;
    return sub('หนี้สิน', `${xs.length ? `<div class="mut" style="margin-top:12px;font-size:15px">คงเหลือรวม</div>${big(baht(round(add(x => x.left) + instLeft())))}${full ? `<div class="meter" role="img" aria-label="จ่ายเงินต้นแล้ว ${Math.round(paid / full * 100)}%"><i style="width:${paid / full * 100}%"></i></div><p class="sm mut" style="margin-top:8px">บ้านและเงินกู้ จ่ายเงินต้นแล้ว ${num(paid)} จาก ${num(full)}</p>` : ''}${line('ผ่อนรวมเดือนละ', num(add(x => x.d.pay)))}${line('เป็นดอกเบี้ยเดือนนี้ประมาณ', num(add(x => x.m)))}${line('ดอกเบี้ยที่เหลือทั้งหมด', xs.some(x => !x.r) ? 'คำนวณไม่ได้' : num(add(x => x.r.int)))}
<div style="margin-top:18px">${xs.map(({ d, left, r }) => `<button class="tx" data-act="debt-open" data-id="${esc(d.id)}"><span class="grow"><span class="n" style="display:block">${esc(d.name)}</span><span class="xs ${r ? 'mut' : 'over'}">ดอก ${d.rate}% ต่อปี · ${!left ? 'ไม่มียอดค้าง' : r ? `อีก ${r.n} งวด` : 'ผ่อนไม่พอดอกเบี้ย'}${d.kind === 'card' && d.full ? `<br>${left + instLeft() > d.full ? 'เกินวงเงิน' : 'วงเงินเหลือ'} ${num(d.full - left - instLeft())} จาก ${num(d.full)}` : ''}</span></span><span class="a">${num(left)}</span>${svg(I.next, 18, 2)}</button>`).join('')}</div>` : '<p style="margin-top:12px">ใส่ยอดคงเหลือกับดอกเบี้ยของแต่ละก้อน แล้วแอปจะบอกว่าเหลืออีกกี่งวด ดอกรวมเท่าไร และโปะแล้วลดได้เท่าไร ดูตัวเลขได้ในแอปธนาคารหรือใบแจ้งหนี้</p>'}
${wait.length ? `<h2 style="margin-top:24px">ยังไม่ได้ใส่ยอดหนี้</h2>${wait.map(f => `<button class="tx" data-act="debt-new" data-id="${esc(f.id)}"><span class="grow"><span class="n" style="display:block">${esc(f.name)}</span><span class="xs mut">จ่ายเดือนละ ~${num(f.amount)}</span></span><span class="sm">ใส่ยอด</span>${svg(I.next, 18, 2)}</button>`).join('')}` : ''}
<div style="margin-top:18px">${instLink()}</div>
<button class="btn line" style="margin-top:18px" data-act="debt-new">เพิ่มหนี้ก้อนอื่น</button>`, backTo('debts', 'home'));
  },
  debt() {
    const d = debts().find(x => x.id === V.debt); if (!d) return sub('หนี้สิน', '<p class="empty">ไม่พบรายการนี้แล้ว</p>', 'debts');
    const { left, n } = debtNow(d), card = d.kind === 'card', r = debtRun(d, left), all = card ? null : debtSim(d.full, d.rate, d.pay), paid = round(Math.max(0, d.full - left)), pc = d.full ? Math.min(100, Math.round((card ? left + instLeft() : paid) / d.full * 100)) : 0, i = card && payOf(d) >= left ? 0 : round(left * d.rate / 1200);
    const line = (l, v, c = '') => `<div class="row between" style="margin-top:10px"><span class="mut">${l}</span><span class="${c}" style="font-weight:600;text-align:right">${v}</span></div>`;
    return sub(esc(d.name), `<div class="mut" style="margin-top:12px;font-size:15px">${card ? 'ยอดค้าง' : 'คงเหลือ'}</div>${big(baht(left))}${d.full ? `<div class="meter" role="img" aria-label="${card ? 'ใช้วงเงิน' : 'จ่ายแล้ว'} ${pc}%"><i style="width:${pc}%"></i></div>` : ''}
${line(card ? 'วงเงิน' : 'ยอดเต็ม', d.full ? num(d.full) : 'ยังไม่ใส่')}${card ? (d.full ? (u => line('ใช้ไปแล้ว', `${num(u)} (${pc}%)`) + (u > left ? line('ในนั้นเป็นของที่ผ่อน', num(u - left)) : '') + line(u > d.full ? 'เกินวงเงิน' : 'วงเงินเหลือ', num(d.full - u), u > d.full ? 'over' : 'in'))(round(left + instLeft())) : '') : line('จ่ายเงินต้นไปแล้ว', `${num(paid)} (${pc}%)`)}${line(card ? 'จ่ายเดือนละ' : 'ผ่อนเดือนละ', num(d.pay))}${line('ดอกเบี้ยต่อปี', `${d.rate}%`)}${d.start ? line('เริ่มสัญญา', dayYear(d.start)) : ''}${d.end ? line('สิ้นสุดสัญญา', dayYear(d.end)) : ''}${d.start && d.end ? line('ระยะตามสัญญา', `${monthsTo(d.start, d.end)} งวด (${spanText(monthsTo(d.start, d.end))})`) : ''}${d.end && left ? line('เหลือตามสัญญา', d.end > now().slice(0, 10) ? spanText(monthsTo(now(), d.end)) : 'ครบสัญญาแล้ว') : ''}${d.end && left && r && r.n > monthsTo(now(), d.end) + 1 ? `<p class="sm over" style="margin-top:10px">ผ่อนเท่านี้จะหมดช้ากว่าวันสิ้นสุดสัญญา ${spanText(r.n - monthsTo(now(), d.end))} เช็กยอดผ่อนหรือดอกเบี้ยอีกครั้ง</p>` : ''}
<section class="card">${!left ? '<b style="font-weight:600">ไม่มียอดค้างแล้ว</b>' : r ? `<div class="row between"><b style="font-weight:600">เหลืออีก ${r.n} งวด</b><span class="sm mut">หมดราว ${debtEnd(r.n)}</span></div>${line('ดอกเบี้ยเดือนนี้ประมาณ', num(i))}${line('ตัดเงินต้นเดือนนี้ประมาณ', num(Math.min(left, payOf(d) - i)))}${line('ดอกเบี้ยที่ยังต้องจ่าย', num(r.int))}${all ? line('ดอกเบี้ยรวมทั้งสัญญา', num(all.int)) : ''}${all ? line('ระยะผ่อนทั้งหมด', `${all.n} งวด (${spanText(all.n)})`) : ''}${card && !i ? '<p class="sm mut" style="margin-top:10px">จ่ายเต็มยอดก่อนวันครบกำหนด ไม่เสียดอกเบี้ย</p>' : ''}` : `<b class="over" style="font-weight:600">ผ่อนไม่พอดอกเบี้ย</b><p class="sm mut" style="margin-top:4px">ดอกเดือนละ ${num(i)} แต่ผ่อน ${num(payOf(d))} ยอดหนี้จะไม่ลด เช็กตัวเลขที่ใส่อีกครั้ง</p>`}</section>
${left && card ? minCard(d, left) : ''}
${left && !(card && !i) ? `<h2 style="margin-top:26px">ถ้าโปะเพิ่มทุกเดือน</h2>${[500, 1000, 2000, 5000].map(x => `<div class="tx"><span class="grow"><span class="n" style="display:block">+${num(x)} ต่อเดือน</span><span class="xs mut">${debtMore(d, left, x)}</span></span></div>`).join('')}<label class="field"><span>ลองจำนวนอื่น (บาทต่อเดือน)</span><input class="input" inputmode="decimal" data-input="debt-x" value="${esc(V.dx || '')}" placeholder="เช่น 3000"></label><div id="debt-try" aria-live="polite">${debtTry()}</div>` : ''}
<p class="xs mut" style="margin-top:16px">เป็นยอดประมาณ คิดแบบลดต้นลดดอกและดอกเบี้ยคงเดิมตลอด${d.kind === 'home' ? ' ดอกบ้านมักเปลี่ยนตามช่วงปี ถ้าเปลี่ยนให้มาแก้' : ''}${card ? ' ยอดเพิ่มเองเมื่อจดว่าจ่ายด้วยบัตร ถ้าไม่ได้จดให้มาแก้ยอด' : ' ก่อนโปะ ถามธนาคารว่าตัดเงินต้นทันทีและมีค่าธรรมเนียมไหม'}<br>${d.bill ? `ยอดคงเหลือลดเองเมื่อจ่ายบิล${n ? ` นับแล้ว ${n} ครั้ง` : ''} ` : ''}ยอดตั้งต้นใส่ไว้ ${shortDate(d.at)}</p>
<button class="btn line" style="margin-top:16px" data-act="debt-edit">แก้ข้อมูล</button>`, 'debts');
  },
  debtEdit() {
    const d = V.dd, card = d.kind === 'card', f = (k, l, ph) => `<label class="field"><span>${l}</span><input class="input" inputmode="decimal" data-input="dd-${k}" value="${esc(d[k])}" placeholder="${ph}"></label>`;
    return sub(d.id ? 'แก้หนี้สิน' : 'ใส่ยอดหนี้', `<div class="field"><span>ประเภท</span></div><div class="grid" style="margin-top:0">${Object.entries(DEBTS).map(([k, n]) => `<button class="chip" data-act="dd-kind" data-v="${k}" aria-pressed="${d.kind === k}">${n}</button>`).join('')}</div>
<label class="field"><span>ชื่อ</span><input class="input" maxlength="60" data-input="dd-name" value="${esc(d.name)}" placeholder="เช่น ค่าบ้าน"></label>
${f('full', card ? 'วงเงินบัตร' : 'ยอดกู้เต็มตอนเริ่ม', card ? 'เช่น 50000' : 'เช่น 300000')}${f('left', card ? 'ยอดเรียกเก็บในใบแจ้งหนี้ (จ่ายหมดแล้วใส่ 0)' : 'เงินต้นคงเหลือตอนนี้', 'เช่น 120000')}${f('rate', 'ดอกเบี้ยต่อปี (%)', card ? 'เช่น 16' : 'เช่น 6.5')}${f('pay', card ? 'จ่ายเดือนละ' : 'ผ่อนเดือนละ', 'เช่น 4000')}
${card ? '' : ['start', 'end'].map((k, i) => `<label class="field"><span>${i ? 'วันสิ้นสุดสัญญา' : 'วันเริ่มสัญญา'}</span><input class="input" type="date" data-input="dd-${k}" value="${esc(d[k] || '')}"></label>`).join('')}
<label class="field"><span>จ่ายผ่านบิลไหน</span><select class="input" data-input="dd-bill"><option value="">ไม่ผูกกับบิล</option>${S.fixed.map(x => `<option value="${esc(x.id)}" ${d.bill === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label><p class="sm mut" style="margin-top:6px">ผูกไว้ พอจ่ายบิล ยอดคงเหลือจะลดเอง</p>
<button class="btn" style="margin-top:18px" data-act="debt-save">บันทึก</button>${d.id ? '<button class="btn warn" style="margin-top:10px" data-act="debt-del">ลบหนี้ก้อนนี้</button>' : ''}`, d.id ? 'debt' : 'debts');
  },
  income() {
    const m = V.month, is = m === curMonth(), p = S.plan || {}, xs = inMonth(m).filter(t => t.type === 'รับ').sort(newest), pay = xs.filter(isSalary), more = xs.filter(t => !isSalary(t)), got = sum(pay, 'รับ'), wait = is ? incomeOf(curRound()) : null;
    return sub('รายรับ', `<div style="margin-top:8px">${monthPick()}</div>${is ? payCard() : ''}<div class="mut" style="margin-top:8px;font-size:15px">เข้าแล้วทั้งเดือน</div>${big(baht(sum(xs, 'รับ')))}
<div class="row between" style="margin-top:20px"><h2>เงินเดือน</h2><b style="font-weight:600">${num(got)}</b></div>${pay.map(t => txRow(t, true)).join('') || `<p class="sm mut" style="margin-top:8px">${wait?.wait ? `ยังไม่เข้า คาดไว้ ${num(wait.pay)}` : 'ไม่มีเงินเดือนในเดือนนี้'}</p>`}
<div class="row between" style="margin-top:24px"><h2>รายรับอื่น</h2><b style="font-weight:600">${num(sum(more, 'รับ'))}</b></div>${more.map(t => txRow(t, true)).join('') || '<p class="sm mut" style="margin-top:8px">เช่น ฟรีแลนซ์ ขายของ โบนัส สลิปเงินเข้าจะขึ้นที่นี่เอง</p>'}
<button class="btn line" style="margin-top:12px" data-act="income-add">เพิ่มรายรับอื่น</button>
<h2 style="margin-top:32px">เงินเดือนประจำ</h2><label class="field"><span>เงินเดือนต่อเดือน</span><input class="input" inputmode="decimal" data-input="plan-income" value="${p.income || ''}" placeholder="เช่น 30000"></label><p class="xs mut" id="pay-note" style="margin-top:8px">${payNote()}</p>
${p.income ? `<div class="row" style="gap:8px;align-items:flex-start"><label class="field grow"><span>เข้าทุกวันที่</span><select class="input" data-change="pay-day"><option value="">ไม่ได้กำหนด</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${p.day === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label><label class="field grow"><span>เข้าธนาคาร</span><select class="input" data-change="pay-bank"><option value="">ไม่ระบุ</option>${accs().map(b => `<option value="${b}" ${p.bank === b ? 'selected' : ''}>${BANKS[b][1]}</option>`).join('')}</select></label></div><p class="xs mut" style="margin-top:8px">${p.day ? `ทุกวันที่ ${p.day} แอปจะถามว่าเงินเดือนเข้าเท่าไร แก้ยอดได้ทุกเดือน เดือนที่ไม่มีวันนั้นจะใช้วันสุดท้ายของเดือน` : 'เลือกวันที่ แล้วแอปจะถามยอดที่เข้าจริงทุกเดือน'}</p>` : '<p class="sm mut" style="margin-top:6px">ใส่เงินเดือนก่อน แล้วค่อยเลือกวันที่เข้า</p>'}${p.income ? aheadLink() : ''}`, backTo('income', 'home'));
  },
  banks() {
    const bs = accs(), self = selfPaid(), rest = Object.keys(BANKS).filter(b => !BANKS[b][3] && !S.bank.acc[b]), first = ['KBANK', 'SCB', 'TTB', 'KTB', 'BBL', 'BAY', 'GSB'].filter(b => rest.includes(b));
    const lost = !S.bank.pp && bs.length && S.tx.some(t => t.type === 'ย้ายเงิน' && /PROMPTPAY$/.test(t.bank || '') && t.date > S.bank.acc[bs[0]].at);
    return sub('เงินในธนาคาร', `${bs.length ? `<div class="mut" style="margin-top:12px;font-size:15px">รวมทุกธนาคาร</div>${big(baht(bankSum()))}<div style="margin-top:14px">${bs.map(b => `<button class="tx" data-act="bank-edit" data-v="${b}"><span class="grow">${bankOne(b)}<span class="xs mut" style="display:block;margin-top:3px">${BANKS[b][1]}${bankRole(b) ? ` · ${bankRole(b)}` : ''} · นับจาก ${shortDate(S.bank.acc[b].at)} ${S.bank.acc[b].at.slice(11)}</span></span><span class="a ${bankBal(b) < 0 ? 'over' : ''}">${minus(bankBal(b))}</span>${svg(I.next, 18, 2)}</button>`).join('')}</div>` : '<p style="margin-top:12px">เลือกธนาคาร แล้วใส่ยอดที่เห็นในแอปธนาคารตอนนี้ จากนั้นสลิปที่เข้ามาจะหักหรือเพิ่มยอดให้เอง</p>'}
${S.slips.length && bs.length ? `<button class="banner" data-go="slips">${svg(I.slip)}<span class="grow">รอตรวจ ${S.slips.length} ใบ ยังไม่รวมในยอด</span></button>` : ''}
${bs.length && !S.me.length ? `<button class="set" style="margin-top:14px" data-go="me"><span class="grow over">ใส่ชื่อบัญชีของฉัน<small>จำเป็นต่อการรู้ว่าเป็นการโอนระหว่างธนาคารของคุณเอง</small></span>${svg(I.next, 18, 2)}</button>` : ''}
${self.length ? `<section class="card"><b style="font-weight:600">โอนหาตัวเอง ${self.length} รายการยังนับเป็นรายจ่าย</b><p class="sm mut" style="margin:4px 0 12px">รวม ${num(self.reduce((a, t) => a + t.amount, 0))} บาท เปลี่ยนแล้วจะไม่นับเป็นรายจ่าย</p><button class="btn line" data-act="bank-self">เปลี่ยนเป็นย้ายเงิน</button></section>` : ''}
<h2 style="margin-top:28px">เพิ่มธนาคาร</h2><div class="grid">${first.concat(V.allBanks ? rest.filter(b => !first.includes(b)) : []).map(b => `<button class="chip" data-act="bank-edit" data-v="${b}">${BANKS[b][1]}</button>`).join('')}${V.allBanks || rest.length === first.length ? '' : '<button class="chip" data-act="bank-all">อื่น ๆ</button>'}</div>
${bs.length ? `<label class="field"><span>บัญชีไหนคือเงินเก็บ</span><select class="input" data-change="bank-sv"><option value="">ไม่มี</option>${bs.map(b => `<option value="${b}" ${S.bank.sv === b ? 'selected' : ''}>${BANKS[b][1]}</option>`).join('')}</select></label><p class="xs mut" style="margin-top:8px">เงินในบัญชีนี้นับเป็นเงินเก็บ ไม่รวมในเงินที่ใช้ได้ โอนเข้านับเป็นเก็บเพิ่ม</p>` : ''}${bs.length ? `<label class="field"><span class="${lost ? 'over' : ''}">พร้อมเพย์ของฉันเข้าธนาคารไหน</span><select class="input" data-change="bank-pp"><option value="">ยังไม่ได้เลือก</option>${bs.map(b => `<option value="${b}" ${S.bank.pp === b ? 'selected' : ''}>${BANKS[b][1]}</option>`).join('')}</select></label><p class="xs mut" style="margin-top:8px">สลิปที่โอนเข้าพร้อมเพย์ไม่บอกธนาคารปลายทาง จึงต้องเลือกไว้</p>` : ''}`, backTo('banks', 'home'));
  },
  bankEdit() {
    const b = V.bk.id, a = S.bank.acc[b], tx = a ? bankTx(b).sort(newest).slice(0, 50) : [];
    return sub(BANKS[b][1], `${a ? `<div style="margin-top:14px">${bankOne(b)}</div>${big(baht(bankBal(b)))}` : ''}
<label class="field"><span>${a ? 'ปรับให้ตรงกับยอดจริงตอนนี้' : 'ยอดเงินในแอปธนาคารตอนนี้'}</span><input class="input" inputmode="decimal" data-input="bk-bal" value="${esc(V.bk.bal)}" placeholder="เช่น 5000"></label>
<button class="btn" style="margin-top:12px" data-act="bank-save">บันทึกยอด</button><p class="xs mut" style="margin-top:8px">เปิดแอปธนาคารดูยอดล่าสุดก่อนใส่ รายการก่อนหน้านี้จะไม่ถูกนับซ้ำ</p>
${a ? `<h2 style="margin:26px 0 8px">หลังตั้งยอด</h2>${tx.map(t => { const m = bankMove(t, b); return `<div class="tx"><span class="grow"><span class="n" style="display:block">${esc(t.name || catLabel(t.cat, t.type) || t.type)}</span><span class="xs mut">${t.type} · ${shortDate(t.date)} ${t.date.slice(11)}</span></span><span class="a ${m > 0 ? 'in' : ''}">${m > 0 ? '+' : m < 0 ? '−' : ''}${num(m)}</span></div>`; }).join('') || '<p class="empty">ยังไม่มีเงินเข้าออก</p>'}<button class="btn warn" style="margin-top:18px" data-act="bank-del">เอาธนาคารนี้ออก</button>` : ''}`, 'banks');
  },
  canada() {
    const r = canadaPlan(), { c, w, g } = r, line = (l, v) => `<div class="row between" style="margin-top:8px"><span>${l}</span><span>${v}</span></div>`;
    const inp = (k, l, v, ph) => `<label class="field grow"><span>${l}</span><input class="input" inputmode="decimal" data-change="ca-${k}" value="${v ? esc(num(v)) : ''}" placeholder="${ph}"></label>`;
    return sub('เงินไปแคนาดา', `<div class="field"><span>จะไปทางไหน</span></div><div class="grid">${Object.entries(CANADA).map(([k, x]) => `<button class="chip" data-act="ca-route" data-v="${k}" aria-pressed="${c.route === k}">${x.name}</button>`).join('')}</div>
${w ? `<p class="sm mut" style="margin-top:8px">${w.note}</p>${w.need ? `<label class="field"><span>จำนวนคน</span><select class="input" data-change="ca-n"><option value="0">เลือกจำนวนคน</option>${w.need.map((_, i) => `<option value="${i + 1}" ${c.n === i + 1 ? 'selected' : ''}>${i + 1} คน</option>`).join('')}</select></label>` : ''}<div class="row" style="gap:8px;align-items:flex-start">${w.need ? inp('rate', '1 ดอลลาร์ = กี่บาท', c.rate, '24') : ''}${inp('extra', c.route === 'study' ? 'ค่าเรียน ตั๋ว อื่น ๆ (บาท)' : 'ตั๋ว ค่าธรรมเนียม อื่น ๆ (บาท)', c.extra, 'เช่น 200,000')}</div>` : '<p class="sm mut" style="margin-top:10px">เลือกก่อน แล้วแอปจะบอกเงินที่ต้องมี ถ้ายังไม่แน่ใจ ลองกดเทียบกันได้</p>'}
${r.ready ? `<section class="card"><div class="row between"><b style="font-weight:600">เป้าที่ต้องมี</b><b style="font-size:20px;font-weight:600">${num(r.target)}</b></div><div class="sm mut">${r.cad ? line(`เงินขั้นต่ำ ${num(r.cad)} ดอลลาร์`, num(r.base)) : ''}${c.extra ? line('ค่าใช้จ่ายอื่น', num(c.extra)) : ''}${g ? line('เก็บได้แล้ว', num(r.have)) : ''}</div>${!g || g.target !== r.target ? `<button class="btn ${g ? 'line' : ''}" style="margin-top:14px" data-act="ca-goal">${g ? `เปลี่ยนเป้าจาก ${num(g.target)}` : 'สร้างเป้าเงินเก็บนี้'}</button>` : '<p class="in sm" style="margin-top:10px;font-weight:600">ตั้งเป็นเป้าเงินเก็บแล้ว</p>'}</section>${S.plan?.income ? savePlans(r.gap, r.spare, r.save) : ''}${S.goals.some(x => x.id === 'g-safe') ? '<p class="sm" style="margin-top:12px">มีเป้าสำรองโดน Layoff อยู่ด้วย เงินที่เก็บต่อเดือนต้องแบ่งกัน</p>' : ''}` : ''}
${w?.need ? '<p class="xs mut" style="margin-top:16px">ยอดขั้นต่ำจากเว็บรัฐบาลแคนาดา ตรวจเมื่อ 2 ม.ค. 2570 ปรับทุกปี ค่าเงินเปลี่ยนทุกวัน ตรวจยอดล่าสุดก่อนยื่นจริง</p>' : ''}`, backTo('canada', 'savings'));
  },
  safe() {
    if (!S.plan?.income) return sub('แผนสำรองโดน Layoff', '<p style="margin-top:12px">ใส่เงินเดือนกับบิลประจำก่อน</p><button class="btn" style="margin-top:16px" data-go="income">ไปใส่ข้อมูล</button>', backTo('safe', 'home'));
    const r = safePlan(), g = S.goals.find(x => x.id === 'g-safe'), line = (l, v, c = '') => `<div class="row between ${c}" style="margin-top:8px"><span>${l}</span><span>${v}</span></div>`;
    const sel = (k, l, opts, v) => `<label class="field"><span>${l}</span><select class="input" data-change="safe-${k}">${opts.map(([a, b]) => `<option value="${a}" ${+a === +v ? 'selected' : ''}>${b}</option>`).join('')}</select></label>`;
    const inp = (k, l, v) => `<label class="field grow"><span>${l}</span><input class="input" inputmode="decimal" data-change="safe-${k}" value="${esc(num(v))}"></label>`;
    return sub('แผนสำรองโดน Layoff', `<div class="mut" style="margin-top:12px;font-size:15px">ถ้าโดน Layoff วันนี้ อยู่ได้ราว</div><div class="big ${r.last < 3 ? 'over' : ''}">${r.last >= 60 ? '60+' : r.last} เดือน</div>
<section class="card"><div class="row between"><b style="font-weight:600">ต้องมีสำรอง</b><b style="font-size:20px;font-weight:600">${num(r.target)}</b></div><div class="sm mut">${line(`ใช้เดือนละ ${num(r.need)} × ${r.n} เดือน`, num(r.need * r.n))}${r.lump ? line('หักค่าชดเชยจากนายจ้าง', '−' + num(r.lump)) : ''}${r.sso ? line(`หักประกันสังคม ${Math.min(r.n, SSO.months)} เดือน`, '−' + num(r.sso * Math.min(r.n, SSO.months))) : ''}${r.have ? line('เก็บได้แล้ว', num(r.have)) : ''}</div>
${r.gap ? '' : '<p class="in" style="margin-top:10px;font-weight:600">เงินสำรองถึงเป้าแล้ว</p>'}${r.target && (!g || g.target !== r.target) ? `<button class="btn ${g ? 'line' : ''}" style="margin-top:14px" data-act="safe-goal">${g ? 'อัปเดตเป้าเงินเก็บ' : 'สร้างเป้าเงินเก็บนี้'}</button>` : ''}</section>
${savePlans(r.gap, r.spare, r.save)}
<h2 style="margin-top:28px">ตั้งค่าแผน</h2>${sel('n', 'อยากอยู่ได้กี่เดือน', [3, 6, 9, 12].map(x => [x, `${x} เดือน`]), r.n)}<div class="row" style="gap:8px;align-items:flex-start">${inp('live', 'ค่ากินใช้ต่อเดือน', r.live)}${inp('cut', 'บิลที่หยุดได้', r.cut)}</div>${sel('days', 'อายุงานที่นี่ (ค่าชดเชยตามกฎหมาย)', TENURE, r.c.days || 0)}${sel('sso', 'ประกันสังคมมาตรา 33', [[0, 'ไม่นับ'], [1, `มี นับเดือนละ ${num(Math.round(Math.min(S.plan.income, SSO.cap) * SSO.rate))}`]], r.c.sso || 0)}
<p class="xs mut" style="margin-top:12px">บิลประจำเดือนละ ${num(r.all)} · ค่าชดเชยได้เมื่อถูกเลิกจ้างโดยไม่มีความผิด · ประกันสังคมกรณีถูกเลิกจ้าง 60% ของค่าจ้างไม่เกิน ${num(SSO.cap)} นานไม่เกิน 180 วัน ต้องขึ้นทะเบียนภายใน 30 วัน เป็นยอดประมาณ ตรวจสิทธิจริงกับนายจ้างและสำนักงานประกันสังคม</p>`, backTo('safe', 'home'));
  },
  billPick() {
    const f = S.fixed.find(x => x.id === V.bp), m = curRound();
    if (!f) return sub('จ่ายบิล', '<p class="empty" style="margin-top:20px">ไม่พบบิลนี้แล้ว</p>', 'fixed');
    const c = billChoices(f, m), b = (t, act, id) => `<button class="tx" data-act="${act}" data-id="${esc(id)}"><span class="grow"><span class="n" style="display:block">${esc(t.name || 'ไม่มีชื่อ')}</span><span class="xs mut">${bankTag(t.bank, 'จ่าย', t.name)}<span class="meta">${shortDate(t.date)} ${t.date.slice(11)} · ${act === 'bp-slip' ? 'รอตรวจ' : esc(t.src || '')}</span></span></span><span class="a">${num(t.amount)}</span></button>`;
    return sub(`จ่ายบิล${esc(f.name)}`, `<p style="margin-top:12px">เลือกรายการที่จ่ายบิลนี้ แอปจะใช้ยอดจริงและจำชื่อไว้ รอบหน้าติ๊กให้เอง</p><p class="sm mut" style="margin-top:4px">ประมาณไว้ ${num(f.amount)}</p><div style="margin-top:14px">${c.slips.map(x => b(x.d, 'bp-slip', x.s.id)).join('')}${c.txs.map(t => b(t, 'bp-tx', t.id)).join('')}</div><button class="btn line" style="margin-top:18px" data-act="bp-none">ไม่มีสลิป บันทึกเอง</button>`, 'fixed');
  },
  ahead() {
    const rs = aheadRounds(), low = rs.filter(r => r.free < 0), line = (l, v) => `<div class="row between sm mut" style="margin-top:6px"><span>${l}</span><span>${v}</span></div>`;
    return sub('วางแผน 12 เดือน', rs.length ? `<p class="mut" style="margin-top:12px;font-size:15px">${low.length ? `<span class="over" style="font-weight:600">เงินไม่พอ ${low.length} รอบ</span>` : 'เงินพอทุกรอบ'}${rs[0].save ? ` · เก็บได้ตามแผน ${num(rs[0].save * rs.length)}` : ''}</p>${rs.map(r => `<section class="card"><div class="row between"><span><b style="font-weight:600">เดือน${useName(addMonth(r.k, 1))}</b><span class="xs mut" style="display:block">${shortDate(r.from)} – ${shortDate(r.end)}</span></span><b class="${r.free < 0 ? 'over' : 'in'}" style="font-size:20px;font-weight:600">${r.free < 0 ? 'ขาด ' : ''}${num(r.free)}</b></div>
<label class="row between" style="margin-top:8px;gap:12px"><span class="sm">เงินเดือนออก ${shortDate(r.from)}</span><input class="input" style="width:140px;min-height:44px;text-align:right" inputmode="decimal" data-change="pay-of" data-v="${r.k}" value="${esc(num(r.pay))}"></label>${line('หักบิลประจำ', '−' + num(r.bills))}${r.extra.map(f => line('หัก' + esc(f.name), '−' + num(f.amount))).join('')}${r.save ? line('หักเงินเก็บ', '−' + num(r.save)) : ''}${r.owe ? line('หักที่ขาดจากรอบก่อน', '−' + num(r.owe)) : ''}<div class="sm ${r.free < 0 ? 'over' : ''}" style="margin-top:8px;font-weight:500">${r.free < 0 ? 'ต้องลดรายจ่ายหรือเงินเก็บรอบนี้' : `ใช้ได้วันละ ${num(r.per)} บาท`}</div></section>`).join('')}<p class="xs mut" style="margin-top:12px">ลบยอดให้ว่างเพื่อกลับไปใช้เงินเดือนปกติ ${num(S.plan.income)} · เงินที่เหลือใช้ในแต่ละรอบถือว่าใช้หมด ไม่ทบไปรอบหน้า</p><button class="btn line" style="margin-top:14px" data-go="fixed">เพิ่มค่าใช้จ่ายเฉพาะเดือน</button>` : '<p style="margin-top:12px">ใส่รายได้ต่อเดือน และเลือกว่าเงินเดือนเข้าทุกวันที่เท่าไรก่อน</p><button class="btn" style="margin-top:16px" data-go="fixed">ไปตั้งเงินเดือน</button>', backTo('ahead', 'home'));
  },
  fixedEdit() {
    const f = V.fx;
    return sub('แก้รายจ่ายประจำ', `<label class="field"><span>รายการ</span><input class="input" maxlength="60" value="${esc(f.name)}" data-input="fx-name" placeholder="เช่น ค่าไฟ"></label>
<div class="row" style="gap:8px;align-items:flex-start"><label class="field grow"><span>ยอดประมาณ (บาท)</span><input class="input" inputmode="decimal" value="${esc(f.amount)}" data-input="fx-amount" placeholder="เช่น 1800"></label><label class="field" style="width:130px"><span>จ่ายวันที่</span><select class="input" data-input="fx-day"><option value="">ไม่กำหนด</option>${Array.from({ length: 31 }, (_, i) => `<option ${+f.day === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label></div>
<label class="field"><span>จ่ายยังไง</span><select class="input" data-input="fx-auto"><option value="">จ่ายเอง มีสลิป</option>${[...new Set([...accs(), ...(BANKS[f.auto] ? [f.auto] : [])])].map(b => `<option value="${b}" ${f.auto === b ? 'selected' : ''}>หักอัตโนมัติจาก${BANKS[b][1]}</option>`).join('')}<option value="-" ${f.auto === '-' ? 'selected' : ''}>หักอัตโนมัติ ไม่ระบุธนาคาร</option></select></label><p class="sm mut" style="margin-top:6px">หักอัตโนมัติ: ถึงวันแล้วแอปติ๊กจ่ายและหักยอดธนาคารให้เองตามยอดที่ตั้ง</p>
<div class="field"><span>จ่ายเดือนไหน</span></div>${monthPicker('fx', f.month)}
<div class="field"><span>หมวด</span></div><div class="grid">${catsOf('จ่าย').map(c => `<button class="chip" data-act="fx-cat" data-v="${esc(c.name)}" aria-pressed="${f.cat === c.name}">${esc(catLabel(c.name))}</button>`).join('')}</div>
<label class="field"><span>ชื่อที่ขึ้นในสลิป (ไม่ใส่ก็ได้)</span><input class="input" maxlength="400" value="${esc(f.slip)}" data-input="fx-slip" placeholder="เช่น การไฟฟ้านครหลวง"></label><p class="sm mut" style="margin-top:6px">แอปเติมให้เองเมื่อคุณบอกว่าสลิปไหนคือบิลนี้ มีหลายชื่อคั่นด้วย |</p>
<button class="btn" style="margin-top:18px" data-act="fx-save">บันทึก</button><button class="btn warn" style="margin-top:10px" data-act="fx-del">ลบรายการนี้</button>`, 'fixed');
  },
  settings() {
    const th = get('theme', 'auto'), L = '<b><i></i><i></i><i></i><i></i></b>', D = '<b class="d"><i></i><i></i><i></i><i></i></b>', n = catsOf('จ่าย').filter(c => c.budget).length;
    const t = (k, l, pic) => `<button data-act="theme" data-v="${k}" aria-pressed="${th === k}"><span class="pic" aria-hidden="true">${pic}</span>${l}</button>`;
    const r = (go, l, d) => `<button class="set" data-go="${go}"><span class="grow">${l}<small>${d}</small></span>${svg(I.next, 18, 2)}</button>`;
    const st = !get('url', '') ? 'ยังไม่ได้เชื่อม' : sync.error ? esc(sync.error) : queue.length ? `รอส่ง ${queue.length} รายการ` : 'เชื่อมแล้ว';
    return sub('ตั้งค่า', `<h2 style="margin-top:20px">หน้าจอ</h2><div class="themes">${t('light', 'สว่าง', L)}${t('dark', 'มืด', D)}${t('auto', 'ตามเครื่อง', L + D.replace('"d"', '"d half"'))}</div>
<h2 style="margin:30px 0 10px">ข้อมูล</h2>${r('connect', 'Google Drive', st)}${r('guide', 'อ่านสลิปตอนชาร์จ', 'วิธีตั้งคำสั่งลัดบน iPhone')}${r('banks', 'เงินในธนาคาร', accs().length ? accs().map(b => BANKS[b][1]).join(', ') : 'ยังไม่ได้ตั้งยอด')}${r('me', 'ชื่อบัญชีของฉัน', S.me.length ? esc(S.me.join(', ')) : 'ใช้แยกเงินเข้า เงินออก และการย้ายเงิน')}${r('budget', 'งบและหมวด', n ? `ตั้งงบไว้ ${n} หมวด` : 'ยังไม่ได้ตั้งงบ')}
<h2 style="margin:30px 0 10px">ความปลอดภัย</h2>${get('pin', null) ? `<button class="set" data-act="pin-off"><span class="grow">ปิด PIN<small>ตอนนี้ต้องใส่ PIN ทุกครั้งที่เปิดแอป</small></span></button>` : `<button class="set" data-act="pin-on"><span class="grow">ตั้ง PIN<small>ขอ PIN 4 หลักทุกครั้งที่เปิดแอป</small></span>${svg(I.next, 18, 2)}</button>`}
<h2 style="margin:30px 0 10px">แอป</h2><button class="set" data-act="check-version"><span class="grow">ตรวจหาเวอร์ชันใหม่<small>เวอร์ชัน ${VERSION}</small></span>${svg(I.sync, 20, 2)}</button>${appsCard()}`);
  },
  connect() {
    const on = !!get('url', '');
    return sub('Google Drive', `<p style="margin-top:12px">ใส่ลิงก์ตัวกลางและรหัสที่ได้จาก Apps Script ทั้งสองอย่างเก็บไว้ในเครื่องนี้เท่านั้น อย่าส่งให้คนอื่น</p>
<label class="field"><span>ลิงก์ตัวกลาง</span><input class="input" type="url" autocapitalize="off" autocorrect="off" spellcheck="false" id="c-url" value="${esc(get('url', ''))}" placeholder="https://script.google.com/…/exec"></label>
<label class="field"><span>รหัสเชื่อมต่อ</span><input class="input" type="password" autocomplete="off" id="c-key" value="${esc(get('key', ''))}"></label>
<p id="c-msg" class="sm over" role="alert" style="min-height:21px;margin-top:10px"></p><button class="btn" data-act="connect">${on ? 'บันทึกและตรวจสอบ' : 'เชื่อมต่อ'}</button>
${on ? '<button class="btn warn" style="margin-top:10px" data-act="disconnect">เลิกเชื่อมเครื่องนี้</button><p class="sm mut" style="margin-top:8px">ข้อมูลใน Google Sheet จะยังอยู่ครบ</p>' : ''}`, backTo('connect', 'settings'));
  },
  guide() {
    const on = !!get('url', '');
    return sub('อ่านสลิปตอนชาร์จ', `<p style="margin-top:12px">ทำครั้งเดียวในแอปคำสั่งลัด (Shortcuts) บน iPhone</p>
${on ? '<div class="row" style="gap:8px;margin-top:14px"><button class="btn line grow" data-act="copy" data-v="url">คัดลอกลิงก์</button><button class="btn line grow" data-act="copy" data-v="key">คัดลอกรหัส</button></div>' : '<p class="over sm" style="margin-top:10px">เชื่อม Google Drive ก่อน แล้วปุ่มคัดลอกลิงก์กับรหัสจะขึ้นที่นี่</p>'}
<ol class="steps"><li>เปิดคำสั่งลัด กด + สร้างคำสั่งลัดใหม่ ตั้งชื่อ <b>อ่านสลิป</b></li><li>เพิ่ม <b>Find Photos</b> ตั้ง Album เป็นอัลบั้มสลิป เช่น K PLUS, Sort by เป็นวันที่ เรียง Latest First และเปิด Limit ที่ 5</li><li>เพิ่ม <b>Repeat with Each</b></li><li>ในวงวน เพิ่ม <b>Extract Text from Image</b> ใช้ Repeat Item</li><li>ต่อด้วย <b>Get Contents of URL</b> ในวงวนเดียวกัน วางลิงก์ เลือก Method เป็น POST และ Request Body เป็น JSON แล้วเพิ่มช่องแบบ Text 3 ช่อง:<br>key = รหัสที่คัดลอก<br>action = slip<br>text = Extracted Text</li><li>กดเล่นเพื่อลอง ถ้าถามสิทธิ์ให้เลือก Always Allow</li><li>ไปที่แท็บ <b>Automation</b> กด + เลือก <b>Charger</b> แล้วเลือก Is Connected และ Run Immediately จากนั้นเลือกคำสั่งลัด อ่านสลิป</li></ol>
<p class="sm mut">รูปเดิมถูกส่งซ้ำได้ ระบบจะข้ามให้เอง ตัวรูปไม่ถูกส่งออกจากเครื่อง ส่งเฉพาะข้อความที่อ่านได้</p>`, 'settings');
  },
  me() {
    return sub('ชื่อบัญชีของฉัน', `<p style="margin-top:12px">ใส่ชื่อ นามสกุล แบบที่ขึ้นในสลิป บรรทัดละชื่อ ถ้าบางธนาคารแสดงเป็นภาษาอังกฤษ ให้ใส่เพิ่มอีกบรรทัด</p><label class="field"><span>ชื่อ</span><textarea class="input" id="me" placeholder="สมชาย ใจดี&#10;Somchai Jaidee">${esc(S.me.join('\n'))}</textarea></label><button class="btn" style="margin-top:16px" data-act="me-save">บันทึก</button><p class="sm mut" style="margin-top:12px">มีผลกับสลิปที่รอตรวจอยู่และสลิปใหม่</p>`, backTo('me', 'settings'));
  },
  budget() {
    return sub('งบและหมวด', `<p style="margin-top:12px">งบต่อเดือน เว้นว่างได้ถ้าไม่ต้องการตั้ง</p>${catsOf('จ่าย').map((c, i) => `<label class="set"><span class="grow">${esc(catLabel(c.name))}</span><input class="input" style="width:132px;text-align:right" inputmode="decimal" data-budget="${i}" value="${c.budget || ''}" placeholder="ไม่ตั้ง"></label>`).join('')}<button class="btn" style="margin-top:12px" data-act="budget-save">บันทึกงบ</button>
<h2 style="margin-top:32px">เพิ่มหมวด</h2><div class="seg">${['จ่าย', 'รับ'].map(t => `<button data-act="cat-type" data-v="${t}" aria-pressed="${(V.catType || 'จ่าย') === t}">${t}</button>`).join('')}</div><div class="row" style="gap:8px;margin-top:10px"><input class="input grow" id="newcat" maxlength="24" aria-label="ชื่อหมวดใหม่" placeholder="ชื่อหมวดใหม่"><button class="btn line" style="width:88px" data-act="cat-add">เพิ่ม</button></div>`, backTo('budget', 'settings'));
  }
};
function eta(g, h) {
  if (!g.target) return ''; if (h >= g.target) return 'ครบแล้ว';
  // เฉลี่ยจาก 3 เดือนล่าสุดที่มีการเก็บ
  const by = {}; if (svBank()) S.tx.forEach(t => { const v = t.type === 'ย้ายเงิน' ? bankMove(t, svBank()) : 0; if (v && g.id === goalsSorted().find(x => saved(x.id) < (x.target || 0))?.id) by[viewMonth(t.date)] = (by[viewMonth(t.date)] || 0) + v; }); else S.tx.forEach(t => { if (t.type === 'เก็บ' && t.goal === g.id) by[viewMonth(t.date)] = (by[viewMonth(t.date)] || 0) + t.amount; });
  const last = Object.keys(by).sort().slice(-3).map(k => by[k]), avg = last.reduce((a, x) => a + x, 0) / (last.length || 1);
  return avg > 0 ? `อีกราว ${Math.ceil((g.target - h) / avg)} เดือน` : `ขาดอีก ${num(g.target - h)}`;
}
function listRows() {
  const q = V.q.trim().toLowerCase(), goal = Object.fromEntries(S.goals.map(g => [g.id, g.name]));
  const rows = (q ? S.tx : inMonth(V.month)).filter(t => (V.f === 'ทั้งหมด' || t.type === V.f) && (!q || [t.name, t.cat, catLabel(t.cat, t.type), t.type, goal[t.goal], t.amount, num(t.amount)].join(' ').toLowerCase().includes(q))).sort(newest).slice(0, 300);
  let day = null;
  return (q ? '<p class="xs mut" style="margin-top:10px">ค้นหาจากทุกเดือน</p>' : '') + (rows.map(t => { const d = t.date.slice(0, 10), h = d !== day ? `<h2 class="day">${dayName(t.date)}</h2>` : ''; day = d; return h + txRow(t); }).join('') || `<p class="empty" style="margin-top:14px">${q ? 'ไม่พบรายการนี้ ลองใช้คำอื่น' : 'ยังไม่มีรายการ'}</p>`);
}

/* ---------- จดรายการและสลิป ---------- */
function openDraft(o) {
  const type = o.type || 'จ่าย';
  V = { ...V, page: 'add', draft: { date: now(), name: '', cat: catsOf(type)[0]?.name || '', goal: goalsSorted()[0]?.id || '', v: '0', src: 'จดเอง', ref: '', note: '', from: V.page, ...o, type } };
  render(true);
}
const draftAmount = () => { const [a, b] = V.draft.v.split('.'); return '฿' + Number(a).toLocaleString('en-US') + (b === undefined ? '' : '.' + b); };
const slipDraft = s => { const type = s.type || 'จ่าย', names = catsOf(type).map(c => c.name); return { type, amount: s.amount || 0, name: (type === 'รับ' ? s.from : s.to) || '', cat: type === 'ย้ายเงิน' ? '' : names.includes(s.cat) ? s.cat : names.includes('อื่น ๆ') ? 'อื่น ๆ' : names[0] || '', date: s.date || now(), ref: s.ref || '', bank: s.bank || '' }; };
const slipReady = d => d.amount > 0;
const shopOp = t => t.name && t.cat && (t.type === 'จ่าย' || t.type === 'รับ') ? [{ op: 'shop', row: { name: t.name, type: t.type, cat: t.cat } }] : [];
// ตรวจครบแล้วปิดหน้าสลิปเอง กลับไปหน้าที่เปิดมา
const slipsDone = () => S.slips.length ? render() : go(backTo('slips', 'home'));
function confirmSlips(list) {
  const ops = [], undo = [];
  const bills = slipBills(), learnt = {};
  list.forEach(s => {
    const row = { id: 't-' + s.id, goal: '', src: 'จากสลิป', note: '', ...slipDraft(s) }, g = bills.get(s.id), no = (V.sb || {})[s.id] === '-';
    row.note = g?.sure ? 'bill:' + g.f.id : no ? 'bill:-' : '';
    if (g?.sure) { // สองใบในรอบเดียวกันอาจสอนชื่อให้บิลเดียวกัน จึงเรียงคำสั่งต่อกัน
      const x = tieOps(row, g.f, g.r, g.picked && !learnt[g.f.id]); learnt[g.f.id] = true;
      ops.push(...x.ops.filter(o => !ops.some(p => p.op === 'txdel' && p.id === o.id))); undo.push(...x.undo);
    }
    ops.push({ op: 'tx', row: g?.sure ? withCat(row, g.f) : row }, { op: 'slip', id: s.id, status: 'ยืนยันแล้ว' });
    undo.push({ op: 'txdel', id: row.id }, { op: 'slip', id: s.id, status: 'รอตรวจ', slip: s });
  });
  commit(...ops); slipsDone(); toast((list.length > 1 ? `ยืนยันแล้ว ${list.length} รายการ` : 'ยืนยันแล้ว') + (list.some(s => slipDraft(s).type === 'จ่าย' && slipDraft(s).date.slice(0, 10) === now().slice(0, 10)) ? dayWarn() : ''), undo);
}
/** รายจ่ายในรอบที่อาจเป็นบิลนี้ เรียงยอดใกล้ก่อน */
function billChoices(f, m) {
  const used = fixedStatus(m).used, [a, b] = roundOf(m), ok = t => t.type === 'จ่าย' && t.amount >= f.amount * (isCardBill(f) ? .03 : .3) && t.amount <= f.amount * 3, near = (x, y) => Math.abs(x.amount - f.amount) - Math.abs(y.amount - f.amount);
  return { txs: inRound(m).filter(t => ok(t) && !used.has(t.id)).sort(near).slice(0, 8), slips: S.slips.map(s => ({ s, d: slipDraft(s) })).filter(x => ok(x.d) && x.d.date >= a && x.d.date < b).sort((x, y) => near(x.d, y.d)).slice(0, 5) };
}
function payByHand(f) { openDraft({ type: 'จ่าย', name: f.name, cat: f.cat, v: String(f.amount), bill: true, note: 'bill:' + f.id }); toast('ถ้าสลิปเข้าทีหลัง แอปจะใช้ยอดจากสลิปแทน'); }
function saveDraft() {
  const d = V.draft, a = round(Number(d.v));
  if (!(a > 0)) return toast('ใส่จำนวนเงินก่อน');
  if (d.type === 'เก็บ' && !d.goal) return toast('เลือกเป้าเงินเก็บก่อน');
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(d.date)) return toast('เลือกวันเวลาก่อน');
  const g = S.goals.find(x => x.id === d.goal), isSave = d.type === 'เก็บ';
  const row = { id: d.id || (d.slip ? 't-' + d.slip : uid('t')), date: d.date, type: d.type, amount: isSave && d.out ? -a : a, cat: isSave ? '' : d.type === 'ย้ายเงิน' ? '' : d.cat, name: d.name.trim() || (isSave ? g?.name || 'เงินเก็บ' : ''), goal: isSave ? d.goal : '', src: d.src, ref: d.ref, note: d.note, bank: d.bank || '' };
  const ops = [];
  if (row.type !== 'จ่าย') { if (/^bill:/.test(row.note)) row.note = ''; } else {
    const st = fixedStatus(roundOn(row.date)), g = d.tied || /^bill:/.test(row.note) ? st.rows.find(r => row.note === 'bill:' + r.f.id) : d.slip ? (x => x?.sure && x.r)(billGuess(row, st)) : null;
    if (g) { row.note = 'bill:' + g.f.id; if (d.tied || d.slip) ops.push(...tieOps(row, g.f, g, d.tied).ops); }
  }
  ops.push({ op: 'tx', row });
  if (d.slip) ops.push({ op: 'slip', id: d.slip, status: 'ยืนยันแล้ว' }, ...shopOp(row));
  else if (d.src === 'จากสลิป') ops.push(...shopOp(row));
  commit(...ops);
  if (!d.slip && !V.q) V.month = viewMonth(row.date);
  go(d.from === 'goal' ? 'savings' : d.from === 'slips' && !S.slips.length ? backTo('slips', 'home') : d.from); toast('บันทึกแล้ว' + (row.type === 'จ่าย' && row.date.slice(0, 10) === now().slice(0, 10) ? dayWarn() : ''));
}

/* ---------- PIN ---------- */
async function pinHash(pin, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const b = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 200000, salt: new TextEncoder().encode(salt) }, k, 256);
  return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
}
let pin = { v: '', first: '', msg: '' };
function pinPage() {
  const title = locked ? 'ใส่ PIN' : pin.first ? 'ใส่ PIN อีกครั้ง' : 'ตั้ง PIN 4 หลัก';
  return `<div class="page">${locked ? '<div style="height:12vh"></div>' : `<button class="icon back" data-act="pin-cancel" aria-label="กลับ">${svg(I.back, 24, 2)}</button><div style="height:6vh"></div>`}<h1 style="text-align:center;font-size:24px;font-weight:600">${title}</h1><div class="dots" role="img" aria-label="ใส่แล้ว ${pin.v.length} จาก 4 หลัก">${[0, 1, 2, 3].map(i => `<i class="${i < pin.v.length ? 'on' : ''}"></i>`).join('')}</div><p class="over" role="alert" style="text-align:center;min-height:24px">${pin.msg}</p><div class="keys">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(k => k ? `<button data-act="pin" data-v="${k}" style="height:68px" ${k === '⌫' ? 'aria-label="ลบ"' : ''}>${k}</button>` : '<span></span>').join('')}</div>${locked ? '<button class="plain" style="width:100%;margin-top:20px" data-act="pin-forgot">ลืม PIN</button>' : ''}</div>`;
}
async function pinKey(k) {
  if (pin.busy) return;
  if (k === '⌫') pin.v = pin.v.slice(0, -1); else if (pin.v.length < 4) pin.v += k;
  pin.msg = ''; render();
  if (pin.v.length < 4) return;
  pin.busy = true;
  const v = pin.v;
  if (locked) {
    const p = get('pin', null), fails = get('fails', 0), ok = p && await pinHash(v, p.salt) === p.hash;
    if (ok) { del('fails'); locked = false; pin = { v: '', first: '', msg: '' }; render(true); pull(); return; }
    set('fails', fails + 1);
    if (fails >= 4) { pin = { v: '', first: '', msg: 'ผิดหลายครั้ง รอ 30 วินาที', busy: true }; render(); setTimeout(() => { pin = { v: '', first: '', msg: '' }; if (locked) render(); }, 30000); return; }
    pin = { v: '', first: '', msg: 'PIN ไม่ถูกต้อง' };
  } else if (!pin.first) pin = { v: '', first: v, msg: '' };
  else if (pin.first === v) {
    const salt = uid('s'); set('pin', { salt, hash: await pinHash(v, salt) });
    pin = { v: '', first: '', msg: '' }; go('settings'); toast('ตั้ง PIN แล้ว'); return;
  } else pin = { v: '', first: '', msg: 'PIN ไม่ตรงกัน เริ่มใหม่อีกครั้ง' };
  render();
}

/* ---------- วาดหน้าจอและรับการแตะ ---------- */
function theme() {
  const t = get('theme', 'auto'), dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name=theme-color]').content = dark ? '#0E1620' : '#F4F6F8';
}
function render(top) {
  if (!V.month) V.month = curMonth();
  $('#app').innerHTML = locked || V.page === 'pin' ? pinPage() : PAGES[V.page]();
  if (top) scrollTo(0, 0);
}
function go(page) { if (page === 'fixed' && !['fixed', 'income', 'ahead', 'fixedEdit', 'add', 'billPick'].includes(V.page)) V.bm = null; if (page === 'home' || page === 'savings') V.q = ''; V.page = page; render(true); if (LIVE.includes(page) && Date.now() - sync.at > 3000) pull(true); }
let toastT;
function toast(msg, undo, act) {
  const el = $('#toast'); clearTimeout(toastT);
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button data-act="undo">เลิกทำ</button>' : act ? `<button data-act="${act}">เปิดกลับ</button>` : ''}`;
  el.undo = undo; el.className = 'on'; toastT = setTimeout(() => { el.className = ''; el.undo = null; }, act ? 6000 : undo ? 6000 : 2600);
}
const money = s => { s = String(s).replace(/[,\s฿]/g, ''); return s === '' ? null : /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN; };

const ACT = {
  add: () => openDraft({}),
  edit: d => { const t = S.tx.find(x => x.id === d.id); if (t) openDraft({ ...t, note: t.note || '', v: String(Math.abs(t.amount)), out: t.type === 'เก็บ' && t.amount < 0 }); },
  type: d => { const c = catsOf(d.v)[0]?.name || ''; Object.assign(V.draft, { type: d.v, cat: c, goal: V.draft.goal || goalsSorted()[0]?.id || '' }); render(); },
  pick: d => { V.draft[V.draft.type === 'เก็บ' ? 'goal' : 'cat'] = d.v; render(); },
  key: d => {
    let v = V.draft.v, k = d.v;
    if (k === '⌫') v = v.length > 1 ? v.slice(0, -1) : '0';
    else if (k === '.') v = v.includes('.') ? v : v + '.';
    else if (!/\.\d\d$/.test(v) && (v.includes('.') || v.length < 9)) v = v === '0' ? k : v + k;
    V.draft.v = v; $('#amount').innerHTML = big(draftAmount());
  },
  save: saveDraft,
  delete: () => { const t = S.tx.find(x => x.id === V.draft.id), from = V.draft.from; if (/^auto-/.test(t.id)) set('autoNo', [...get('autoNo', []), t.id].slice(-60)); commit({ op: 'txdel', id: t.id }, ...(/^pay-/.test(t.id) ? [{ op: 'plan', plan: { ...S.plan, skip: t.id.slice(4) } }] : [])); go(from); toast('ลบแล้ว', [{ op: 'tx', row: t }]); },
  undo: () => { const u = $('#toast').undo; $('#toast').className = ''; if (u) { commit(...u); render(); } },
  filter: d => { V.f = d.v; render(); },
  refresh: () => pull(),
  reload: () => location.reload(),
  'check-version': () => { if (hasNew) return location.reload(); if (!swReg?.active) return toast('ปิดแอปแล้วเปิดใหม่เพื่อรับเวอร์ชันล่าสุด'); asked = true; toast('กำลังตรวจหาเวอร์ชันใหม่'); checkVersion(); },
  reopen: () => { $('#toast').className = ''; V.draft = closed; V.page = 'add'; render(true); },
  retry: () => { toast('กำลังลองใหม่'); pull(); },
  'slip-ok': d => confirmSlips(S.slips.filter(s => s.id === d.id)),
  'slip-all': () => confirmSlips(S.slips.filter(s => slipReady(slipDraft(s)))),
  'slip-skip': d => { const s = S.slips.find(x => x.id === d.id); commit({ op: 'slip', id: s.id, status: 'ข้าม' }); slipsDone(); toast('ข้ามสลิปนี้แล้ว', [{ op: 'slip', id: s.id, status: 'รอตรวจ', slip: s }]); },
  'slip-edit': d => { const s = S.slips.find(x => x.id === d.id), x = slipDraft(s), b = (V.sb || {})[s.id]; openDraft({ ...x, v: String(x.amount), slip: s.id, src: 'จากสลิป', ...(b ? { note: 'bill:' + b, tied: true } : {}) }); },
  'income-add': () => { const cs = catsOf('รับ').map(c => c.name); openDraft({ type: 'รับ', cat: cs.includes('อื่น ๆ') ? 'อื่น ๆ' : cs.find(c => c !== 'เงินเดือน') || '' }); },
  'save-more': () => openDraft({ type: 'เก็บ' }),
  'goal-new': () => { V.goal = { isNew: true, id: uid('g'), name: '', target: '', from: V.page === 'add' ? 'add' : 'savings' }; V.page = 'goal'; render(true); },
  goal: d => { const g = S.goals.find(x => x.id === d.id); V.goal = { ...g, target: String(g.target || ''), from: 'savings' }; V.page = 'goal'; render(true); },
  'goal-save': () => {
    const g = V.goal, t = money(g.target);
    if (!g.name.trim()) return toast('ใส่ชื่อเป้าก่อน'); if (!(t > 0)) return toast('ใส่ยอดเป้าหมายเป็นตัวเลข');
    commit({ op: 'goal', row: { id: g.id, name: g.name.trim(), target: t, order: g.order || S.goals.length + 1 } });
    if (g.from === 'add') V.draft.goal = g.id;
    go(g.from); toast('บันทึกเป้าแล้ว');
  },
  'cat-open': d => { V.co = d.v; go('catList'); },
  'cat-name': d => {
    const old = catLabel(d.v), v = prompt('ชื่อหัวข้อ', old), c = S.cats.find(x => x.type === 'จ่าย' && x.name === d.v) || { type: 'จ่าย', name: d.v, budget: null, order: catsOf('จ่าย').length + 1 };
    if (v === null) return; const label = v.trim().slice(0, 24);
    if (!label || label === old) return; if (catsOf('จ่าย').some(x => x.name !== d.v && catLabel(x.name) === label)) return toast('มีหัวข้อชื่อนี้อยู่แล้ว');
    commit({ op: 'cat', row: { ...c, label } }); render(); toast(`เปลี่ยนเป็น ${label} แล้ว`, [{ op: 'cat', row: { ...c, label: c.label || '' } }]);
  },
  'lost-to': d => {
    const t = S.tx.find(x => x.id === d.id), [x, y] = t.bank.split('>'), old = S.bank;
    if (y) commit({ op: 'bank', bank: { ...old, pp: d.v } }); else commit({ op: 'tx', row: { ...t, bank: `${x}>${d.v}` } });
    render(); toast(`เข้า${BANKS[d.v][1]}แล้ว`, [y ? { op: 'bank', bank: old } : { op: 'tx', row: t }]);
  },
  near: d => {
    const old = S.bank, a = old.acc[d.b];
    const inc = a.inc || S.tx.filter(t => t.date >= minBefore(a.at, 5) && t.date < a.at).map(t => t.id); // ยอดที่ตั้งก่อน 1.38 ไม่ย้อนถามรายการก่อนหน้า
    commit({ op: 'bank', bank: { ...old, acc: { ...old.acc, [d.b]: { ...a, inc, [d.v]: [...(d.v === 'inc' ? inc : a.add || []), d.id] } } } });
    render(); toast(d.v === 'add' ? 'นับเพิ่มให้แล้ว' : 'ใช้ยอดเดิม', [{ op: 'bank', bank: old }]);
  },
  'auto-ok': d => { set('autoSeen', [...get('autoSeen', []), d.id].slice(-60)); render(); },
  'auto-no': d => { const t = S.tx.find(x => x.id === d.id); set('autoNo', [...get('autoNo', []), t.id].slice(-60)); commit({ op: 'txdel', id: t.id }); render(); toast('เอาออกแล้ว บิลกลับเป็นยังไม่จ่าย', [{ op: 'tx', row: t }]); },
  'goal-in': () => openDraft({ type: 'เก็บ', goal: V.goal.id }),
  'goal-out': () => openDraft({ type: 'เก็บ', goal: V.goal.id, out: true }),
  'goal-del': () => { const g = S.goals.find(x => x.id === V.goal.id); commit({ op: 'goaldel', id: g.id }); go('savings'); toast('ลบเป้าแล้ว', [{ op: 'goal', row: g }]); },
  'fixed-add': () => {
    const name = $('#fq-name').value.trim(), a = money($('#fq-amount').value), has = n => catsOf('จ่าย').find(c => c.name === n)?.name;
    if (!name) { $('#fq-name').focus(); return toast('ใส่หัวข้อก่อน'); }
    if (!(a > 0)) { $('#fq-amount').focus(); return toast('ใส่จำนวนเงินเป็นตัวเลข'); }
    const cat = guessCat(name, true) || has('อื่น ๆ') || catsOf('จ่าย')[0]?.name || '';
    commit({ op: 'fixed', row: { id: fixedId(V.fq?.month), name, amount: a, day: null, cat, slip: '', order: S.fixed.length + 1 } });
    const fm = V.fq?.month; V.fq = fm ? { month: fm } : null; if (fm && fm !== thisMonth()) toast(`เพิ่มแล้ว ${whenText(fm)}`);
    document.activeElement?.blur?.(); render(); $('#fq-name').focus({ preventScroll: true });
  },
  bm: d => { const m = addMonth(billView(), +d.v); V.bm = m === curRound() ? null : m; render(); },
  'mo-open': () => { V.fq = { ...V.fq, open: !V.fq?.open }; render(); },
  'mo-mode': d => {
    const o = V[d.k] = V[d.k] || {}, v = o.month || '', first = v.replace('>', '').split('+')[0];
    o.month = d.v === 'all' ? '' : d.v === 'from' ? (v[0] === '>' ? v : '>' + (first || addMonth(thisMonth(), 1))) : v && v[0] !== '>' ? v : first || thisMonth(); render();
  },
  'mo-tick': d => {
    const o = V[d.k], v = o.month; if (v[0] === '>') { o.month = '>' + d.v; return render(); }
    const on = v.split('+'), next = on.includes(d.v) ? on.filter(m => m !== d.v) : [...on, d.v].sort();
    if (!next.length) return toast('ต้องเลือกอย่างน้อย 1 เดือน'); o.month = next.join('+'); render();
  },
  sb: d => { V.sb = { ...V.sb, [d.id]: d.v }; render(); },
  'old-pick': d => { V.oldPick = { ...V.oldPick, [d.id]: !!d.v }; render(); },
  'old-no': () => { set('oldNo', [...get('oldNo', []), ...oldBills().map(x => x.t.id)].slice(-100)); render(); toast('จะไม่ถามอีก'); },
  'old-yes': () => {
    const ops = [], undo = [], xs = oldBills().filter(x => x.on);
    xs.forEach(({ t, g }) => { const x = tieOps(t, g.f, g.r, true); ops.push(...x.ops, { op: 'tx', row: withCat({ ...t, note: 'bill:' + g.f.id }, g.f) }); undo.push({ op: 'txdel', id: t.id }, ...x.undo); });
    commit(...ops); render(); toast(`ใช้ยอดจริงแล้ว ${xs.length} บิล`, undo);
  },
  'ask-yes': d => {
    const t = S.tx.find(x => x.id === d.id), r = fixedStatus(roundOn(t.date)).rows.find(x => x.f.id === d.v); if (!r) return render();
    const x = tieOps(t, r.f, r, true); commit(...x.ops, { op: 'tx', row: withCat({ ...t, note: 'bill:' + d.v }, r.f) }); if (V.page === 'billPick') go('fixed'); else render();
    toast(`บิล${r.f.name}จ่ายแล้ว ${num(t.amount)}`, [{ op: 'tx', row: t }, ...x.undo]);
  },
  'ask-no': d => { const t = S.tx.find(x => x.id === d.id); commit({ op: 'tx', row: { ...t, note: 'bill:-' } }); render(); toast('จะไม่ถามรายการนี้อีก', [{ op: 'tx', row: t }]); },
  'bp-tx': d => ACT['ask-yes']({ id: d.id, v: V.bp }),
  'bp-slip': d => { V.sb = { ...V.sb, [d.id]: V.bp }; const s = S.slips.find(x => x.id === d.id); cameFrom.slips = 'fixed'; confirmSlips([s]); go('fixed'); },
  'bp-none': () => { const f = S.fixed.find(x => x.id === V.bp); V.page = 'fixed'; payByHand(f); },
  'card-add': () => openDraft({ type: 'จ่าย', bank: 'CARD' }),
  'inst-new': () => { V.di = { id: '', name: '', pay: '', n: '', k: '', price: '' }; go('instEdit'); },
  'inst-edit': d => { const x = insts().find(i => i.id === d.id); V.di = { id: x.id, name: x.name, pay: String(x.pay), n: String(x.n), k: String(instDone(x)), price: String(x.price || '') }; go('instEdit'); },
  'inst-save': () => {
    const d = V.di, pay = money(d.pay), n = +d.n, k = +(d.k || 0), price = money(d.price);
    if (!d.name.trim()) return toast('ใส่ชื่อของที่ผ่อนก่อน');
    if (!(pay > 0)) return toast('ใส่ค่างวดต่อเดือน');
    if (!Number.isInteger(n) || n < 1 || n > 120) return toast('ใส่จำนวนงวดทั้งหมด 1 ถึง 120');
    if (!Number.isInteger(k) || k < 0 || k > n) return toast('งวดที่จ่ายแล้วต้องไม่เกินงวดทั้งหมด');
    if (Number.isNaN(price)) return toast('ใส่ราคาเป็นตัวเลข');
    const old = insts().find(x => x.id === d.id), row = { id: d.id || uid('i'), name: d.name.trim(), pay, n, from: old && old.n === n && instDone(old) === k ? old.from : addMonth(nextCard(), -k), price: price || 0 };
    commit({ op: 'plan', plan: { ...S.plan, inst: old ? insts().map(x => x.id === row.id ? row : x) : [...insts(), row] } }); go('inst'); toast('บันทึกแล้ว');
  },
  'inst-del': () => { const plan = S.plan; commit({ op: 'plan', plan: { ...plan, inst: insts().filter(x => x.id !== V.di.id) } }); go('inst'); toast('ลบแล้ว', [{ op: 'plan', plan }]); },
  'debt-open': d => { V.debt = d.id; V.dx = ''; go('debt'); },
  'debt-new': d => { const f = S.fixed.find(x => x.id === d.id); V.dd = { id: '', name: f?.name || '', kind: f ? debtKind(f.name) : 'loan', full: '', left: '', rate: '', pay: f ? String(f.amount) : '', bill: f?.id || '' }; go('debtEdit'); },
  'debt-edit': () => { const d = debts().find(x => x.id === V.debt), left = round(debtNow(d).left + (d.kind === 'card' ? instPay(nextCard()) : 0)); V.dd = { ...d, full: String(d.full || ''), left: String(left), was: left, rate: String(d.rate), pay: String(d.pay) }; go('debtEdit'); },
  'dd-kind': d => { V.dd.kind = d.v; render(); },
  'debt-save': () => {
    const d = V.dd, n = k => money(d[k]), rate = String(d.rate).replace('%', '').trim(), old = debts().find(x => x.id === d.id), left = n('left'), full = n('full');
    if (!d.name.trim()) return toast('ใส่ชื่อก่อน');
    if (left === null || Number.isNaN(left)) return toast('ใส่ยอดคงเหลือเป็นตัวเลข');
    if (Number.isNaN(full)) return toast('ใส่ยอดเต็มเป็นตัวเลข');
    if (d.kind !== 'card' && full && full < left) return toast('ยอดเต็มต้องไม่น้อยกว่ายอดคงเหลือ');
    if (!/^\d{1,2}(\.\d{1,4})?$/.test(rate)) return toast('ใส่ดอกเบี้ยเป็นตัวเลข เช่น 6.5');
    if (!(n('pay') > 0)) return toast('ใส่ยอดที่จ่ายต่อเดือน');
    if (d.kind !== 'card' && d.start && d.end && d.end <= d.start) return toast('วันสิ้นสุดต้องอยู่หลังวันเริ่มสัญญา');
    const keep = old && left === d.was && old.bill === d.bill, row = { id: d.id || uid('d'), name: d.name.trim(), kind: d.kind, full: full || (d.kind === 'card' ? 0 : left), left: keep ? old.left : left, at: keep ? old.at : now(), rate: Number(rate), pay: n('pay'), bill: d.bill, start: d.kind === 'card' ? '' : d.start || '', end: d.kind === 'card' ? '' : d.end || '' };
    commit({ op: 'plan', plan: { ...S.plan, debts: old ? debts().map(x => x.id === row.id ? row : x) : [...debts(), row] } });
    V.debt = row.id; V.dx = ''; go('debt'); toast('บันทึกแล้ว');
  },
  'debt-del': () => { const plan = S.plan; commit({ op: 'plan', plan: { ...plan, debts: debts().filter(x => x.id !== V.dd.id) } }); go('debts'); toast('ลบแล้ว', [{ op: 'plan', plan }]); },
  'fixed-edit': d => { const f = S.fixed.find(x => x.id === d.id); V.fx = { ...f, month: whenOf(f), amount: String(f.amount || ''), day: f.day || '', slip: f.slip || '' }; go('fixedEdit'); },
  'fx-cat': d => { V.fx.cat = d.v; document.querySelectorAll('[data-act=fx-cat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === d.v)); },
  'fx-save': () => {
    const f = V.fx, a = money(f.amount);
    if (!f.name.trim()) return toast('ใส่ชื่อรายการก่อน'); if (!(a > 0)) return toast('ใส่ยอดเป็นตัวเลข');
    if (f.auto && !Number(f.day)) return toast('เลือกวันที่หักก่อน'); if (f.auto && get('url', '') && !S.autoV) return toast('ตัวกลางยังไม่รองรับ รอสักครู่แล้วลองใหม่');
    const old = S.fixed.find(x => x.id === f.id), moved = old && whenOf(old) !== (f.month || '');
    if (moved) { // เปลี่ยนเดือน = รหัสใหม่ ย้ายรายการที่จ่ายแล้วตามไปด้วย
      const id = fixedId(f.month); commit({ op: 'fixeddel', id: f.id }, ...S.tx.filter(t => t.note === 'bill:' + f.id).map(t => ({ op: 'tx', row: { ...t, note: 'bill:' + id } }))); f.id = id;
    }
    commit({ op: 'fixed', row: { id: f.id, name: f.name.trim(), amount: a, day: Number(f.day) || null, cat: f.cat, slip: f.slip.trim(), order: f.order || S.fixed.length + 1, auto: f.auto || '' } });
    go('fixed'); toast('บันทึกแล้ว'); autoPay();
  },
  'fx-del': () => { const f = S.fixed.find(x => x.id === V.fx.id); commit({ op: 'fixeddel', id: f.id }); go('fixed'); toast('ลบแล้ว', [{ op: 'fixed', row: f }]); },
  'fixed-pay': d => {
    const f = S.fixed.find(x => x.id === d.id), c = billChoices(f, curRound());
    if (!c.txs.length && !c.slips.length) return payByHand(f);
    V.bp = f.id; go('billPick');
  },
  'bank-all': () => { V.allBanks = true; render(); },
  'bank-edit': d => { V.bk = { id: d.v, bal: '' }; go('bankEdit'); },
  'bank-save': () => {
    const n = money(V.bk.bal), b = V.bk.id;
    if (n === null || Number.isNaN(n)) return toast('ใส่ยอดเป็นตัวเลข');
    const at = now(), from = minBefore(at, 5), near = x => x.date >= from && x.date <= at;
    commit({ op: 'bank', bank: { ...S.bank, acc: { ...S.bank.acc, [b]: { bal: n, at, inc: [...S.tx.filter(near).map(t => t.id), ...S.slips.filter(near).map(s => 't-' + s.id)].slice(-30) } } } });
    go('banks'); toast(`ตั้งยอด ${BANKS[b][1]} แล้ว`);
  },
  'bank-del': () => {
    const old = S.bank, acc = { ...old.acc }, b = V.bk.id; delete acc[b];
    commit({ op: 'bank', bank: { acc, pp: old.pp === b ? '' : old.pp, sv: old.sv === b ? '' : old.sv || '' } }); go('banks'); toast('เอาออกแล้ว', [{ op: 'bank', bank: old }]);
  },
  'bank-self': () => { const xs = selfPaid().map(t => ({ ...t })); commit(...xs.map(t => ({ op: 'tx', row: { ...t, type: 'ย้ายเงิน', cat: '' } }))); render(); toast(`เปลี่ยนแล้ว ${xs.length} รายการ`, xs.map(row => ({ op: 'tx', row }))); },
  'pay-save': d => {
    const a = money(V.payAmt ?? String(payFor(d.v))), p = S.plan, cs = catsOf('รับ').map(c => c.name);
    if (!(a > 0)) return toast('ใส่ยอดเงินเดือนเป็นตัวเลข');
    commit({ op: 'tx', row: { id: 'pay-' + d.v, date: payDate(d.v), type: 'รับ', amount: a, cat: cs.includes('เงินเดือน') ? 'เงินเดือน' : cs[0] || '', name: 'เงินเดือน', goal: '', src: 'จดเอง', ref: '', note: '', bank: p.bank ? '>' + p.bank : '' } });
    V.payAmt = undefined; document.activeElement?.blur(); render(); toast(`บันทึกเงินเดือน ${num(a)} แล้ว`, [{ op: 'txdel', id: 'pay-' + d.v }]);
  },
  'pay-skip': d => { const old = { ...S.plan }; commit({ op: 'plan', plan: { ...old, skip: d.v } }); render(); toast('ข้ามเงินเดือนเดือนนี้แล้ว', [{ op: 'plan', plan: old }]); },
  'ca-route': d => { set('canada', { ...get('canada', {}), route: d.v }); render(); },
  'ca-goal': () => { const r = canadaPlan(); commit({ op: 'goal', row: { id: 'g-canada', name: r.g?.name || 'ไปแคนาดา', target: r.target, order: r.g?.order || S.goals.length + 1 } }); render(); toast(r.g ? 'เปลี่ยนเป้าแล้ว' : 'สร้างเป้าแล้ว ดูได้ที่หน้าเงินเก็บ'); },
  'safe-goal': () => { const g = S.goals.find(x => x.id === 'g-safe'), r = safePlan(); commit({ op: 'goal', row: { id: 'g-safe', name: g?.name || 'สำรองโดน Layoff', target: r.target, order: g?.order || S.goals.length + 1 } }); render(); toast(g ? 'อัปเดตเป้าแล้ว' : 'สร้างเป้าแล้ว ดูได้ที่หน้าเงินเก็บ'); },
  'dup-del': d => { const t = S.tx.find(x => x.id === d.id); commit({ op: 'txdel', id: t.id }); render(); toast('ลบอันที่ซ้ำแล้ว', [{ op: 'tx', row: t }]); },
  'dup-ok': d => { set('notdup', [...get('notdup', []), d.id].slice(-200)); render(); },
  theme: d => { set('theme', d.v); theme(); render(); },
  connect: async () => {
    const url = $('#c-url').value.trim(), key = $('#c-key').value.trim(), msg = t => { const e = $('#c-msg'); if (e) e.textContent = t; };
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return msg('ลิงก์ต้องขึ้นต้นด้วย https://script.google.com/macros/s/ และลงท้ายด้วย /exec');
    if (!key) return msg('ใส่รหัสเชื่อมต่อก่อน');
    msg('กำลังตรวจสอบ');
    let r; try { r = await call(url, { key, action: 'sync', ops: [] }); } catch { r = { ok: false, error: 'offline' }; }
    if (!r.ok) return msg(r.error === 'offline' ? 'ติดต่อตัวกลางไม่ได้ ตรวจลิงก์และสัญญาณเน็ต' : errText(r));
    set('url', url); set('key', key); navigator.storage?.persist?.().catch(() => {}); sync.error = ''; go(backTo('connect', 'settings')); toast('เชื่อมต่อแล้ว'); pull();
  },
  disconnect: () => { if (confirm(queue.length ? `มี ${queue.length} รายการที่ยังไม่ได้ส่งขึ้น Google Sheet และจะหายไป เลิกเชื่อมเลยไหม` : 'ลบรหัสและสำเนาข้อมูลออกจากเครื่องนี้ไหม')) { wipe(); go('home'); } },
  copy: async d => { try { await navigator.clipboard.writeText(get(d.v, '')); toast('คัดลอกแล้ว'); } catch { toast('คัดลอกไม่ได้ ลองเปิดผ่าน Safari'); } },
  'me-save': () => { commit({ op: 'me', names: $('#me').value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 10) }); go(backTo('me', 'settings')); toast('บันทึกชื่อแล้ว'); },
  'budget-save': () => {
    const cs = catsOf('จ่าย'), vals = [...document.querySelectorAll('[data-budget]')].map(e => money(e.value));
    if (vals.some(Number.isNaN)) return toast('งบต้องเป็นตัวเลข');
    const ops = cs.map((c, i) => ({ c, b: vals[i] || null })).filter(x => (x.c.budget || null) !== x.b).map(x => ({ op: 'cat', row: { type: 'จ่าย', name: x.c.name, budget: x.b } }));
    if (ops.length) commit(...ops); go(backTo('budget', 'settings')); toast('บันทึกงบแล้ว');
  },
  'cat-type': d => { V.catType = d.v; document.querySelectorAll('[data-act=cat-type]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === d.v)); },
  'cat-add': () => {
    const type = V.catType || 'จ่าย', name = $('#newcat').value.trim();
    if (!name) return toast('ใส่ชื่อหมวดก่อน'); if (catsOf(type).some(c => c.name === name || catLabel(c.name, type) === name)) return toast('มีหมวดนี้อยู่แล้ว');
    commit({ op: 'cat', row: { type, name, budget: null, order: catsOf(type).length + 1 } }); render(); toast(`เพิ่มหมวด ${name} แล้ว`);
  },
  'pin-on': () => { pin = { v: '', first: '', msg: '' }; go('pin'); },
  'pin-cancel': () => go('settings'),
  'pin-off': () => { if (confirm('ปิด PIN ไหม')) { del('pin'); render(); } },
  pin: d => pinKey(d.v),
  'pin-forgot': () => { if (confirm(`ต้องลบรหัสเชื่อมต่อและสำเนาข้อมูลออกจากเครื่องนี้ แล้วเชื่อม Google Drive ใหม่${queue.length ? ` มี ${queue.length} รายการที่ยังไม่ได้ส่งและจะหายไป` : ''} ทำต่อไหม`)) { wipe(); del('pin'); del('fails'); locked = false; pin = { v: '', first: '', msg: '' }; go('home'); } }
};
function wipe() { ['url', 'key', 'cache', 'queue'].forEach(del); S = blank(); queue = []; sync.error = ''; }

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act],[data-go]');
  if (!b || (locked && !/^pin|^reload/.test(b.dataset.act || ''))) return;
  if (b.dataset.go) {
    // จำว่าเปิดมาจากหน้าไหน ปิดแล้วจะได้กลับไปหน้านั้น
    if (!b.classList.contains('back')) cameFrom[b.dataset.go] = V.page;
    go(b.dataset.go);
  } else ACT[b.dataset.act](b.dataset);
});
/* ลากลงจากบนสุดของหน้าย่อยเพื่อปิด เหมือนหน้าต่างทั่วไปบน iPhone */
let drag = null, closed = null;
document.addEventListener('touchstart', e => {
  const el = $('.sheet');
  drag = el && !locked && e.touches.length === 1 && scrollY <= 0 && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) ? { el, x: e.touches[0].clientX, y: e.touches[0].clientY, d: 0, t: Date.now(), on: false } : null;
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!drag) return;
  const dx = e.touches[0].clientX - drag.x, dy = e.touches[0].clientY - drag.y;
  if (!drag.on) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    if (dy <= 0 || Math.abs(dx) > dy || !drag.el.isConnected) { drag = null; return; }
    drag.on = true; drag.el.style.transition = 'none'; document.activeElement?.blur?.();
  }
  e.preventDefault();
  drag.d = Math.max(0, dy);
  drag.el.style.transform = `translateY(${drag.d}px)`; drag.el.style.opacity = 1 - Math.min(drag.d / 700, .5);
}, { passive: false });
function endDrag(e) {
  const g = drag; drag = null;
  if (!g?.on) return;
  const fast = g.d > 50 && g.d / (Date.now() - g.t) > .6, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  g.el.style.transition = still ? 'none' : 'transform .2s ease-out, opacity .2s';
  if (e.type === 'touchcancel' || !(g.d > 130 || fast) || !g.el.isConnected) { g.el.style.transform = ''; g.el.style.opacity = ''; return; }
  g.el.style.transform = 'translateY(100%)'; g.el.style.opacity = 0;
  setTimeout(() => {
    if (!g.el.isConnected) return;
    const d = V.page === 'add' && Number(V.draft.v) > 0 && !V.draft.id && !V.draft.slip ? V.draft : null;
    g.el.querySelector('.back')?.click();
    if (d) { closed = d; toast('ปิดโดยไม่ได้บันทึก', null, 'reopen'); }
  }, still ? 0 : 180);
}
document.addEventListener('touchend', endDrag);
document.addEventListener('touchcancel', endDrag);
document.addEventListener('input', e => {
  const k = e.target.dataset.input, v = e.target.value;
  if (k === 'q') { V.q = v; $('#rows').innerHTML = listRows(); }
  else if (k === 'name') V.draft.name = v;
  else if (k === 'date') V.draft.date = v.replace('T', ' ').slice(0, 16);
  else if (k?.startsWith('fq-')) V.fq = { ...V.fq, [k.slice(3)]: v };
  else if (k?.startsWith('fx-')) V.fx[k.slice(3)] = v;
  else if (k?.startsWith('dd-')) V.dd[k.slice(3)] = v;
  else if (k?.startsWith('di-')) V.di[k.slice(3)] = v;
  else if (k === 'debt-x') { V.dx = v; $('#debt-try').innerHTML = debtTry(); }
  else if (k === 'bk-bal') V.bk.bal = v;
  else if (k === 'pay-amt') V.payAmt = v;
  else if (k?.startsWith('plan-')) { readPlan(); if ($('#plan')) $('#plan').innerHTML = planResult(); if ($('#pay-note')) $('#pay-note').textContent = payNote(); }
  else if (k === 'goalName') V.goal.name = v;
  else if (k === 'goalTarget') V.goal.target = v;
});
document.addEventListener('change', e => { if (e.target.dataset.input?.startsWith('plan-')) { readPlan(); commit({ op: 'plan', plan: { ...S.plan } }); } const c = e.target.dataset.change; if (c?.startsWith('ca-')) {
    const k = c.slice(3), t = e.target.value.trim(), v = t === '' ? null : money(t), o = { ...get('canada', {}) };
    if (v !== null && !(v >= 0)) { toast('ใส่ยอดเป็นตัวเลข'); return render(); }
    if (!v) delete o[k]; else o[k] = v;
    set('canada', o); e.target.blur(); render();
  } else if (c?.startsWith('safe-')) {
    const k = c.slice(5), t = e.target.value.trim(), v = t === '' ? null : money(t), safe = { ...S.plan.safe };
    if (v !== null && !(v >= 0)) { toast('ใส่ยอดเป็นตัวเลข'); return render(); }
    if (v === null) delete safe[k]; else safe[k] = v;
    commit({ op: 'plan', plan: { ...S.plan, safe } }); e.target.blur(); render();
  } else if (c === 'pay-of') {
    const v = e.target.value.trim(), a = money(v), k = e.target.dataset.v, pays = { ...S.plan.pays };
    if (v && (a === null || Number.isNaN(a) || a < 0)) { toast('ใส่เงินเดือนเป็นตัวเลข'); return render(); }
    if (!v || a === S.plan.income) delete pays[k]; else pays[k] = a;
    commit({ op: 'plan', plan: { ...S.plan, pays } }); e.target.blur(); render(); toast(`บันทึกเงินเดือน${MF[+k.slice(5) - 1]}แล้ว`);
  } if (c === 'card-cut') { commit({ op: 'plan', plan: { ...S.plan, cut: Number(e.target.value) || 0 } }); render(); }
  if (c === 'pay-day' || c === 'pay-bank') { const v = e.target.value, p = { ...S.plan }; if (c === 'pay-bank') p.bank = v; else { p.day = Number(v) || 0; p.from = p.from || thisMonth(); } const paid = S.tx.find(t => t.id === 'pay-' + thisMonth()); commit({ op: 'plan', plan: p }, ...(c === 'pay-bank' && paid ? [{ op: 'tx', row: { ...paid, bank: v ? '>' + v : '' } }] : [])); e.target.blur(); render(); } if (c === 'bank-sv') { commit({ op: 'bank', bank: { ...S.bank, sv: e.target.value } }); e.target.blur(); render(); toast(e.target.value ? 'ตั้งเป็นบัญชีเงินเก็บแล้ว' : 'เลิกใช้บัญชีเงินเก็บแล้ว'); } if (c === 'bank-pp') { commit({ op: 'bank', bank: { ...S.bank, pp: e.target.value } }); e.target.blur(); render(); } else if (c === 'bank-from' || c === 'bank-to') { const p = String(V.draft.bank || '').split('>'); p[c === 'bank-to' ? 1 : 0] = e.target.value; V.draft.bank = (p[0] || '') + (p[1] ? '>' + p[1] : ''); } if (c === 'slip-bill') { V.sb = { ...V.sb, [e.target.dataset.id]: e.target.value }; e.target.blur(); render(); } if (c === 'draft-bill') { V.draft.note = 'bill:' + e.target.value; V.draft.tied = true; } if (e.target.dataset.change === 'month') { V.month = e.target.value; render(); } });
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing) return;
  if (e.target.id === 'fq-name') $('#fq-amount').focus(); else if (e.target.id === 'fq-amount') ACT['fixed-add']();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (get('pin', null) && Date.now() - hiddenAt > 60000) { locked = true; pin = { v: '', first: '', msg: '' }; render(true); }
  else wake();
});
addEventListener('pageshow', wake);
addEventListener('focus', wake);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
addEventListener('online', () => { if (!locked) pull(); });
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1')) {
  const sw = navigator.serviceWorker, had = !!sw.controller;
  sw.register('sw.js').then(r => { swReg = r; setTimeout(checkVersion, 2500); });
  sw.addEventListener('message', e => {
    if (e.data === 'new-version') foundNew();
    if (asked) { asked = false; if (e.data === 'same') toast(`เป็นเวอร์ชันล่าสุดแล้ว (${VERSION})`); if (e.data === 'failed') toast('ตรวจไม่ได้ ลองใหม่เมื่อต่อเน็ต'); }
  });
  sw.addEventListener('controllerchange', () => { if (had) foundNew(); });
  setInterval(() => { if (!document.hidden) checkVersion(); }, 300000);
}
// โหลดฟอนต์ทีหลัง ไม่ให้หน้าจอรอ
document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Anuphan:wght@400;500;600;700&display=swap' }));

if (get('key', '')) navigator.storage?.persist?.().catch(() => {}); // ขอให้เครื่องไม่ล้างรหัสและสำเนาข้อมูลเอง
theme(); render(); if (!locked) pull();
