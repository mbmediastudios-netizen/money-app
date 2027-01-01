// จำลอง Google Apps Script เพื่อทดสอบ Code.gs ในเครื่อง
const fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm');

function makeServer() {
  const TABS = {
    'รายการ': ['รหัส', 'วันเวลา', 'ประเภท', 'จำนวนเงิน', 'หมวด', 'ชื่อร้าน', 'เป้าเงินเก็บ', 'ที่มา', 'เลขอ้างอิงสลิป', 'หมายเหตุ', 'แก้ไขล่าสุด', 'ลบแล้ว'],
    'สลิปรอตรวจ': ['รหัส', 'รับเข้าเมื่อ', 'วันเวลาในสลิป', 'ประเภท', 'จำนวนเงิน', 'ผู้โอน', 'ผู้รับ', 'หมวดที่เดา', 'เลขอ้างอิงสลิป', 'ข้อความที่อ่านได้', 'สถานะ'],
    'เป้าเงินเก็บ': ['รหัส', 'ชื่อเป้า', 'ยอดเป้าหมาย', 'ลำดับ', 'ปิดแล้ว'],
    'หมวดและงบ': ['ประเภท', 'หมวด', 'งบต่อเดือน', 'ลำดับ'],
    'ร้านที่จำไว้': ['ชื่อร้าน', 'ประเภท', 'หมวด', 'ใช้ล่าสุด']
  };
  const sheets = {};
  const add = (n, h) => {
    const g = h.length ? [h.slice()] : [];
    sheets[n] = {
      g, setFrozenRows() {}, getLastColumn: () => g[0].length, getMaxColumns: () => 26, insertColumnAfter() {}, getLastRow: () => g.length, getMaxRows: () => 1000, insertRowsAfter() {},
      getRange: (r, c, nr = 1, nc = 1) => ({
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (g[r - 1 + i] || [])[c - 1 + j] ?? '')),
        setNumberFormat() { return this; },
        setFontWeight() { return this; }, setFontColor() { return this; }, setBackground() { return this; },
        getNumberFormats: () => Array.from({ length: nr }, () => Array(nc).fill('General')),
        setNumberFormats() { return this; },
        setValues(v) { while (g.length < r + nr - 1) g.push(Array(h.length || nc).fill('')); v.forEach((x, i) => x.forEach((y, j) => { g[r - 1 + i][c - 1 + j] = y; })); return this; },
        setValue(v) { while (g.length < r) g.push(Array(h.length || g[0].length).fill('')); g[r - 1][c - 1] = v; return this; }
      })
    };
    return sheets[n];
  };
  Object.entries(TABS).forEach(([n, h]) => add(n, h));
  ['อาหาร', 'เดินทาง', 'ที่พัก'].forEach((c, i) => sheets['หมวดและงบ'].g.push(['จ่าย', c, '', i + 1]));
  ['เงินเดือน', 'ฟรีแลนซ์'].forEach((c, i) => sheets['หมวดและงบ'].g.push(['รับ', c, '', i + 1]));
  const props = {}, log = [];
  const ctx = {
    console, Date, JSON, Math, Object, String, Number, isFinite, RegExp, Error,
    Logger: { log: x => log.push(x) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n], getNumSheets: () => Object.keys(sheets).length, insertSheet: n => add(n, []), getSpreadsheetTimeZone: () => 'Asia/Bangkok', setSpreadsheetTimeZone() {} }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ s, setMimeType() { return this; } }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: d => new Date(+d + 7 * 36e5).toISOString().slice(0, 16).replace('T', ' '),
      parseDate: s => new Date(s.replace(' ', 'T') + ':00+07:00'),
      computeDigest: (_, s) => [...crypto.createHash('sha256').update(s).digest()].map(b => b > 127 ? b - 256 : b),
      DigestAlgorithm: {}, Charset: {}
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), ctx);
  ctx.setup();
  const post = body => JSON.parse(ctx.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).s);
  return { ctx, sheets, props, log, post, key: () => props.KEY };
}
module.exports = { makeServer };
