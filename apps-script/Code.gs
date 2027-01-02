/**
 * ตัวกลางระหว่างแอป คำสั่งลัดบน iPhone และ Google Sheet
 * วางไฟล์นี้ใน ส่วนขยาย > Apps Script ของ Google Sheet ที่เก็บข้อมูล
 * แล้วเรียก setup หนึ่งครั้งเพื่อสร้างรหัสเชื่อมต่อ (ดูวิธีใน README)
 *
 * สิทธิ์อยู่ใน appsscript.json: ชีตไฟล์นี้ และไฟล์ใน Drive ที่สคริปต์นี้สร้างเองเท่านั้น
 * @OnlyCurrentDoc
 */

var TABS = {
  tx: { name: 'รายการ', cols: { id: 'รหัส', date: 'วันเวลา', type: 'ประเภท', amount: 'จำนวนเงิน', cat: 'หมวด', name: 'ชื่อร้าน', goal: 'เป้าเงินเก็บ', src: 'ที่มา', ref: 'เลขอ้างอิงสลิป', note: 'หมายเหตุ', at: 'แก้ไขล่าสุด', del: 'ลบแล้ว', bank: 'ธนาคาร' } },
  slip: { name: 'สลิปรอตรวจ', cols: { id: 'รหัส', at: 'รับเข้าเมื่อ', date: 'วันเวลาในสลิป', type: 'ประเภท', amount: 'จำนวนเงิน', from: 'ผู้โอน', to: 'ผู้รับ', cat: 'หมวดที่เดา', ref: 'เลขอ้างอิงสลิป', text: 'ข้อความที่อ่านได้', status: 'สถานะ', bank: 'ธนาคาร' } },
  goal: { name: 'เป้าเงินเก็บ', cols: { id: 'รหัส', name: 'ชื่อเป้า', target: 'ยอดเป้าหมาย', order: 'ลำดับ', closed: 'ปิดแล้ว' } },
  cat: { name: 'หมวดและงบ', cols: { type: 'ประเภท', name: 'หมวด', budget: 'งบต่อเดือน', order: 'ลำดับ', label: 'ชื่อที่แสดง' } },
  shop: { name: 'ร้านที่จำไว้', cols: { name: 'ชื่อร้าน', type: 'ประเภท', cat: 'หมวด', at: 'ใช้ล่าสุด' } },
  fixed: { name: 'รายจ่ายประจำ', create: true, cols: { id: 'รหัส', name: 'รายการ', amount: 'จำนวนเงิน', day: 'วันที่จ่าย', cat: 'หมวด', slip: 'ชื่อในสลิป', order: 'ลำดับ', closed: 'ปิดแล้ว', auto: 'หักอัตโนมัติ' } }
};
var DATE_COLS = { date: 1, at: 1 };
var NUM_COLS = { amount: 1, target: 1, budget: 1, order: 1, day: 1 };
var LATER = { bank: 1, auto: 1, label: 1 }; // คอลัมน์ที่เพิ่มทีหลัง ถ้าชีตยังไม่มีจะเติมให้
var WAIT = 'รอตรวจ';
var TZ = 'Asia/Bangkok';
var START = '2027-01-01'; // ไม่เก็บสลิปก่อนวันนี้ (1 ม.ค. 2570)
var BILL_FROM = '2026-12-30'; // ยกเว้นบิลประจำ: รอบแรกเริ่มวันเงินเดือนเดือนธันวาคม
var PARSER = '10'; // เพิ่มเลขเมื่อปรับตัวอ่านสลิป แล้วสลิปที่รอตรวจจะถูกอ่านใหม่เอง

/* ---------- ตั้งค่าครั้งแรก ---------- */

function setup() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('KEY')) p.setProperty('KEY', randomKey_());
  Object.keys(TABS).forEach(function (k) { open_(k); });
  Logger.log('รหัสเชื่อมต่อของคุณ: ' + p.getProperty('KEY'));
}

/** เรียกเมื่อสงสัยว่ารหัสหลุด รหัสเก่าจะใช้ไม่ได้ทันที */
function newKey() {
  PropertiesService.getScriptProperties().setProperty('KEY', randomKey_());
  setup();
}

function randomKey_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
}

/* ---------- รับคำขอ ---------- */

function doGet() {
  return json_({ ok: true, app: 'money-app' });
}

function doPost(e) {
  var req;
  try { req = tidy_(JSON.parse(e.postData.contents)); } catch (err) { return json_({ ok: false, error: 'bad_request' }); }
  var key = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!key || !req || req.key !== key) return json_({ ok: false, error: 'bad_key' });
  if (req.action === 'hub') return json_({ ok: true, hub: hub_(req.goalpct) });
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json_({ ok: false, error: 'busy' });
  try {
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty('PARSER') !== PARSER) { reread_(); props.setProperty('PARSER', PARSER); }
    if (req.action === 'slip') return json_(addSlip_(String(req.text || '')));
    if (req.action === 'notice') return json_(addNotice_(req.bank, String(req.text || '')));
    if (req.action === 'sync') {
      (req.ops || []).forEach(applyOp_);
      return json_({ ok: true, state: state_() });
    }
    return json_({ ok: false, error: 'unknown_action' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server', message: String(err && err.message || err) });
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

/** คีย์บอร์ดมือถือชอบเติมเว้นวรรคหรือตัวพิมพ์ใหญ่ให้ช่องในคำสั่งลัด */
function tidy_(o) {
  var r = {};
  Object.keys(o || {}).forEach(function (k) { r[k.trim().toLowerCase()] = o[k]; });
  if (typeof r.key === 'string') r.key = r.key.trim();
  if (typeof r.action === 'string') r.action = r.action.trim().toLowerCase();
  return r;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- แลกสรุปกับแอปอื่นผ่าน Drive ---------- */

/** ส่งออกเฉพาะเปอร์เซ็นต์ ไม่มียอดเงิน แล้วอ่านสรุปรวม พลาดคืน null ไม่ให้กระทบงานหลัก */
function hub_(pct) {
  try {
    var out = { v: 1, at: new Date().toISOString() };
    if (typeof pct === 'number' && isFinite(pct)) out.canadaGoalPct = Math.max(0, Math.min(100, Math.floor(pct)));
    hubFile_('hub_money-app.json', JSON.stringify(out));
    var x = Drive.Files.get(hubFile_('hub_in_money-app.json'), { alt: 'media' });
    if (x && x.getDataAsString) x = x.getDataAsString();
    return typeof x === 'string' ? JSON.parse(x) : x || null;
  } catch (err) { console.error(err); return null; }
}

/** รหัสไฟล์ชื่อนี้ที่สคริปต์สร้างไว้ ยังไม่มีก็สร้าง มี text ก็เขียนทับ */
function hubFile_(name, text) {
  var f = (Drive.Files.list({ q: "name = '" + name + "' and 'me' in owners and trashed = false", orderBy: 'modifiedTime desc', pageSize: 1, fields: 'files(id)' }).files || [])[0];
  var blob = Utilities.newBlob(text || '{}', 'application/json', name);
  if (!f) return Drive.Files.create({ name: name, mimeType: 'application/json' }, blob).id;
  if (text) Drive.Files.update({}, f.id, blob);
  return f.id;
}

/** เปิดในหน้าแก้โค้ดแล้วกด Run หนึ่งครั้ง เพื่ออนุญาตสิทธิ์และสร้างไฟล์ ต้องทำก่อน Deploy */
function setupHub() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL); // เคยอนุญาตไม่ครบช่อง จะขึ้นหน้าขอใหม่
  Logger.log(hub_(null) ? 'พร้อมแล้ว' : 'ยังไม่สำเร็จ ดูข้อผิดพลาดด้านบน');
}

/* ---------- อ่านและเขียนชีต ---------- */

function open_(k) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), t = TABS[k];
  if (ss.getSpreadsheetTimeZone() !== TZ) ss.setSpreadsheetTimeZone(TZ);
  var sh = ss.getSheetByName(t.name);
  if (!sh && t.create) {
    sh = ss.insertSheet(t.name, ss.getNumSheets());
    var names = Object.keys(t.cols).map(function (c) { return t.cols[c]; });
    sh.getRange(1, 1, 1, names.length).setValues([names]).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#17304F');
    sh.setFrozenRows(1);
  }
  if (!sh) throw new Error('ไม่พบแท็บ "' + t.name + '"');
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  var at = {};
  Object.keys(t.cols).forEach(function (c) {
    at[c] = head.indexOf(t.cols[c]);
    if (at[c] < 0 && LATER[c]) {
      at[c] = head.length;
      if (sh.getMaxColumns() <= head.length) sh.insertColumnAfter(sh.getMaxColumns());
      sh.getRange(1, head.length + 1, 1, 1).setValues([[t.cols[c]]]).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#17304F');
      head.push(t.cols[c]);
    }
    if (at[c] < 0) throw new Error('แท็บ "' + t.name + '" ไม่มีคอลัมน์ "' + t.cols[c] + '"');
  });
  return { sh: sh, at: at, width: head.length, tz: TZ };
}

function read_(k) {
  var o = open_(k), n = o.sh.getLastRow() - 1;
  if (n < 1) return [];
  return o.sh.getRange(2, 1, n, o.width).getValues().map(function (v, i) {
    var r = { _row: i + 2 };
    Object.keys(o.at).forEach(function (c) {
      var x = v[o.at[c]];
      if (x instanceof Date) x = Utilities.formatDate(x, o.tz, 'yyyy-MM-dd HH:mm');
      r[c] = NUM_COLS[c] ? (x === '' ? null : Number(x)) : String(x);
    });
    return r;
  });
}

/** เขียนเฉพาะช่องที่ส่งมา ช่องอื่นคงเดิม ถ้าไม่เจอแถวเดิมจะเพิ่มแถวใหม่ */
function put_(k, row, match) {
  var o = open_(k), found = read_(k).filter(match)[0];
  var r = found ? found._row : Math.max(o.sh.getLastRow(), 1) + 1;
  if (r > o.sh.getMaxRows()) o.sh.insertRowsAfter(o.sh.getMaxRows(), 50);
  var range = o.sh.getRange(r, 1, 1, o.width), vals = range.getValues(), fmts = range.getNumberFormats();
  Object.keys(o.at).forEach(function (c) {
    var k = o.at[c], v = row[c];
    fmts[0][k] = c === 'order' || c === 'day' ? '0' : NUM_COLS[c] ? '#,##0.00' : DATE_COLS[c] ? 'yyyy-mm-dd hh:mm' : '@';
    if (!(c in row)) return;
    if (NUM_COLS[c]) v = v === null || v === '' || !isFinite(v) ? '' : Number(v);
    else if (DATE_COLS[c]) v = /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(v) ? Utilities.parseDate(v, o.tz, 'yyyy-MM-dd HH:mm') : '';
    else {
      v = String(v === null || v === undefined ? '' : v).slice(0, 4000);
      if (/^[=+]/.test(v)) v = ' ' + v; // กันไม่ให้ข้อความกลายเป็นสูตร
    }
    vals[0][k] = v;
  });
  range.setNumberFormats(fmts).setValues(vals); // เขียนทั้งแถวครั้งเดียว เร็วกว่าเขียนทีละช่อง
}

function now_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
}

/** รายการจากสลิปก่อนวันเริ่ม ต้องซ่อนไว้แม้แอปจะส่งซ้ำมาอีก */
function tooOld_(t) { return t.src === 'จากสลิป' && !!t.date && t.date < START && !(t.date >= BILL_FROM && /^bill:[^-]/.test(t.note || '')); }

function byId_(id) { return function (r) { return r.id === id; }; }

function applyOp_(op) {
  var w = op.row || {};
  if (op.op === 'tx' && w.id) { w.at = now_(); w.del = tooOld_(w) ? 'ใช่' : ''; put_('tx', w, byId_(w.id)); }
  else if (op.op === 'txdel' && op.id) { if (read_('tx').some(byId_(op.id))) put_('tx', { del: 'ใช่', at: now_() }, byId_(op.id)); }
  else if (op.op === 'slip' && op.id) { if (read_('slip').some(byId_(op.id))) put_('slip', { status: op.status }, byId_(op.id)); }
  else if (op.op === 'goal' && w.id) { w.closed = ''; put_('goal', w, byId_(w.id)); }
  else if (op.op === 'goaldel' && op.id) { if (read_('goal').some(byId_(op.id))) put_('goal', { closed: 'ใช่' }, byId_(op.id)); }
  else if (op.op === 'fixed' && w.id) { w.closed = ''; put_('fixed', w, byId_(w.id)); }
  else if (op.op === 'fixeddel' && op.id) { if (read_('fixed').some(byId_(op.id))) put_('fixed', { closed: 'ใช่' }, byId_(op.id)); }
  else if (op.op === 'plan') PropertiesService.getScriptProperties().setProperty('PLAN', JSON.stringify(planClean_(op.plan || {})));
  else if (op.op === 'bank') PropertiesService.getScriptProperties().setProperty('BANK', JSON.stringify(bankClean_(op.bank)));
  else if (op.op === 'cat' && w.name) put_('cat', w, function (r) { return r.type === w.type && r.name === w.name; });
  else if (op.op === 'shop' && w.name) { w.at = now_(); put_('shop', w, function (r) { return r.name === w.name && r.type === w.type; }); }
  else if (op.op === 'me') { PropertiesService.getScriptProperties().setProperty('ME', JSON.stringify(op.names || [])); reread_(); }
}

/** ยอดตั้งต้นของแต่ละธนาคาร { acc: { KBANK: { bal, at } }, pp: ธนาคารที่ผูกพร้อมเพย์ } */
function bankClean_(b) {
  var r = { acc: {}, pp: '' }, ok = /^[A-Z]{2,9}$/;
  b = b || {};
  Object.keys(b.acc || {}).forEach(function (k) {
    var a = b.acc[k];
    if (ok.test(k) && a && isFinite(a.bal) && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(a.at)) {
      r.acc[k] = { bal: Number(a.bal), at: a.at };
      // รายการที่เกิดติดกับตอนใส่ยอด: inc ยอดรวมแล้ว, add ยังไม่รวม
      ['inc', 'add'].forEach(function (f) { if (Array.isArray(a[f])) r.acc[k][f] = a[f].filter(function (x) { return /^[\w-]{1,60}$/.test(x); }).slice(-30); });
    }
  });
  if (ok.test(b.pp) && r.acc[b.pp]) r.pp = b.pp;
  if (ok.test(b.sv) && r.acc[b.sv]) r.sv = b.sv; // บัญชีที่ถือว่าเป็นเงินเก็บ
  return r;
}

/** รายได้ เงินเก็บ และเงินเดือนประจำ (day วันที่เข้า, bank ธนาคาร, from เดือนที่เริ่ม, skip เดือนที่ผู้ใช้ลบเอง) */
function planClean_(p) {
  var r = { income: Number(p.income) || 0, save: Number(p.save) || 0 }, d = Math.floor(Number(p.day));
  if (d >= 1 && d <= 31) r.day = d;
  if (/^[A-Z]{2,9}$/.test(p.bank || '')) r.bank = p.bank;
  ['from', 'skip'].forEach(function (k) { if (/^\d{4}-\d\d$/.test(p[k] || '')) r[k] = p[k]; });
  // แผนสำรองตกงาน: days วันที่ได้ค่าชดเชย, sso นับประกันสังคม, live ค่ากินใช้, cut บิลที่หยุดได้, n จำนวนเดือน
  ['days', 'sso', 'live', 'cut', 'n'].forEach(function (k) {
    var v = (p.safe || {})[k];
    if (v !== '' && v !== null && v !== undefined && isFinite(v) && Number(v) >= 0) (r.safe = r.safe || {})[k] = Number(v);
  });
  if (Number(p.cut) >= 1 && Number(p.cut) <= 31) r.cut = Math.floor(Number(p.cut)); // วันตัดรอบบัตรเครดิต
  // ของที่ผ่อนผ่านบัตร: pay ค่างวด, n จำนวนงวด, from เดือนที่งวดแรกอยู่ในบิล, price ราคาเงินสด
  if (Array.isArray(p.inst)) r.inst = p.inst.filter(function (x) { return x && /^[\w-]{1,60}$/.test(x.id) && Number(x.pay) > 0 && Number(x.n) >= 1 && /^\d{4}-\d\d$/.test(x.from); }).slice(0, 30).map(function (x) {
    return { id: x.id, name: String(x.name || '').slice(0, 60), pay: Number(x.pay), n: Math.min(120, Math.floor(Number(x.n))), from: x.from, price: Number(x.price) > 0 ? Number(x.price) : 0 };
  });
  // หนี้สิน: full ยอดเต็ม/วงเงิน, left คงเหลือ ณ เวลา at, rate ดอกเบี้ยต่อปี, pay ผ่อนต่อเดือน, bill รหัสบิลที่ใช้จ่ายหนี้นี้
  if (Array.isArray(p.debts)) r.debts = p.debts.filter(function (d) { return d && /^[\w-]{1,60}$/.test(d.id) && isFinite(d.left) && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(d.at); }).slice(0, 15).map(function (d) {
    var n = function (v) { return isFinite(v) && Number(v) > 0 ? Number(v) : 0; };
    var day = function (v) { return /^\d{4}-\d\d-\d\d$/.test(v || '') ? v : ''; };
    return { start: day(d.start), end: day(d.end), id: d.id, name: String(d.name || '').slice(0, 60), kind: /^(home|card|loan)$/.test(d.kind) ? d.kind : 'loan', full: n(d.full), left: n(d.left), at: d.at, rate: n(d.rate), pay: n(d.pay), bill: /^[\w+-]{1,300}$/.test(d.bill || '') ? d.bill : '' };
  });
  // เงินเดือนเฉพาะเดือนที่ต่างจากปกติ { '2027-02': 58000 }
  Object.keys(p.pays || {}).sort().slice(-24).forEach(function (k) {
    if (/^\d{4}-\d\d$/.test(k) && p.pays[k] !== '' && isFinite(p.pays[k]) && Number(p.pays[k]) >= 0) (r.pays = r.pays || {})[k] = Number(p.pays[k]);
  });
  return r;
}

function me_() {
  return JSON.parse(PropertiesService.getScriptProperties().getProperty('ME') || '[]');
}

function state_() {
  function clean(rows, drop) {
    return rows.map(function (r) { delete r._row; drop.forEach(function (c) { delete r[c]; }); return r; });
  }
  return {
    tx: clean(read_('tx').filter(function (r) { return r.id && !r.del; }), ['del', 'at']),
    slips: clean(read_('slip').filter(function (r) { return r.id && r.status === WAIT; }), ['text', 'status']),
    goals: clean(read_('goal').filter(function (r) { return r.id && !r.closed; }), ['closed']),
    cats: clean(read_('cat').filter(function (r) { return r.name; }), []),
    fixed: clean(read_('fixed').filter(function (r) { return r.id && !r.closed; }), ['closed']),
    hub: typeof Drive === 'undefined' ? 0 : 1, // แลกสรุปกับแอปอื่นได้ไหม
    // สลิปก่อนวันเริ่มที่อาจเป็นบิลของรอบแรก ให้แอปถามก่อนใช้
    old: read_('slip').filter(function (r) { return r.id && r.type === 'จ่าย' && r.amount > 0 && r.date >= BILL_FROM && r.date < START; }).map(function (r) { return { id: r.id, date: r.date, type: r.type, amount: r.amount, from: r.from, to: r.to, cat: r.cat, ref: r.ref, bank: r.bank }; }),
    autoV: 1, // เก็บบิลหักบัญชีอัตโนมัติได้
    planV: 2, // บอกแอปว่าเก็บเงินเดือนรายเดือนได้
    bank: JSON.parse(PropertiesService.getScriptProperties().getProperty('BANK') || 'null'), // null = ยังไม่เคยตั้ง
    plan: JSON.parse(PropertiesService.getScriptProperties().getProperty('PLAN') || '{}'),
    me: me_()
  };
}

/* ---------- สลิป ---------- */

function addSlip_(text) {
  text = text.trim();
  if (!text) return { ok: true, result: 'empty' };
  var s = parseSlip(text, new Date());
  var old = !!s.date && s.date < START; // สลิปของรอบแรกเก็บไว้ให้เลือกเป็นบิล ไม่ขึ้นหน้าตรวจ
  if (old && !(s.date >= BILL_FROM && s.amount)) return { ok: true, result: 'too_old' };
  var hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text.replace(/\s+/g, ''), Utilities.Charset.UTF_8)
    .map(function (b) { return ((b + 256) % 256).toString(16).replace(/^(.)$/, '0$1'); }).join('').slice(0, 24);
  s.id = 's-' + hash;
  var same = function (r) { return r.id === s.id || (s.ref && r.ref === s.ref); };
  if (read_('slip').some(same) || read_('tx').some(same)) return { ok: true, result: 'duplicate' };
  classify_(s, text);
  s.at = now_(); s.text = text; s.status = old ? 'ข้าม' : WAIT;
  put_('slip', s, byId_(s.id));
  if (old) return { ok: true, result: 'added_old' };
  // มีสลิปแล้ว แจ้งเตือนเงินเข้าของรายการเดียวกันไม่ต้องนับซ้ำ
  var twin = read_('slip').filter(function (r) { return isNotice_(r) && r.status !== 'ข้าม' && sameMoney_(s, r); })[0];
  if (twin) {
    put_('slip', { status: 'ข้าม' }, byId_(twin.id));
    if (read_('tx').some(byId_('t-' + twin.id))) put_('tx', { del: 'ใช่', at: now_() }, byId_('t-' + twin.id));
  }
  return { ok: true, result: s.amount ? 'added' : 'added_no_amount' };
}

/* ---------- แจ้งเตือนเงินเข้าจากแอปธนาคาร ---------- */

function isNotice_(r) { return /^n-/.test(r.id); }

/** สลิป s กับแจ้งเตือน n เป็นเงินก้อนเดียวกันไหม: เข้าธนาคารเดียวกัน ยอดเท่ากัน ห่างไม่เกิน 5 นาที */
function sameMoney_(s, n) {
  if (s.type !== 'รับ' && s.type !== 'ย้ายเงิน' || !s.amount || s.amount !== n.amount || !s.date || !n.date) return false;
  var to = String(s.bank || '').split('>')[1] || '', t = function (d) { return +Utilities.parseDate(d, TZ, 'yyyy-MM-dd HH:mm'); };
  return (!to || to === 'PROMPTPAY' || to === String(n.bank).slice(1)) && Math.abs(t(s.date) - t(n.date)) <= 300000;
}

/** รับเฉพาะข้อความเงินเข้า ข้อความอื่นรวมถึงรหัส OTP ไม่ถูกเก็บ */
function addNotice_(bank, text) {
  bank = String(bank || '').trim().toUpperCase(); text = text.trim();
  if (!BANKS.some(function (b) { return b[0] === bank; })) return { ok: false, error: 'bad_bank' };
  if (!text) return { ok: true, result: 'empty' };
  if (!isMoneyIn(text)) return { ok: true, result: 'ignored' };
  var at = now_(), from = /จาก\s*((?:นางสาว|นาย|นาง|น\.\s?ส\.|บจก\.?|บมจ\.?|บริษัท|หจก\.?)\s*[^\d,\n]{2,40}?)(?=\s*(?:$|[\d,\n]|เข้า|จำนวน|ผ่าน|บัญชี|เมื่อ|วันที่))/.exec(text);
  var s = { id: 'n-' + bank + '-' + Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, at + text, Utilities.Charset.UTF_8).slice(0, 10).map(function (b) { return ((b + 256) % 256).toString(16).replace(/^(.)$/, '0$1'); }).join(''),
    at: at, date: at, type: 'รับ', amount: noticeAmount(text), from: from ? from[1].trim() : 'เงินเข้า', to: '', cat: '', ref: '', text: text, status: WAIT, bank: '>' + bank };
  var rows = read_('slip');
  if (rows.some(byId_(s.id))) return { ok: true, result: 'duplicate' };
  if (rows.some(function (r) { return !isNotice_(r) && r.status !== 'ข้าม' && sameMoney_(r, s); })) return { ok: true, result: 'duplicate' };
  // เงินเดือนประจำที่แอปเพิ่มให้แล้ว (ธนาคารอาจจ่ายก่อนหรือหลังวันที่ตั้งไว้)
  var day = function (d) { return +Utilities.parseDate(d, TZ, 'yyyy-MM-dd HH:mm') / 864e5; };
  if (s.amount && read_('tx').some(function (r) { return /^pay-/.test(r.id) && !r.del && r.amount === s.amount && r.bank === s.bank && r.date && Math.abs(day(r.date) - day(at)) <= 4; })) return { ok: true, result: 'duplicate' };
  put_('slip', s, byId_(s.id));
  return { ok: true, result: s.amount ? 'added' : 'added_no_amount' };
}

function isMoneyIn(text) {
  if (/\botp\b|รหัส\s*(ผ่าน|ลับ|ยืนยัน|อ้างอิง\s*otp)|password/i.test(text)) return false;
  // "โอนเงินเข้าบัญชี ... สำเร็จ" คือเงินที่เราโอนออก
  return /เงินเข้า|รับโอน|โอนเข้า|ได้รับเงิน|รับเงิน|ฝากเงิน|received|deposit|incoming|credited/i.test(text.replace(/โอนเงินเข้า|โอนเข้าบัญชี\S*\s.*สำเร็จ/g, ''));
}

/** ยอดเงินในแจ้งเตือน ข้ามยอดคงเหลือ */
function noticeAmount(text) {
  var n = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)', found = null;
  [n + '\\s*(?:บาท|บ\\.|บ(?![ก-๙])|THB|baht)', '(?:฿|THB|\\+)\\s*' + n, '(?:^|[^\\d.,:/-])(\\d{1,3}(?:,\\d{3})+\\.\\d{2}|\\d+\\.\\d{2})(?![\\d.])'].some(function (p) {
    var re = new RegExp(p, 'gi'), m;
    while ((m = re.exec(text))) {
      var v = Number(m[1].replace(/,/g, ''));
      if (v && !/(คงเหลือ|ใช้ได้|balance|avail\w*)[^\d]{0,20}$/i.test(text.slice(0, m.index + m[0].indexOf(m[1])))) { found = v; return true; }
    }
    return false;
  });
  return found;
}

/** เลขบัญชีแบบปิดบังในสลิป เช่น xxx-x-x1234-x ไม่เอาเลขบัตรประชาชนของพร้อมเพย์ */
function masks_(text) {
  return String(text).split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return /^[x*•][-x*•\d\s]*$/i.test(l); })
    .map(function (l) { return l.toLowerCase().replace(/[*•]/g, 'x').replace(/[-\s]/g, ''); }).filter(function (m) { return (m.match(/\d/g) || []).length >= 3 && m.length <= 12; });
}
/** บัญชีเดียวกันไหม แต่ละธนาคารปิดคนละหลัก จึงเทียบจากท้าย ต้องตรงกันอย่างน้อย 3 หลักและไม่ขัดกันเลย */
function sameAcct(a, b) {
  for (var i = 1, n = 0; i <= a.length && i <= b.length; i++) {
    var x = a.charAt(a.length - i), y = b.charAt(b.length - i);
    if (x === 'x' || y === 'x') continue;
    if (x !== y) return false;
    n++;
  }
  return n >= 3;
}
/** บัญชีของเราที่เคยเห็นในสลิปซึ่งบอกชื่อธนาคาร [{ m: เลขปิดบัง, b: ธนาคาร }] */
function own_() {
  var me = me_(), out = [];
  read_('slip').forEach(function (r) {
    if (!r.text || isNotice_(r)) return;
    var m = masks_(r.text), s = parseSlip(r.text, new Date());
    if (m[0] && s.fromBank && isMe(s.from, me)) out.push({ m: m[0], b: s.fromBank });
    if (m.length === 2 && s.toBank && s.toBank !== 'PROMPTPAY' && isMe(s.to, me)) out.push({ m: m[1], b: s.toBank });
  });
  return out;
}

function classify_(s, text, own) {
  // บางธนาคารบอกปลายทางด้วยโลโก้อย่างเดียว ถ้าโอนหาตัวเอง ดูจากเลขท้ายบัญชีแทน
  var m = masks_(text || '');
  if (!s.toBank && m.length === 2 && isMe(s.to, me_())) {
    var hits = (own || own_()).filter(function (o) { return o.b !== s.fromBank && sameAcct(o.m, m[1]); }).map(function (o) { return o.b; });
    if (hits.length && hits.every(function (b) { return b === hits[0]; })) s.toBank = hits[0];
  }
  s.type = slipType(s, me_());
  s.bank = s.fromBank + (s.toBank ? '>' + s.toBank : ''); // ผู้โอน>ผู้รับ
  var who = s.type === 'รับ' ? s.from : s.to;
  var known = read_('shop').filter(function (r) { return r.name === who && r.type === s.type; })[0];
  s.cat = s.type === 'ย้ายเงิน' ? '' : known ? known.cat : s.type === 'จ่าย' ? guessCat(who) : '';
}

/** เดาหมวดจากชื่อร้าน ใช้เมื่อยังไม่เคยเลือกหมวดให้ร้านนี้ */
function guessCat(name) {
  var rules = [
    ['บิลค่าน้ำไฟ', /ไฟฟ้า|ประปา|ไฟเบอร์|บรอดแบนด์|รายเดือน|3bb|\bais\b|เอไอเอส|ทรูมูฟ|\bdtac\b|ดีแทค|fib(er|re)|internet|อินเทอร์เน็ต/i],
    ['เดินทาง', /อีซี่พาส|easy ?pass|m-flow|\bbts\b|\bmrt\b|รถไฟฟ้า|ปตท|\bptt\b|บางจาก|เชลล์|shell|น้ำมัน|ทางพิเศษ|ทางด่วน|แท็กซี่|taxi|\bbolt\b/i],
    ['อาหาร', /คอฟฟี่|กาแฟ|คาเฟ่|coffee|cafe|food|ข้าว|อาหาร|ก๋วยเตี๋ยว|ไก่|หมู|ชาบู|ส้มตำ|ครัว|เบเกอรี่|bakery|ชานม|ผักสด|restaurant|kitchen/i],
    ['ของใช้', /แอ็กซ์ตร้า|แม็คโคร|makro|โลตัส|lotus|บิ๊กซี|big ?c|ซีพี ออลล์|cp all|ท็อปส์|tops|เซเว่น|ซี\.?\s?เจ\.?\s?(เอ็กซ์เพรส|มอร์)|\bcj\b/i],
    ['สุขภาพ', /โรงพยาบาล|คลินิก|ร้านยา|เภสัช|hospital|clinic|pharmacy|watsons|วัตสัน/i],
    ['ช้อปปิ้ง', /shopee|lazada|ช้อปปี้|ลาซาด้า|tiktok|central|เซ็นทรัล|uniqlo/i]
  ];
  // รถไฟฟ้าต้องเป็นเดินทาง ไม่ใช่ค่าไฟ
  if (/รถไฟฟ้า/.test(name)) return 'เดินทาง';
  for (var i = 0; i < rules.length; i++) if (rules[i][1].test(name)) return rules[i][0];
  return '';
}

/** อ่านสลิปที่ยังรอตรวจใหม่จากข้อความเดิม */
function reread_() {
  var banks = {}, own = own_();
  read_('slip').forEach(function (r) {
    if (!r.id || !r.text) return;
    if (isNotice_(r)) { if (r.status === WAIT) put_('slip', { amount: noticeAmount(r.text) }, byId_(r.id)); return; }
    var s = parseSlip(r.text, new Date());
    classify_(s, r.text, own);
    if (r.status !== WAIT) { if (s.bank && r.bank !== s.bank) put_('slip', { bank: s.bank }, byId_(r.id)); banks['t-' + r.id] = { was: r.bank, is: s.bank }; return; }
    if (s.date && s.date < START) s.status = 'ข้าม';
    put_('slip', s, byId_(r.id));
  });
  read_('tx').forEach(function (r) { var b = banks[r.id]; // ไม่ทับธนาคารที่แก้เอง
    if (!r.del && b && r.bank !== b.is && (!r.bank || r.bank === b.was)) put_('tx', { bank: b.is }, byId_(r.id)); });
  // รายการจากสลิปก่อนวันเริ่ม ซ่อนไว้ในชีต ลบคำว่า ใช่ ในช่อง ลบแล้ว เพื่อกู้คืน
  read_('tx').forEach(function (r) {
    if (r.id && !r.del && tooOld_(r)) put_('tx', { del: 'ใช่', at: now_() }, byId_(r.id));
  });
}

/** แยกข้อความจากสลิป ไม่ผูกกับธนาคารใดธนาคารหนึ่ง */
function parseSlip(text, now) {
  var digits = { '๐': 0, '๑': 1, '๒': 2, '๓': 3, '๔': 4, '๕': 5, '๖': 6, '๗': 7, '๘': 8, '๙': 9 };
  text = text.replace(/[๐-๙]/g, function (d) { return digits[d]; }).replace(/\u0e4d\u0e32/g, '\u0e33').replace(/\u00a0/g, ' ').replace(/（/g, ' (').replace(/）/g, ')')
    .replace(/[АВСЕНКМОРТХ]/g, function (c) { return 'ABCEHKMOPTX'['АВСЕНКМОРТХ'.indexOf(c)]; }); // อักษรรัสเซียที่ iPhone อ่านสลับกับอังกฤษ
  var lines = text.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(String);
  var names = slipNames_(lines), from = names[0] || '', to = names[1] || '', banks = slipBanks_(lines, from, to);
  return { amount: slipAmount_(lines), date: slipDate_(text, now), ref: slipRef_(lines), from: from, to: to, fromBank: banks[0], toBank: banks[1] };
}

var BANKS = [
  ['KBANK', /กสิกร/, /^(kbank|kasikorn.*|k ?\+|k plus)$/i], ['SCB', /ไทยพาณิชย์/, /^(scb|scb easy|siam commercial.*)$/i],
  ['BBL', /กรุงเทพ(?!ม|ฯ)/, /^(bbl|bangkok bank.*|bualuang.*)$/i], ['KTB', /กรุงไทย/, /^(ktb|krung ?thai.*)$/i],
  ['BAY', /กรุงศรี/, /^(bay|krungsri.*|bank of ayudhya.*)$/i], ['TTB', /ทหารไทย|ธนชาต|ทีทีบี/, /^(ttb|ttb touch|tmb.*)$/i],
  ['GSB', /ออมสิน/, /^(gsb|mymo|government savings.*)$/i], ['BAAC', /ธ\.?ก\.?ส|เพื่อการเกษตร/, /^baac$/i],
  ['GHB', /อาคารสงเคราะห์|ธอส/, /^gh ?b(ank)?$/i], ['UOB', /ยูโอบี/, /^(uob|uob tmrw|united overseas.*)$/i],
  ['CIMB', /ซีไอเอ็มบี/, /^cimb.*$/i], ['KKP', /เกียรตินาคิน/, /^kkp.*$/i], ['LHB', /แลนด์ แอนด์ เฮ้าส์/, /^lh ?b(ank)?$/i], ['TISCO', /ทิสโก้/, /^tisco.*$/i]
];

/** ธนาคารของผู้โอนและผู้รับ ดูจากตำแหน่งเทียบกับชื่อ ไม่นับชื่อร้านที่มีคำของธนาคารปน */
function slipBanks_(lines, from, to) {
  function at(n, i) { for (; n && i < lines.length; i++) if (lines[i].replace(/\s+/g, ' ').indexOf(n.split(',')[0]) >= 0) return i; return -1; }
  var f = at(from, 0), t = at(to, f + 1), out = ['', ''];
  lines.forEach(function (l, i) {
    if (i === f || i === t || l.length > 45) return;
    var w = l.replace(/[^A-Za-zก-๙+.\s]/g, '').trim(); // ตัดสัญลักษณ์จากโลโก้ เช่น "SCB ◊"
    var hit = BANKS.filter(function (b) { return (/^(ธ\.|ธนาคาร|บมจ)/.test(l) || l.replace(/[^ก-๙]/g, '').length <= 14) && b[1].test(l) || b[2].test(w); })[0];
    if (!hit) return;
    var side = t >= 0 && i > t ? 1 : 0;
    if (!out[side]) out[side] = hit[0];
  });
  // โอนผ่านพร้อมเพย์จะไม่บอกธนาคารผู้รับ มีแค่โลโก้ คำว่าพร้อมเพย์ หรือเลขบัตรประชาชนแบบปิดบัง (x-xxxx-xxxx...)
  if (!out[1] && lines.some(function (l, i) { return i !== f && i !== t && (/^(รหัส)?พร้อมเพย์|^prompt ?pay$|^x-xxxx-[x\d]/i.test(l) || /^prompt$/i.test(l) && /^pay$/i.test(lines[i + 1] || '')); })) out[1] = 'PROMPTPAY';
  return out;
}

function slipAmount_(lines) {
  var best = null;
  var bad = /ค่าธรรมเนียม|คงเหลือ|\bfee\b|balance/i, good = /จ.?นวน|ยอด|amount|total/i;
  lines.forEach(function (l, i) {
    var re = /(^|[^\d.,])(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?![\d.])/g, m;
    while ((m = re.exec(l))) {
      var v = Number(m[2].replace(/,/g, '') + '.' + m[3]);
      if (!v) continue;
      var near = l + ' ' + (i ? lines[i - 1] : ''), score = 0;
      if (good.test(near)) score += 3;
      if (/บาท|THB|฿|baht/i.test(l)) score += 2;
      if (bad.test(l)) score -= 6; else if (i && bad.test(lines[i - 1])) score -= 1;
      if (/\d\.\d{2}\s*(น\.|น$)/.test(l)) score -= 8; // เวลาแบบ 12.18 น.
      if (!best || score > best.score || (score === best.score && v > best.v)) best = { v: v, score: score };
    }
  });
  return best && best.score > -5 ? best.v : null;
}

function slipDate_(text, now) {
  var TH = ['มค', 'กพ', 'มีค', 'เมย', 'พค', 'มิย', 'กค', 'สค', 'กย', 'ตค', 'พย', 'ธค'];
  var FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  var EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  var d, mo, y, m;
  // ไล่ทีละจุดจนกว่าจะเจอชื่อเดือนจริง เพราะ "0.00 บาท" ที่ตามด้วยวันที่ก็หน้าตาคล้ายวันที่
  var re = /(?:^|\D)(\d{1,2})\s*([ก-ฮ][ก-๙.\s]{1,12}?[ก-๙.])\s*(\d{4}|\d{2})(?!\d)/g;
  while (!(mo >= 0) && (m = re.exec(text))) {
    var w = m[2].replace(/[.\s]/g, '');
    mo = TH.indexOf(w); if (mo < 0) mo = FULL.indexOf(w);
    d = +m[1]; y = m[3]; re.lastIndex = m.index + 1;
  }
  if (!(mo >= 0) && (m = text.match(/(?:^|\D)(\d{1,2})[\s-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s,-]*(\d{4}|\d{2})(?!\d)/i))) {
    d = +m[1]; mo = EN.indexOf(m[2].toLowerCase()); y = m[3];
  }
  // วันที่แบบ 16/12/69 ไม่เอาบรรทัดที่เป็นงวดบิลหรือวันครบกำหนด
  var own = text.split('\n').filter(function (l) { return !/ประจำเดือน|ค้าง|งวด|กำหนด|\bdue\b/i.test(l); }).join('\n');
  if (!(mo >= 0) && (m = own.match(/(?:^|\D)(\d{1,2})[\/-](\d{1,2})[\/-](\d{4}|\d{2})(?!\d)/))) { d = +m[1]; mo = +m[2] - 1; y = m[3]; }
  // อ่านชื่อเดือนไม่ออก ใช้วันที่ต้นรหัสอ้างอิงแทน เช่น 20270102...
  if (!(mo >= 0) && (m = text.match(/(?:^|[^A-Za-z0-9])(20\d\d)(0[1-9]|1[0-2])([0-3]\d)[A-Za-z0-9]{6,}/)) && Math.abs(+m[1] - now.getFullYear()) <= 1) { y = m[1]; mo = +m[2] - 1; d = +m[3]; }
  if (!(mo >= 0 && mo < 12) || d < 1 || d > 31) return '';
  var Y = +y, cur = now.getFullYear();
  if (y.length === 2) { var be = Y + 2500 - 543, ce = Y + 2000; Y = Math.abs(be - cur) <= Math.abs(ce - cur) ? be : ce; }
  else if (Y > 2400) Y -= 543;
  var t = text.match(/(?:^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/) || text.match(/(?:^|[^\d.,])([01]?\d|2[0-3])\.([0-5]\d)\s*น/);
  function p(n) { return ('0' + n).slice(-2); }
  return Y + '-' + p(mo + 1) + '-' + p(d) + ' ' + (t ? p(+t[1]) + ':' + t[2] : '00:00');
}

function slipRef_(lines) {
  var label = /อ้างอิง|เลขที่รายการ|เลขที่ทำรายการ|รหัสรายการ|\bref\b|reference|transaction/i, i, m;
  function token(s) { m = s.match(/[A-Za-z0-9]{10,40}/g); return m && m.filter(function (x) { return (x.match(/\d/g) || []).length >= 6; })[0]; }
  for (i = 0; i < lines.length; i++) if (label.test(lines[i])) {
    var hit = '';
    for (var j = i; j < i + 5 && !hit; j++) hit = token(lines[j] || '');
    if (hit) return hit;
  }
  var all = lines.map(token).filter(function (x) { return x && x.length >= 15; });
  return all[0] || '';
}

function slipNames_(lines) {
  var noise = /สำเร็จ|หมวดหมู่|ทะเบียน|ผู้ใช้น้ำ|ผู้ใช้ไฟ|ค้างจ่าย|ค้างชำระ|เกินกำหนด|ทำรายการ|ธนาคาร|ธ\.|ค่าธรรมเนียม|จ.?นวน|บาท|อ้างอิง|เลขที่|รหัส|บันทึก|สแกน|ตรวจสอบ|สลิป|คงเหลือ|วันที่|เวลา|พร้อมเพย์|วอลเล็ท|บัญชี|ออมสิน|กสิกร|ไทยพาณิชย์|กรุงเทพ|กรุงไทย|กรุงศรี|ทหารไทย|ธนชาต|prompt ?pay|\b(success|successful|transfer|amount|fee|ref|scan|verify|date|thb|wallet)\b|^(bank|scb|ktb|ttb|kbank|bbl|bay|gsb|krungthai|krungsri|next|(ttb\s*){2,}|prompt|pay|make by.*|k ?(\+|plus))$/i;
  var bank = /^(ธ\.|ธนาคาร|รหัสพร้อมเพย์|พร้อมเพย์)|[xX*•]{2,}|\bbank\b/;
  // ชื่อบริษัทยาวถูกตัดเป็นสองบรรทัด เช่น "ABC CO.," ต่อด้วย "LTD."
  lines = lines.reduce(function (a, l) {
    if (a.length && /,$/.test(a[a.length - 1])) a[a.length - 1] += ' ' + l; else a.push(l);
    return a;
  }, []).map(function (l) { return l.replace(/[:#]\s?\d{3,}(?=\))/g, '').replace(/([ก-๙])[\s"']*[*•](?:\s*[*•])*$/, '$1').replace(/^[^ก-๙]{1,4}\s+(?=(นาย|นางสาว|นาง|น\.\s?ส\.)\s*[ก-๙])/, ''); });
  var out = [], anchor = -1, footer = false;
  lines.forEach(function (l, i) {
    if (out.length && /อ้างอิง.*\d{6}|^20\d\d$/.test(l)) footer = true; // ท้ายสลิปมีแต่ลายตกแต่ง เช่น "Disney"
    var titled = /^(จาก|ไปยัง|ไปที่|ถึง|ผู้โอน|ผู้รับ(เงิน)?|from|to)?\s*:?\s*(นาย|นางสาว|นาง|น\.\s?ส\.|ด\.ช\.|ด\.ญ\.|บจก\.?|บมจ\.?|บริษัท|หจก\.?|ร้าน|mr\.?\s|mrs\.?\s|ms\.?\s|miss\s)/i.test(l);
    var n = l.replace(/^(จาก|ไปยัง|ไปที่|ถึง|ผู้โอน|ผู้รับ(เงิน)?|payment to|from\b|to\b)\s*:?\s*/i, '').trim();
    if (!n || n.length > 60 || (footer && !titled) || (!titled && noise.test(n))) return;
    if ((n.match(/[A-Za-zก-ฮ]/g) || []).length < 3) return;
    if (/[xX*•]{2,}|\d{4,}|\d:\d\d|\d{1,2}\s*[ก-ฮ]{1,2}\.\s*[ก-ฮ]/.test(n)) return;
    if (/^\d{1,2}\s/.test(n) && slipDate_(n, new Date())) return;
    if (anchor < 0 && bank.test(lines[i + 1] || '')) anchor = out.length;
    out.push({ n: n.replace(/\s+/g, ' '), titled: titled, i: i });
  });
  // ข้อความก่อนชื่อผู้โอนมักเป็นโลโก้ เช่น PromptPay หรือชื่อวอลเล็ต
  out = out.filter(function (x, i) { return i >= anchor || x.titled; });
  // มีเลขบัญชีทั้งก่อนและหลังชื่อเดียวที่อ่านได้ แปลว่าอ่านชื่อผู้โอนไม่ออก ชื่อนั้นคือผู้รับ
  function acct(from, to) { return lines.slice(from, to).some(function (l) { return /^[x*]{1,3}-[x*]/i.test(l); }); }
  if (out.length === 1 && acct(0, out[0].i) && acct(out[0].i + 1)) out.unshift({ n: '' });
  return out.map(function (x) { return x.n; });
}

/** เทียบชื่อแบบตัดคำนำหน้า เพราะสลิปมักย่อนามสกุล เช่น "นาย สมชาย ใ" */
function isMe(name, me) {
  function core(s) { return String(s).toLowerCase().replace(/^(นางสาว|นาย|นาง|น\.\s?ส\.|mrs\.?\s|mr\.?\s|ms\.?\s|miss\s)\s*/i, '').trim(); }
  var a = core(name).split(/\s+/);
  return !!a[0] && me.some(function (x) {
    var b = core(x).split(/\s+/);
    if (!b[0] || a[0] !== b[0]) return false;
    if (!a[1] || !b[1]) return true;
    var s = a[1].replace(/[.*xX]+$/, ''), t = b[1];
    return t.indexOf(s) === 0 || s.indexOf(t) === 0;
  });
}

function slipType(s, me) {
  var from = isMe(s.from, me), to = isMe(s.to, me);
  if (to && !s.from && s.fromBank) return 'ย้ายเงิน'; // อ่านชื่อผู้โอนไม่ออก แต่เป็นสลิปจากแอปธนาคารของเรา
  return from && to ? 'ย้ายเงิน' : to ? 'รับ' : 'จ่าย';
}
