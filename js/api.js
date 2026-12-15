/* 기계약DB 배정 시스템 - 공통 API 클라이언트 */
window.DB = window.DB || {};
DB.TIMEOUT_MS = 25000;
/* 신청서 제출: 사진 업로드 + 서버의 PDF 변환 + 동시 제출 대기(서버 잠금)가 겹치면 25초를 넘을 수 있어 더 기다린다 */
DB.SUBMIT_TIMEOUT_MS = 90000;
DB.SUBMIT_ACTIONS = { 'apply.public': 1, 'apply.submit': 1, 'admin.applyDirect': 1 };
/* 관리자 일괄 업로드: 수십~수백 행을 서버가 처리하는 시간이 25초를 넘을 수 있어 더 기다린다 */
DB.LONG_TIMEOUT_MS = 120000;
DB.LONG_ACTIONS = { 'admin.uploadAllocations': '배정 결과 일괄 반영', 'admin.uploadUsers': '배정자 마스터 업로드' };   // 값 = 처리 끝에 접속·업로드 로그에 남는 동작명
DB.IMG_MAX_EDGE = 2400;            // 신청서 사진 긴 변(px) — A4 글자·서명이 읽히는 수준
DB.IMG_QUALITY = 0.85;
DB.SHRINK_OVER = 1024 * 1024;      // 이보다 작은 사진은 그대로 보낸다
DB.API_URL = 'https://script.google.com/macros/s/AKfycbwNJ-cgrYkMLgF9Mj3M5EMGUFzcwz2BPa5X7Gbrrg4g5yrfcbIEIGHrKqT87Wh_w3od/exec';

DB.token = function () { try { return sessionStorage.getItem('db_token') || ''; } catch (e) { return ''; } };
DB.setToken = function (t) { try { if (t) sessionStorage.setItem('db_token', t); else sessionStorage.removeItem('db_token'); } catch (e) {} };

/** Apps Script 웹앱 호출. text/plain 으로 보내 CORS preflight 를 피한다. */
DB.api = async function (action, payload) {
  /* 응답을 받지 못한 오류(시간초과·연결 실패·해석 실패)에는 network 표시 — 일괄 제출이 '접수됐는지 모름' 으로 분류한다 */
  var netErr = function (msg) { var er = new Error(msg); er.network = true; return er; };
  var submit = !!DB.SUBMIT_ACTIONS[action];
  if (submit && payload && payload.file) payload = Object.assign({}, payload, { file: await DB.shrinkUploadImage(payload.file) });
  var longJob = Object.prototype.hasOwnProperty.call(DB.LONG_ACTIONS, action);
  var ms = longJob ? DB.LONG_TIMEOUT_MS : (submit ? DB.SUBMIT_TIMEOUT_MS : DB.TIMEOUT_MS);
  var body = JSON.stringify(Object.assign({ token: DB.token() }, payload || {}, { action: action })   /* action 은 맨 뒤 — payload 에 같은 이름이 있어도 API 이름이 덮이지 않게 */);
  var res;
  var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms) : null;
  if (window.diag) diag('요청 시작: ' + action);
  try {
    res = await fetch(DB.API_URL, { method: 'POST', body: body, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: ctrl ? ctrl.signal : undefined });
  } catch (e) {
    if (window.diagShow) diagShow('요청 실패: ' + (e && (e.name + ' ' + e.message)));
    /* 브라우저가 기다리기를 멈춰도 서버는 계속 처리한다 → 제출은 이미 접수됐을 수 있으니 다시 내기 전에 확인하게 한다 */
    if (e && e.name === 'AbortError' && submit) throw netErr('제출 응답이 ' + Math.round(ms / 1000) + '초 안에 오지 않았습니다. 서버에는 이미 접수됐을 수 있으니, 다시 제출하기 전에 첫 화면의 「내 신청 확인하기」(로그인했다면 신청 목록 새로고침)로 접수 여부를 먼저 확인해 주세요.');
    if (e && e.name === 'AbortError' && longJob) throw netErr('서버 응답이 ' + Math.round(ms / 1000) + '초 안에 오지 않았습니다. 서버에서 계속 처리 중일 수 있습니다. 1~2분 뒤 관리 탭 「접속 · 업로드 로그」에서 \'' + DB.LONG_ACTIONS[action] + ' · 성공\' 기록을 확인하고, 없을 때만 다시 올려 주세요. (같은 파일을 다시 올려도 사람별로 덮어써서 중복되지 않습니다.)');
    if (e && e.name === 'AbortError') throw netErr('서버 응답이 ' + Math.round(ms / 1000) + '초 안에 오지 않았습니다. 네트워크(회사망 차단·광고 차단기)를 확인하고 다시 시도해 주세요.');
    throw netErr('서버에 연결할 수 없습니다. 네트워크 상태를 확인해 주세요. (' + (e && e.message ? e.message : 'fetch 실패') + ')');
  } finally { if (timer) clearTimeout(timer); }
  if (window.diag) diag('응답 수신: HTTP ' + res.status + ' (' + action + ')');
  var text = await res.text();
  var json;
  try { json = JSON.parse(text); }
  catch (e) {
    if (/Authorization|권한|승인|Google|Script function not found/i.test(text)) throw netErr('서버가 아직 승인되지 않았습니다. 담당자가 Apps Script 편집기에서 setup()을 실행해 권한을 승인해야 합니다.');
    throw netErr('서버 응답을 해석할 수 없습니다 (HTTP ' + res.status + ').');
  }
  if (!json.ok) {
    var err = new Error(json.error || '알 수 없는 오류');
    if (json.auth === false) err.auth = false;
    throw err;
  }
  return json;
};

DB.esc = function (s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
DB.fileToBase64 = function (file) {
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () { var s = String(r.result || ''); var i = s.indexOf(','); if (i < 0) reject(new Error('파일을 읽을 수 없습니다.')); else resolve(s.slice(i + 1)); };
    r.onerror = function () { reject(new Error('파일을 읽을 수 없습니다.')); };
    r.readAsDataURL(file);
  });
};
/**
 * 신청서 사진 { name, type, base64 } 를 긴 변 DB.IMG_MAX_EDGE · JPEG DB.IMG_QUALITY 로 줄인다 (투명 영역은 흰 배경).
 * PDF·작은 사진·브라우저가 못 여는 이미지·줄여도 작아지지 않는 경우는 원본 그대로 돌려준다 (제출을 막지 않음).
 */
DB.shrinkUploadImage = function (file) {
  return new Promise(function (resolve) {
    var type = String(file && file.type || '').toLowerCase();
    if (!file || !file.base64 || !/^image\/(jpeg|png|webp)$/.test(type) || file.base64.length * 0.75 < DB.SHRINK_OVER) { resolve(file); return; }
    var img = new Image();
    img.onload = function () {
      try {
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, DB.IMG_MAX_EDGE / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        var url = c.toDataURL('image/jpeg', DB.IMG_QUALITY), i = url.indexOf(','), b64 = i >= 0 ? url.slice(i + 1) : '';
        if (!b64 || url.indexOf('data:image/jpeg') !== 0 || b64.length >= file.base64.length) { resolve(file); return; }
        if (window.diag) diag('신청서 사진 축소: ' + w + 'x' + h + ' → ' + c.width + 'x' + c.height + ', ' + Math.round(file.base64.length * 0.75 / 1024) + 'KB → ' + Math.round(b64.length * 0.75 / 1024) + 'KB');
        resolve({ name: String(file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', base64: b64 });
      } catch (e) { resolve(file); }
    };
    img.onerror = function () { resolve(file); };
    img.src = 'data:' + type + ';base64,' + file.base64;
  });
};
DB.fileToArrayBuffer = function (file) {
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () { resolve(r.result); };
    r.onerror = function () { reject(new Error('파일을 읽을 수 없습니다.')); };
    r.readAsArrayBuffer(file);
  });
};

/* ───────── 일괄(여러 줄) 제출 순수 로직: DOM 없이 node vm 으로 시험한다 ───────── */
DB.BULK_MAX_ROWS = 50;
DB.BULK_BUSY_MSG = '다른 처리와 겹쳐 서버 대기 시간이 지났습니다. 잠시 후 다시 제출해 주세요.';
DB.BULK_UNKNOWN_MSG = '응답을 받지 못했습니다. 이미 접수됐을 수 있으니 목록에서 확인한 뒤 다시 제출하세요.';
/** 오류 → { kind: auth|unknown|dup|busy|fail, msg, id } */
DB.bulkClassify = function (err) {
  var msg = String(err && err.message || err || '');
  if (err && err.auth === false) return { kind: 'auth', msg: msg, id: '' };
  if (err && err.network) return { kind: 'unknown', msg: msg, id: '' };
  var m = /\(((?:AP|CT)-[0-9-]+)/.exec(msg);
  if (msg.indexOf('이미') >= 0 && m) return { kind: 'dup', msg: msg, id: m[1] };
  if (/lock|잠금/i.test(msg)) return { kind: 'busy', msg: DB.BULK_BUSY_MSG, id: '' };
  return { kind: 'fail', msg: msg, id: '' };
};
/**
 * 줄 검사. opts = { mode: 'admin'|'manager', regions: [...], hqOk: fn(hq), maxBytes }
 * ok·dup 줄은 검사하지 않고 번호만 표 안 중복 판정에 쓴다. 반환 { todo, invalid, empty } (줄 객체 배열)
 */
DB.bulkValidate = function (rows, opts) {
  opts = opts || {};
  var admin = opts.mode === 'admin', todo = [], invalid = [], empty = [], cnt = {};
  var val = function (v) { return String(v === undefined || v === null ? '' : v).trim(); };
  rows.forEach(function (r) {
    r.empty = !(val(r.no) || val(r.name) || val(r.hq) || val(r.br) || val(r.phone) || val(r.r1) || val(r.r2) || val(r.r3) || r.file);
    if (!r.empty && val(r.no)) cnt[val(r.no)] = (cnt[val(r.no)] || 0) + 1;
  });
  rows.forEach(function (r) {
    if (r.empty) { empty.push(r); return; }
    if (r.status === 'ok' || r.status === 'dup') return;
    var msg = '', no = val(r.no), name = val(r.name), phone = String(r.phone || '').replace(/\D/g, '');
    var regs = [val(r.r1), val(r.r2), val(r.r3)];
    if (!/^\d{6}$/.test(no)) msg = '사용인번호는 숫자 6자리';
    else if (cnt[no] > 1) msg = '표 안에 같은 사용인번호가 있습니다';
    else if (!name) msg = '이름을 입력하세요';
    else if (name.length > 30 || val(r.br).length > 30) msg = '이름·지점은 30자 이내';
    else if (admin && !val(r.hq)) msg = '본부를 입력하세요';
    else if (admin && opts.hqOk && !opts.hqOk(val(r.hq))) msg = '본부명 확인 (OO본부)';
    else if (phone && phone.length < 9) msg = '휴대폰번호 확인 (숫자 9자리 이상)';
    else if (!regs[0]) msg = '1순위 지역을 고르세요';
    else if (!regs[1] && regs[2]) msg = '2순위부터 차례로 고르세요';
    else {
      var seen = {};
      for (var i = 0; i < 3 && !msg; i++) {
        if (!regs[i]) continue;
        if (seen[regs[i]]) msg = '같은 지역 중복: ' + regs[i];
        else if (opts.regions && opts.regions.length && opts.regions.indexOf(regs[i]) < 0) msg = '선택할 수 없는 지역: ' + regs[i];
        seen[regs[i]] = 1;
      }
    }
    if (!msg && !admin && !r.file) msg = '신청서 파일을 첨부하세요';
    if (!msg && r.file && opts.maxBytes && r.file.size > opts.maxBytes) msg = '신청서 파일이 ' + Math.round(opts.maxBytes / 1048576) + 'MB를 넘습니다';
    if (msg) { r.status = 'invalid'; r.msg = msg; invalid.push(r); }
    else { if (r.status === 'invalid') { r.status = 'idle'; r.msg = ''; } todo.push(r); }
  });
  return { todo: todo, invalid: invalid, empty: empty };
};
/**
 * 줄을 표 순서대로 하나씩 보낸다 (동시 실행 없음). opts = { send: row => Promise, onUpdate: row => void, shouldStop: () => bool }
 * 대상: 비어 있지 않고 상태가 idle | fail | unknown 인 줄. 응답 없음(network)·세션 만료(auth)는 즉시 중단한다.
 * 반환 { ok, dup, fail, unknown, left, stopped }  (ok·dup·fail·unknown 은 표 전체 기준, left = 남은 idle 줄 수)
 */
DB._bulkBusy = false;
DB.bulkRun = function (rows, opts) {
  if (DB._bulkBusy) return Promise.reject(new Error('이미 제출 중입니다.'));
  DB._bulkBusy = true;
  var note = function (r) { if (opts.onUpdate) opts.onUpdate(r); };
  return (async function () {
    var stopped = '';
    try {
      var targets = rows.filter(function (r) { return !r.empty && (r.status === 'idle' || r.status === 'fail' || r.status === 'unknown'); });
      for (var i = 0; i < targets.length; i++) {
        var r = targets[i];
        if (opts.shouldStop && opts.shouldStop()) { stopped = 'user'; break; }
        r.status = 'sending'; r.msg = ''; note(r);
        try {
          var res = await opts.send(r);
          r.status = 'ok'; r.result = res; r.id = res && res.id || ''; r.msg = ''; note(r);
        } catch (e) {
          var c = DB.bulkClassify(e);
          r.msg = c.msg;
          if (c.kind === 'dup') { r.status = 'dup'; r.id = c.id; }
          else if (c.kind === 'unknown') { r.status = 'unknown'; r.msg = DB.BULK_UNKNOWN_MSG; stopped = 'network'; }
          else if (c.kind === 'auth') { r.status = 'fail'; stopped = 'auth'; }
          else r.status = 'fail';
          note(r);
          if (stopped) break;
        }
      }
    } finally { DB._bulkBusy = false; }
    var out = { ok: 0, dup: 0, fail: 0, unknown: 0, left: 0, stopped: stopped };
    rows.forEach(function (r) {
      if (r.empty) return;
      if (r.status === 'idle') out.left++;
      else if (out[r.status] !== undefined) out[r.status]++;
    });
    return out;
  })();
};
