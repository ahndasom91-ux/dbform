/* 기계약DB 배정 시스템 - 공통 API 클라이언트 */
window.DB = window.DB || {};
DB.TIMEOUT_MS = 25000;
/* 신청서 제출: 사진 업로드 + 서버의 PDF 변환 + 동시 제출 대기(서버 잠금)가 겹치면 25초를 넘을 수 있어 더 기다린다 */
DB.SUBMIT_TIMEOUT_MS = 90000;
DB.SUBMIT_ACTIONS = { 'apply.public': 1, 'apply.submit': 1 };
DB.IMG_MAX_EDGE = 2400;            // 신청서 사진 긴 변(px) — A4 글자·서명이 읽히는 수준
DB.IMG_QUALITY = 0.85;
DB.SHRINK_OVER = 1024 * 1024;      // 이보다 작은 사진은 그대로 보낸다
DB.API_URL = 'https://script.google.com/macros/s/AKfycbwNJ-cgrYkMLgF9Mj3M5EMGUFzcwz2BPa5X7Gbrrg4g5yrfcbIEIGHrKqT87Wh_w3od/exec';

DB.token = function () { try { return sessionStorage.getItem('db_token') || ''; } catch (e) { return ''; } };
DB.setToken = function (t) { try { if (t) sessionStorage.setItem('db_token', t); else sessionStorage.removeItem('db_token'); } catch (e) {} };

/** Apps Script 웹앱 호출. text/plain 으로 보내 CORS preflight 를 피한다. */
DB.api = async function (action, payload) {
  var submit = !!DB.SUBMIT_ACTIONS[action];
  if (submit && payload && payload.file) payload = Object.assign({}, payload, { file: await DB.shrinkUploadImage(payload.file) });
  var ms = submit ? DB.SUBMIT_TIMEOUT_MS : DB.TIMEOUT_MS;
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
    if (e && e.name === 'AbortError' && submit) throw new Error('제출 응답이 ' + Math.round(ms / 1000) + '초 안에 오지 않았습니다. 서버에는 이미 접수됐을 수 있으니, 다시 제출하기 전에 첫 화면의 「내 신청 확인하기」(로그인했다면 신청 목록 새로고침)로 접수 여부를 먼저 확인해 주세요.');
    if (e && e.name === 'AbortError') throw new Error('서버 응답이 ' + Math.round(ms / 1000) + '초 안에 오지 않았습니다. 네트워크(회사망 차단·광고 차단기)를 확인하고 다시 시도해 주세요.');
    throw new Error('서버에 연결할 수 없습니다. 네트워크 상태를 확인해 주세요. (' + (e && e.message ? e.message : 'fetch 실패') + ')');
  } finally { if (timer) clearTimeout(timer); }
  if (window.diag) diag('응답 수신: HTTP ' + res.status + ' (' + action + ')');
  var text = await res.text();
  var json;
  try { json = JSON.parse(text); }
  catch (e) {
    if (/Authorization|권한|승인|Google|Script function not found/i.test(text)) throw new Error('서버가 아직 승인되지 않았습니다. 담당자가 Apps Script 편집기에서 setup()을 실행해 권한을 승인해야 합니다.');
    throw new Error('서버 응답을 해석할 수 없습니다 (HTTP ' + res.status + ').');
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
