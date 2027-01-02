// รัน: node --test tests/server.test.js      (ชื่อและเลขทั้งหมดเป็นข้อมูลสมมติ)
const test = require('node:test'), assert = require('node:assert');
const { makeServer } = require('./mock');

const now = new Date('2027-01-01T12:00:00+07:00');
const A = `โอนเงินสำเร็จ
1 ม.ค. 70 12:18 น.
นาย สมชาย ใ
ธ.ตัวอย่าง
xxx-x-x1234-x
ร้านข้าวแกงทดสอบ
ธ.อีกแห่ง
xxx-x-x5678-x
เลขที่รายการ:
016001121812AOR01234
จำนวน:
1,185.50 บาท
ค่าธรรมเนียม:
0.00 บาท
สแกนตรวจสอบสลิป`;
const B = `จ่ายเงินสำเร็จ
01 มกราคม 2570 - 15:02
รหัสอ้างอิง: 202701015AbCdEfGh123
จาก นางสาว สมหญิง ทดสอบ
xxx-xxx123-4
ไปยัง นาย สมชาย ใจดี
จำนวนเงิน 1,200.00
ค่าธรรมเนียม 15.00`;
const C = `Transfer successful
31 Dec 2026, 09:05
Amount
65.00 THB
Fee 0.00 THB
From
MR. SOMCHAI JAIDEE
To
MRS. TEST SHOP
Ref No.
9876543210123456`;

test('แยกข้อความสลิปหลายรูปแบบ', () => {
  const { ctx } = makeServer(), p = t => { const { fromBank, toBank, ...x } = JSON.parse(JSON.stringify(ctx.parseSlip(t, now))); return x; };
  assert.deepEqual(p(A), { amount: 1185.5, date: '2027-01-01 12:18', ref: '016001121812AOR01234', from: 'นาย สมชาย ใ', to: 'ร้านข้าวแกงทดสอบ' });
  assert.deepEqual(p(B), { amount: 1200, date: '2027-01-01 15:02', ref: '202701015AbCdEfGh123', from: 'นางสาว สมหญิง ทดสอบ', to: 'นาย สมชาย ใจดี' });
  assert.deepEqual(p(C), { amount: 65, date: '2026-12-31 09:05', ref: '9876543210123456', from: 'MR. SOMCHAI JAIDEE', to: 'MRS. TEST SHOP' });
});

test('ยอดที่อ่านแยกคอลัมน์ ไม่หยิบค่าธรรมเนียม', () => {
  const { ctx } = makeServer();
  assert.equal(ctx.parseSlip('จำนวน:\nค่าธรรมเนียม:\n500.00 บาท\n0.00 บาท', now).amount, 500);
  assert.equal(ctx.parseSlip('รูปแมว', now).amount, null);
});

test('รหัสผิดเข้าไม่ได้', () => {
  const s = makeServer();
  assert.equal(s.post({ key: 'x', action: 'sync' }).error, 'bad_key');
  assert.equal(s.post({ action: 'sync' }).error, 'bad_key');
  assert.equal(s.post('ไม่ใช่ json').error, 'bad_request');
  assert.equal(s.key().length, 40);
});

test('สลิปซ้ำไม่เข้าซ้ำ แยกรับ จ่าย ย้ายเงิน และจำหมวด', () => {
  const s = makeServer(), key = s.key(), slip = text => s.post({ key, action: 'slip', text }).result;
  s.post({ key, action: 'sync', ops: [{ op: 'me', names: ['สมชาย ใจดี', 'Somchai Jaidee'] }, { op: 'shop', row: { name: 'ร้านข้าวแกงทดสอบ', type: 'จ่าย', cat: 'อาหาร' } }] });
  assert.equal(slip(A), 'added');
  assert.equal(slip(A), 'duplicate');
  assert.equal(slip(A + '\nข้อความเกิน'), 'duplicate');
  assert.equal(slip(B), 'added');
  assert.equal(slip(C.replace('MRS. TEST SHOP', 'MR. SOMCHAI JAIDEE').replace('31 Dec 2026', '2 Jan 2027')), 'added');
  const q = s.post({ key, action: 'sync' }).state.slips;
  assert.deepEqual(q.map(x => x.type), ['จ่าย', 'รับ', 'ย้ายเงิน']);
  assert.equal(q[0].cat, 'อาหาร');
  assert.equal(q[0].text, undefined);
  // ยืนยันแล้วส่งรูปเดิมมาอีก ต้องไม่กลับเข้ากล่อง
  s.post({ key, action: 'sync', ops: [{ op: 'slip', id: q[0].id, status: 'ยืนยันแล้ว' }] });
  assert.equal(slip(A), 'duplicate');
  assert.equal(s.post({ key, action: 'sync' }).state.slips.length, 2);
});

test('คนชื่อเดียวกันแต่นามสกุลต่างไม่ใช่เรา', () => {
  const { ctx } = makeServer();
  assert.equal(ctx.isMe('นาย สมชาย ใ', ['สมชาย ใจดี']), true);
  assert.equal(ctx.isMe('นาย สมชาย รักดี', ['สมชาย ใจดี']), false);
  assert.equal(ctx.isMe('', ['สมชาย ใจดี']), false);
});

test('เพิ่ม แก้ ลบ กู้คืน และส่งซ้ำได้ผลเดิม', () => {
  const s = makeServer(), key = s.key(), sync = (...ops) => s.post({ key, action: 'sync', ops }).state;
  const row = { id: 't1', date: '2027-01-01 08:30', type: 'จ่าย', amount: 120, cat: 'อาหาร', name: '=HYPERLINK("x")', goal: '', src: 'จดเอง', ref: '0012345678901', note: '' };
  let st = sync({ op: 'tx', row }, { op: 'tx', row });
  assert.equal(st.tx.length, 1);
  assert.equal(st.tx[0].date, '2027-01-01 08:30');
  assert.equal(st.tx[0].ref, '0012345678901');
  assert.ok(!st.tx[0].name.startsWith('='));
  assert.equal(sync({ op: 'tx', row: { ...row, amount: 99.5 } }).tx[0].amount, 99.5);
  assert.equal(sync({ op: 'txdel', id: 't1' }).tx.length, 0);
  assert.equal(sync({ op: 'txdel', id: 'ไม่มี' }).tx.length, 0);
  assert.equal(sync({ op: 'tx', row }).tx.length, 1);
  st = sync({ op: 'goal', row: { id: 'g1', name: 'ฉุกเฉิน', target: 60000, order: 1 } }, { op: 'cat', row: { type: 'จ่าย', name: 'อาหาร', budget: 6000 } });
  assert.equal(st.goals[0].target, 60000);
  assert.equal(st.cats.find(c => c.name === 'อาหาร').budget, 6000);
  assert.equal(sync({ op: 'goaldel', id: 'g1' }).goals.length, 0);
});

test('ช่องในคำสั่งลัดมีเว้นวรรคหรือตัวพิมพ์ใหญ่ก็ใช้ได้', () => {
  const s = makeServer();
  assert.equal(s.post({ 'Key ': s.key() + '\n', 'action ': 'Slip ', 'Text ': A }).result, 'added');
  assert.equal(s.post({ key: 'x ', action: 'slip', text: A }).error, 'bad_key');
});

// โครงข้อความแบบที่ iPhone อ่านได้จากสลิป K PLUS (เปลี่ยนชื่อและเลขแล้ว)
const K = (title, logo, to, after, tail) => `${title}\n1 ม.ค. 70 17:05 น.\nく\n${logo}นาย สมชาย ใ\nธ.กสิกรไทย\nxxx-x-X1111-x\n${to}\n${after}\nจำนวน:\n${tail}\nสแกน\nตรวจสอบสลิป`;
test('สลิป K PLUS: โลโก้ไม่ใช่ชื่อคน', () => {
  const { ctx } = makeServer(), p = t => JSON.parse(JSON.stringify(ctx.parseSlip(t, now)));
  let r = p(K('โอนเงินสำเร็จ', 'Proma Pay\n', 'นางสาว ทดสอบ ตัวอย่าง', 'รหัสพร้อมเพย์\nx-xXXX-xxxx0-00-0', 'ค่าธรรมเนียม:\nเลขที่รายการ:\n37.00 บาท\n0.00 บาท\n017001170547BPP00001'));
  assert.deepEqual([r.amount, r.from, r.to, r.ref], [37, 'นาย สมชาย ใ', 'นางสาว ทดสอบ ตัวอย่าง', '017001170547BPP00001']);
  r = p(K('เติมเงินสำเร็จ', 'truemoney\n', 'ทรูมันนี่', '0600000000', '100.00 บาท\nค่าธรรมเนียม:\nเลขที่รายการ:\n0.00 บาท\n016365185339АPM00001'));
  assert.deepEqual([r.amount, r.from, r.to, r.ref], [100, 'นาย สมชาย ใ', 'ทรูมันนี่', '016365185339APM00001']);
  r = p(K('ชำระเงินสำเร็จ', '', 'COUNTER SERVICE CO.,\nLTD.（7-11:12345）', 'KB000000000001\nAPIB1111111111111W1H', '117.50 บาท\nค่าธรรมเนียม:\nเลขที่รายการ:\n0.00 บาท\n017001170052700001'));
  assert.deepEqual([r.amount, r.from, r.to, r.ref], [117.5, 'นาย สมชาย ใ', 'COUNTER SERVICE CO., LTD. (7-11)', '017001170052700001']);
});

test('ใส่ชื่อบัญชีทีหลัง สลิปที่รอตรวจจัดประเภทใหม่', () => {
  const s = makeServer(), key = s.key();
  s.post({ key, action: 'slip', text: B });
  assert.equal(s.post({ key, action: 'sync' }).state.slips[0].type, 'จ่าย');
  assert.equal(s.post({ key, action: 'sync', ops: [{ op: 'me', names: ['สมชาย ใจดี'] }] }).state.slips[0].type, 'รับ');
});

test('ไม่เก็บสลิปก่อนปี 2570 และข้ามใบเก่าที่ค้างอยู่', () => {
  const s = makeServer(), key = s.key(), D = C.replace(/31/, '28');
  assert.ok(s.ctx.parseSlip(D, now).date < '2026-12-30');
  assert.equal(s.post({ key, action: 'slip', text: D }).result, 'too_old');
  assert.equal(s.post({ key, action: 'slip', text: A }).result, 'added');
  const g = s.sheets['สลิปรอตรวจ'].g, old = g[1].slice(); old[0] = 's-old'; old[8] = 'x'; old[9] = D; g.push(old);
  s.props.PARSER = '2';
  assert.equal(s.post({ key, action: 'sync' }).state.slips.length, 1);
  assert.equal(g[2][10], 'ข้าม');
});

test('ชื่อร้านที่มีคำของธนาคารปน และเดาหมวด', () => {
  const { ctx } = makeServer(), to = x => ctx.parseSlip(K('จ่ายบิลสำเร็จ', '', x, '014000000000000\nSCB', '14.00 บาท\nค่าธรรมเนียม:\n0.00 บาท'), now).to;
  assert.equal(to('SCB มณี SHOP (ร้านทดสอบ)'), 'SCB มณี SHOP (ร้านทดสอบ)');
  assert.equal(to('Payment to TestFood'), 'TestFood');
  assert.equal(to('Test Coffee'), 'Test Coffee');
  assert.deepEqual(['การไฟฟ้านครหลวง', 'รถไฟฟ้า BTS', 'ทดสอบ คอฟฟี่', 'อีซี่พาส', 'นาย ทดสอบ ตัวอย่าง'].map(x => ctx.guessCat(x)), ['บิลค่าน้ำไฟ', 'เดินทาง', 'อาหาร', 'เดินทาง', '']);
});

test('ซ่อนรายการจากสลิปก่อนปี 2570 แต่ไม่แตะรายการที่จดเอง', () => {
  const s = makeServer(), key = s.key(), tx = (id, src, date) => ({ op: 'tx', row: { id, date, type: 'จ่าย', amount: 1, cat: '', name: '', goal: '', src, ref: '', note: '' } });
  s.post({ key, action: 'sync', ops: [tx('a', 'จากสลิป', '2026-12-30 10:00'), tx('b', 'จดเอง', '2026-12-30 10:00'), tx('c', 'จากสลิป', '2027-01-01 10:00')] });
  s.props.PARSER = '2';
  assert.deepEqual(s.post({ key, action: 'sync' }).state.tx.map(x => x.id), ['b', 'c']);
  // แอปส่งคำสั่งเดิมซ้ำหลังเน็ตช้า ต้องไม่เด้งกลับมา
  assert.deepEqual(s.post({ key, action: 'sync', ops: [tx('a', 'จากสลิป', '2026-12-30 10:00')] }).state.tx.map(x => x.id), ['b', 'c']);
  // บิลของรอบแรกใช้สลิปตั้งแต่ 30 ธ.ค. ได้ แต่ก่อนนั้นและรายจ่ายอื่นไม่ได้
  const bill = (id, d, note) => { const o = tx(id, 'จากสลิป', d); o.row.note = note; return o; };
  assert.deepEqual(s.post({ key, action: 'sync', ops: [bill('a', '2026-12-30 10:00', 'bill:f1'), bill('d', '2026-12-29 10:00', 'bill:f1'), bill('e', '2026-12-30 10:00', 'bill:-')] }).state.tx.map(x => x.id), ['a', 'b', 'c']);
  s.props.PARSER = 'เก่า'; assert.deepEqual(s.post({ key, action: 'sync' }).state.tx.map(x => x.id), ['a', 'b', 'c']);
});

test('รายจ่ายประจำ: สร้างแท็บเอง เพิ่ม ลบ และจำแผน', () => {
  const s = makeServer(), key = s.key(), sync = (...ops) => s.post({ key, action: 'sync', ops }).state;
  let st = sync({ op: 'fixed', row: { id: 'f1', name: 'ค่าไฟ', amount: 1800.5, day: 30, cat: 'บิลค่าน้ำไฟ', slip: '', order: 1 } }, { op: 'plan', plan: { income: 30000, save: 3000 } });
  assert.deepEqual([st.fixed[0].name, st.fixed[0].amount, st.fixed[0].day, st.plan.income, st.plan.save], ['ค่าไฟ', 1800.5, 30, 30000, 3000]);
  assert.equal(sync({ op: 'fixeddel', id: 'f1' }).fixed.length, 0);
});

test('ธนาคารผู้โอนและผู้รับ ไม่สับกับชื่อร้าน', () => {
  const { ctx } = makeServer(), b = t => { const x = ctx.parseSlip(t, now); return [x.fromBank, x.toBank]; };
  assert.deepEqual(b('โอนเงินสำเร็จ\nนาย สมชาย ใ\nธ.กสิกรไทย\nxxx-x-x1111-x\nนาง ทดสอบ ก\nธ.ไทยพาณิชย์\nxxx-x-x2222-x\nจำนวน:\n5.00 บาท'), ['KBANK', 'SCB']);
  assert.deepEqual(b(K('จ่ายบิลสำเร็จ', '', 'SCB มณี SHOP (ร้านทดสอบ)', '014000000000000\nSCB', '14.00 บาท')), ['KBANK', 'SCB']);
  assert.deepEqual(b('Krungthai\nโอนเงินสำเร็จ\nนาย สมชาย ใจดี\nกรุงไทย\nXXX-X-XX111-1\nนาง ทดสอบ ก\nกรุงศรีอยุธยา\nXXX-X-XX222-2\nจำนวนเงิน 5.00 บาท'), ['KTB', 'BAY']);
  assert.deepEqual(b('โอนเงินสำเร็จ\nนาย สมชาย ใ\nธ.กสิกรไทย\nxxx-x-x1111-x\nนาย สมชาย ใ\nธ.ไทยพาณิชย์\nxxx-x-x2222-x\nจำนวน:\n5.00 บาท'), ['KBANK', 'SCB']);
  assert.deepEqual(b('นาย สมชาย ใจดี\nxxx-1\nร้านอาหารกรุงเทพริมน้ำ\n5.00 บาท'), ['', '']);
});

test('เติมคอลัมน์ธนาคารให้ชีตเดิมและรายการที่ยืนยันแล้ว', () => {
  const s = makeServer(), key = s.key(), text = K('โอนเงินสำเร็จ', '', 'นาง ทดสอบ ก', 'ธ.ไทยพาณิชย์', '5.00 บาท\nเลขที่รายการ:\n017001170547BPP00009');
  s.post({ key, action: 'slip', text });
  const q = s.post({ key, action: 'sync' }).state.slips[0];
  assert.equal(q.bank, 'KBANK>SCB');
  s.post({ key, action: 'sync', ops: [{ op: 'tx', row: { id: 't-' + q.id, date: '2027-01-01 17:05', type: 'จ่าย', amount: 5, cat: '', name: 'x', goal: '', src: 'จากสลิป', ref: '', note: '', bank: 'KBANK' } }, { op: 'slip', id: q.id, status: 'ยืนยันแล้ว' }] });
  const sg = s.sheets['สลิปรอตรวจ'].g, bc = sg[0].indexOf('ธนาคาร'); sg[1][bc] = 'KBANK'; // ค่าจากตัวอ่านรุ่นเก่า
  s.props.PARSER = '4';
  assert.equal(s.post({ key, action: 'sync' }).state.tx[0].bank, 'KBANK>SCB');
  s.post({ key, action: 'sync', ops: [{ op: 'tx', row: { id: 't-' + q.id, bank: 'TTB>SCB', date: '2027-01-01 17:05' } }] });
  s.props.PARSER = '4';
  assert.equal(s.post({ key, action: 'sync' }).state.tx[0].bank, 'TTB>SCB');
  assert.ok(s.sheets['รายการ'].g[0].includes('ธนาคาร'));
});

test('สลิป ttb และ SCB ที่โอนผ่านพร้อมเพย์', () => {
  const { ctx } = makeServer(), n = new Date('2027-01-02T02:00:00+07:00'), me = ['สมชาย ใจดี'];
  const ttb = 'โอนเงินสำเร็จ\n2 ม.ค. 70, 01:20 น.\n5.00\nค่าธรรมเนียม 0.00\n';
  const scb = '\nโอนเงินสำเร็จ\n02 ม.ค. 2570 - 01:08\nรหัสอ้างอิง: 202701020eyTest00000000\nจาก\n';
  const tail = 'จำนวนเงิน\n17.00\nผู้รับเงินสามารถสแกนคิวอาร์โค้ดนี้เพื่อ\nตรวจสอบสถานะการโอนเงิน\n2027';
  [
    ['ttb\n' + ttb + 'ttb\nนาย สมชาย ใจดี\nXXX-X-XX111-4\nttb\nPrompt\nPay\nนาย สมชาย ใจดี\nX-XXXX-XXXX2-22-7\nพร้อมเพย์\nรหัสอ้างอิง: 270102012021000000\n2027\nDISNEY', 5, 'TTB'],
    ['ttb\n' + ttb + 'ttb ttb ttb ttb\nนาย สมชาย ใจดี\nttb XXX-X-XX111-4\nttb\nนาย สมชาย ใจดี\nPrompt\nPay\nX-XXXX-XXXX2-22-7\nพร้อมเพย์\nรหัสอ้างอิง: 270102012021000000', 5, 'TTB'],
    ['SCB' + scb + 'นาย สมชาย ใ.\nxxx-xxx111-1\nไปยัง\nนาย สมชาย ใจดี\nx-xxxx-xxxx222-7\n' + tail, 17, 'SCB'],
    ['SCB ◊' + scb + '8 นาย สมชาย ใ.\nxxx-xxx111-1\nไปยัง\nนาย สมชาย ใจดี\nx-xxxx-xxxx222-7\n' + tail, 17, 'SCB']
    ,[ttb + 'ttb\nXXX-X-XX111-4\nttb\nPrompt Pay\nนาย สมชาย ใจดี\nX-XXXX-XXXX2-22-7\nรหัสอ้างอิง: 270102012021000000\n2027\nODisney', 5, 'TTB']
  ].forEach(([text, amount, bank]) => {
    const s = ctx.parseSlip(text, n);
    assert.deepEqual([s.amount, s.date.slice(0, 10), s.fromBank, s.toBank, s.to, ctx.slipType(s, me)], [amount, '2027-01-02', bank, 'PROMPTPAY', 'นาย สมชาย ใจดี', 'ย้ายเงิน']);
  });
});

test('ยอดธนาคาร: เก็บเฉพาะค่าที่ถูกต้อง', () => {
  const s = makeServer(), key = s.key(), go = ops => JSON.parse(JSON.stringify(s.post({ key, action: 'sync', ops }).state.bank));
  assert.equal(go([]), null);
  assert.deepEqual(go([{ op: 'bank', bank: { acc: { KBANK: { bal: 100.5, at: '2027-01-02 07:00' }, '<b>': { bal: 1, at: '2027-01-02 07:00' }, SCB: { bal: 'x', at: '' } }, pp: 'SCB' } }]), { acc: { KBANK: { bal: 100.5, at: '2027-01-02 07:00' } }, pp: '' });
  assert.deepEqual(go([{ op: 'bank', bank: { acc: { KBANK: { bal: 1, at: '2027-01-02 07:00', inc: [], add: ['t-a1', '<b>'] } }, pp: '' } }]).acc.KBANK, { bal: 1, at: '2027-01-02 07:00', inc: [], add: ['t-a1'] });
  assert.deepEqual(go([{ op: 'bank', bank: { acc: {}, pp: '' } }]), { acc: {}, pp: '' });
});

test('อ่านเดือนไม่ออก ใช้วันที่จากรหัสอ้างอิง', () => {
  const { ctx } = makeServer(), d = t => ctx.parseSlip(t, new Date('2027-01-02T12:00:00+07:00')).date;
  assert.equal(d('SCB\nโอนเงินสำเร็จ\n02g.月.2570- 01:41\nรหัสอ้างอิง: 202701020zmTest00000000\n17.00'), '2027-01-02 01:41');
  assert.equal(d('โอนเงินสำเร็จ\n017002092044AOR00000\n17.00 บาท'), '');
});

test('แจ้งเตือนเงินเข้า: ยอด ชื่อ และข้อความที่ต้องไม่เก็บ', () => {
  const { ctx } = makeServer();
  [['เงินเข้า 1,500.00 บาท บัญชี xxx-x-x1111-x คงเหลือ 9,999.00 บาท', 1500], ['รับโอนจากบัญชี X1111 คงเหลือ 9,000.00 บ. จำนวน 250.50 บ.', 250.5], ['มีเงินเข้า 20 บาท', 20], ['You received THB 1,000.00', 1000],
    ['02/01/70 07:15 บช X-1111 เงินเข้า 75.00 ใช้ได้ 1,234.56', 75], ['เงินเข้าบัญชี', null]].forEach(([t, v]) => { assert.equal(ctx.isMoneyIn(t), true, t); assert.equal(ctx.noticeAmount(t), v, t); });
  ['รหัส OTP 123456 เงินเข้า 50 บาท', 'โอนเงินเข้าบัญชี นาย ก สำเร็จ 50.00 บาท', 'เงินออก 30.00 บาท', 'โปรโมชันบัตรเครดิต'].forEach(t => assert.equal(ctx.isMoneyIn(t), false, t));
});

test('แจ้งเตือนเงินเข้าไม่นับซ้ำกับสลิปโอนหาตัวเอง', () => {
  const mk = () => { const s = makeServer(), key = s.key(); s.post({ key, action: 'sync', ops: [{ op: 'me', names: ['สมชาย ใจดี'] }] }); return [s, b => s.post({ key, ...b })]; };
  const bkk = new Date(Date.now() + 7 * 36e5), hm = bkk.toISOString().slice(11, 16), mo = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'][bkk.getUTCMonth()];
  const slip = (v, ref, bank = 'ธ.ไทยพาณิชย์') => `โอนเงินสำเร็จ\n${bkk.getUTCDate()} ${mo} ${(bkk.getUTCFullYear() + 543) % 100} ${hm} น.\nนาย สมชาย ใ\nธ.กสิกรไทย\nxxx-x-x1111-x\nนาย สมชาย ใจดี\n${bank}\nxxx-x-x2222-x\nจำนวน:\n${v} บาท\nเลขที่รายการ:\n${ref}`;
  const note = (v, bank = 'SCB') => ({ action: 'notice', bank, text: `เงินเข้า ${v} บาท จาก นาย สมชาย ใจดี` });
  // แจ้งเตือนมาก่อน ยืนยันไปแล้ว สลิปตามมา
  let [s, go] = mk();
  assert.equal(go(note('100.00')).result, 'added');
  let q = go({ action: 'sync' }).state.slips[0];
  assert.deepEqual([q.type, q.amount, q.bank, q.from], ['รับ', 100, '>SCB', 'นาย สมชาย ใจดี']);
  go({ action: 'sync', ops: [{ op: 'tx', row: { id: 't-' + q.id, date: q.date, type: 'รับ', amount: 100, bank: '>SCB', name: q.from, src: 'จากสลิป' } }, { op: 'slip', id: q.id, status: 'ยืนยันแล้ว' }] });
  go({ action: 'slip', text: slip('100.00', '017002010713BOR00001') });
  let st = go({ action: 'sync' }).state;
  assert.equal(st.tx.length, 0); assert.deepEqual(st.slips.map(x => x.type), ['ย้ายเงิน']);
  // สลิปมาก่อน
  [s, go] = mk();
  go({ action: 'slip', text: slip('100.00', '017002010713BOR00002') });
  assert.equal(go(note('100.00')).result, 'duplicate');
  assert.equal(go(note('100.00', 'TTB')).result, 'added'); // คนละธนาคาร
  assert.equal(go(note('101.00')).result, 'added');        // คนละยอด
  assert.equal(go(note('5.00', 'XX')).error, 'bad_bank');
  // ปรับตัวอ่านใหม่แล้วแจ้งเตือนต้องไม่เพี้ยน
  s.props.PARSER = '1'; st = go({ action: 'sync' }).state;
  assert.deepEqual(st.slips.filter(x => x.id.startsWith('n-')).map(x => [x.type, x.amount]), [['รับ', 100], ['รับ', 101]]);
});

test('เงินเดือนประจำ: เก็บค่าถูกต้อง และแจ้งเตือนยอดเดียวกันไม่นับซ้ำ', () => {
  const s = makeServer(), key = s.key(), go = b => JSON.parse(JSON.stringify(s.post({ key, ...b }))), at = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10) + ' 06:00';
  assert.deepEqual(go({ action: 'sync', ops: [{ op: 'plan', plan: { income: 30000, save: 1, day: '25', bank: 'KBANK', from: '2027-01', skip: 'x', z: 1 } }] }).state.plan, { income: 30000, save: 1, day: 25, bank: 'KBANK', from: '2027-01' });
  go({ action: 'sync', ops: [{ op: 'tx', row: { id: 'pay-2027-01', date: at, type: 'รับ', amount: 30000, bank: '>KBANK', name: 'เงินเดือน', src: 'เพิ่มให้เอง' } }] });
  assert.equal(go({ action: 'notice', bank: 'KBANK', text: 'เงินเข้า 30,000.00 บาท' }).result, 'duplicate');
  assert.equal(go({ action: 'notice', bank: 'KBANK', text: 'เงินเข้า 500.00 บาท' }).result, 'added');
});

test('เงินเดือนรายเดือน: เก็บเฉพาะเดือนและยอดที่ถูกต้อง', () => {
  const s = makeServer(), key = s.key(), st = JSON.parse(JSON.stringify(s.post({ key, action: 'sync', ops: [{ op: 'plan', plan: { income: 30000, save: 2000, pays: { '2027-02': '28000', '2027-03': 0, x: 5, '2027-04': 'abc', '2027-05': -1, '2027-06': '' } } }] }).state));
  assert.deepEqual(st.plan, { income: 30000, save: 2000, pays: { '2027-02': 28000, '2027-03': 0 } });
  assert.equal(st.planV, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(s.post({ key, action: 'sync', ops: [{ op: 'plan', plan: { income: 1, save: 0, safe: { days: '180', live: 8000, cut: '', n: 6, sso: 0, x: 1 } } }] }).state.plan.safe)), { days: 180, live: 8000, n: 6, sso: 0 });
});

test('แลกสรุปกับแอปอื่น: ส่งเฉพาะเปอร์เซ็นต์ และพังแล้วไม่กระทบงานหลัก', () => {
  const s = makeServer(), key = s.key(), plain = x => JSON.parse(JSON.stringify(x));
  assert.equal(s.post({ key, action: 'sync' }).state.hub, 0);
  assert.deepEqual(plain(s.post({ key, action: 'hub', goalPct: 5 })), { ok: true, hub: null });
  const files = {}; s.ctx.console = { error() {} };
  s.ctx.Utilities.newBlob = t => t;
  s.ctx.Drive = { Files: { list: o => ({ files: Object.keys(files).filter(n => o.q.includes("'" + n + "'")).map(id => ({ id })) }), create: (m, b) => { files[m.name] = b; return { id: m.name }; }, update: (m, id, b) => { files[id] = b; }, get: id => ({ getDataAsString: () => files[id] }) } };
  assert.equal(s.post({ key, action: 'sync' }).state.hub, 1);
  assert.deepEqual(plain(s.post({ key, action: 'hub', goalPct: 35.9 }).hub), {});
  const out = JSON.parse(files['hub_money-app.json']); assert.equal(out.canadaGoalPct, 35); assert.deepEqual(Object.keys(out), ['v', 'at', 'canadaGoalPct']);
  files['hub_in_money-app.json'] = '{"v":1,"apps":{}}'; assert.equal(s.post({ key, action: 'hub', goalPct: null }).hub.v, 1);
  assert.equal('canadaGoalPct' in JSON.parse(files['hub_money-app.json']), false);
  assert.equal(s.post({ key: 'x', action: 'hub' }).error, 'bad_key');
});

test('บิลหักอัตโนมัติ: เก็บธนาคารที่หัก และเติมคอลัมน์ให้ชีตเดิม', () => {
  const s = makeServer(), key = s.key(), go = row => s.post({ key, action: 'sync', ops: [{ op: 'fixed', row }] }).state;
  go({ id: 'f1', name: 'เดิม', amount: 10, day: 1, cat: '', slip: '', order: 1 });
  const g = s.sheets['รายจ่ายประจำ'].g, i = g[0].indexOf('หักอัตโนมัติ'); g.forEach(r => r.splice(i, 1)); assert.equal(g[0].includes('หักอัตโนมัติ'), false);
  const st = go({ id: 'f2', name: 'ผ่อน', amount: 100, day: 10, cat: '', slip: '', order: 2, auto: 'SCB' });
  assert.deepEqual(st.fixed.map(f => [f.name, f.auto]), [['เดิม', ''], ['ผ่อน', 'SCB']]); assert.equal(st.autoV, 1);
});

test('สลิปจ่ายบิล ttb วันที่ 30 ธ.ค. เก็บไว้ให้เลือกเป็นบิล แต่ไม่ขึ้นหน้าตรวจ', () => {
  const s = makeServer(), key = s.key(), slip = d => `จ่ายบิลสำเร็จ\n${d} ธ.ค. 69, 07:18 น.\n7,400.25\nค่าธรรมเนียม 0.00\nttb\nนาย สมชาย ใจดี\nXXX-X-XX111-1\nttb\nttb\nบัตรเครดิต ทีทีบี\n(0000)\nรายละเอียด\nหมายเลขบัตร\n4000-00XX-XXXX-0000\nรหัสอ้างอิง: 2612${d}071800000000`;
  const go = text => s.post({ key, action: 'slip', text }).result;
  assert.equal(go(slip('29')), 'too_old'); assert.equal(go(slip('30')), 'added_old'); assert.equal(go(slip('30')), 'duplicate');
  const st = s.post({ key, action: 'sync' }).state;
  assert.equal(st.slips.length, 0); assert.deepEqual(st.old.map(x => [x.to, x.amount, x.date]), [['บัตรเครดิต ทีทีบี', 7400.25, '2026-12-30 07:18']]);
});

test('สลิปกรุงไทยจ่ายค่าน้ำ: ไม่หยิบงวดที่ค้างเป็นวันจ่าย และอ่านชื่อที่มีดอกจันได้', () => {
  const top = ['Krungthai', 'กรุงไทย', 'จ่ายบิลสำเร็จ', 'รหัสอ้างอิง mKTB3000000001', 'จาก', 'NAME', 'กรุงไทย', 'XXX-X-XX111-1', 'ไปยัง', 'การประปานครหลวง (กปน.)', '(7337)'];
  const L = ['ทะเบียนผู้ใช้น้ำ', 'จำนวนเงิน', 'ยอดค้างจ่ายประจำเดือน 16/12/69', 'ค่าธรรมเนียมเกินกำหนด', 'ค่าธรรมเนียม', 'วันที่ทำรายการ'], R = ['50000001', '125.25 บาท', '110.25 บาท', '15.00 บาท', '0.00 บาท', '02 ม.ค. 2570 - 00:39'];
  const forms = [L.map((l, i) => l + ' ' + R[i]), L.flatMap((l, i) => [l, R[i]]), [...L, ...R], [...R, ...L]];
  forms.forEach(f => ['สมชาย ใ***', 'สมชาย ใ* * *', 'สมชาย ใ *'].forEach(n => {
    const s = makeServer(), key = s.key(); s.post({ key, action: 'sync', ops: [{ op: 'me', names: ['สมชาย ใจดี'] }] });
    assert.equal(s.post({ key, action: 'slip', text: [...top, ...f].join('\n').replace('NAME', n) }).result, 'added');
    const x = s.post({ key, action: 'sync' }).state.slips[0];
    assert.deepEqual([x.amount, x.date, x.type, x.to, x.bank], [125.25, '2027-01-02 00:39', 'จ่าย', 'การประปานครหลวง (กปน.)', 'KTB']);
  }));
});

test('ตั้งชื่อหมวดใหม่: เก็บชื่อที่แสดงแยก ชื่อเดิมและงบไม่เปลี่ยน', () => {
  const s = makeServer(), key = s.key(), go = row => s.post({ key, action: 'sync', ops: [{ op: 'cat', row }] }).state.cats.find(c => c.type === 'จ่าย' && c.name === 'อาหาร');
  go({ type: 'จ่าย', name: 'อาหาร', budget: 500 }); const c = go({ type: 'จ่าย', name: 'อาหาร', label: 'กินข้าว' });
  assert.deepEqual([c.label, c.budget], ['กินข้าว', 500]); assert.equal(s.sheets['หมวดและงบ'].g.filter(r => r[1] === 'อาหาร').length, 1);
});

test('บัญชีเงินเก็บ: เก็บเฉพาะธนาคารที่ตั้งยอดไว้', () => {
  const s = makeServer(), key = s.key(), go = bank => JSON.parse(JSON.stringify(s.post({ key, action: 'sync', ops: [{ op: 'bank', bank }] }).state.bank)), acc = { SCB: { bal: 5, at: '2027-01-01 10:00' } };
  assert.deepEqual(go({ acc, pp: '', sv: 'SCB' }), { acc, pp: '', sv: 'SCB' }); assert.deepEqual(go({ acc, pp: '', sv: 'KBANK' }), { acc, pp: '' });
});

test('สลิป SCB ที่บอกปลายทางด้วยโลโก้: รู้ธนาคารจากเลขท้ายบัญชีของเรา', () => {
  const s = makeServer(), key = s.key(); s.post({ key, action: 'sync', ops: [{ op: 'me', names: ['สมชาย ใจดี'] }] });
  const scb = (ref, acct, to = 'นาย สมชาย ใจดี') => `SCB\nโอนเงินสำเร็จ\n02 ม.ค. 2570 - 22:18\nรหัสอ้างอิง: 20270102${ref}\nจาก\nไปยัง\nนาย สมชาย ใ.\nxxx-xxx490-1\n${to}\n${acct}\nจำนวนเงิน\n5,000.00\n2027`;
  const go = text => { s.post({ key, action: 'slip', text }); return s.post({ key, action: 'sync' }).state.slips.slice(-1)[0]; };
  const first = go(scb('0aaaaaaaaaaaaaaa', 'x-6785')); assert.equal(first.bank, 'SCB'); // ยังไม่เคยเห็นบัญชีนี้
  s.post({ key, action: 'sync', ops: [{ op: 'tx', row: { id: 't-' + first.id, date: first.date, type: 'ย้ายเงิน', amount: 5000, bank: 'SCB', src: 'จากสลิป', name: 'x' } }, { op: 'slip', id: first.id, status: 'ยืนยันแล้ว' }] });
  assert.equal(go(K('โอนเงินสำเร็จ', '', 'ร้านทดสอบ', '016001121812AOR07777', '10.00 บาท').replace(/xxx-x-x\d{4}-x/i, 'xxx-x-x1678-x')).bank.split('>')[0], 'KBANK');
  const x = go(scb('0bbbbbbbbbbbbbbb', 'x-6785')); assert.deepEqual([x.bank, x.type], ['SCB>KBANK', 'ย้ายเงิน']);
  assert.equal(go(scb('0ccccccccccccccc', 'x-6795')).bank, 'SCB'); // เลขไม่ตรง ไม่เดา
  assert.equal(go(scb('0ddddddddddddddd', 'x-6785', 'นาย คนอื่น ทดสอบ')).bank, 'SCB'); // คนอื่นที่เลขท้ายบังเอิญตรง
  s.props.PARSER = '9'; assert.equal(s.post({ key, action: 'sync' }).state.tx[0].bank, 'SCB>KBANK'); // รายการเดิมถูกแก้ให้
});

test('หนี้สิน: เก็บเฉพาะค่าที่ถูกต้อง', () => {
  const s = makeServer(), key = s.key(), d = { id: 'd-1', name: 'กู้', kind: 'loan', full: 1000, left: 500, at: '2027-01-02 10:00', rate: 6.5, pay: 100, start: '2024-01-05', end: '2029-01-05', bill: 'm2027-02+2027-03-f1' };
  const got = s.post({ key, action: 'sync', ops: [{ op: 'plan', plan: { income: 1, save: 0, cut: 12, inst: [{ id: 'i-1', name: 'ตู้เย็น', pay: 1000, n: 10, from: '2026-12', price: 9500, z: 1 }, { id: 'i-2', pay: 0, n: 3, from: '2026-12' }], debts: [{ ...d, z: 1 }, { ...d, id: '<b>' }, { ...d, at: 'x' }] } }] }).state.plan.debts;
  assert.deepEqual(JSON.parse(JSON.stringify(got)), [d]);
  const plan = s.post({ key, action: 'sync' }).state.plan; assert.equal(plan.cut, 12);
  assert.deepEqual(JSON.parse(JSON.stringify(plan.inst)), [{ id: 'i-1', name: 'ตู้เย็น', pay: 1000, n: 10, from: '2026-12', price: 9500 }]);
});
