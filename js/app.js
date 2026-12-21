/* 기계약DB 배정 시스템 - 화면 로직 (prototype.html 을 API 연동으로 옮긴 것) */
(function () {
  'use strict';

  var esc = DB.esc;
  function $(id) { return document.getElementById(id); }
  var STATUS_FLOW = ['접수', '접수완료'];                       // 정상 흐름
  var STATUS_ALL = ['접수', '보완', '접수완료', '반려'];          // 관리자가 고를 수 있는 상태 (서버 STATUS_ALL 과 동일)
  var CANCELABLE = ['접수', '보완'];                             // 확정(접수완료) 뒤에는 취소 불가 (서버 CANCELABLE 과 동일)
  var REGIONS = ['서울', '경기', '인천', '강원', '충북', '충남', '대전', '세종', '전북', '전남', '광주', '경북', '경남', '대구', '울산', '부산', '제주'];
  var USERS_ALLOWED = ['사용인번호', '이름', '본부', '사업단', '지점', '역할', '휴대폰번호', '휴대폰해시', '위촉상태', '사용여부', '연락처'];
  var FORBIDDEN_COLS = ['주민', '주소', '계좌', '고객명', '계약번호', '이메일', '생년월일', '급여', '수당'];

  var S = { me: null, boot: null, pendingFile: null, applyFormType: null, fbValidation: null, feed: null, statMonth: '' };

  /* ───────── 공통 ───────── */
  function toast(msg, kind) {
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    $('toasts').appendChild(el);
    setTimeout(function () { el.remove(); }, 4200);
  }
  function pillOf(status) {
    var m = { '배정': 'ok', '접수완료': 'ok', '배정완료': 'ok', '제출완료': 'ok', '성공': 'ok', '완료': 'ok', '메일 발송 완료': 'ok', '제외완료': 'ok', '보완': 'wait',
      '미배정': 'stop', '반려': 'stop', '보완필요': 'stop', '거부': 'stop', '실패': 'stop', '제외 신청': 'stop',
      '보류': 'wait', '검토중': 'wait', '부분제출': 'wait', '배정대기': 'wait', '처리대기': 'wait', '대기': 'wait', '발송 준비 중': 'wait',
      '등록됨': 'ok', '미제출': 'neutral', '미신청': 'neutral', '준비 중': 'neutral', '접수': 'info', '서류확인': 'info', '모집인코드확인': 'info' };
    return '<span class="pill ' + (m[status] || 'neutral') + '">' + esc(status) + '</span>';
  }
  function monthKo(m) { return m ? m.slice(0, 4) + '년 ' + parseInt(m.slice(5), 10) + '월' : ''; }
  /* ── 접수 기간 (서버 config apply_open·apply_close·feedback_open·feedback_close · public.info.windows / me.bootstrap.config.windows) ── */
  function dateKo(ymd) { var m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return String(ymd || ''); var d = new Date(+m[1], +m[2] - 1, +m[3]); return parseInt(m[2], 10) + '월 ' + parseInt(m[3], 10) + '일(' + '일월화수목금토'[d.getDay()] + ')'; }
  function qtyNote(n) { n = parseInt(n, 10); return (n > 0 ? '배정수량은 기본 ' + n + '건이며, ' : '') + '지역별 수량이 부족한 경우 기본 수량보다 적게 배정될 수 있습니다.'; }
  function windowOf(kind) { var w = (S.boot && S.boot.config && S.boot.config.windows) || (P.info && P.info.windows) || {}; return w[kind] || { state: 'always', is_open: true }; }
  function windowLabel(w) { if (!w || w.state === 'always') return '상시 접수'; if (w.open && w.close) return dateKo(w.open) + ' ~ ' + dateKo(w.close); if (w.open) return dateKo(w.open) + '부터'; return dateKo(w.close) + '까지'; }
  /** 「신청서 접수 중」 안내 뒷부분 — 설정 「본부 TO 기본값」(서버 hq_to_default). 값이 없으면(이전 서버) '' → 마감 시각 안내로 대체 */
  function applyToTail() {
    var c = (S.boot && S.boot.config) || {}, n = c.hq_to_default;
    if (n === undefined || n === null || n === '') n = P.info && P.info.hq_to_default;
    return (n === undefined || n === null || n === '') ? '' : '본부당 신청 가능 TO : ' + n + '명';
  }
  /** 접수 기간 안내 HTML. 열려 있고 기간이 없으면 빈 문자열. openTail 을 주면 열려 있을 때 마감 시각 대신 그 문구를 붙인다. */
  function windowNoteHtml(kind, openTail) {
    var w = windowOf(kind), what = kind === 'apply' ? '신청서' : '피드백';
    if (w.state === 'always') return '';
    if (w.is_open) return '<div class="note info"><b>' + what + ' 접수 중</b>접수 기간: ' + esc(windowLabel(w)) + (openTail ? ' · ' + esc(openTail) : w.close ? ' · ' + esc(dateKo(w.close)) + ' 23:59 마감' : '') + '</div>';
    if (w.state === 'before') return '<div class="note alert"><b>' + what + ' 접수 기간이 아닙니다</b>' + esc(dateKo(w.open)) + '부터 접수합니다. (접수 기간: ' + esc(windowLabel(w)) + ')</div>';
    return '<div class="note alert"><b>' + what + ' 접수가 마감되었습니다</b>' + esc(dateKo(w.close)) + ' 마감 · 접수 기간: ' + esc(windowLabel(w)) + ' · 문의: RP영업지원팀 안다솜 과장</div>';
  }
  /** 기간 밖이면 컨테이너 안의 버튼들을 비활성화 */
  function gateButtons(root, kind, selector) {
    var w = windowOf(kind); if (w.is_open) return;
    root.querySelectorAll(selector).forEach(function (b) { b.disabled = true; b.title = (kind === 'apply' ? '신청서' : '피드백') + ' 접수 기간이 아닙니다 (' + windowLabel(w) + ')'; });
  }
  function fmtBytes(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB'; }
  function loadingHtml(msg) { return '<div class="loading"><div class="spinner"></div><span>' + esc(msg || '불러오는 중…') + '</span></div>'; }
  function errorHtml(e) { return '<div class="err">' + esc(e && e.message || e) + '</div>'; }
  function cautionHtml(title, items) {
    if (!items || !items.length) return '';
    return '<div class="note alert"><b>' + esc(title) + '</b><ul>' + items.map(function (t) { var x = String(t.body || t); return '<li' + (x.indexOf('★') >= 0 ? ' class="em-stop"' : '') + '>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
  }
  function isManager() { return !!S.me && (S.me.manage === true || S.me.role === '관리자'); }   // 관리 메뉴·산하 처리 (본인 전용 로그인·일반 사용인은 false)
  function isAdmin() { return S.me && S.me.role === '관리자'; }
  function statusLabel(a) { if (a.type !== '제외') return a.status; return { '접수완료': '제외완료' }[a.status] || a.status; }
  /* 배정 수량 = 계약자 수(배정고객수). 계약자 수가 기록되지 않은 과거 달은 서버가 계약 건수로 대신 보내며 cust_est:true. 피드백 행 수 검사는 계속 al.count(계약 건수)를 쓴다 */
  var EST_TIP = '이 달 기록에는 계약자 수(배정고객수)가 없어 계약 건수로 대신 표시한 값입니다. 계약자 수가 아닙니다.';
  function custOf(al) { var has = al.cust !== undefined && al.cust !== null; return { n: has ? al.cust : al.count, est: !has || al.cust_est === true }; }
  function custTxt(al) { var c = custOf(al); return c.est ? c.n + '건 (계약 건수)' : c.n + '명'; }
  function custBoth(al) { var c = custOf(al); return c.est ? '계약 ' + al.count + '건' : '배정 ' + c.n + '명 · 계약 ' + al.count + '건'; }
  function estMark(est) { return est ? '<sup class="est" title="' + esc(EST_TIP) + '">*</sup>' : ''; }
  function custCell(n, est) { return n ? n + estMark(est) : '<span class="dash">—</span>'; }
  var EST_NOTE = '* 표시는 계약자 수가 기록되기 전 배정분이라 계약 건수로 대신 표시한 값입니다 (계약자 수가 아님).';
  function allocLabel(a) { var al = a.alloc; if (!al || !al.status) return ''; if (al.status === '배정') return '배정 ' + custTxt(al); if (al.status === '보류') return a.type === '제외' ? '' : '보류'; return al.reason ? '미배정 · ' + al.reason : '미배정'; }
  async function call(action, payload) {
    try { return await DB.api(action, payload); }
    catch (e) { if (e.auth === false) { toast('세션이 만료되었습니다. 다시 로그인해 주세요.', 'stop'); logout(); } throw e; }
  }

  /* ───────── 로그인 ───────── */
  var IS_ANDROID = /Android/i.test(navigator.userAgent || '');

  /* 카카오톡 인앱 브라우저: 촬영·다운로드가 막히는 경우가 있어 외부 브라우저로 열도록 안내 (세션당 한 번) */
  function warnKakaoInApp() {
    if (!/KAKAOTALK/i.test(navigator.userAgent || '')) return;
    try { if (sessionStorage.getItem('kakaoWarned')) return; sessionStorage.setItem('kakaoWarned', '1'); } catch (e) {}
    if (window.confirm('카카오톡 브라우저에서는 촬영·파일 받기 등 일부 기능이 정상 작동하지 않을 수 있습니다.\n\nChrome·Safari 같은 외부 브라우저로 열어 주세요.\n\n[확인]을 누르면 외부 브라우저로 엽니다.')) {
      location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href);
    }
  }

  var P = { info: null, file: null };   // 로그인 전 화면 상태
  function publicRegionOptions(blank) {
    var list = (P.info && P.info.regions && P.info.regions.length) ? P.info.regions : REGIONS;
    // 1순위도 고정값 없이 '선택하세요' 로 시작 (blank=false 면 선택 필수)
    return '<option value="">' + (blank ? '없음' : '선택하세요') + '</option>' + list.map(function (r) { return '<option>' + esc(r) + '</option>'; }).join('');
  }
  async function init() {
    warnKakaoInApp();
    try {
      var info = await DB.api('public.info');
      P.info = info;
      renderPublicWindow();
      var qn = $('p-qty-note'); if (qn) qn.textContent = qtyNote(info.apply_qty_default);
      $('p-r1').innerHTML = publicRegionOptions(false); $('p-r2').innerHTML = publicRegionOptions(true); $('p-r3').innerHTML = publicRegionOptions(true);
      P.hqs = info.hqs_all || info.hqs || [];
      publicReady();
      var fid = (String(info.form_url || '').match(/\/d\/([^\/]+)/) || [])[1] || '';
      $('p-formlink').innerHTML = fid
        ? '<a class="btn-ghost" href="' + esc(info.form_url) + '" target="_blank" rel="noopener" style="text-align:center;text-decoration:none">양식 열기</a>' +
          '<a class="btn-ghost" href="https://drive.google.com/uc?export=download&id=' + esc(fid) + '" target="_blank" rel="noopener" style="text-align:center;text-decoration:none">PDF 다운로드하기</a>'
        : '<span class="helper">양식 파일이 아직 등록되지 않았습니다. RP영업지원팀 안다솜 과장에게 받은 양식을 사용해 주세요.</span>';
      $('l-loading').hidden = true; $('l-form').hidden = false; if (window.diagHide) diagHide();
      // 관리자 입구: 주소 뒤에 ?admin 또는 #admin 을 붙여 열었을 때만 관리자 로그인 표시 (일반 사용자 화면에는 노출 안 함)
      var isAdminEntry = /[?#&]admin(?:=|&|$)/.test(location.href);
      if (isAdminEntry) {
        $('l-admin').hidden = false; $('l-admin-toggle-wrap').hidden = true;
        var guide = $('p-open').closest('.sec'); if (guide) guide.hidden = true;
        $('p-form').hidden = true; $('s-form').hidden = true;
        var sub = document.querySelector('#login-view .subtitle'); if (sub) sub.textContent = '관리자 입구 · RP영업지원팀';
        setTimeout(function () { $('l-apw').focus(); }, 50);
      }
      if (DB.token()) { try { var b = await DB.api('me.bootstrap'); enterMain(b); } catch (e) { DB.setToken(''); } }
    } catch (e) {
      $('l-loading').hidden = true;
      var be = $('l-boot-err'); be.hidden = false;
      be.innerHTML = esc(e.message) + '<div style="margin-top:8px"><button class="btn-ghost btn-sm" type="button" id="l-retry">다시 시도</button></div>';
      $('l-retry').addEventListener('click', function () { be.hidden = true; $('l-loading').hidden = false; init(); });
    }
  }
  /* GP 사용인번호: 숫자 6자리만 (입력 중 숫자 외 문자 제거 · 6자리로 자름) */
  var NO_RE = /^\d{6}$/, NO_MSG = 'GP 사용인번호는 숫자 6자리로 입력해 주세요.';
  ['l-no', 'p-no', 's-no'].forEach(function (id) { var el = $(id); if (!el) return; el.addEventListener('input', function () { var v = el.value.replace(/\D/g, '').slice(0, 6); if (v !== el.value) el.value = v; }); });
  $('l-go').addEventListener('click', async function () {
    var err = $('l-err'); err.hidden = true;
    var no = $('l-no').value.trim(), name = $('l-name').value.trim(), phone = $('l-phone').value.trim();
    if (!no || !name || !phone) { err.textContent = '사용인번호, 이름, 휴대폰번호를 모두 입력해 주세요.'; err.hidden = false; return; }
    if (!NO_RE.test(no)) { err.textContent = NO_MSG; err.hidden = false; return; }
    $('l-go').disabled = true;
    try {
      var r = await DB.api('auth.login', { no: no, name: name, phone: phone });
      DB.setToken(r.token);
      var b = await DB.api('me.bootstrap');
      enterMain(b);
    } catch (e) { err.textContent = e.message; err.hidden = false; }
    finally { $('l-go').disabled = false; }
  });
  $('l-phone').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('l-go').click(); });
  $('l-admin-toggle').addEventListener('click', function () { $('l-admin').hidden = !$('l-admin').hidden; });
  $('l-ago').addEventListener('click', async function () {
    var err = $('l-err'); err.hidden = true;
    try {
      var r = await DB.api('auth.adminLogin', { password: $('l-apw').value, name: $('l-aname').value.trim() || '관리자' });
      DB.setToken(r.token);
      enterMain(await DB.api('me.bootstrap'));
    } catch (e) { err.textContent = e.message; err.hidden = false; }
  });
  $('l-apw').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('l-ago').click(); });

  /* ───────── 신청 유의사항 확인 모달 (신규 신청 제출 직전) ───────── */
  function confirmNotices() {
    return new Promise(function (resolve) {
      var m = $('notice-modal'), ok = $('nm-ok'), boxes = Array.prototype.slice.call(m.querySelectorAll('[data-notice]'));
      boxes.forEach(function (b) { b.checked = false; });
      ok.disabled = true;
      function refresh() { ok.disabled = !boxes.every(function (b) { return b.checked; }); }
      function close(v) { m.hidden = true; boxes.forEach(function (b) { b.removeEventListener('change', refresh); }); ok.onclick = null; $('nm-cancel').onclick = null; m.onclick = null; resolve(v); }
      boxes.forEach(function (b) { b.addEventListener('change', refresh); });
      ok.onclick = function () { close(true); };
      $('nm-cancel').onclick = function () { close(false); };
      m.onclick = function (e) { if (e.target === m) close(false); };
      m.hidden = false;
      boxes[0].focus();
    });
  }

  /* ───────── 로그인 전 신청서 제출 ───────── */
  function renderPublicWindow() {
    var box = $('p-window'); if (!box) return;
    var w = windowOf('apply');
    var html = windowNoteHtml('apply', applyToTail());   // 마감 시각 대신 TO 안내
    box.innerHTML = html; box.hidden = !html; box.className = '';   // note 클래스는 안쪽 div 가 가짐
    if (!w.is_open) { var b = $('p-open'); b.disabled = true; b.innerHTML = '📝 신청서 제출하기 <small style="font-weight:normal;opacity:.85">· 접수 기간이 아닙니다</small>'; }
  }
  /** 본부 직접 입력: 목록에 있거나 '본부'로 끝나는 이름(공백 제거 후 3~30자)이면 허용 */
  function hqNorm(v) { return String(v || '').replace(/\s+/g, ''); }
  function hqInList(v) { return (P.hqs || []).indexOf(String(v || '').trim()) >= 0; }
  function hqEntryOk(v) { var t = hqNorm(v); return hqInList(v) || (t.length >= 3 && t.length <= 30 && /본부$/.test(t)); }
  function hqEntryNote(v) {
    var t = String(v || '').trim(); if (!t || hqInList(t)) return '';
    return hqEntryOk(t) ? '목록에 없는 본부입니다. 새로 DB를 사용하는 본부면 정확한 본부명으로 입력해 주세요.' : '본부명을 정확히 입력해 주세요 (예: OO본부). 사업단·지점 이름은 사용할 수 없습니다.';
  }
  function publicReady() {
    var w = windowOf('apply');
    var hqAllowed = hqEntryOk($('p-hq').value);
    var hqNote = $('p-hq-note'); if (hqNote) hqNote.textContent = hqEntryNote($('p-hq').value);
    var ok = ['p-no', 'p-name', 'p-hq', 'p-phone', 'p-r1'].every(function (id) { return $(id).value.trim() !== ''; }) && hqAllowed && /^\d{6}$/.test($('p-no').value.trim()) && !!P.file && w.is_open;
    $('p-submit').disabled = !ok;
    var hint = $('p-ready-hint'); if (hint) hint.textContent = !w.is_open ? '신청서 접수 기간이 아닙니다 (' + windowLabel(w) + ').' : $('p-no').value.trim() && !/^\d{6}$/.test($('p-no').value.trim()) ? 'GP 사용인번호는 숫자 6자리로 입력해 주세요.' : !hqAllowed && $('p-hq').value.trim() ? '본부명을 정확히 입력해 주세요 (예: OO본부).' : ok ? '제출할 준비가 되었습니다.' : '필수 항목과 신청서 파일을 모두 채우면 버튼이 초록색으로 바뀝니다.';
    return ok;
  }
  ['p-no', 'p-name', 'p-hq', 'p-phone', 'p-r1'].forEach(function (id) { $(id).addEventListener('input', publicReady); $(id).addEventListener('change', publicReady); });
  // 본부 콤보박스: 입력으로 검색하되 신청 가능 목록의 본부만 제출 허용
  (function () {
    var inp = $('p-hq'), btn = $('hq-btn'), list = $('hq-list'), box = $('hq-combo'), idx = -1;
    function items() { var q = inp.value.trim().toLowerCase(); return (P.hqs || []).filter(function (h) { return !q || h.toLowerCase().indexOf(q) >= 0; }); }
    function render(all) {
      var arr = all ? (P.hqs || []) : items(); idx = -1;
      list.innerHTML = arr.length ? arr.map(function (h) { return '<li data-v="' + esc(h) + '">' + esc(h) + '</li>'; }).join('')
        : '<li class="empty">' + (P.hqs && P.hqs.length ? '목록에 없는 본부입니다. 새 본부면 「OO본부」 형식으로 직접 입력할 수 있습니다.' : '등록된 본부 목록이 없습니다. 「OO본부」 형식으로 직접 입력해 주세요.') + '</li>';
      list.hidden = false; inp.setAttribute('aria-expanded', 'true');
    }
    function close() { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); idx = -1; }
    var picking = false;
    function pick(v) { picking = true; inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); picking = false; close(); }
    btn.addEventListener('click', function () { if (list.hidden) { render(true); inp.focus(); } else close(); });
    inp.addEventListener('focus', function () { render(false); });
    inp.addEventListener('input', function () { if (!picking) render(false); });
    inp.addEventListener('keydown', function (e) {
      var lis = list.querySelectorAll('li[data-v]');
      if (e.key === 'ArrowDown' && lis.length) { e.preventDefault(); if (list.hidden) render(false); idx = Math.min(idx + 1, lis.length - 1); lis.forEach(function (l, i) { l.classList.toggle('active', i === idx); }); lis[idx].scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'ArrowUp' && lis.length) { e.preventDefault(); idx = Math.max(idx - 1, 0); lis.forEach(function (l, i) { l.classList.toggle('active', i === idx); }); lis[idx].scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter') { if (!list.hidden && idx >= 0 && lis[idx]) { e.preventDefault(); pick(lis[idx].dataset.v); } else close(); }
      else if (e.key === 'Escape') close();
    });
    list.addEventListener('mousedown', function (e) { var li = e.target.closest('li[data-v]'); if (li) { e.preventDefault(); pick(li.dataset.v); } });
    document.addEventListener('click', function (e) { if (!box.contains(e.target)) close(); });
  })();
  // 본부 TO 안내 (본부 입력이 멈추면 조회)
  P.to = null;
  var toTimer = null;
  function toText(t) {
    var k = t.continuing || 0, c = t.confirmed !== undefined ? t.confirmed : t.used;
    return esc(t.hq) + ' 이번 달 TO 계속 ' + k + ' · 확정 ' + c + ' · 대기 ' + (t.waiting || 0) + ' / ' + t.limit + '명' +
      (t.reviewed === false ? ' <span style="color:var(--muted)">(계속 사용자 검토 전 집계)</span>' : '') +
      (t.state === 'confirmed_full' ? ' · <b style="color:var(--stop)">확정 인원이 TO 에 도달했습니다</b>' : t.state === 'over' ? ' · <b style="color:var(--stop)">대기를 합치면 TO 를 넘었습니다</b>' : '');
  }
  async function refreshPublicTo() {
    var hq = $('p-hq').value.trim(), el = $('p-to');
    P.to = null; el.innerHTML = '';
    if (!hqEntryOk(hq)) return;
    try { var t = await DB.api('public.hqTo', { hq: hq }); if ($('p-hq').value.trim() !== hq) return; P.to = t; el.innerHTML = toText(t); }
    catch (e) { el.textContent = ''; }
  }
  $('p-hq').addEventListener('input', function () { clearTimeout(toTimer); toTimer = setTimeout(refreshPublicTo, 500); });
  $('p-hq').addEventListener('change', function () { clearTimeout(toTimer); refreshPublicTo(); });
  function toAlertText(t) {
    var k = t.continuing || 0, c = t.confirmed !== undefined ? t.confirmed : t.used, w = t.waiting || 0;
    var note = (t.basis === 'registered' && t.selected_hq && t.hq !== t.selected_hq) ? '※ 선택한 ' + t.selected_hq + ' 이(가) 아니라 등록 소속(' + t.hq + ') 기준으로 판단했습니다.\n' : '';
    return note + toAlertBody(t, k, c, w);
  }
  function toAlertBody(t, k, c, w) {
    if (t.reviewed === false) return '현재 집계 기준으로 TO를 초과했습니다. 관리자 검토에 따라 변경될 수 있습니다\n(' + t.hq + ' · 계속 ' + k + ' · 확정 ' + c + ' · 대기 ' + w + ' / ' + t.limit + '명)\n\n접수는 되며 「배정 대기」로 처리될 수 있습니다. 계속 제출할까요?';
    if (t.state === 'confirmed_full') return t.hq + ' 본부는 이번 달 계속 사용자 ' + k + '명과 확정 ' + c + '명으로 TO(' + t.limit + '명)가 찼습니다.\n접수는 되지만 자리가 나야 배정될 수 있어 「배정 대기」로 처리됩니다.\n계속 제출할까요?';
    return t.hq + ' 본부는 이번 달 계속 ' + k + '명 · 확정 ' + c + '명 · 접수 대기 ' + w + '명으로 TO(' + t.limit + '명)를 넘었습니다.\n접수는 되지만 먼저 접수된 신청부터 확인되어 「배정 대기」가 될 수 있습니다.\n계속 제출할까요?';
  }
  $('p-open').addEventListener('click', function () { $('p-form').hidden = false; $('p-done').hidden = true; $('p-form').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  /* ───────── 로그인 전 내 신청 확인 ───────── */
  function statusCardHtml(a, who) {
    var st = a.status, cls = st === '반려' ? 'stop' : (st === '접수완료' ? 'ok' : (st === '보완' ? 'warn' : ''));
    var o = { type: a.type, status: st, alloc: a.alloc };
    var regs = String(a.regions || '').split(',').map(function (r, i) { return r.trim() ? (i + 1) + '순위 ' + r.trim() : ''; }).filter(Boolean).join(' · ');
    var msg = '';
    if (st === '접수') msg = '<div class="note info" style="margin-top:8px">접수되어 RP영업지원팀의 확인을 기다리고 있습니다. 확인이 끝나면 상태가 바뀝니다.</div>';
    else if (st === '접수완료') msg = '<div class="note info" style="margin-top:8px">확정되었습니다. 로그인해서 배정·피드백을 확인하세요.</div>';
    else if (st === '보완') msg = '<div class="note alert" style="margin-top:8px"><b>신청서를 다시 제출해 주세요</b>위 사유를 반영해 신청서를 다시 작성·촬영해 제출하면 다시 접수 상태가 됩니다.</div>' +
      '<div class="btn-row"><button class="btn btn-sm" type="button" data-s-resubmit="1">신청서 다시 제출하기</button></div>';
    else if (st === '반려') msg = '<div class="note info" style="margin-top:8px">반려되었습니다. 사유를 확인하고 「신청서 제출하기」로 새로 신청할 수 있습니다. 문의: RP영업지원팀 안다솜 과장</div>';
    return '<div class="result ' + cls + '"><div class="result-top"><div class="result-who">' + esc(who.name) + ' ' + (a.type === '제외' ? pillOf('제외 신청') : (a.type === '계속' ? '<span class="pill ok">계속 사용</span>' : '<span class="pill info">신규 신청</span>')) + '</div>' + pillOf(statusLabel(o)) + '</div>' +
      timelineHtml(o) +
      '<dl class="kv"><div class="kv-row"><dt>사용인번호</dt><dd class="mono">' + esc(who.no) + '</dd></div>' +
      '<div class="kv-row"><dt>접수번호</dt><dd class="mono">' + esc(a.id) + '</dd></div>' +
      '<div class="kv-row"><dt>접수일</dt><dd class="mono">' + esc(a.date) + '</dd></div>' +
      (a.type === '제외' ? '' : '<div class="kv-row"><dt>희망지역</dt><dd>' + esc(regs) + ' · 배정수량 ' + esc(a.qty) + '건</dd></div>') +
      (allocLabel(o) ? '<div class="kv-row"><dt>배정 결과</dt><dd>' + esc(allocLabel(o)) + '</dd></div>' : '') + '</dl>' +
      (a.reason ? '<div class="reason"><b>' + (st === '반려' ? '반려 사유' : '보완 요청 사유') + '</b><br>' + esc(a.reason) + '</div>' : '') + msg + '</div>';
  }
  /** who = 조회에 쓴 사용인번호·이름 (서버가 세 정보가 모두 맞을 때만 결과를 주므로 본인 정보와 같다) */
  function statusResultHtml(r, who) {
    var html = '<p class="sec-desc" style="margin-top:12px"><b>' + esc(who.name) + '</b> <span class="mono">(' + esc(who.no) + ')</span> 님 · ' + esc(monthKo(r.month)) + ' 배정분 신청</p>';
    if (!r.applications.length) html += '<div class="note info">이번 달 접수된 신청이 없습니다. 신청 전이면 「신청서 제출하기」로 신청해 주세요. 문의: RP영업지원팀 안다솜 과장</div>';
    else html += r.applications.map(function (a) { return statusCardHtml(a, who); }).join('');
    if (r.can_login) html += '<div class="note info" style="margin-top:8px">이 사용인번호는 로그인할 수 있습니다. 아래 로그인에서 배정·피드백을 확인하세요.</div>';
    return html;
  }
  $('s-open').addEventListener('click', function () { $('s-form').hidden = false; $('s-form').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('s-close').addEventListener('click', function () { $('s-form').hidden = true; $('s-result').hidden = true; $('s-result').innerHTML = ''; $('s-err').hidden = true; });
  $('s-go').addEventListener('click', async function () {
    var err = $('s-err'), box = $('s-result'); err.hidden = true; box.hidden = true; box.innerHTML = '';
    var no = $('s-no').value.trim(), name = $('s-name').value.trim(), phone = $('s-phone').value.trim();
    if (!no || !name || !phone) { err.textContent = '사용인번호, 이름, 휴대폰번호를 모두 입력해 주세요.'; err.hidden = false; return; }
    if (!NO_RE.test(no)) { err.textContent = NO_MSG; err.hidden = false; return; }
    $('s-go').disabled = true;
    try {
      var r = await DB.api('public.applyStatus', { no: no, name: name, phone: phone });
      box.innerHTML = statusResultHtml(r, { no: no, name: name }); box.hidden = false;
    } catch (e) { err.textContent = e.message; err.hidden = false; }
    finally { $('s-go').disabled = false; }
  });
  $('s-phone').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('s-go').click(); });
  $('s-result').addEventListener('click', function (e) {
    if (!e.target.closest('[data-s-resubmit]')) return;
    if (!windowOf('apply').is_open) { toast('지금은 신청서 접수 기간이 아닙니다.', 'stop'); return; }
    ['no', 'name', 'phone'].forEach(function (k) { var el = $('p-' + k); el.value = $('s-' + k).value.trim(); el.dispatchEvent(new Event('input', { bubbles: true })); });
    $('p-open').click();
  });
  $('p-close').addEventListener('click', function () { $('p-form').hidden = true; P.file = null; $('p-filechip').innerHTML = ''; publicReady(); });
  $('p-cam').addEventListener('click', function () { $('cam-input').dataset.target = 'public'; $('cam-input').value = ''; $('cam-input').click(); });
  $('p-file').addEventListener('click', function () { $('file-input').dataset.target = 'public'; $('file-input').value = ''; $('file-input').click(); });
  function onPublicFile(e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var okTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (okTypes.indexOf(f.type) < 0) { toast('파일 형식이 맞지 않습니다. PDF 또는 JPG·PNG·WEBP 이미지만 올릴 수 있습니다.', 'stop'); return; }
    var max = ((P.info && P.info.max_upload_mb) || 10) * 1048576;
    if (f.size > max) { toast('파일이 ' + ((P.info && P.info.max_upload_mb) || 10) + 'MB를 넘습니다. 해상도를 낮춰 다시 촬영해 주세요.', 'stop'); return; }
    P.file = f;
    var chip = $('p-filechip'), isImg = f.type.indexOf('image/') === 0;
    chip.innerHTML = '<div class="filechip">' + (isImg ? '<img id="p-thumb" alt="">' : '<span style="font-size:22px">📄</span>') +
      '<div><div class="fn">' + esc(f.name) + '</div><div class="fs">' + fmtBytes(f.size) + ' · ' + esc(f.type) + '</div></div>' +
      '<button class="btn-ghost btn-sm danger" type="button" id="p-rm">제거</button></div>';
    if (isImg) { var r = new FileReader(); r.onload = function () { var t = $('p-thumb'); if (t) t.src = r.result; }; r.readAsDataURL(f); }
    $('p-rm').addEventListener('click', function () { P.file = null; chip.innerHTML = ''; publicReady(); });
    publicReady();
  }
  $('p-submit').addEventListener('click', async function () {
    var err = $('p-err'); err.hidden = true;
    var no = $('p-no').value.trim(), name = $('p-name').value.trim(), hq = $('p-hq').value.trim(), br = $('p-br').value.trim(), phone = $('p-phone').value.trim();
    if (!no || !name || !hq || !phone) { err.textContent = '사용인번호, 이름, 본부, 휴대폰번호를 모두 입력해 주세요.'; err.hidden = false; return; }
    if (!NO_RE.test(no)) { err.textContent = NO_MSG; err.hidden = false; return; }
    if (!hqEntryOk(hq)) { err.textContent = '본부명을 정확히 입력해 주세요 (예: OO본부). 사업단·지점 이름은 사용할 수 없습니다.'; err.hidden = false; return; }
    hq = hqInList(hq) ? hq.trim() : hqNorm(hq);
    if (!hqInList(hq) && !window.confirm('「' + hq + '」 은(는) 목록에 없는 본부입니다.\n새로 DB를 사용하는 본부가 맞으면 계속하세요. 관리자가 확인한 뒤 처리합니다.\n계속 제출할까요?')) return;
    var regions = [$('p-r1').value, $('p-r2').value, $('p-r3').value].map(function (v) { return (v || '').trim(); }).filter(Boolean);
    if (!regions.length) { err.textContent = '희망지역 1순위를 선택해 주세요.'; err.hidden = false; return; }
    var dup = regions.filter(function (r, i) { return regions.indexOf(r) !== i; });
    if (dup.length) { err.textContent = '같은 지역을 두 번 선택했습니다: ' + dup[0]; err.hidden = false; return; }
    if (!P.file) { err.textContent = '작성한 신청서를 촬영하거나 첨부해 주세요.'; err.hidden = false; return; }
    // 제출 직전 본인 확인으로 실제 소속(매핑된 경우)을 반영한 TO 확인. 확인 실패·미등록·미매핑이면 선택 본부 기준.
    var pc = null;
    try { pc = await DB.api('public.applyPrecheck', { no: no, name: name, phone: phone, hq: hq }); } catch (e) { pc = null; }
    if (!pc) { try { pc = await DB.api('public.hqTo', { hq: hq }); } catch (e) { pc = null; } }
    if (pc && pc.state !== 'ok') { if (!window.confirm(toAlertText(pc))) return; }
    if (!(await confirmNotices())) return;
    var btn = $('p-submit'); btn.disabled = true; btn.textContent = '업로드 중…';
    try {
      var r = await DB.api('apply.public', { no: no, name: name, hq: hq, br: br, phone: phone, regions: regions,
        file: { name: P.file.name, type: P.file.type, base64: await DB.fileToBase64(P.file) } });
      P.file = null; $('p-filechip').innerHTML = '';
      var done = $('p-done'); done.hidden = false;
      done.innerHTML = '<div class="result-top"><div class="result-who">' + esc(r.name) + ' 님 신청 ' + (r.resubmitted ? '재접수 (보완 반영)' : '접수') + ' <span>· ' + esc(monthKo(r.month)) + '</span></div>' + pillOf('접수') + '</div>' +
        '<div class="kv"><div class="kv-row"><dt>접수번호</dt><dd class="mono">' + esc(r.id) + '</dd></div>' + (r.new_hq ? '<div class="kv-row"><dt>확인</dt><dd style="color:var(--warn)">목록에 없는 본부로 접수되어 관리자가 확인 후 처리합니다.</dd></div>' : '') + (r.org_mismatch ? '<div class="kv-row"><dt>확인</dt><dd style="color:var(--warn)">선택한 본부가 등록 소속과 달라 관리자가 확인 후 처리합니다.</dd></div>' : '') + (r.reason ? '<div class="kv-row"><dt>안내</dt><dd style="color:var(--stop)">' + esc(r.reason) + ' — 본부 TO 가 차 있어 자리가 나면 순서대로 배정됩니다.</dd></div>' : '') + '<div class="kv-row"><dt>다음</dt><dd>RP영업지원팀이 신청서를 확인하고 배정을 확정합니다. 확정되면 위 사용인번호 · 이름 · 휴대폰번호로 로그인해 배정 결과를 볼 수 있습니다.</dd></div></div>';
      done.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast((r.resubmitted ? '신청서를 다시 접수했습니다. 접수번호 ' : '접수되었습니다. 접수번호 ') + r.id, 'ok');
      ['p-no', 'p-name', 'p-hq', 'p-br', 'p-phone'].forEach(function (id) { $(id).value = ''; });
    } catch (e) { err.textContent = e.message; err.hidden = false; }
    finally { btn.textContent = '신청서 제출'; publicReady(); }
  });

  function enterMain(boot) {
    S.boot = boot; S.me = boot.me; S.bulk = null; S.applyFormType = null; S.pendingFile = null; S.fbValidation = null; S.statMonth = boot.month;
    $('login-view').hidden = true; $('main-view').hidden = false;
    $('w-name').textContent = S.me.name; $('w-role').textContent = S.me.role; $('w-scope').textContent = '열람 범위 · ' + boot.scope;
    $('m-sub').textContent = monthKo(boot.month) + ' 배정분';
    document.querySelectorAll('[data-admin]').forEach(function (t) { t.hidden = !isAdmin(); });
    selectTab('apply');
  }
  function logout() {
    var t = DB.token(); DB.setToken('');
    if (t) DB.api('auth.logout', { token: t }).catch(function () {});
    S.me = null; S.boot = null; S.bulk = null;
    $('main-view').hidden = true; $('login-view').hidden = false;
  }
  $('w-out').addEventListener('click', logout);

  /* ───────── 탭 ───────── */
  var RENDER = { apply: renderApply, board: renderBoard, feed: renderFeed, sched: renderSched, stats: renderStats, admin: renderAdmin };
  function selectTab(id) {
    document.querySelectorAll('.tab').forEach(function (t) { t.setAttribute('aria-selected', t.dataset.panel === id ? 'true' : 'false'); });
    document.querySelectorAll('.panel').forEach(function (p) { p.classList.toggle('active', p.id === id); });
    RENDER[id]();
  }
  document.querySelectorAll('.tab').forEach(function (t) { t.addEventListener('click', function () { selectTab(t.dataset.panel); }); });

  /* ───────── 1. 신청 ───────── */
  /** 단계 표시: 신규 = 접수 → 접수완료 → 배정(결과) / 제외 = 접수 → 제외완료. 보완·반려는 2단계 자리에 표시. */
  function timelineHtml(a) {
    var ex = a.type === '제외', assigned = !!(a.alloc && a.alloc.status === '배정');
    var labels = ex ? ['접수', '제외완료'] : ['접수', '접수완료', '배정'];
    var stopAt = (a.status === '반려' || a.status === '보완') ? 1 : -1;
    var idx = a.status === '접수' ? 0 : (a.status === '접수완료' ? (assigned ? 2 : 1) : 0);
    var html = '<div class="steps">';
    labels.forEach(function (s, i) {
      var cls = 'step', txt = s;
      if (stopAt >= 0) { if (i < stopAt) cls += ' done'; if (i === stopAt) { cls += ' stop'; txt = a.status; } }
      else if (i < idx || (i === idx && (i === labels.length - 1))) cls += ' done';
      else if (i === idx) cls += ' cur';
      html += '<div class="' + cls + '"><div class="dot">' + (cls.indexOf('done') >= 0 ? '✓' : (i + 1)) + '</div><span>' + esc(txt) + '</span></div>';
    });
    return html + '</div>';
  }
  function canCancel(a) { return CANCELABLE.indexOf(a.status) >= 0; }
  function appCardHtml(a, opts) {
    opts = opts || {};
    var cls = a.status === '반려' ? 'stop' : (a.status === '접수완료' ? 'ok' : (a.status === '보완' ? 'warn' : ''));
    return '<div class="result ' + cls + '"><div class="result-top"><div class="result-who">' + esc(a.name) + ' <span>· ' + esc(a.br || a.hq) + '</span> ' + (a.type === '제외' ? pillOf('제외 신청') : (a.type === '계속' ? '<span class="pill ok">계속 사용</span>' : '<span class="pill info">신규 신청</span>')) + '</div>' + pillOf(statusLabel(a)) + '</div>' +
      timelineHtml(a) +
      '<dl class="kv"><div class="kv-row"><dt>접수번호</dt><dd class="mono">' + esc(a.id) + '</dd></div>' +
      '<div class="kv-row"><dt>접수일</dt><dd class="mono">' + esc(a.date) + (a.by ? ' <span class="helper">· 대리 신청: ' + esc(a.by) + '</span>' : '') + '</dd></div>' +
      (a.type === '제외' ? '<div class="kv-row"><dt>적용</dt><dd>다음 달부터 배정 중단</dd></div>' : '<div class="kv-row"><dt>희망지역</dt><dd>' + esc(String(a.regions).split(',').map(function (r, i) { return (i + 1) + '순위 ' + r.trim(); }).join(' · ')) + ' · 배정수량 ' + a.qty + '건</dd></div>') +
      (a.type === '계속' ? '<div class="kv-row"><dt>신청서</dt><dd>계속 사용 (신청서 불필요 · 전월 배정·피드백 완료로 자동 등록)</dd></div>' : '<div class="kv-row"><dt>신청서</dt><dd class="mono">' + (a.file ? esc(a.file) : '없음 (관리자 직접 입력)') + '</dd></div>') +
      (a.to_in === 'TO밖' ? '<div class="kv-row"><dt>TO</dt><dd style="color:var(--stop)">본부 TO 대기 (순번 ' + esc(a.to_rank) + ')</dd></div>' : '') +
      (allocLabel(a) ? '<div class="kv-row"><dt>배정 결과</dt><dd>' + esc(allocLabel(a)) + '</dd></div>' : '') + '</dl>' +
      (a.reason ? '<div class="reason"><b>' + (a.status === '반려' ? '반려 사유' : (a.status === '보완' ? '보완 요청 사유' : '처리 메모')) + '</b><br>' + esc(a.reason) + '</div>' : '') +
      (a.status === '보완' ? '<div class="note alert" style="margin-top:8px"><b>신청서를 다시 올려 주세요</b>위 사유를 반영해 신청서를 다시 작성·촬영한 뒤 「신청서 다시 올리기」로 제출하면 다시 접수 상태가 됩니다.</div>' : '') +
      (opts.cancel ? '<div class="btn-row">' + (a.status === '보완' ? '<button class="btn btn-sm" type="button" data-reopen="' + esc(a.id) + '" data-rtype="' + esc(a.type) + '" data-rno="' + esc(a.no) + '">신청서 다시 올리기</button>' : '') + (canCancel(a) ? '<button class="btn-ghost btn-sm danger" type="button" data-cancel="' + esc(a.id) + '">신청 취소</button>' : '') + '</div>' : '') +
      '</div>';
  }
  function regionOptions(blank) {
    var list = (S.boot && S.boot.config && S.boot.config.regions && S.boot.config.regions.length) ? S.boot.config.regions : REGIONS;
    return '<option value="">' + (blank ? '없음' : '선택하세요') + '</option>' + list.map(function (r) { return '<option>' + esc(r) + '</option>'; }).join('');
  }
  function applyFormHtml(type, people) {
    var forManager = isManager() && !S.applySelf;
    var month = S.boot.month;
    var formUrl = S.boot.config.form_url;
    var formId = (/\/d\/([^\/?#]+)/.exec(formUrl || '') || [])[1];
    var formDl = formId ? 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(formId) : '';
    return '<div class="sec" id="a-form">' +
      '<h2 class="sec-title">' + monthKo(month) + (type === '제외' ? ' 제외 신청' : ' 신규 신청') + (S.resubmit ? ' <span class="pill wait">보완 재제출 · ' + esc(S.resubmit.id) + '</span>' : '') + (forManager ? ' <span class="helper">(산하 대리)</span>' : (isManager() ? ' <span class="helper">(본인)</span>' : '')) + '</h2>' +
      '<p class="sec-desc">' + (type === '제외' ? '처리되면 다음 달부터 배정에서 빠집니다. 이미 받은 이번 달 배정분 피드백은 제출해야 합니다.' : '신청서 양식을 받아 작성한 뒤 촬영하거나 파일로 올립니다.') + '</p>' +
      (forManager ? (S.resubmit ? '<div class="note">보완 재제출 대상: ' + esc(S.resubmit.no) + '</div>' :
        '<div class="stepcard"><div class="sc-head"><div><div class="sc-title">신청자 정보</div><div class="sc-desc">내 산하 사용인의 정보를 입력합니다.' + (type === '제외' ? '' : ' 휴대폰번호는 사용인 본인 번호이며(배정 후 로그인에 쓰임), 사이트에 처음 등록되는 사용인은 필수입니다.') + '</div></div></div>' +
        '<div class="fields"><div class="' + (type === '제외' ? 'row2' : 'row3') + '"><div class="field"><label for="a-nno">GP 사용인번호 (숫자 6자리) <span class="req">*</span></label><input id="a-nno" inputmode="numeric" maxlength="6" autocomplete="off"></div>' +
        '<div class="field"><label for="a-nname">이름 <span class="req">*</span></label><input id="a-nname" maxlength="30" autocomplete="off"></div>' +
        (type === '제외' ? '' : '<div class="field"><label for="a-nphone">휴대폰번호 (사용인 본인)</label><input id="a-nphone" inputmode="tel" maxlength="13" autocomplete="off" placeholder="010-0000-0000"></div>') + '</div>' +
        (type === '제외' ? '' : '<div class="field"><label for="a-nbr">지점 (선택)</label><input id="a-nbr" maxlength="30" autocomplete="off"></div>') + '</div></div>') : '') +
      '<div class="stepcard"><div class="sc-head"><div class="sc-no">1</div><div><div class="sc-title">신청서 양식 받기</div></div></div>' +
      '<div class="btn-row">' + (formUrl ? '<a class="btn-ghost" href="' + esc(formUrl) + '" target="_blank" rel="noopener" style="flex:1;text-align:center;text-decoration:none">신청서 양식 열기</a>' +
        (formDl ? '<a class="btn-ghost" href="' + esc(formDl) + '" rel="noopener" style="flex:1;text-align:center;text-decoration:none">⬇ PDF 다운로드</a>' : '') :'<span class="helper">양식 파일이 아직 등록되지 않았습니다. RP영업지원팀 안다솜 과장에게 받은 양식을 사용해 주세요.</span>') + '</div></div>' +
      '<div class="stepcard"><div class="sc-head"><div class="sc-no">2</div><div><div class="sc-title">작성한 신청서 촬영 또는 첨부' + (forManager ? ' <span class="helper">(대리 신청도 필수)</span>' : '') + '</div><div class="sc-desc">글자가 선명하고 신청서 전체가 보이도록 촬영해 주세요. PDF·JPG·PNG, ' + S.boot.config.max_upload_mb + 'MB 이하.</div></div></div>' +
      '<div class="upload-box"><button class="upload-btn" type="button" id="a-cam">📷 휴대폰으로 촬영<small>후면 카메라가 바로 열립니다</small></button>' +
      '<button class="upload-btn" type="button" id="a-file">📎 사진·파일 선택<small>' + (IS_ANDROID ? '사진(이미지)' : 'PDF 또는 이미지') + '</small></button></div><div id="a-filechip"></div></div>' +
      (type === '제외'
        ? '<div class="stepcard"><div class="sc-head"><div class="sc-no">3</div><div><div class="sc-title">제외 사유</div></div></div><div class="field"><textarea id="a-memo" placeholder="예: 다음 달부터 휴직 / 활동 중단"></textarea></div></div>'
        : '<div class="stepcard"><div class="sc-head"><div class="sc-no">3</div><div><div class="sc-title">희망지역 (1~3순위)</div><div class="sc-desc">1순위부터 채워지고 부족하면 2·3순위로 넘어갑니다. ' + esc(qtyNote(S.boot.config.apply_qty_default)) + '</div></div></div>' +
          '<div class="fields"><div class="row3">' +
          '<div class="field"><label for="a-r1">1순위 <span class="req">*</span></label><select id="a-r1">' + regionOptions(false) + '</select></div>' +
          '<div class="field"><label for="a-r2">2순위</label><select id="a-r2">' + regionOptions(true) + '</select></div>' +
          '<div class="field"><label for="a-r3">3순위</label><select id="a-r3">' + regionOptions(true) + '</select></div></div></div></div>') +
      '<input type="hidden" id="a-type" value="' + type + '">' +
      '<div class="btn-row"><button class="btn" type="button" id="a-submit" disabled>' + (type === '제외' ? '제외 신청 제출' : '신청서 제출') + '</button><button class="btn-ghost" type="button" id="a-close" style="flex:0 0 auto">닫기</button></div></div>';
  }

  /* ───────── 관리자 신청 탭 = 신청 접수함 ───────── */
  /** 신청자의 관리자(본부장) 이름·연락처 셀. 같은 사업단·지점의 장이 있으면 아래에 작게 함께 표시. */
  function mgrCell(hq, unit, br) {
    var list = (A.mgrs && A.mgrs[hq]) || [];
    if (!list.length) return '<span class="helper" style="color:var(--warn)">담당 관리자 미등록</span>';
    function one(m) { return esc(m.role) + ' ' + esc(m.name) + (m.contact ? ' · <a class="link mono" href="tel:' + esc(m.contact.replace(/-/g, '')) + '">' + esc(m.contact) + '</a>' : ' <span class="helper">(연락처 없음)</span>'); }
    var heads = list.filter(function (m) { return m.role === '본부장'; });
    var subs = list.filter(function (m) { return m.role === '사업단장' ? unit && m.unit === unit : m.role === '지점장' && br && m.br === br && m.unit === (unit || ''); });
    if (!heads.length && !subs.length) return '<span class="helper" style="color:var(--warn)">담당 관리자 미등록</span>';
    return heads.map(function (m) { return '<div>' + one(m) + '</div>'; }).join('') + subs.map(function (m) { return '<div class="cell-sub">' + one(m) + '</div>'; }).join('');
  }
  /** 관리자 접수함 신청자 셀의 소속 줄 + 소속확인 배지 */
  function orgCellLine(a) {
    var mapped = a.org === '확인' || a.org === '본부불일치';
    var badge = a.org === '본부불일치' ? ' <span class="pill warn">본부불일치</span>' : a.org === '이름불일치' ? ' <span class="pill stop">이름불일치</span>' : mapped ? ' <span class="pill ok">확인</span>' : ' <span class="pill neutral">소속 확인 전</span>';
    var txt = mapped ? '소속 ' + esc([a.mhq, a.munit, a.mbr].filter(Boolean).join(' · ')) : (a.org === '이름불일치' ? '인사 소속 ' + esc([a.mhq, a.munit, a.mbr].filter(Boolean).join(' · ')) : '기재 지점 ' + esc(a.br || '—'));
    return '<span class="cell-sub">' + txt + badge + '</span>';
  }
  /** 계속 사용자 막대: 자동 반영·검토 완료 상태 + 다시 반영 / 검토 완료 버튼 */
  function contBarHtml() {
    var c = A.cont || {}, r = A.contResult;
    var over = Object.keys(A.toByHq || {}).filter(function (h) { return A.toByHq[h].cont_over; }).map(function (h) { return h + ' ' + A.toByHq[h].continuing + '/' + A.toByHq[h].limit; });
    var h = '<div class="note" id="cont-bar" style="margin-bottom:10px"><b>계속 사용자</b> 전월 배정 + 피드백 제출완료자는 이번 달 「계속」 접수완료로 자동 등록됩니다. ' +
      (c.reviewed ? '<span class="pill ok">검토 완료</span> ' + esc(String(c.at || '').slice(0, 16).replace('T', ' ')) + ' ' + esc(c.by || '') : '<span class="pill neutral">검토 전</span>') +
      (c.synced_at ? ' <span class="helper">· 자동 반영 ' + esc(String(c.synced_at).slice(0, 16).replace('T', ' ')) + '</span>' : '') +
      ' <button class="btn-ghost btn-sm" type="button" id="c-sync">다시 반영</button> <button class="btn btn-sm" type="button" id="c-review" data-done="' + (c.reviewed ? '0' : '1') + '">' + (c.reviewed ? '검토 완료 취소' : '검토 완료') + '</button>' +
      (over.length ? '<div style="color:var(--stop);margin-top:6px">계속 사용자만으로 한도 초과: ' + esc(over.join(' · ')) + ' — 관리자가 반려하거나 본부 TO 예외(hq_to_rules)로 조정하세요.</div>' : '') +
      (c.error ? '<div style="color:var(--stop);margin-top:6px">자동 반영 오류: ' + esc(c.error) + '</div>' : '');
    if (r) {
      var sk = r.skipped || {};
      h += '<details open style="margin-top:6px"><summary class="helper" style="cursor:pointer">다시 반영 결과: 생성 ' + r.created + ' · 전환 ' + r.converted + ' · 되살림 ' + r.revived + ' · 해제 ' + r.retracted + ' · 갱신 ' + r.updated + '</summary>' +
        '<div class="helper">계속 사용자가 아닌 전월 배정자 — 피드백 미완료 ' + (sk.feedback || []).length + '명' + ((sk.feedback || []).length ? ' (' + esc((sk.feedback || []).slice(0, 20).join(', ')) + ')' : '') + ' · 사용 중지·본부 없음 ' + (sk.inactive || []).length + '명 · users 없음 ' + (sk.nouser || []).length + '명 · 제외 신청 ' + (sk.excluded || []).length + '명</div></details>';
    }
    return h + '</div>';
  }
  // 희망지역 칸: 지역 이름 중간에서 줄이 끊기지 않게 순위별로 묶어 표시 (줄바꿈은 지역 사이에서만)
  function regionsCell(a, withQty) {
    if (a.type === '제외') return '<span class="dash">—</span>';
    var rs = String(a.regions || '').split(',').map(function (r) { return r.trim(); }).filter(Boolean);
    var h = rs.length ? '<span class="rg-list">' + rs.map(function (r, i) { return '<span class="rg"><small>' + (i + 1) + '</small>' + esc(r) + '</span>'; }).join('') + '</span>' : '<span class="dash">미입력</span>';
    if (withQty && a.qty) h += '<span class="cell-sub" style="white-space:nowrap">배정수량 ' + a.qty + '건</span>';
    return h;
  }
  /* 접수함 찾기: 이름·사용인번호·접수번호·본부 검색 + 상태·구분 선택. 화면 안에서만 거르고 서버를 다시 부르지 않는다. 조건은 S.inboxF 에 보관 */
  function inboxFindHtml() {
    var f = S.inboxF || {}, cnt = {};
    A.apps.forEach(function (a) { cnt[a.status] = (cnt[a.status] || 0) + 1; if (a.to_in === 'TO밖') cnt['TO밖'] = (cnt['TO밖'] || 0) + 1; });
    var st = [['', '상태 전체 (' + A.apps.length + ')']].concat(STATUS_ALL.map(function (s) { return [s, s + ' (' + (cnt[s] || 0) + ')']; })).concat(cnt['TO밖'] ? [['TO밖', 'TO 밖 (' + cnt['TO밖'] + ')']] : []);
    var ty = [['', '구분 전체'], ['신규', '신규'], ['계속', '계속'], ['제외', '제외']];
    function opts(list, cur) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + ((cur || '') === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }
    return '<div class="bulkbar findbar"><b>찾기</b>' +
      '<input id="b-q" type="search" placeholder="이름 · 사용인번호 · 접수번호 · 본부" value="' + esc(f.q || '') + '" style="flex:1;min-width:180px" autocomplete="off">' +
      '<select id="b-st" title="상태">' + opts(st, f.st) + '</select><select id="b-filter" title="구분">' + opts(ty, f.type) + '</select>' +
      '<span class="helper" id="b-shown"></span><button class="btn-ghost btn-sm" type="button" id="b-find-reset">초기화</button></div>';
  }
  function inboxMatch(a, f) {
    if (f.type && a.type !== f.type) return false;
    if (f.st === 'TO밖') { if (a.to_in !== 'TO밖') return false; } else if (f.st && a.status !== f.st) return false;
    var q = String(f.q || '').toLowerCase().replace(/\s+/g, '');
    if (!q) return true;
    return [a.name, a.no, a.id, a.hq, a.to_hq, a.mhq, a.munit, a.mbr, a.br, a.by].join(' ').toLowerCase().replace(/\s+/g, '').indexOf(q) >= 0;
  }
  function inboxHtml() {
    var h = contBarHtml() + '<div class="sec"><h2 class="sec-title">신청 접수함</h2><p class="sec-desc">신청서 파일을 열어 확인하고 상태를 바꿉니다. <b>접수완료</b>로 바꾸면 확정(로그인 가능·TO 사용·배정 대상)이고, <b>보완</b>은 사유와 함께 사용인에게 다시 올리라고 돌려보내는 것입니다. 배정 결과는 상태 아래에 따로 표시되며 ⑤ 결과 파일을 올리면 채워집니다.</p>' +
      '<div class="bulkbar"><span>선택 <span class="cnt" id="b-cnt">0</span>건</span><select id="b-status"><option value="">상태 선택</option>' + STATUS_ALL.map(function (s) { return '<option>' + s + '</option>'; }).join('') + '</select>' +
      '<input id="b-reason" placeholder="사유 (선택)" style="flex:1;min-width:140px"><button class="btn-ghost btn-sm" type="button" id="b-reason-to" title="사유 칸에 TO 초과 문구를 넣습니다">TO 초과 사유</button><button class="btn btn-sm" type="button" id="b-apply">선택 건 일괄 변경</button>' +
      '<button class="btn-ghost btn-sm" type="button" data-up="allocations">배정 결과 파일로 일괄 반영</button><button class="btn-ghost btn-sm" type="button" id="b-sample">결과 파일 샘플</button>' +
      (function () { var n = A.apps.filter(function (a) { return a.to_in === 'TO밖'; }).length; return n ? '<span class="pill stop">TO 밖 ' + n + '</span>' : ''; })() + '</div>' +
      inboxFindHtml() +
      '<div class="table-wrap"><table><thead><tr><th><input type="checkbox" id="b-all" title="화면에 보이는 신청만 모두 선택"></th><th>사용인번호</th><th>신청자</th><th>관리자 (본부장)</th><th>희망지역</th><th>신청서</th><th>상태</th><th>사유</th><th>접수번호</th></tr></thead><tbody>';
    if (!A.apps.length) h += '<tr><td colspan="9" class="dash">이번 달 신청이 없습니다.</td></tr>';
    else h += '<tr id="b-none" hidden><td colspan="9" class="dash">조건에 맞는 신청이 없습니다.</td></tr>';
    A.apps.forEach(function (a, i) {
      h += '<tr data-row="' + i + '"><td><input type="checkbox" data-sel="' + i + '"></td><td class="mono">' + esc(a.no) + (a.resend ? '<span class="cell-sub" style="color:var(--warn)">재발송 요청</span>' : '') + '</td><td class="name">' + esc(a.name) + (a.type === '제외' ? ' ' + pillOf('제외 신청') : (a.type === '계속' ? ' <span class="pill ok">계속</span>' : '')) + '<span class="cell-sub">신청 ' + esc(a.hq) + (a.by ? ' · 대리 ' + esc(a.by) : '') + (function () { var t = A.toByHq && A.toByHq[a.to_hq || a.hq]; return t ? ' · ' + ((a.to_hq || a.hq) !== a.hq ? 'TO본부 <b>' + esc(a.to_hq) + '</b> ' : '') + '<span style="color:' + (t.state !== 'ok' ? 'var(--stop)' : 'var(--sub)') + '">TO 계속 ' + (t.continuing || 0) + ' · 확정 ' + t.confirmed + ' · 대기 ' + t.waiting + ' / ' + t.limit + '</span>' + (t.reviewed === false ? ' <span class="pill neutral">검토 전</span>' : '') : ''; })() + (a.to_in ? '<br>TO 순번 ' + esc(a.to_rank) + (A.toByHq && A.toByHq[a.to_hq || a.hq] ? ' / ' + A.toByHq[a.to_hq || a.hq].limit : '') + (a.to_in === 'TO밖' ? ' <span class="pill stop">TO 밖</span>' : '') : '') + '</span>' + orgCellLine(a) + '</td><td>' + (a.org === '확인' || a.org === '본부불일치' ? mgrCell(a.mhq, a.munit, a.mbr) : mgrCell(a.hq, '', '')) + '</td><td>' + regionsCell(a, true) + '</td>' +
        (a.type === '계속' ? '<td class="dash">—</td>' : (!a.file_url ? '<td class="dash">없음</td>' : '<td><a class="link thumb-hover" data-thumb="' + esc((String(a.file_url || '').match(/\/d\/([^\/]+)/) || [])[1] || '') + '" href="' + esc(a.file_url) + '" target="_blank" rel="noopener">열기</a></td>')) +
        '<td><select data-app="' + i + '">' + STATUS_ALL.map(function (s) { return '<option' + (s === a.status ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' + (allocLabel(a) ? '<span class="cell-sub">' + esc(allocLabel(a)) + '</span>' : '') + (a.by_proc === '자동(계속)' ? '<span class="cell-sub">처리자 자동(계속)</span>' : '') + '</td>' +
        '<td><input data-reason="' + i + '" value="' + esc(a.reason) + '" placeholder="사유 · 메모" style="min-width:160px"></td><td class="mono" style="white-space:nowrap">' + esc(a.id) + '</td></tr>';
    });
    h += '</tbody></table></div></div>';
    return h;
  }
  async function renderInbox() {
    var el = $('apply');
    el.innerHTML = loadingHtml('접수함을 불러오는 중…');
    try {
      var r = await Promise.all([call('admin.applications'), call('admin.config')]);
      A.apps = r[0].applications; A.month = r[0].month; A.toByHq = r[0].to_by_hq || {}; A.mgrs = r[0].managers_by_hq || {}; A.cfg = r[1].config; A.cont = r[0].cont || {};
    } catch (e) { el.innerHTML = errorHtml(e); return; }
    el.innerHTML = bulkSecHtml('admin') + inboxHtml() + '<div id="apply-checks"></div>';
    bindBulk($('bulk-sec'));
    bindInbox(el, runInboxAction);
  }
  /* 접수함 처리는 차례대로 실행한다. 예전에는 처리 중에 들어온 동작을 버려서, 사유 칸 저장(칸을 벗어날 때 자동 저장) 직후
     고른 「보완」 등이 서버에 가지 않고 사라졌다. 화면이 다시 그려진 뒤에도 같은 줄을 쓰도록 모듈 수준에 둔다. */
  var inboxQueue = Promise.resolve();
  function runInboxAction(fn, okMsg) {
    inboxQueue = inboxQueue.then(async function () {
      try { await fn(); if (okMsg) toast(okMsg, 'ok'); await renderInbox(); } catch (e) { toast(e.message, 'stop'); }
    });
    return inboxQueue;
  }

  /* 접수함 바인딩 — 신청 탭(관리자) 에서 사용. run(fn, okMsg) 는 처리 후 화면을 다시 그린다. */
  function bindInbox(el, run) {
    $('b-reason-to').addEventListener('click', function () { $('b-reason').value = '본부 TO(' + (A.cfg.hq_to_default || '10') + '명) 초과'; $('b-status').value = '반려'; });
    function visibleBox(c) { var tr = c.closest('tr'); return !(tr && tr.hidden); }
    function selected() { return Array.prototype.filter.call(el.querySelectorAll('input[data-sel]:checked'), visibleBox).map(function (c) { return A.apps[+c.dataset.sel].id; }); }
    function refreshCnt() { $('b-cnt').textContent = selected().length; }
    /** 접수완료로 확정하기 전 확인: TO 밖 건 포함 · 계속 사용자 검토 전 */
    function confirmConfirm(ids, st) {
      if (st !== '접수완료') return true;
      var out = ids.filter(function (id) { var a = A.apps.filter(function (x) { return x.id === id; })[0]; return a && a.to_in === 'TO밖'; }).length;
      if (out && !window.confirm('TO 밖 ' + out + '건이 포함되어 있습니다. 확정해도 이번 달 배정 대상에서 빠질 수 있습니다(PC 도구 기준). 계속할까요?')) return false;
      if (!(A.cont && A.cont.reviewed) && !window.confirm('계속 사용자 검토 전입니다. 확정해도 이후 계속 사용자 반영으로 TO 밖이 될 수 있습니다. 계속할까요?')) return false;
      return true;
    }
    /** 찾기 조건으로 행을 숨기고, 숨긴 행의 체크는 풀어 일괄 변경에 섞이지 않게 한다 */
    function applyFind() {
      var f = { q: $('b-q').value.trim(), st: $('b-st').value, type: $('b-filter').value }, shown = 0;
      S.inboxF = f;
      el.querySelectorAll('tr[data-row]').forEach(function (tr) {
        var ok = inboxMatch(A.apps[+tr.dataset.row], f);
        tr.hidden = !ok;
        if (ok) shown++; else { var c = tr.querySelector('input[data-sel]'); if (c) c.checked = false; }
      });
      var none = $('b-none'); if (none) none.hidden = shown > 0 || !A.apps.length;
      $('b-shown').textContent = (f.q || f.st || f.type) ? '표시 ' + shown + ' / 전체 ' + A.apps.length + '건' : '전체 ' + A.apps.length + '건';
      $('b-all').checked = false;
      refreshCnt();
    }
    $('b-q').addEventListener('input', applyFind);
    $('b-st').addEventListener('change', applyFind);
    $('b-filter').addEventListener('change', applyFind);
    $('b-find-reset').addEventListener('click', function () { $('b-q').value = ''; $('b-st').value = ''; $('b-filter').value = ''; applyFind(); $('b-q').focus(); });
    applyFind();
    $('c-sync').addEventListener('click', function () { run(async function () { var r = await call('admin.continueSync'); A.contResult = r.result; }, '계속 사용자 명단을 다시 반영했습니다.'); });
    $('c-review').addEventListener('click', function () {
      var done = $('c-review').dataset.done === '1';
      if (done) {
        var pend = (A.cont && A.cont.fb_pending) || 0;
        if (!window.confirm('전월 피드백 확인을 마쳤고 PC 도구 컷오프 결과(반려 포함)를 반영했나요?' + (pend ? '\n\n⚠ 전월 피드백 중 검토중·부분제출이 ' + pend + '건 남아 있습니다. 이후 제출완료로 바뀌면 계속 사용자가 늘고 검토 완료 표시가 해제됩니다.' : '') + '\n검토 완료로 표시할까요?')) return;
      }
      run(async function () { await call('admin.continueReview', { done: done }); }, done ? '검토 완료로 표시했습니다.' : '검토 완료 표시를 취소했습니다.');
    });
    el.querySelectorAll('input[data-sel]').forEach(function (c) { c.addEventListener('change', refreshCnt); });
    $('b-all').addEventListener('change', function () { el.querySelectorAll('input[data-sel]').forEach(function (c) { if (visibleBox(c)) c.checked = $('b-all').checked; }); refreshCnt(); });
    $('b-apply').addEventListener('click', function () {
      var ids = selected(), st = $('b-status').value, rs = $('b-reason').value.trim();
      if (!ids.length) { toast('처리할 신청을 체크해 주세요.', 'stop'); return; }
      if (!st) { toast('바꿀 상태를 선택해 주세요.', 'stop'); return; }
      if (st === '보완' && !rs) { toast('보완 처리에는 사유를 입력해 주세요. 사용인 화면에 그대로 표시됩니다.', 'stop'); $('b-reason').focus(); return; }
      if (!confirmConfirm(ids, st)) return;
      run(async function () { await call('admin.setStatus', { ids: ids, status: st, reason: rs }); }, ids.length + '건을 ' + st + ' 로 일괄 변경했습니다.');
    });
    el.querySelectorAll('select[data-app]').forEach(function (s) { s.addEventListener('change', function () { var a = A.apps[+s.dataset.app]; var inp = el.querySelector('input[data-reason="' + s.dataset.app + '"]'), rs = inp.value.trim();
      if (s.value === '보완' && !rs) { toast('보완 처리에는 사유를 입력해 주세요. 사유 칸에 적은 뒤 다시 선택하세요.', 'stop'); s.value = a.status; inp.focus(); return; }
      if (!confirmConfirm([a.id], s.value)) { s.value = a.status; return; }
      var st = s.value;   // 차례를 기다리는 동안 화면이 다시 그려져도 고른 값을 그대로 보낸다
      run(async function () { await call('admin.setStatus', { ids: [a.id], status: st, reason: rs }); }, a.id + ' → ' + st); }); });
    el.querySelectorAll('input[data-reason]').forEach(function (i) { i.addEventListener('change', function () { var id = A.apps[+i.dataset.reason].id, rs = i.value.trim();
      /* 상태는 이벤트 시점이 아니라 차례가 와서 실행되는 시점의 A.apps 에서 같은 접수번호로 찾는다 (앞선 상태 변경·화면 갱신 뒤의 최신 값) */
      run(async function () { var cur = A.apps.filter(function (x) { return x.id === id; })[0]; if (!cur) throw new Error('신청 ' + id + ' 을(를) 찾을 수 없어 사유를 저장하지 못했습니다. 화면을 새로고침해 주세요.'); await call('admin.setStatus', { ids: [id], status: cur.status, reason: rs }); }, '사유를 저장했습니다.'); }); });
    $('b-sample').addEventListener('click', function () {
      try {
        var aoa = [['사용인번호', '배정건수', '배정고객수', '상태', '미배정사유', '배정월']];   // 샘플: 배정건수·배정고객수 모두 신청 수량(실제 값은 PC 도구 출력 사용)
        A.apps.forEach(function (a) { aoa.push([a.no, a.type === '제외' ? 0 : a.qty, a.type === '제외' ? 0 : a.qty, a.type === '제외' ? '보류' : '배정', a.type === '제외' ? '제외 처리' : '', A.month]); });
        var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '배정결과');
        XLSX.writeFile(wb, '배정결과요약_' + A.month.replace('-', '') + '_샘플.xlsx');
      } catch (e) { toast('파일 저장에 실패했습니다.', 'stop'); }
    });
    el.querySelectorAll('[data-up]').forEach(function (b) { b.addEventListener('click', function () { $('adm-input').dataset.kind = b.dataset.up; $('adm-input').value = ''; $('adm-input').click(); }); });
  }

  /* ───────── 일괄(여러 줄) 입력: 관리자 직접 입력 · 관리직 여러 명 대리 신청 ─────────
     표 상태는 S.bulk 에만 두고 화면은 항상 거기서 다시 그린다(탭 이동·접수함 새로고침에도 입력 유지). 실행 로직은 DB.bulk* (api.js). */
  var BULK_MAX = 50;
  function bulkRegions() { return (S.boot && S.boot.config && S.boot.config.regions && S.boot.config.regions.length) ? S.boot.config.regions : REGIONS; }
  function bulkNewRow(prev) {
    S.bulk.seq++;
    return { key: 'b' + S.bulk.seq, no: '', name: '', hq: prev && S.bulk.mode === 'admin' ? prev.hq : '', br: '', phone: '', r1: '', r2: '', r3: '', file: null, status: 'idle', msg: '', id: '', result: null };
  }
  function bulkEnsure() {
    var mode = isAdmin() ? 'admin' : 'manager';
    if (!S.bulk || S.bulk.mode !== mode) {
      S.bulk = { mode: mode, open: false, rows: [], running: false, stop: false, seq: 0, summary: null, fileKey: null, busy: false, runTotal: 0, runDone: 0, cur: '' };
      for (var i = 0; i < 3; i++) S.bulk.rows.push(bulkNewRow());
    }
    return S.bulk;
  }
  function bulkRowEmpty(r) { return !(String(r.no).trim() || String(r.name).trim() || String(r.hq).trim() || String(r.br).trim() || String(r.phone).trim() || r.r1 || r.r2 || r.r3 || r.file); }
  function bulkPending() { return S.bulk.rows.filter(function (r) { return !bulkRowEmpty(r) && r.status !== 'ok' && r.status !== 'dup'; }).length; }
  function bulkProcessed() { return S.bulk.rows.some(function (r) { return ['ok', 'dup', 'fail', 'unknown'].indexOf(r.status) >= 0; }); }
  function bulkRow(key) { return S.bulk && S.bulk.rows.filter(function (r) { return r.key === key; })[0]; }
  function bulkRegionSel(r, f, blank) {
    var list = bulkRegions();
    return '<select data-bk="' + r.key + '" data-f="' + f + '"' + bulkLockAttr(r) + '><option value="">' + (blank ? '없음' : '선택') + '</option>' +
      list.map(function (x) { return '<option' + (r[f] === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>';
  }
  function bulkLocked(r) { return S.bulk.running || r.status === 'ok' || r.status === 'sending'; }
  function bulkLockAttr(r) { return bulkLocked(r) ? ' disabled' : ''; }
  function bulkFileHtml(r) {
    if (r.file) return '<span class="bk-fn">' + esc(r.file.name) + ' · ' + esc(fmtBytes(r.file.size)) + '</span> <button class="btn-ghost btn-sm" type="button" data-bk-act="rmfile" data-key="' + r.key + '" title="파일 빼기"' + bulkLockAttr(r) + '>✕</button>';
    return '<button class="btn-ghost btn-sm" type="button" data-bk-act="pick" data-kind="cam" data-key="' + r.key + '" title="촬영"' + bulkLockAttr(r) + '>📷</button> ' +
      '<button class="btn-ghost btn-sm" type="button" data-bk-act="pick" data-kind="file" data-key="' + r.key + '" title="파일 선택"' + bulkLockAttr(r) + '>📎</button>';
  }
  function bulkResultHtml(r) {
    var res = r.result || {}, admin = S.bulk.mode === 'admin';
    if (r.status === 'sending') return '<span class="bk-st sending">제출 중…</span>';
    if (r.status === 'ok') {
      if (admin) {
        var sub = [];
        if (res.reason) sub.push(res.reason);
        (res.warnings || []).forEach(function (w) { sub.push(w); });
        if (res.user === 'created') sub.push('사용인 신규 등록'); else if (res.activated) sub.push('계정 활성화');
        return '<span class="bk-st ok">접수완료 · ' + esc(r.id) + (res.to_in === 'TO밖' ? ' · TO 밖' : '') + '</span>' + sub.map(function (x) { return '<span class="cell-sub">' + esc(x) + '</span>'; }).join('');
      }
      var why = res.application && res.application.reason;
      return '<span class="bk-st ok">접수 · ' + esc(r.id) + '</span>' + (why ? '<span class="cell-sub">' + esc(why) + '</span>' : '');
    }
    if (r.status === 'dup') return '<span class="bk-st dup">이미 신청 있음 · ' + esc(r.id) + '</span><span class="cell-sub">' + esc(r.msg) + '</span>';
    if (r.status === 'unknown') return '<span class="bk-st unknown">' + esc(r.msg) + '</span>';
    if (r.status === 'fail' || r.status === 'invalid') return '<span class="bk-st fail">' + esc(r.msg) + '</span>';
    return '';
  }
  function bulkRowHtml(r, i) {
    var admin = S.bulk.mode === 'admin', lock = bulkLockAttr(r), L = function (f, extra) { return '<input data-bk="' + r.key + '" data-f="' + f + '" value="' + esc(r[f]) + '" autocomplete="off"' + (extra || '') + lock + '>'; };
    var td = function (label, inner, cls) { return '<td data-label="' + label + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + inner + '</td>'; };
    var h = '<tr class="bk-row st-' + r.status + '" data-bkey="' + r.key + '">' + td('#', String(i + 1), 'bk-n') +
      td('GP 사용인번호', L('no', ' inputmode="numeric" maxlength="6" placeholder="6자리" style="width:66px"')) +
      td('이름', L('name', ' maxlength="30" style="width:62px"'));
    if (admin) h += td('본부', L('hq', ' maxlength="30" list="bulk-hq-list" placeholder="OO본부" style="width:92px"')) + td('지점', L('br', ' maxlength="30" style="width:62px"')) + td('휴대폰', L('phone', ' inputmode="tel" maxlength="13" placeholder="미등록 필수" title="사이트 미등록 사용인이면 필수" style="width:92px"'));
    else h += td('휴대폰', L('phone', ' inputmode="tel" maxlength="13" placeholder="미등록 필수" title="사이트 미등록 사용인이면 필수" style="width:92px"')) + (S.me && S.me.role === '지점장' ? '' : td('지점', L('br', ' maxlength="30" style="width:62px"')));
    var nCols = admin ? 10 : (S.me && S.me.role === '지점장' ? 7 : 8);
    h += td('1순위', bulkRegionSel(r, 'r1', false)) + td('2순위', bulkRegionSel(r, 'r2', true)) + td('3순위', bulkRegionSel(r, 'r3', true)) +
      '<td data-label="신청서' + (admin ? '(선택)' : '*') + '" id="bk-file-' + r.key + '">' + bulkFileHtml(r) + '</td>' +
      '<td data-label="">' + (S.bulk.running ? '' : '<button class="btn-ghost btn-sm danger" type="button" data-bk-act="del" data-key="' + r.key + '" title="이 줄 빼기">삭제</button>') + '</td></tr>';
    var rh = bulkResultHtml(r);
    return h + '<tr class="bk-sub st-' + r.status + '" data-bsub="' + r.key + '"' + (rh ? '' : ' hidden') + '><td colspan="' + (nCols + 1) + '" class="bk-res" data-label="결과" id="bk-res-' + r.key + '">' + rh + '</td></tr>';
  }
  function bulkFormLinksHtml() {
    var formUrl = S.boot.config.form_url, formId = (/\/d\/([^\/?#]+)/.exec(formUrl || '') || [])[1];
    var formDl = formId ? 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(formId) : '';
    return '<div class="btn-row">' + (formUrl ? '<a class="btn-ghost btn-sm" href="' + esc(formUrl) + '" target="_blank" rel="noopener" style="text-decoration:none">신청서 양식 열기</a>' +
      (formDl ? '<a class="btn-ghost btn-sm" href="' + esc(formDl) + '" rel="noopener" style="text-decoration:none">⬇ PDF 다운로드</a>' : '') : '<span class="helper">양식 파일이 아직 등록되지 않았습니다.</span>') + '</div>';
  }
  function bulkHeadHtml() {
    var B = S.bulk, pend = bulkPending(), pct = B.runTotal ? Math.round(B.runDone / B.runTotal * 100) : 0;
    return '<div class="bulk-head">' +
      (B.running ? '<div class="bulk-progress"><div class="bulk-progress-bar" id="bulk-bar" style="width:' + pct + '%"></div></div>' +
        '<div class="helper" id="bulk-prog-text">' + B.runDone + ' / ' + B.runTotal + (B.cur ? ' · ' + esc(B.cur) : '') + '</div>' : '') +
      (B.summary ? '<div class="note ' + (B.summary.warn ? 'alert' : 'info') + '" id="bulk-summary">' + esc(B.summary.text) + '</div>' : '') +
      '<div class="btn-row">' +
      '<button class="btn" type="button" data-bulk-run id="bulk-run"' + (B.running || !pend ? ' disabled' : '') + '>' + (bulkProcessed() ? '남은 줄 제출 (' + pend + ')' : pend + '줄 제출') + '</button>' +
      (B.running ? '<button class="btn-ghost" type="button" data-bk-act="stop" id="bulk-stop"' + (B.stop ? ' disabled' : '') + '>' + (B.stop ? '현재 줄이 끝나면 멈춥니다' : '중지') + '</button>' : '') +
      '<button class="btn-ghost btn-sm" type="button" data-bk-act="add" id="bulk-add"' + (B.running || B.rows.length >= BULK_MAX ? ' disabled' : '') + '>줄 추가</button>' +
      '<button class="btn-ghost btn-sm" type="button" data-bk-act="clear"' + (B.running ? ' disabled' : '') + '>입력 지우기</button>' +
      '<button class="btn-ghost btn-sm" type="button" data-bk-act="close"' + (B.running ? ' disabled' : '') + ' style="margin-left:auto">닫기</button></div></div>';
  }
  function bulkSecHtml(mode) {
    var B = bulkEnsure(), admin = mode === 'admin';
    if (admin && !B.open) return '<div class="sec bulk-bar" id="bulk-sec"><span><b>관리자 직접 입력</b> — USER 시트에 직접 쓰지 말고 여기서 등록합니다</span><button class="btn-ghost btn-sm" type="button" data-bk-act="open">열기</button></div>';
    var h = '<div class="sec bulk-sec" id="bulk-sec"><h2 class="sec-title">' + (admin ? '관리자 직접 입력' : '여러 명 한 번에 대리 신청') + ' <span class="helper">' + B.rows.length + '줄 / 최대 ' + BULK_MAX + '줄</span></h2>' +
      '<p class="sec-desc">' + (admin
        ? '한 줄에 한 명씩 입력합니다. 제출하면 바로 <b>접수완료</b>로 등록됩니다(로그인 가능 · TO 사용 · 배정 대상). 신청서 파일은 선택입니다. 접수 기간과 무관하게 등록됩니다.'
        : '한 줄에 한 명씩 입력합니다. 사람마다 <b>신청서 파일이 필요</b>합니다. 사이트에 처음 등록되는 사용인은 본인 휴대폰번호가 필요합니다.') +
      '<br>표 위에서부터 한 명씩 차례로 접수되며 이 순서가 TO 순번이 됩니다. 줄마다 결과가 표시되고, 실패한 줄만 고쳐 다시 제출할 수 있습니다. 제출 중에는 이 화면을 닫거나 다른 앱으로 오래 이동하지 마세요.</p>' +
      (admin ? '' : bulkFormLinksHtml()) +
      '<div class="table-wrap"><table class="bulk-table"><thead><tr><th>#</th><th>GP 사용인번호*</th><th>이름*</th>' +
      (admin ? '<th>본부*</th><th>지점</th><th>휴대폰</th>' : '<th>휴대폰</th>' + (S.me && S.me.role === '지점장' ? '' : '<th>지점</th>')) +
      '<th>1순위*</th><th>2순위</th><th>3순위</th><th>신청서' + (admin ? '(선택)' : '*') + '</th><th></th></tr></thead><tbody>' +
      B.rows.map(bulkRowHtml).join('') + '</tbody></table></div>' +
      (admin ? '<datalist id="bulk-hq-list">' + (P.hqs || []).map(function (x) { return '<option value="' + esc(x) + '">'; }).join('') + '</datalist>' : '') +
      bulkHeadHtml() + '</div>';
    return h;
  }
  /** 일괄 영역만 다시 그린다 (#bulk-sec 이 없으면 아무것도 하지 않음) */
  function renderBulk() {
    var sec = $('bulk-sec'); if (!sec || !S.bulk) return;
    var tmp = document.createElement('div'); tmp.innerHTML = bulkSecHtml(S.bulk.mode);
    var neu = tmp.firstElementChild; sec.replaceWith(neu);
    bindBulk(neu);
    if (S.bulk.mode === 'manager') gateButtons(neu, 'apply', '[data-bulk-run]');
  }
  /** 실행 중 한 줄의 결과·진행만 갱신 (입력 칸은 건드리지 않음) */
  function paintBulk(row) {
    var B = S.bulk; if (!B || !$('bulk-sec')) return;
    if (row) {
      bulkPaintRes(row);
      if (row.status === 'sending') B.cur = row.name;
      if (['ok', 'dup', 'fail', 'unknown'].indexOf(row.status) >= 0) B.runDone++;
    }
    var bar = $('bulk-bar'); if (bar) bar.style.width = (B.runTotal ? Math.round(B.runDone / B.runTotal * 100) : 0) + '%';
    var tx = $('bulk-prog-text'); if (tx) tx.textContent = B.runDone + ' / ' + B.runTotal + (B.cur ? ' · ' + B.cur : '');
  }
  function bulkPaintRes(r) {
    var td = $('bk-res-' + r.key); if (!td) return;
    var html = bulkResultHtml(r); td.innerHTML = html;
    var sub = td.parentNode; sub.className = 'bk-sub st-' + r.status; sub.hidden = !html;
    var main = document.querySelector('#bulk-sec tr.bk-row[data-bkey="' + r.key + '"]'); if (main) main.className = 'bk-row st-' + r.status;
  }
  function bulkResetRow(r) { if (['fail', 'unknown', 'invalid', 'dup'].indexOf(r.status) >= 0) { r.status = 'idle'; r.msg = ''; r.id = ''; r.result = null; bulkPaintRes(r); } }
  function onBulkInput(e) {
    var t = e.target, B = S.bulk; if (!B || !t.dataset || !t.dataset.bk || B.running) return;
    var r = bulkRow(t.dataset.bk), f = t.dataset.f; if (!r || !f) return;
    var v = t.value;
    if (f === 'no') { v = v.replace(/\D/g, '').slice(0, 6); if (t.value !== v) t.value = v; }
    r[f] = v;
    bulkResetRow(r);
    var runBtn = $('bulk-run');   // 제출 버튼 문구(남은 줄 수)만 갱신
    if (runBtn && !B.running) { var p = bulkPending(); runBtn.disabled = !p; runBtn.textContent = bulkProcessed() ? '남은 줄 제출 (' + p + ')' : p + '줄 제출'; gateButtons(runBtn.parentNode, 'apply', '[data-bulk-run]'); }
  }
  function bindBulk(sec) {
    sec.addEventListener('input', onBulkInput); sec.addEventListener('change', onBulkInput);
    sec.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-bk-act],[data-bulk-run]') : null; if (!b || b.disabled) return;
      var B = S.bulk; if (!B) return;
      if (b.hasAttribute('data-bulk-run')) { bulkSubmit(); return; }
      var act = b.dataset.bkAct, key = b.dataset.key;
      if (act === 'open') { B.open = true; renderBulk(); }
      else if (act === 'close') { B.open = false; if (B.mode === 'manager') renderApply(); else renderBulk(); }
      else if (act === 'add') { if (B.rows.length < BULK_MAX) { B.rows.push(bulkNewRow(B.rows[B.rows.length - 1])); renderBulk(); } }
      else if (act === 'del') { if (B.running) return; B.rows = B.rows.filter(function (r) { return r.key !== key; }); if (!B.rows.length) B.rows.push(bulkNewRow()); renderBulk(); }
      else if (act === 'clear') {
        if (B.running) return;
        if (B.rows.some(function (r) { return !bulkRowEmpty(r); }) && !window.confirm('입력한 내용을 모두 지울까요? (이미 접수된 줄은 지워도 접수가 취소되지 않습니다.)')) return;
        B.rows = []; B.summary = null; for (var i = 0; i < 3; i++) B.rows.push(bulkNewRow()); renderBulk();
      }
      else if (act === 'stop') { B.stop = true; var sb = $('bulk-stop'); if (sb) { sb.disabled = true; sb.textContent = '현재 줄이 끝나면 멈춥니다'; } }
      else if (act === 'pick') { B.fileKey = key; var inp = $(b.dataset.kind === 'cam' ? 'cam-input' : 'file-input'); inp.dataset.target = 'bulk'; inp.value = ''; inp.click(); }
      else if (act === 'rmfile') { var r = bulkRow(key); if (r && !B.running) { r.file = null; bulkResetRow(r); var ft = $('bk-file-' + key); if (ft) ft.innerHTML = bulkFileHtml(r); } }
    });
  }
  function onBulkFile(e) {
    var f = e.target.files && e.target.files[0], B = S.bulk, r = B && bulkRow(B.fileKey);
    if (!f || !r || B.running) return;
    if (['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].indexOf(f.type) < 0) { toast('파일 형식이 맞지 않습니다. PDF 또는 JPG·PNG·WEBP 이미지만 올릴 수 있습니다.', 'stop'); return; }
    var max = (S.boot.config.max_upload_mb || 10) * 1048576;
    if (f.size > max) { toast('파일이 ' + S.boot.config.max_upload_mb + 'MB를 넘습니다. 해상도를 낮춰 다시 촬영해 주세요.', 'stop'); return; }
    r.file = f; bulkResetRow(r);
    var ft = $('bk-file-' + r.key); if (ft) ft.innerHTML = bulkFileHtml(r);
  }
  function bulkUnload(e) { var m = '제출 중입니다. 페이지를 닫으면 남은 줄은 제출되지 않습니다.'; e.preventDefault(); e.returnValue = m; return m; }
  function bulkSummaryText(o) {
    var t = '접수 ' + o.ok + ' · 이미 신청 ' + o.dup + ' · 실패 ' + o.fail + ' · 확인 필요 ' + o.unknown + ' · 미처리 ' + o.left;
    if (o.stopped === 'network') t += ' — 응답이 없어 멈췄습니다. 목록에서 접수 여부를 확인한 뒤 「남은 줄 제출」을 누르세요.';
    else if (o.stopped === 'user') t += ' — 중지했습니다.';
    else if (o.stopped === 'auth') t += ' — 로그인이 만료되어 멈췄습니다.';
    return t;
  }
  async function bulkSubmit() {
    var B = S.bulk; if (!B || B.running || B.busy) return;
    B.busy = true;   // 확인창을 기다리는 동안의 연타도 막는다
    try {
      var admin = B.mode === 'admin';
      var v = DB.bulkValidate(B.rows, { mode: B.mode, regions: bulkRegions(), hqOk: hqEntryOk, maxBytes: ((S.boot.config.max_upload_mb || 10) * 1048576) });
      if (v.invalid.length) { renderBulk(); toast('입력 오류 ' + v.invalid.length + '줄을 고친 뒤 제출하세요.', 'stop'); return; }
      if (!v.todo.length) { toast('제출할 줄이 없습니다.', 'stop'); return; }
      if (admin) {
        var msg = v.todo.length + '명을 바로 「접수완료」로 등록합니다 (로그인 가능 · TO 사용 · 배정 대상). 표 위에서부터 차례로 접수되며 이 순서가 TO 순번이 됩니다.';
        var per = {}; v.todo.forEach(function (r) { var h = String(r.hq).replace(/\s+/g, ''); per[h] = (per[h] || 0) + 1; });
        Object.keys(per).forEach(function (h) {
          var t = (A.toByHq || {})[h]; if (!t) return;
          var base = (t.continuing || 0) + (t.confirmed || 0);
          if (base + per[h] > t.limit) msg += '\n\nTO 초과 예상: ' + h + ' (계속 ' + (t.continuing || 0) + ' · 확정 ' + (t.confirmed || 0) + ' · 입력 ' + per[h] + ' / 한도 ' + t.limit + ')';
        });
        if (!(A.cont && A.cont.reviewed)) msg += '\n\n계속 사용자 검토 전입니다. 이후 계속 사용자 반영으로 TO 밖이 될 수 있습니다.';
        if (!window.confirm(msg)) return;
      } else {
        if (!(await confirmNotices())) return;
        var t2 = S.hqTo;
        if (t2) {
          var left = t2.limit - (t2.total !== undefined ? t2.total : (t2.continuing || 0) + t2.confirmed + t2.waiting);
          if (v.todo.length > left && !window.confirm(t2.hq + ' 남은 자리 ' + Math.max(0, left) + '명보다 많은 ' + v.todo.length + '명을 신청합니다. 넘는 인원은 「배정 대기」로 접수됩니다(표 위쪽부터 먼저 접수). 계속할까요?')) return;
        }
      }
      B.running = true; B.stop = false; B.summary = null; B.runTotal = v.todo.length; B.runDone = 0; B.cur = '';
      window.addEventListener('beforeunload', bulkUnload);
      renderBulk();
      var out = null;
      try {
        out = await DB.bulkRun(B.rows, {
          send: async function (r) {
            var regions = [r.r1, r.r2, r.r3].filter(Boolean), file;
            if (r.file) file = { name: r.file.name, type: r.file.type, base64: await DB.fileToBase64(r.file) };
            if (admin) {
              var p1 = { no: r.no, name: r.name, hq: r.hq, br: r.br, phone: r.phone, regions: regions, bulk: true };
              if (file) p1.file = file;
              return call('admin.applyDirect', p1);
            }
            return call('apply.submit', { type: '신규', new_target: { no: r.no, name: r.name, phone: r.phone, br: r.br }, regions: regions, file: file, bulk: true });
          },
          onUpdate: paintBulk,
          shouldStop: function () { return B.stop || !S.me; }
        });
      } catch (e) { toast(e.message, 'stop'); }
      finally { B.running = false; window.removeEventListener('beforeunload', bulkUnload); }
      if (out) {
        B.summary = { text: bulkSummaryText(out), warn: !!(out.fail || out.unknown || out.left || out.stopped) };
        toast(B.summary.text, B.summary.warn ? 'stop' : 'ok');
      }
      if (S.bulk !== B || !S.me) return;
      renderBulk();
      if (activePanel() === 'apply') { if (admin) await renderInbox(); else await renderApply(); }
    } finally { B.busy = false; }
  }
  function bindBulkToggle(el) {
    el.querySelectorAll('[data-bulk-toggle]').forEach(function (b) { b.addEventListener('click', function () {
      var B = bulkEnsure();
      if (B.running) { toast('제출 중입니다. 끝난 뒤 다시 시도해 주세요.', 'stop'); return; }
      B.open = !B.open;
      if (B.open) { S.applyFormType = null; S.pendingFile = null; S.resubmit = null; }
      renderApply();
    }); });
  }

  async function renderApply() {
    if (isAdmin()) return renderInbox();
    var el = $('apply');
    el.innerHTML = loadingHtml();
    var data;
    try { data = await call('apply.list'); } catch (e) { el.innerHTML = errorHtml(e); return; }
    var html = cautionHtml('유의사항', S.boot.notices.main) + windowNoteHtml('apply', applyToTail());
    var apps = data.applications;

    if (!isManager()) {
      var mine = apps.filter(function (a) { return a.no === S.me.no; });
      var hasNew = mine.some(function (a) { return a.type !== '제외' && a.status !== '반려'; });
      var hasEx = mine.some(function (a) { return a.type === '제외' && a.status !== '반려'; });
      html += '<div class="sec"><h2 class="sec-title">내 신청 현황 <span class="helper">' + monthKo(data.month) + '</span></h2>';
      if (mine.length) mine.forEach(function (a) { html += appCardHtml(a, { cancel: true }); });
      else html += '<p class="sec-desc">이번 달 신청 내역이 없습니다.</p>';
      html += '<div class="btn-row"><button class="btn" type="button" data-open="신규"' + (hasNew ? ' disabled' : '') + '>신규 신청</button>' +
        '<button class="btn-ghost" type="button" data-open="제외"' + (hasEx ? ' disabled' : '') + '>제외 신청</button></div>' +
        '<span class="helper">' + (hasNew ? '신규 신청은 이번 달 1건만 가능합니다. ' : '') + (hasEx ? '제외 신청이 이미 접수되어 있습니다. ' : '') + '취소는 접수·보완 상태에서만 할 수 있고, 접수완료(확정) 뒤에는 할 수 없습니다.</span></div>';
      if (S.applyFormType) html += '<hr class="rule">' + applyFormHtml(S.applyFormType, []);
      el.innerHTML = html;
      bindApplyForm(data);
      gateButtons(el, 'apply', '[data-open], #a-submit');
      return;
    }

    var users = data.proxy_targets || data.users || [];
    var rows = [];
    apps.forEach(function (a) { rows.push({ u: { name: a.name, unit: a.unit, br: a.br }, a: a }); });   // 산하 표 = 이번 달 신청·계속 기록이 있는 사람만 (관리만 하는 사람은 넣지 않음)
    var mineApps = data.mine || [];
    var hasMineNew = mineApps.some(function (a) { return a.type !== '제외' && a.status !== '반려'; });
    var hasMineEx = mineApps.some(function (a) { return a.type === '제외' && a.status !== '반려'; });
    html += '<div class="sec"><h2 class="sec-title">내 DB 신청 <span class="helper">' + monthKo(data.month) + ' · 본인</span></h2>';
    if (mineApps.length) mineApps.forEach(function (a) { html += appCardHtml(a, { cancel: true }); });
    else html += '<p class="sec-desc">본인이 DB를 받으려면 신청하세요. </p>';
    html += '<div class="btn-row"><button class="btn" type="button" data-open="신규" data-self="1"' + (hasMineNew ? ' disabled' : '') + '>본인 신규 신청</button><button class="btn-ghost" type="button" data-open="제외" data-self="1"' + (hasMineEx ? ' disabled' : '') + '>본인 제외 신청</button></div></div><hr class="rule">';
    var cnt = { nw: 0, ex: 0, ing: 0, done: 0 };
    apps.forEach(function (a) { if (a.type === '제외') cnt.ex++; else cnt.nw++; if (a.status === '접수완료') cnt.done++; else if (a.status !== '반려') cnt.ing++; });
    S.hqTo = data.to || null;
    if (data.to) {
      var t = data.to;
      html += '<div class="sec"><h2 class="sec-title">' + esc(t.hq) + ' TO 현황 (이번 달 · 신청본부 기준)' + (t.reviewed === false ? ' <span class="pill neutral">검토 전</span>' : '') + '</h2>' +
        '<div class="kpis"><div class="kpi ' + (t.state !== 'ok' ? 'warn' : 'accent') + '"><span class="kpi-label">계속 사용자</span><span class="kpi-value mono">' + (t.continuing || 0) + '<small>/ ' + t.limit + '명</small></span></div>' +
        '<div class="kpi"><span class="kpi-label">이번 달 확정</span><span class="kpi-value mono">' + t.confirmed + '<small>명</small></span></div>' +
        '<div class="kpi"><span class="kpi-label">접수 대기</span><span class="kpi-value mono">' + t.waiting + '<small>명</small></span></div>' +
        '<div class="kpi"><span class="kpi-label">남은 자리</span><span class="kpi-value mono">' + Math.max(0, t.limit - (t.total !== undefined ? t.total : t.confirmed + t.waiting)) + '<small>명</small></span></div></div>' +
        (t.state !== 'ok' ? '<div class="note alert"><b>' + (t.state === 'confirmed_full' ? '확정 인원이 TO 에 도달했습니다' : '확정과 대기를 합치면 TO 를 넘었습니다') + '</b>새 신청은 접수되지만 자리가 날 때까지 「배정 대기」로 처리될 수 있습니다. 계속 사용자가 가장 먼저 자리를 차지합니다.</div>' : '') +
        '<details><summary class="helper" style="cursor:pointer">계속 ' + (t.continuing || 0) + '명 · 확정 ' + t.confirmed + '명 보기</summary><div class="chips" style="margin-top:6px">' +
        (t.continuing_list || []).map(function (u) { return '<span class="chip">계속 · ' + esc(u.name) + (u.br ? ' · ' + esc(u.br) : '') + '</span>'; }).join('') +
        (t.confirmed_list || []).map(function (u) { return '<span class="chip">' + esc(u.name) + (u.br ? ' · ' + esc(u.br) : '') + '</span>'; }).join('') + '</div></details></div><hr class="rule">';
    }
    html += '<div class="sec"><h2 class="sec-title">' + esc(S.boot.scope) + ' 신청 진행상황</h2><p class="sec-desc">' + monthKo(data.month) + ' 배정분 · 범위 안의 사용자만 표시됩니다.<br>산하 사용인 대신 신규·제외 신청을 올리거나, 접수·보완 상태인 신청을 취소할 수 있습니다.<br>보완 요청 건은 신청서를 다시 올릴 수 있습니다.</p>' +
      '<div class="kpis"><div class="kpi accent"><span class="kpi-label">신규 신청</span><span class="kpi-value mono">' + cnt.nw + '<small>건</small></span></div>' +
      '<div class="kpi warn"><span class="kpi-label">제외 신청</span><span class="kpi-value mono">' + cnt.ex + '<small>건</small></span></div>' +
      '<div class="kpi"><span class="kpi-label">진행 중</span><span class="kpi-value mono">' + cnt.ing + '<small>건</small></span></div>' +
      '<div class="kpi"><span class="kpi-label">접수완료</span><span class="kpi-value mono">' + cnt.done + '<small>건</small></span></div></div>' +
      '<div class="btn-row"><button class="btn" type="button" data-open="신규">산하 대리 신규 신청</button><button class="btn-ghost" type="button" data-open="제외">산하 대리 제외 신청</button><button class="btn-ghost" type="button" data-bulk-toggle>여러 명 한 번에 대리 신청</button></div>' +
      '<p class="helper">대리 신청은 신청자 정보(GP 사용인번호·이름·휴대폰)를 입력해 올립니다.<br>관리 표에는 이번 달 신청·계속·배정 기록이 있는 사람만 나옵니다.</p>' + '</div>';
    if (S.bulk && S.bulk.open && S.bulk.mode === 'manager') html += bulkSecHtml('manager');
    else if (S.applyFormType) html += applyFormHtml(S.applyFormType, users);
    html += '<div class="table-wrap"><table><thead><tr><th>사용인</th><th>구분</th><th>접수일</th><th>희망지역</th><th>진행상태</th><th>사유 · 메모</th><th></th></tr></thead><tbody>';
    if (!rows.length) html += '<tr><td colspan="7" class="dash">이번 달 신청·계속·배정 기록이 있는 산하 사용자가 없습니다.</td></tr>';
    rows.forEach(function (r) {
      var u = r.u, a = r.a;
      html += '<tr><td class="name">' + esc(u.name) + '<span class="cell-sub">' + esc([u.unit, u.br].filter(Boolean).join(' · ')) + '</span></td>';
      var orgLine = a ? (a.org === '확인' || a.org === '본부불일치' ? esc([a.mhq, a.munit, a.mbr].filter(Boolean).join(' · ')) : '<span style="color:var(--muted)">소속 확인 전</span>') : '';
      if (a) html = html.replace(/<\/span><\/td>$/, '</span>' + (orgLine ? '<span class="cell-sub">' + orgLine + '</span>' : '') + '</td>');
      if (!a) { html += '<td class="dash">—</td><td class="dash">—</td><td class="dash">—</td><td>' + pillOf('미신청') + '</td><td class="dash">—</td><td></td></tr>'; return; }
      html += '<td>' + (a.type === '제외' ? pillOf('제외 신청') : (a.type === '계속' ? '<span class="pill ok">계속</span>' : '<span class="pill info">신규</span>')) + (a.by ? '<span class="cell-sub">대리 ' + esc(a.by) + '</span>' : '') + (a.to_in ? '<span class="cell-sub" style="color:' + (a.to_in === 'TO밖' ? 'var(--stop)' : 'var(--sub)') + '">TO 순번 ' + esc(a.to_rank) + (a.to_in === 'TO밖' ? ' · TO 밖' : '') + '</span>' : '') + '</td><td class="mono">' + esc(a.date.slice(5)) + '</td><td>' + regionsCell(a, false) + '</td><td>' + pillOf(statusLabel(a)) + (allocLabel(a) ? '<span class="cell-sub">' + esc(allocLabel(a)) + '</span>' : '') + '</td><td class="why">' + (a.reason ? esc(a.reason) : '<span class="dash">—</span>') + '</td>' +
        '<td><div class="btn-row" style="flex-wrap:nowrap;margin:0">' + (a.status === '보완' ? '<button class="btn btn-sm" type="button" data-reopen="' + esc(a.id) + '" data-rtype="' + esc(a.type) + '" data-rno="' + esc(a.no) + '">다시 올리기</button>' : '') + (canCancel(a) ? '<button class="btn-ghost btn-sm danger" type="button" data-cancel="' + esc(a.id) + '">취소</button>' : '') + '</div></td></tr>';
    });
    html += '</tbody></table></div><p class="helper">승인·반려·배정 처리는 실무자가 합니다. 관리직은 산하 신청 올리기, 보완 건 다시 올리기, 접수·보완 상태 취소까지만 할 수 있습니다.</p>';
    el.innerHTML = html;
    bindApplyForm(data);
    bindBulkToggle(el);
    if ($('bulk-sec')) bindBulk($('bulk-sec'));
    gateButtons(el, 'apply', '[data-open], #a-submit, [data-bulk-toggle], [data-bulk-run]');
  }

  function bindApplyForm(data) {
    var el = $('apply');
    el.querySelectorAll('[data-open]').forEach(function (b) { b.addEventListener('click', function () {
      if (S.bulk && S.bulk.running) { toast('일괄 제출 중입니다. 끝난 뒤 다시 시도해 주세요.', 'stop'); return; }
      if (S.bulk) S.bulk.open = false;   // 단건 폼과 일괄 표는 동시에 열지 않는다 (입력은 유지)
      S.applyFormType = b.dataset.open; S.applySelf = b.dataset.self === '1'; S.pendingFile = null; S.resubmit = null; renderApply().then(function () { var f = $('a-form'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); }); }); });
    el.querySelectorAll('[data-cancel]').forEach(function (b) { b.addEventListener('click', function () { cancelApplication(b.dataset.cancel); }); });
    el.querySelectorAll('[data-reopen]').forEach(function (b) { b.addEventListener('click', function () {
      S.applyFormType = b.dataset.rtype || '신규'; S.pendingFile = null; S.resubmit = { id: b.dataset.reopen, no: b.dataset.rno }; S.applySelf = String(b.dataset.rno) === String(S.me.no);
      renderApply().then(function () { var f = $('a-form'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    }); });
    var close = $('a-close'); if (close) close.addEventListener('click', function () { S.applyFormType = null; S.pendingFile = null; S.resubmit = null; renderApply(); });
    var cam = $('a-cam'), fl = $('a-file');
    if (cam) cam.addEventListener('click', function () { $('cam-input').value = ''; $('cam-input').click(); });
    if (fl) fl.addEventListener('click', function () { $('file-input').value = ''; $('file-input').click(); });
    var sb = $('a-submit'); if (sb) sb.addEventListener('click', submitApplication);
  }
  // 안드로이드는 허용 형식이 여러 개면 선택창에 캠코더까지 뜬다 → 이미지 한 종류로 좁혀 카메라·폴더만 나오게
  if (IS_ANDROID) $('file-input').setAttribute('accept', 'image/*');
  function onApplyFile(e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var okTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (okTypes.indexOf(f.type) < 0) { toast('파일 형식이 맞지 않습니다. PDF 또는 JPG·PNG·WEBP 이미지만 올릴 수 있습니다.', 'stop'); return; }
    var max = (S.boot.config.max_upload_mb || 10) * 1048576;
    if (f.size > max) { toast('파일이 ' + S.boot.config.max_upload_mb + 'MB를 넘습니다. 해상도를 낮춰 다시 촬영해 주세요.', 'stop'); return; }
    S.pendingFile = f;
    var chip = $('a-filechip'); if (!chip) return;
    var isImg = f.type.indexOf('image/') === 0;
    chip.innerHTML = '<div class="filechip">' + (isImg ? '<img id="a-thumb" alt="">' : '<span style="font-size:22px">📄</span>') +
      '<div><div class="fn">' + esc(f.name) + '</div><div class="fs">' + fmtBytes(f.size) + ' · ' + esc(f.type) + '</div></div>' +
      '<button class="btn-ghost btn-sm danger" type="button" id="a-rm">제거</button></div>';
    if (isImg) { var r = new FileReader(); r.onload = function () { var t = $('a-thumb'); if (t) t.src = r.result; }; r.readAsDataURL(f); }
    $('a-rm').addEventListener('click', function () { S.pendingFile = null; chip.innerHTML = ''; $('a-submit').disabled = true; });
    $('a-submit').disabled = false;
  }
  function onAnyFile(e) {
    var target = e.target.dataset.target || 'apply';
    e.target.dataset.target = '';
    if (target === 'public') return onPublicFile(e);
    if (target === 'bulk') return onBulkFile(e);
    return onApplyFile(e);
  }
  $('cam-input').addEventListener('change', onAnyFile);
  $('file-input').addEventListener('change', onAnyFile);

  async function submitApplication() {
    var type = $('a-type').value;
    if (!S.pendingFile) { toast('신청서 파일을 먼저 촬영하거나 첨부해 주세요.', 'stop'); return; }
    var payload = { type: type, memo: (type === '제외' && $('a-memo')) ? $('a-memo').value.trim() : '' };
    if (S.resubmit) payload.app_id = S.resubmit.id;
    if (isManager()) {
      if (S.applySelf) payload.self = true;
      else if (S.resubmit) payload.target_no = S.resubmit.no;
      else {
        var nt = { no: $('a-nno').value.trim(), name: $('a-nname').value.trim(), phone: $('a-nphone') ? $('a-nphone').value.trim() : '', br: $('a-nbr') ? $('a-nbr').value.trim() : '' };
        if (!/^\d{6}$/.test(nt.no)) { toast('GP 사용인번호는 숫자 6자리로 입력해 주세요.', 'stop'); return; }
        if (!nt.name) { toast('이름을 입력해 주세요.', 'stop'); return; }
        payload.new_target = nt;
      }
    }
    if (type !== '제외') {
      var regions = [$('a-r1').value, $('a-r2').value, $('a-r3').value].map(function (v) { return (v || '').trim(); }).filter(Boolean);
      if (!regions.length) { toast('희망지역 1순위를 선택해 주세요.', 'stop'); return; }
      var dup = regions.filter(function (r, i) { return regions.indexOf(r) !== i; });
      if (dup.length) { toast('같은 지역을 두 번 선택했습니다: ' + dup[0], 'stop'); return; }
      payload.regions = regions;
      try {
        var pc2 = await call('apply.precheck', { target_no: payload.target_no || '', new_target: payload.new_target || null, self: !!payload.self, app_id: payload.app_id || '' });
        if (pc2 && pc2.state !== 'ok' && !window.confirm(toAlertText(pc2))) return;
      } catch (e) { /* 사전 확인 실패는 제출을 막지 않음 (서버가 사유를 기재) */ }
      if (!(await confirmNotices())) return;
    }
    var btn = $('a-submit'); btn.disabled = true; btn.textContent = '업로드 중…';
    try {
      payload.file = { name: S.pendingFile.name, type: S.pendingFile.type, base64: await DB.fileToBase64(S.pendingFile) };
      var r = await call('apply.submit', payload);
      S.pendingFile = null; S.applyFormType = null; S.resubmit = null;
      toast(r.resubmitted ? '신청서를 다시 접수했습니다. 접수번호 ' + r.id : '접수되었습니다. 접수번호 ' + r.id, 'ok');
      renderApply();
    } catch (e) { toast(e.message, 'stop'); btn.disabled = false; btn.textContent = type === '제외' ? '제외 신청 제출' : '신청서 제출'; }
  }
  async function cancelApplication(id) {
    if (!window.confirm(id + ' 신청을 취소할까요? 첨부한 신청서도 함께 삭제됩니다.')) return;
    try { await call('apply.cancel', { id: id }); toast('신청을 취소했습니다.', 'ok'); renderApply(); }
    catch (e) { toast(e.message, 'stop'); }
  }

  /* ───────── 2. 현황 ───────── */
  /* 현황 탭 — 관리자는 본부·상태 선택과 검색으로 거를 수 있다(화면 안에서만, 서버 재호출 없음). 숫자 카드도 거른 대상 기준으로 다시 센다. 조건은 S.boardF */
  function boardState(r) { return r.alloc ? r.alloc.status : (r.applied ? '접수' : '미신청'); }
  var BOARD_ST = [['배정', '배정'], ['미배정', '미배정'], ['보류', '보류'], ['접수', '접수(배정 전)'], ['미신청', '미신청']];
  function boardFindHtml(rows) {
    var f = S.boardF || {}, hqCnt = {}, stCnt = {};
    rows.forEach(function (r) { var hq = r.user.hq || '(본부 없음)'; hqCnt[hq] = (hqCnt[hq] || 0) + 1; var st = boardState(r); stCnt[st] = (stCnt[st] || 0) + 1; });
    function opts(list, cur) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + ((cur || '') === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }
    var hqs = [['', '본부 전체 (' + Object.keys(hqCnt).length + '개)']].concat(Object.keys(hqCnt).sort().map(function (h) { return [h, h + ' (' + hqCnt[h] + ')']; }));
    var sts = [['', '상태 전체']].concat(BOARD_ST.filter(function (o) { return stCnt[o[0]]; }).map(function (o) { return [o[0], o[1] + ' (' + stCnt[o[0]] + ')']; }));
    return '<div class="bulkbar findbar" style="margin:0 0 10px"><b>찾기</b>' +
      '<input id="bd-q" type="search" placeholder="이름 · 사용인번호 · 사업단 · 지점" value="' + esc(f.q || '') + '" style="flex:1;min-width:180px" autocomplete="off">' +
      '<select id="bd-hq" title="본부">' + opts(hqs, f.hq) + '</select><select id="bd-st" title="상태">' + opts(sts, f.st) + '</select>' +
      '<span class="helper" id="bd-shown"></span><button class="btn-ghost btn-sm" type="button" id="bd-reset">초기화</button></div>';
  }
  function boardMatch(r, f) {
    if (f.hq && (r.user.hq || '(본부 없음)') !== f.hq) return false;
    if (f.st && boardState(r) !== f.st) return false;
    var q = String(f.q || '').toLowerCase().replace(/\s+/g, '');
    if (!q) return true;
    var u = r.user;
    return [u.name, u.no, u.hq, u.unit, u.br].join(' ').toLowerCase().replace(/\s+/g, '').indexOf(q) >= 0;
  }
  function boardKpiHtml(rows) {
    var k = { applied: 0, assigned: 0, un: 0, hold: 0, fbTotal: 0, fbFilled: 0 };
    rows.forEach(function (r) { if (r.applied) k.applied++; if (r.alloc) { if (r.alloc.status === '배정') k.assigned++; else if (r.alloc.status === '미배정') k.un++; else k.hold++; } if (r.feedback) { k.fbTotal += r.feedback.total; k.fbFilled += r.feedback.filled; } });
    var pct = k.fbTotal ? Math.round(k.fbFilled / k.fbTotal * 100) : 0;
    return '<div class="kpis"><div class="kpi accent"><span class="kpi-label">신청</span><span class="kpi-value mono">' + k.applied + '<small>명</small></span></div>' +
      '<div class="kpi"><span class="kpi-label">배정</span><span class="kpi-value mono">' + k.assigned + '<small>명</small></span></div>' +
      '<div class="kpi warn"><span class="kpi-label">미배정</span><span class="kpi-value mono">' + k.un + '<small>명</small></span></div>' +
      '<div class="kpi"><span class="kpi-label">보류</span><span class="kpi-value mono">' + k.hold + '<small>명</small></span></div></div>' +
      '<div><div class="meter-head"><b>피드백 기재율</b><span class="val"><strong>' + pct + '%</strong> · 계약 ' + k.fbTotal + '건 중 ' + k.fbFilled + '건</span></div><div class="meter"><div class="meter-fill" style="width:' + pct + '%"></div></div></div>';
  }
  function boardRowHtml(r) {
    var u = r.user, al = r.alloc, fb = r.feedback;
    var org = isAdmin() ? [u.hq, u.unit, u.br].filter(Boolean).join(' · ') : (u.br || u.unit || u.hq);
    var h = '<tr><td class="name">' + esc(u.name) + '<span class="cell-sub mono">' + esc(u.no) + ' · ' + esc(org) + '</span></td>';
    if (!al) return h + '<td>' + pillOf(r.applied ? '접수' : '미신청') + '</td><td class="num dash">—</td><td class="num dash">—</td><td class="dash">—</td></tr>';
    return h + '<td>' + pillOf(al.status) + '</td><td class="num mono">' + (function () { var c = custOf(al); return custCell(c.n, c.est); })() + '</td>' +
      '<td class="num mono">' + (fb ? fb.filled + '/' + fb.total : '<span class="dash">—</span>') + '</td>' +
      '<td class="why">' + (al.reason ? esc(al.reason) : '<span class="dash">—</span>') + '</td></tr>';
  }
  async function renderBoard() {
    var el = $('board');
    el.innerHTML = loadingHtml();
    var data;
    try { data = await call('alloc.list'); } catch (e) { el.innerHTML = errorHtml(e); return; }
    var find = isAdmin() && data.rows.length > 0;
    var h = '<div class="sec"><h2 class="sec-title">' + esc(data.scope) + ' 사용 현황</h2><p class="sec-desc">' + monthKo(data.month) + ' 배정분 기준<b id="bd-kpi-note"></b></p><div id="bd-kpi"></div></div>' +
      (isManager() && !isAdmin() ? '<hr class="rule"><div class="sec"><h2 class="sec-title">내 배정 현황 <span class="helper">본인</span></h2>' + (data.mine ? '<p class="sec-desc">' + pillOf(data.mine.alloc ? data.mine.alloc.status : '접수') + (data.mine.alloc && data.mine.alloc.count ? ' · ' + custTxt(data.mine.alloc) : '') + (data.mine.alloc && data.mine.alloc.reason ? ' · ' + esc(data.mine.alloc.reason) : '') + '</p>' : '<p class="sec-desc">본인 신청·배정 기록이 없습니다. 관리 역할만으로는 배정 대상이 아닙니다.</p>') + '</div>' : '') +
      '<hr class="rule"><div class="sec"><h2 class="sec-title">' + (isManager() ? '산하 배정 대상자' : '내 배정 현황') + '</h2>' + (find ? boardFindHtml(data.rows) : '') +
      '<div class="table-wrap"><table><thead><tr><th>대상자</th><th>상태</th><th style="text-align:right" title="배정 계약자 수(명)">배정(명)</th><th style="text-align:right">피드백</th><th>비고</th></tr></thead><tbody id="bd-body"></tbody></table></div>' +
      '<p class="helper">미배정·보류 사유는 배정 담당자가 입력한 내용이 그대로 표시됩니다. 고객 계약정보는 이 사이트에 저장되지 않으며 건수만 보입니다.<br>배정(명)은 배정받은 계약자 수입니다. 피드백 칸의 숫자는 계약 건수(계약 행 수) 기준입니다. ' + EST_NOTE + '</p></div>';
    el.innerHTML = h;
    function paint() {
      var f = find ? { q: $('bd-q').value.trim(), hq: $('bd-hq').value, st: $('bd-st').value } : {};
      if (find) S.boardF = f;
      var on = !!(f.q || f.hq || f.st);
      var rows = data.rows.filter(function (r) { return boardMatch(r, f); });
      $('bd-kpi').innerHTML = boardKpiHtml(rows);
      $('bd-kpi-note').textContent = on ? ' · ' + [f.hq, f.st ? (BOARD_ST.filter(function (o) { return o[0] === f.st; })[0] || [0, f.st])[1] : '', f.q ? '"' + f.q + '"' : ''].filter(Boolean).join(' · ') + ' 기준' : '';
      $('bd-body').innerHTML = rows.length ? rows.map(boardRowHtml).join('') :
        '<tr><td colspan="5" class="dash">' + (data.rows.length ? '조건에 맞는 대상자가 없습니다.' : (isManager() ? '이번 달 신청·계속·배정 기록이 있는 산하 사람이 없습니다.' : '표시할 사용인이 없습니다.')) + '</td></tr>';
      if (find) $('bd-shown').textContent = on ? '표시 ' + rows.length + ' / 전체 ' + data.rows.length + '명' : '전체 ' + data.rows.length + '명';
    }
    if (find) {
      $('bd-q').addEventListener('input', paint);
      $('bd-hq').addEventListener('change', paint);
      $('bd-st').addEventListener('change', paint);
      $('bd-reset').addEventListener('click', function () { $('bd-q').value = ''; $('bd-hq').value = ''; $('bd-st').value = ''; paint(); $('bd-q').focus(); });
    }
    paint();
  }

  /* ───────── 3. 배정·피드백 ───────── */
  function feedbackReviewHtml(review, managers) {
    var h = '';
    /* 피드백 검토함 */
    var waiting = review.rows.filter(function (f) { return f.review === '검토중' && !f.image; }).length, waitingImg = review.rows.filter(function (f) { return f.review === '검토중' && f.image; }).length;
    h += '<div class="sec"><h2 class="sec-title">피드백 검토함 <span class="helper">' + monthKo(review.month) + '</span></h2><p class="sec-desc">업로드 때 양식 검사는 끝난 파일입니다. 내용을 열어 확인한 뒤 <b>확인완료</b>를 눌러야 사용자 화면이 「제출완료」로 바뀝니다.</p>' +
      '<div class="bulkbar"><span>검토 대기 <span class="cnt">' + waiting + '</span>건' + (waitingImg ? ' · 이미지 <span class="cnt">' + waitingImg + '</span>건은 직접 열어 보고 개별 확인' : '') + '</span><button class="btn btn-sm" type="button" id="fb-all-ok"' + (waiting ? '' : ' disabled') + '>검토중 전건 확인완료' + (waitingImg ? ' (이미지 제외)' : '') + '</button></div>' +
      '<div class="table-wrap"><table><thead><tr><th>사용인</th><th style="text-align:right" title="계약 건수 = 피드백 행 수">계약 건수</th><th style="text-align:right">기재</th><th>최근 제출</th><th>파일</th><th>상태</th><th>처리</th></tr></thead><tbody>';
    if (!review.rows.length) h += '<tr><td colspan="7" class="dash">제출된 피드백이 없습니다.</td></tr>';
    review.rows.forEach(function (f, i) {
      h += '<tr><td class="name">' + esc(f.name) + '<span class="cell-sub">' + esc([f.hq, f.br].filter(Boolean).join(' · ')) + '</span>' + (function () { var m = ((managers || {})[f.hq] || []).filter(function (x) { return x.role === '본부장'; })[0]; return m ? '<span class="cell-sub">본부장 ' + esc(m.name) + (m.contact ? ' · ' + esc(m.contact) : '') + '</span>' : ''; })() + '</td><td class="num mono">' + f.count + '</td><td class="num mono">' + (f.image ? '<span class="chip">이미지</span>' : f.filled) + '</td><td class="mono">' + esc(f.at.slice(5, 16).replace('T', ' ')) + '<span class="cell-sub">v' + f.ver + (f.by ? ' · ' + esc(f.by) : '') + '</span></td>' +
        '<td>' + (f.image ? (f.image_urls || []).map(function (u, k) { return '<a class="link" href="' + esc(u) + '" target="_blank" rel="noopener">이미지 ' + (k + 1) + '</a>'; }).join(' · ') + '<span class="cell-sub">관리자가 직접 확인</span>' : '<a class="link thumb-hover" data-thumb="' + esc((String(f.file_url || '').match(/\/d\/([^\/]+)/) || [])[1] || '') + '" href="' + esc(f.file_url) + '" target="_blank" rel="noopener">열기</a>') + '</td><td>' + pillOf(f.review) + (f.note ? '<span class="cell-sub">' + esc(f.note) + '</span>' : '') + '</td>' +
        '<td>' + (f.review === '제출완료' ? '<span class="helper">확인 ' + esc(f.confirmed_at.slice(5, 16).replace('T', ' ')) + ' ' + esc(f.confirmed_by) + '</span>' :
          '<div class="btn-row" style="flex-wrap:nowrap"><button class="btn btn-sm" type="button" data-fbok="' + i + '"' + (f.review === '부분제출' ? ' disabled title="부분 제출은 확인 대상이 아닙니다"' : '') + '>확인완료</button><input data-fbnote="' + i + '" placeholder="보완 사유" style="min-width:120px"><button class="btn-ghost btn-sm danger" type="button" data-fbfix="' + i + '">보완요청</button></div>') + '</td></tr>';
    });
    h += '</tbody></table></div></div><hr class="rule">';

    return h;
  }

  function bindFeedbackReview(review) {
    var el = $('feed'), busy = false;
    async function run(fn, okMsg) {
      if (busy) return;
      busy = true;
      try { await fn(); toast(okMsg, 'ok'); await renderFeed(); }
      catch (e) { toast(e.message, 'stop'); }
      finally { busy = false; }
    }
    /* 피드백 */
    el.querySelectorAll('[data-fbok]').forEach(function (b) { b.addEventListener('click', function () { var f = review.rows[+b.dataset.fbok]; run(async function () { await call('admin.reviewFeedback', { ids: [f.id], review: 'ok' }); }, f.name + '님 피드백을 확인완료 처리했습니다.'); }); });
    el.querySelectorAll('[data-fbfix]').forEach(function (b) { b.addEventListener('click', function () { var f = review.rows[+b.dataset.fbfix], note = el.querySelector('input[data-fbnote="' + b.dataset.fbfix + '"]').value.trim(); if (!note) { toast('보완 사유를 입력해 주세요.', 'stop'); return; } run(async function () { await call('admin.reviewFeedback', { ids: [f.id], review: 'fix', note: note }); }, '보완요청을 보냈습니다.'); }); });
    $('fb-all-ok').addEventListener('click', function () { var ids = review.rows.filter(function (f) { return f.review === '검토중' && !f.image; }).map(function (f) { return f.id; }); if (!ids.length) return; run(async function () { await call('admin.reviewFeedback', { ids: ids, review: 'ok' }); }, ids.length + '건을 확인완료 처리했습니다. (이미지 건은 제외)'); });

  }

  async function renderFeed() {
    var el = $('feed');
    el.innerHTML = loadingHtml();
    var data;
    try { data = await call('feedback.list'); } catch (e) { el.innerHTML = errorHtml(e); return; }
    S.feed = data;
    var review, managers;
    if (isAdmin()) {
      try {
        var adminData = await Promise.all([call('admin.feedbacks', { month: data.month }), call('admin.applications', { month: data.month, managers_only: true })]);
        review = adminData[0]; managers = adminData[1].managers_by_hq || {};
      } catch (e) { el.innerHTML = errorHtml(e); return; }
    }
    var month = data.month, cfg = S.boot.config;
    if (isManager()) {
      var h = cautionHtml('배정파일 유의사항', S.boot.notices.file) + '<div class="sec"><h2 class="sec-title">배정목록 발송 현황</h2><p class="sec-desc">배정목록(고객 계약정보)은 메일로 전달됩니다. 이 화면에는 발송 기록만 남습니다.</p>' +
        '<div class="table-wrap"><table><thead><tr><th>발송일시</th><th>단위</th><th>대상</th><th>수신</th><th style="text-align:right">건수(배정건수)</th></tr></thead><tbody>';
      if (!data.mails.length) h += '<tr><td colspan="5" class="dash">발송 기록이 없습니다.</td></tr>';
      data.mails.forEach(function (m) { h += '<tr><td class="mono">' + esc(String(m['발송일시']).slice(5, 16).replace('T', ' ')) + '</td><td>' + esc(m['분리단위']) + '</td><td class="name">' + esc(m['대상']) + '</td><td class="mono">' + esc(m['수신자']) + '</td><td class="num mono">' + esc(m['건수']) + '</td></tr>'; });
      h += '</tbody></table></div></div><hr class="rule"><div class="sec"><h2 class="sec-title">피드백 제출 현황</h2>' +
        '<div class="table-wrap"><table><thead><tr><th>대상자</th><th style="text-align:right" title="계약 건수 = 피드백 행 수">계약 건수</th><th style="text-align:right">기재</th><th>검토상태</th><th>최근 제출</th></tr></thead><tbody>';
      if (!data.rows.length) h += '<tr><td colspan="5" class="dash">이번 달 배정된 사용자가 없습니다.</td></tr>';
      data.rows.forEach(function (r) { h += '<tr><td class="name">' + esc(r.user.name) + '<span class="cell-sub">' + esc(r.user.br || r.user.unit) + '</span></td><td class="num mono">' + r.count + '</td><td class="num mono">' + (r.image ? '이미지' : r.filled) + '</td><td>' + pillOf(r.review) + (r.image ? '<span class="cell-sub">이미지 제출 · 관리자 확인</span>' : '') + '</td><td class="mono">' + (r.at ? esc(r.at.slice(5, 16).replace('T', ' ')) + ' <span class="cell-sub">v' + r.ver + (r.by ? ' · ' + esc(r.by) : '') + (r.note ? ' · ' + esc(r.note) : '') + '</span>' : '<span class="dash">—</span>') + '</td></tr>'; });
      h += '</tbody></table></div><p class="helper">피드백 파일 자체는 Drive 에만 저장되고 관리자만 엽니다. 여기에는 건수와 검토상태만 표시됩니다.</p></div>';
      // 관리직 대리 제출: 산하 사용인 피드백을 모아서 올림
      var ownAl = data.alloc;
      var ownHtml = isAdmin() ? '' : '<div class="sec"><h2 class="sec-title">내 피드백 <span class="helper">본인</span></h2>' + (ownAl && ownAl.status === '배정'
        ? '<p class="sec-desc">' + monthKo(month) + ' 배정분 ' + custBoth(ownAl) + ' · ' + (data.history && data.history[0] ? '최근 제출 v' + data.history[0].ver + ' ' + pillOf(data.history[0].state) : '아직 제출 전') + ' — 아래 업로드에 <b>본인 파일을 함께</b> 올리면 본인 제출로 기록됩니다 (산하 대리 제출과 구분).</p><div class="btn-row"><button class="btn-ghost" type="button" id="f-resend"' + (data.resend_requested ? ' disabled' : '') + '>' + (data.resend_requested ? '재발송 요청됨' : '내 배정목록 메일 재발송 요청') + '</button></div>' + imageSubmitHtml(true)
        : '<p class="sec-desc">본인 배정 기록이 없습니다. 관리 역할만으로는 피드백 제출 대상이 아닙니다.</p>') + '</div><hr class="rule">';
      var canUploadM = data.rows.some(function (r) { return r.count > 0; }) || !!(ownAl && ownAl.status === '배정');
      h += '<hr class="rule"><div class="sec"><h2 class="sec-title">피드백 모아서 제출 <span class="helper">(산하 사용인 대리)</span></h2>' +
        '<p class="sec-desc">사용인이 직접 내지 못한 피드백을 대신 올립니다.<br><b>사람별 파일을 하나씩</b> 올려도 되고, <b>한 파일에 사람별 시트</b>로 묶어도 되고, <b>한 시트에 전부 붙여넣은 파일</b>도 됩니다.<br>행마다 있는 사용인번호로 사람을 나눠 각각 제출로 기록합니다.</p>' +
        '<div class="note"><b>업로드 전에 자동으로 확인하는 것</b><ul>' +
        '<li>파일 형식: <span class="mono">.xlsx</span> · 1행 열 제목이 아래와 순서까지 같은 시트만 읽습니다 (그 외 시트는 무시)</li>' +
        '<li>사용인번호 열이 비어 있는 행이 있으면 받지 않습니다 · 계약번호 열은 수정 금지</li>' +
        '<li>사람마다 행 수 = 그 사람의 계약 건수(계약 행 수, 배정 계약자 수와 다를 수 있음) · 내 범위 밖이거나 배정이 없는 사람은 제외하고 나머지만 접수</li>' +
        '<li>컨택결과: ' + esc(cfg.feedback_results.join(' / ')) + ' · 컨택일자: 2026-11-05 형식</li></ul>' +
        '<div class="chips" style="margin-top:8px">' + cfg.feedback_headers.map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join('') + '</div></div>' +
        '<div class="upload-box"><button class="upload-btn" type="button" id="f-pick"' + (canUploadM ? '' : ' disabled') + '>📊 피드백 엑셀 선택<small>' + (canUploadM ? '검사 통과한 사람 분만 제출됩니다' : '이번 달 배정된 사용인이 없습니다') + '</small></button></div>' +
        '<div id="f-checks"></div><div class="btn-row" id="f-actions" hidden><button class="btn" type="button" id="f-submit">검사 통과 · 제출하기</button></div></div>';
      el.innerHTML = (review ? feedbackReviewHtml(review, managers) : '') + ownHtml + h;
      if (review) bindFeedbackReview(review);
      var rsM = $('f-resend'); if (rsM) rsM.addEventListener('click', async function () { try { await call('apply.requestResend'); toast('재발송을 요청했습니다. 실무자에게 전달됩니다.', 'ok'); renderFeed(); } catch (e) { toast(e.message, 'stop'); } });
      if (windowNoteHtml('feedback')) el.insertAdjacentHTML('afterbegin', windowNoteHtml('feedback'));
      gateButtons(el, 'feedback', '#f-pick, #f-submit, #f-img-pick');
      bindImageSubmit();
      $('f-pick').addEventListener('click', function () { $('fb-input').value = ''; $('fb-input').click(); });
      $('f-submit').addEventListener('click', submitFeedback);
      return;
    }

    var al = data.alloc, hist = data.history, last = hist[0] || null, mail = data.mail;
    var h2 = '<div class="sec"><h2 class="sec-title">내 배정목록</h2>';
    if (al && al.status === '배정') {
      var viaOrg = mail && String(mail['분리단위'] || '사용인') !== '사용인';
      h2 += '<div class="result ' + (mail ? 'ok' : 'warn') + '"><div class="result-top"><div class="result-who">' + monthKo(month) + ' 배정분 <span>· ' + custBoth(al) + '</span></div>' + pillOf(mail ? '메일 발송 완료' : '발송 준비 중') + '</div>' +
        (mail ? '<dl class="kv"><div class="kv-row"><dt>발송일시</dt><dd class="mono">' + esc(String(mail['발송일시']).replace('T', ' ')) + '</dd></div>' +
                (viaOrg ? '<div class="kv-row"><dt>발송 대상</dt><dd>' + esc(mail['대상']) + ' ' + esc(mail['분리단위']) + '장 <span class="helper">(배정목록은 소속 ' + esc(mail['분리단위']) + '장에게 전달됩니다. ' + esc(mail['분리단위']) + '장에게 받아 주세요.)</span></dd></div>' : '') +
                (mail['수신자'] ? '<div class="kv-row"><dt>수신</dt><dd class="mono">' + esc(mail['수신자']) + '</dd></div>' : '') + '</dl>' : '<p class="sec-desc" style="margin:0">배정목록은 메일로 발송됩니다. 발송되면 여기에 기록이 표시됩니다.</p>') +
        '<div class="btn-row"><button class="btn-ghost" type="button" id="f-resend"' + (data.resend_requested ? ' disabled' : '') + '>' + (data.resend_requested ? '재발송 요청됨' : '메일 재발송 요청') + '</button></div></div>';
    } else {
      h2 += '<div class="result"><div class="result-top"><div class="result-who">' + monthKo(month) + ' 배정분</div>' + pillOf(al ? al.status : '미신청') + '</div>' + (al && al.reason ? '<div class="reason">' + esc(al.reason) + '</div>' : '<p class="sec-desc">배정이 확정되면 이 자리에 발송 정보가 표시됩니다.</p>') + '</div>';
    }
    h2 += cautionHtml('배정파일 유의사항', S.boot.notices.file);
    // 사이트 다운로드(본인 확인된 엑셀 직접 내려받기)는 추후 개발. 개발 전에는 사용자에게 어떤 안내도 노출하지 않는다 (config.site_download=Y 가 되어도 기능 구현 후 연결).
    h2 += '</div><hr class="rule"><div class="sec"><h2 class="sec-title">피드백 제출</h2><p class="sec-desc">메일로 받은 배정 엑셀에 <b>컨택일자 · 컨택결과 · 상세내용</b>을 기재한 뒤 <b>그 파일 그대로</b> 올립니다. 엑셀로 올리면 자동 검사 후 바로 접수됩니다. 사진(이미지)으로도 낼 수 있지만 관리자가 직접 확인한 뒤에 반영됩니다.</p>';
    if (last) {
      var total = al ? al.count : last.rows, pct = total ? Math.round(last.filled / total * 100) : 0;
      if (last.image) h2 += '<div class="meter-head"><b>제출 방식</b><span class="val"><strong>이미지 ' + last.imgs + '장</strong> · 계약 ' + total + '건 · ' + pillOf(last.state) + (last.state === '검토중' ? '<span class="cell-sub">이미지(관리자 확인 대기)</span>' : '') + '</span></div>';
      else h2 += '<div><div class="meter-head"><b>기재 진행률</b><span class="val"><strong>' + last.filled + '건</strong> / 계약 ' + total + '건 · ' + pillOf(last.state) + '</span></div><div class="meter"><div class="meter-fill" style="width:' + pct + '%"></div></div></div>';
      if (last.state === '보완필요') h2 += '<div class="reason"><b>보완 요청</b><br>' + esc(last.note) + '<br><span class="helper">수정한 파일을 다시 올리면 검토가 다시 시작됩니다.</span></div>';
      else if (last.state === '검토중' && last.image) h2 += '<div class="note info"><b>관리자 검토 중 · 이미지(관리자 확인 대기)</b>이미지로 제출되어 자동 검사를 하지 않았습니다. 관리자가 직접 확인하면 「제출완료」로 바뀝니다. (시간이 걸릴 수 있습니다)</div>';
      else if (last.state === '검토중') h2 += '<div class="note info"><b>관리자 검토 중</b>양식 검사를 통과해 접수되었습니다. 관리자가 내용을 확인하면 「제출완료」로 바뀝니다.</div>';
      else if (last.state === '부분제출') h2 += '<div class="note alert"><b>부분 제출</b>미기재 행이 남아 있습니다. 나머지를 기재해 다시 올려야 관리자 검토 대상이 됩니다.</div>';
      else if (last.state === '제출완료') h2 += '<div class="note"><b>제출완료</b>관리자 확인이 끝났습니다. 수정이 필요하면 다시 올릴 수 있습니다.</div>';
    }
    var canUpload = al && al.status === '배정';
    h2 += '<div class="note"><b>업로드 전에 자동으로 확인하는 것</b><ul>' +
      '<li>파일 형식: <span class="mono">.xlsx</span> 만 가능</li>' +
      '<li>1행 열 제목이 아래와 순서까지 같은 시트를 읽습니다 (보통 <span class="mono">' + esc(cfg.feedback_sheet) + '</span> 시트)</li>' +
      '<li>행 수 = 계약 건수' + (canUpload ? ' (' + al.count + '건)' : '') + ' · 계약번호 열은 수정 금지</li>' +
      '<li>컨택결과: ' + esc(cfg.feedback_results.join(' / ')) + ' · 컨택일자: 2026-11-05 형식</li></ul>' +
      '<div class="chips" style="margin-top:8px">' + cfg.feedback_headers.map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join('') + '</div></div>' +
      '<div class="upload-box"><button class="upload-btn" type="button" id="f-pick"' + (canUpload ? '' : ' disabled') + '>📊 피드백 엑셀 선택<small>' + (canUpload ? '검사 통과 후에만 제출됩니다' : '이번 달 배정이 없어 제출할 수 없습니다') + '</small></button></div>' +
      '<div id="f-checks"></div><div class="btn-row" id="f-actions" hidden><button class="btn" type="button" id="f-submit">검사 통과 · 제출하기</button></div>' + imageSubmitHtml(canUpload) + '</div>';
    h2 += '<hr class="rule"><div class="sec"><h2 class="sec-title">제출 이력</h2>';
    if (hist.length) {
      h2 += '<div class="table-wrap"><table><thead><tr><th>제출일시</th><th>버전</th><th style="text-align:right">행</th><th style="text-align:right">기재</th><th>상태</th></tr></thead><tbody>';
      hist.forEach(function (x) { h2 += '<tr><td class="mono">' + esc(x.at.replace('T', ' ').slice(0, 16)) + '</td><td class="mono">v' + x.ver + '</td><td class="num mono">' + x.rows + '</td><td class="num mono">' + (x.image ? '이미지 ' + x.imgs + '장' : x.filled) + '</td><td>' + pillOf(x.state) + (x.image && x.state === '검토중' ? '<span class="cell-sub">이미지(관리자 확인 대기)</span>' : '') + (x.note ? '<span class="cell-sub">' + esc(x.note) + '</span>' : '') + '</td></tr>'; });
      h2 += '</tbody></table></div>';
    } else h2 += '<p class="sec-desc">아직 제출한 파일이 없습니다.</p>';
    h2 += '<p class="helper">같은 배정월에 다시 올리면 버전이 올라가고, 마지막 파일이 유효합니다.</p></div>';
    el.innerHTML = h2;
    if (windowNoteHtml('feedback')) el.insertAdjacentHTML('afterbegin', windowNoteHtml('feedback'));
    gateButtons(el, 'feedback', '#f-pick, #f-submit, #f-img-pick');
    bindImageSubmit();

    var rs = $('f-resend'); if (rs) rs.addEventListener('click', async function () { try { await call('apply.requestResend'); toast('재발송을 요청했습니다. 실무자에게 전달됩니다.', 'ok'); renderFeed(); } catch (e) { toast(e.message, 'stop'); } });
    $('f-pick').addEventListener('click', function () { $('fb-input').value = ''; $('fb-input').click(); });
    $('f-submit').addEventListener('click', submitFeedback);
  }

  function validateWorkbook(wb, fileName) {
    var cfg = S.boot.config, FB_HEADERS = cfg.feedback_headers, FB_RESULTS = cfg.feedback_results, FB_SHEET = cfg.feedback_sheet;
    var checks = [], fatal = false;
    function add(label, state, msg) { checks.push({ label: label, state: state, msg: msg }); if (state === 'fail') fatal = true; }
    if (!/\.xlsx$/i.test(fileName)) { add('파일 형식', 'fail', '파일 형식이 맞지 않습니다. 배정받은 엑셀(.xlsx) 파일을 올려주세요.'); return { ok: false, checks: checks }; }
    add('파일 형식', 'pass', '.xlsx');
    // 수식 셀은 서버가 받지 않는다 → 읽는 시트(피드백 시트·순서 오류 시트·제목행 오류 시트)에 수식이 있으면 위치를 알려 주고 멈춘다. 무시하는 시트의 셀 내용은 보지 않는다.
    var fcells = [];
    function noteFormulas(name) { var sh = wb.Sheets[name] || {}; Object.keys(sh).forEach(function (key) { if (key.charAt(0) !== '!' && sh[key] && sh[key].f) fcells.push((wb.SheetNames.length > 1 ? name + ' ' : '') + key); }); }
    // 열 제목이 양식과 같은 시트를 전부 읽는다 (개인 파일 '피드백' 시트 · 사람별 시트 · 합본 시트). 열 제목이 다른 시트(요약·메모 등)는 읽지 않고 안내만 한다.
    // 양식 열 이름이 모두 있는데 순서만 다른 시트는 무시하면 그 사람들이 미제출이 되므로 거부한다.
    var used = [], orderBad = [], titleBad = [], invalidSheets = [], ignored = [], rows = [], header = FB_HEADERS.slice();
    // 새 6열 양식, 또는 이미 배포된 7열(담당자명 포함) 양식. 1행이 둘 중 어느 쪽과 정확히 같은지로 판별하고 새 6열 순서로 환산한다.
    var LEGACY7 = ['계약번호', '고객명', '담당자명', '사용인번호', '컨택일자', '컨택결과', '상세내용'], LEGACY7_IDX = [3, 0, 1, 4, 5, 6];
    function prefixSame(hdr, spec) { return spec.every(function (c, i) { return hdr[i] === c; }); }
    wb.SheetNames.forEach(function (name) {
      var aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' });
      function blankRow(r) { return !r.some(function (c) { return String(c).trim() !== ''; }); }
      var base = 0; while (base < aoa.length && blankRow(aoa[base])) base++;   // 서버처럼 첫 비어 있지 않은 행을 열 제목으로 본다
      if (base >= aoa.length) return;
      var hdr = aoa[base].map(function (c) { return String(c).trim(); });
      var legacy = !prefixSame(hdr, FB_HEADERS) && prefixSame(hdr, LEGACY7);
      var exact = prefixSame(hdr, FB_HEADERS) || legacy;
      if (!exact) {
        function hasAllNames(h) { return FB_HEADERS.every(function (c) { return h.indexOf(c) >= 0; }) || LEGACY7.every(function (c) { return h.indexOf(c) >= 0; }); }
        if (hasAllNames(hdr)) { orderBad.push(name); noteFormulas(name); return; }
        // 첫 행은 양식이 아니지만 아래쪽 행에 양식 열 이름이 모두 있으면(위쪽 제목행) 무시하면 그 사람들이 조용히 빠지므로 거부
        var below = aoa.slice(base + 1).some(function (r) { return hasAllNames(r.map(function (c) { return String(c).trim(); })); });
        if (below) { titleBad.push(name); noteFormulas(name); return; }
        ignored.push(name);
        return;
      }
      noteFormulas(name);
      var width = legacy ? LEGACY7.length : FB_HEADERS.length;
      var extra = aoa.some(function (r) { return r.slice(width).some(function (c) { return String(c).trim() !== ''; }); });
      if (extra) { invalidSheets.push(name + ' (추가 열 포함)'); return; }
      used.push(name);
      aoa.slice(base + 1).forEach(function (r, k) {
        if (!r.some(function (c) { return String(c).trim() !== ''; })) return;
        var rr = legacy ? LEGACY7_IDX.map(function (i) { return r[i] === undefined ? '' : r[i]; }) : r.slice(0, FB_HEADERS.length);
        rows.push({ r: rr, where: name + ' ' + (base + k + 2) + '행' });
      });
    });
    if (fcells.length) {
      var where = fcells.slice(0, 5).join(', ') + (fcells.length > 5 ? ' 외 ' + (fcells.length - 5) + '개' : '');
      add('수식', 'fail', '수식이 들어 있는 셀이 있습니다 (' + where + '). 수식을 지우고 값을 직접 입력해 저장한 뒤 다시 올려 주세요.');
      return { ok: false, checks: checks, formula: where };
    }
    if (titleBad.length) { add('열 제목', 'fail', '피드백 양식의 열 제목은 1행에 있어야 합니다. 위쪽 제목·빈 행을 지워 주세요 (시트: ' + titleBad.join(', ') + ').'); return { ok: false, checks: checks }; }
    if (invalidSheets.length) { add('양식', 'fail', '최신 EXE에서 생성한 피드백 양식(' + FB_HEADERS.join(', ') + ')만 제출할 수 있습니다. 확인할 시트: ' + invalidSheets.join(', ')); return { ok: false, checks: checks }; }
    if (orderBad.length) { add('열 제목', 'fail', '양식이 다릅니다. 열 순서가 바뀐 시트: ' + orderBad.join(', ') + '. 원본 양식의 순서를 유지해 주세요.'); return { ok: false, checks: checks }; }
    if (!used.length) { add('시트', 'fail', '피드백 양식 시트를 찾을 수 없습니다. 1행 열 제목이 ' + FB_HEADERS.join(', ') + ' 과 같은 시트가 있어야 합니다. (있는 시트: ' + wb.SheetNames.join(', ') + ')'); return { ok: false, checks: checks }; }
    add('시트', 'pass', used.length === 1 ? used[0] : used.length + '개 시트 (' + used.slice(0, 4).join(', ') + (used.length > 4 ? ' …' : '') + ')');
    if (ignored.length) checks.push({ label: '읽지 않은 시트', state: 'pass', msg: ignored.join(', ') + ' — 열 제목이 피드백 양식과 다름' });
    add('열 제목', 'pass', FB_HEADERS.length + '개 열 일치');
    if (!rows.length) { add('행 수', 'fail', '데이터 행이 없습니다.'); return { ok: false, checks: checks }; }
    var iC = FB_HEADERS.indexOf('계약번호'), iE = FB_HEADERS.indexOf('사용인번호'), iD = FB_HEADERS.indexOf('컨택일자'), iR = FB_HEADERS.indexOf('컨택결과'), iM = FB_HEADERS.indexOf('상세내용');
    var badC = [], noE = [], badD = [], badR = [], byNo = {}, order = [];
    rows.forEach(function (x) {
      var r = x.r;
      if (iC >= 0 && !/^\d{4}\*{4,}$/.test(String(r[iC] || '').trim())) badC.push(x.where);
      var no = String(iE >= 0 ? r[iE] : '').trim().replace(/\.0+$/, '');
      if (!no) { noE.push(x.where); return; }
      var d = String(r[iD] || '').trim(), res = String(r[iR] || '').trim(), m = String(r[iM] || '').trim();
      if (!byNo[no]) { byNo[no] = { no: no, rows: [], filled: 0, empty: 0 }; order.push(no); }
      byNo[no].rows.push(r);
      if (!d && !res && !m) { byNo[no].empty++; return; }
      byNo[no].filled++;
      if (d) {
        var date = new Date(d + 'T00:00:00Z');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== d) badD.push(x.where);
      }
      if (res && FB_RESULTS.indexOf(res) < 0) badR.push(x.where);
    });
    function few(a) { return a.slice(0, 4).join(', ') + (a.length > 4 ? ' 외 ' + (a.length - 4) : ''); }
    if (badC.length) add('계약번호', 'fail', '계약번호 열이 수정되었습니다. 원본 그대로 두세요. (' + few(badC) + ')'); else add('계약번호', 'pass', '마스킹 원본 유지');
    if (noE.length) add('사용인번호', 'fail', '사용인번호가 비어 있는 행이 있어 누구의 피드백인지 알 수 없습니다. (' + few(noE) + ')');
    if (badR.length) add('컨택결과', 'fail', '컨택결과는 (' + FB_RESULTS.join(' / ') + ') 중 하나여야 합니다. (' + few(badR) + ')'); else add('컨택결과', 'pass', '허용값 확인');
    if (badD.length) add('컨택일자', 'fail', '컨택일자 형식이 올바르지 않습니다 (예: 2026-11-05). (' + few(badD) + ')'); else add('컨택일자', 'pass', '날짜 형식 확인');
    if (fatal) return { ok: false, checks: checks };
    // 사람별 대조: 본인(사용인) 또는 범위 안 사용인(관리직), 이번 달 배정, 행 수 = 계약 건수(allocations 배정건수)
    var expect = {};
    if (isManager()) (S.feed && S.feed.rows || []).forEach(function (x) { expect[String(x.user.no)] = { name: x.user.name, count: x.count }; });
    if (S.feed && S.feed.alloc && S.feed.alloc.status === '배정' && !isAdmin()) expect[String(S.me.no)] = { name: S.me.name, count: S.feed.alloc.count };   // 본인(관리직 포함)
    var people = [], okRows = [], filled = 0, empty = 0, nrows = 0;
    order.forEach(function (no) {
      var g = byNo[no], e = expect[no], item = { no: no, name: e ? e.name : '', rows: g.rows.length, filled: g.filled, empty: g.empty };
      if (!e) { item.skip = isManager() ? '내 범위의 하위 직책 계정이 아니거나 배정이 없음' : '본인 사용인번호가 아님'; }
      else if (e.count > 0 && g.rows.length !== e.count) { item.skip = '행 수 불일치 (계약 ' + e.count + '건 · 파일 ' + g.rows.length + '행)'; }
      else { okRows = okRows.concat(g.rows); filled += g.filled; empty += g.empty; nrows += g.rows.length; }
      people.push(item);
    });
    var okPeople = people.filter(function (x) { return !x.skip; }), skipped = people.filter(function (x) { return x.skip; });
    if (!okPeople.length) { add('대상자', 'fail', '접수할 수 있는 사용인이 없습니다. ' + skipped.map(function (x) { return (x.name || x.no) + ': ' + x.skip; }).join(' / ')); return { ok: false, checks: checks, people: people }; }
    add('대상자', skipped.length ? 'warn' : 'pass', okPeople.length + '명 접수 가능' + (skipped.length ? ' · ' + skipped.length + '명 제외 (아래 표 참고)' : '') + (isManager() ? '' : ' · ' + S.me.no));
    if (empty) add('미기재', 'warn', '아직 기재하지 않은 행이 ' + empty + '건 있습니다. 부분 제출로 올릴 수 있고, 나중에 다시 올리면 됩니다.'); else add('미기재', 'pass', '전 건 기재');
    return { ok: true, checks: checks, rows: nrows, filled: filled, empty: empty, people: people, aoa: [header].concat(okRows) };
  }
  function showChecks(v, fileName) {
    var box = $('f-checks');
    var h = '<div class="checks">' + (fileName ? '<div class="helper">검사 파일: <span class="mono">' + esc(fileName) + '</span></div>' : '');
    v.checks.forEach(function (c) { h += '<div class="check ' + c.state + '"><span class="ic">' + (c.state === 'pass' ? '✓' : c.state === 'warn' ? '!' : '✕') + '</span><div><b>' + esc(c.label) + '</b><small>' + esc(c.msg) + '</small></div></div>'; });
    h += '</div>';
    if (v.people && v.people.length) {
      h += '<div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>사용인</th><th style="text-align:right">행</th><th style="text-align:right">기재</th><th>결과</th></tr></thead><tbody>';
      v.people.forEach(function (x) { h += '<tr><td class="name">' + esc(x.name || '(미등록)') + '<span class="cell-sub mono">' + esc(x.no) + '</span></td><td class="num mono">' + x.rows + '</td><td class="num mono">' + x.filled + '</td><td>' + (x.skip ? pillOf('제외') + '<span class="cell-sub">' + esc(x.skip) + '</span>' : pillOf(x.empty ? '부분제출' : '검토중')) + '</td></tr>'; });
      h += '</tbody></table></div>';
    }
    box.innerHTML = h;
    $('f-actions').hidden = !v.ok;
    S.fbValidation = v.ok ? v : null;
    if (!v.ok) toast('업로드할 수 없습니다. 표시된 항목을 고친 뒤 다시 선택해 주세요.', 'stop');
    else toast(v.empty ? '검사 통과 (미기재 ' + v.empty + '건 · 부분 제출 가능)' : '검사 통과', 'ok');
  }
  $('fb-input').addEventListener('change', async function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) { showChecks(validateWorkbook({ Sheets: {}, SheetNames: [] }, f.name), f.name); return; }
    try {
      // sheetStubs: 계산값 없이 저장된 수식 셀도 읽어 수식 검사에 걸리게 한다
      var wb = XLSX.read(new Uint8Array(await DB.fileToArrayBuffer(f)), { type: 'array', sheetStubs: true });
      var v = validateWorkbook(wb, f.name);
      v.file = f;
      showChecks(v, f.name);
      if (v.formula) window.alert('수식이 들어 있어 제출할 수 없습니다.\n\n위치: ' + v.formula + '\n\n수식을 지우고 값을 직접 입력해 저장한 뒤 다시 올려 주세요.');
    } catch (err) { showChecks({ ok: false, checks: [{ label: '파일 읽기', state: 'fail', msg: '엑셀 파일을 열 수 없습니다. 손상되었거나 암호가 걸려 있습니다.' }] }, f.name); }
  });

  /* ── 이미지 제출 (관리자 수동 검토) ── */
  var IMG_CONFIRM = "이미지로 제출하면 자동 검사를 할 수 없어, 관리자가 내용을 직접 확인한 뒤에 피드백 제출이 반영됩니다. (확인 전까지 '검토중', 시간이 걸릴 수 있습니다)\n\n엑셀 파일(배정본)로 제출하면 자동 검사 후 바로 접수됩니다.\n\n이미지로 제출할까요?";
  var IMG_MAX_COUNT = 5, IMG_MAX_EDGE = 2000, IMG_QUALITY = 0.85, IMG_MAX_SRC = 30 * 1048576;
  function imageSubmitHtml(enabled) {
    return '<div class="btn-row" style="margin-top:10px"><button class="btn-ghost" type="button" id="f-img-pick"' + (enabled ? '' : ' disabled') + '>🖼 사진(이미지)으로 제출</button></div>' +
      '<p class="helper" id="f-img-help">엑셀을 권장합니다. 이미지는 JPG·PNG·WEBP, 한 번에 1~5장 · 관리자가 직접 확인한 뒤 반영됩니다.</p>';
  }
  function bindImageSubmit() {
    var b = $('f-img-pick'); if (!b) return;
    if (b.disabled) {   // 비활성 이유를 버튼 아래에 보이게 (기간 밖이면 gateButtons 가 title 에 기간을 적어 둠)
      var hp = $('f-img-help');
      if (hp) { hp.textContent = '지금은 이미지로 제출할 수 없습니다 — ' + (b.title || '이번 달 본인 배정이 없습니다.'); hp.classList.add('warn-text'); }
    }
    b.addEventListener('click', function () {
      if (!window.confirm(IMG_CONFIRM)) return;
      $('fb-img-input').value = ''; $('fb-img-input').click();
    });
  }
  /** 브라우저에서 긴 변 2000px 이하 · JPEG 0.85 로 줄인다 (PNG 투명 영역은 흰 배경). HEIC 등 브라우저가 못 여는 형식은 오류. */
  function shrinkImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, IMG_MAX_EDGE / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (blob) { if (!blob) reject(new Error('이미지를 변환할 수 없습니다. (' + file.name + ')')); else resolve(blob); }, 'image/jpeg', IMG_QUALITY);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('이 이미지를 열 수 없습니다. (' + file.name + ') HEIC 등은 JPG 로 저장하거나 화면 캡처 후 다시 올려 주세요.')); };
      img.src = url;
    });
  }
  $('fb-img-input').addEventListener('change', async function (e) {
    var list = Array.prototype.slice.call(e.target.files || []);
    if (!list.length) return;
    var btn = $('f-img-pick');
    try {
      if (list.length > IMG_MAX_COUNT) throw new Error('이미지는 한 번에 최대 ' + IMG_MAX_COUNT + '장까지 올릴 수 있습니다.');
      list.forEach(function (f) {
        if (!/\.(jpe?g|png|webp)$/i.test(f.name)) throw new Error('JPG·PNG·WEBP 이미지만 올릴 수 있습니다. (' + f.name + ') HEIC 는 JPG 로 저장한 뒤 올려 주세요.');
        if (f.size > IMG_MAX_SRC) throw new Error('이미지가 너무 큽니다. (' + f.name + ')');
      });
      if (btn) { btn.disabled = true; btn.textContent = '이미지 준비·업로드 중…'; }
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var blob = await shrinkImage(list[i]);
        out.push({ name: list[i].name.replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', base64: await DB.fileToBase64(blob) });
      }
      await call('feedback.submitImages', { files: out });
      toast('이미지로 제출했습니다. 관리자 확인 후 반영됩니다.', 'ok');
      renderFeed();
    } catch (err) { toast(err.message, 'stop'); if (btn) { btn.disabled = false; btn.textContent = '🖼 사진(이미지)으로 제출'; } }
  });
  async function submitFeedback() {
    var v = S.fbValidation; if (!v || !v.file) return;
    var btn = $('f-submit'); btn.disabled = true; btn.textContent = '업로드 중…';
    try {
      var r = await call('feedback.submit', { file: { name: v.file.name, base64: await DB.fileToBase64(v.file) } });
      S.fbValidation = null;
      var n = (r.people || []).length;
      if (n > 1) toast(n + '명 분 제출되었습니다 (' + r.people.map(function (x) { return x.name + ' ' + x.filled + '/' + x.rows; }).join(', ') + ')' + (r.skipped && r.skipped.length ? ' · ' + r.skipped.length + '명 제외' : ''), 'ok');
      else toast(r.state === '검토중' ? '제출되었습니다. 관리자가 확인하면 「제출완료」로 바뀝니다.' : '부분 제출되었습니다. 나머지를 기재해 다시 올리면 검토 대상이 됩니다.', 'ok');
      renderFeed();
    } catch (e) { toast(e.message, 'stop'); btn.disabled = false; btn.textContent = '검사 통과 · 제출하기'; }
  }

  /* ───────── 4. 일정 ───────── */
  async function renderSched() {
    var el = $('sched');
    el.innerHTML = loadingHtml();
    var data;
    try { data = await call('sched.get'); } catch (e) { el.innerHTML = errorHtml(e); return; }
    var m = parseInt(data.month.slice(5), 10);
    var h = '<div class="sec"><h2 class="sec-title" style="font-size:17px">' + m + '월 기계약DB 일정</h2><div class="sched-list">';
    if (!data.schedule.length) h += '<div class="sched-row"><span class="sl dash">등록된 일정이 없습니다.</span></div>';
    data.schedule.forEach(function (r) { h += '<div class="sched-row"><span class="sl">' + esc(r['항목']) + '</span><span class="sd">' + esc(r['날짜']) + '</span></div>'; });
    h += '</div></div>';
    if (data.notices.notice.length) {
      h += '<hr class="rule"><div class="sec"><h2 class="sec-title">공지</h2>';
      // 공지 여러 줄은 박스 하나에 줄마다 표시 (제목이 기본값 '공지'가 아니면 줄 앞에 굵게), 날짜는 가장 최근 게시일 하나
      var lastAt = data.notices.notice.map(function (n) { return String(n.at || ''); }).sort().pop() || '';
      h += '<div class="note"><b>공지' + (lastAt ? ' <span class="helper mono">' + esc(lastAt) + '</span>' : '') + '</b>' +
        data.notices.notice.map(function (n) { var t = String(n.title || '').trim(); return '<div style="margin-top:4px">' + (t && t !== '공지' ? '<b>' + esc(t) + '</b> ' : '') + esc(n.body) + '</div>'; }).join('') + '</div>';
      h += '</div>';
    }
    el.innerHTML = h;
  }

  /* ───────── 5. 효율 (관리자) ───────── */
  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }
  function meterCell(v) { return '<div style="display:flex;align-items:center;gap:8px"><div class="meter" style="min-width:70px;flex:1"><div class="meter-fill" style="width:' + Math.min(100, v) + '%"></div></div><span class="mono" style="font-size:12px">' + v + '%</span></div>'; }
  async function renderStats() {
    var el = $('stats');
    el.innerHTML = loadingHtml();
    var d;
    try { d = await call('admin.stats', { month: S.statMonth }); } catch (e) { el.innerHTML = errorHtml(e); return; }
    var months = d.months;
    var h = '<div class="sec"><div class="result-top"><h2 class="sec-title">효율 현황 <span class="helper">전사</span></h2><select id="s-month" style="width:auto">' + months.map(function (m) { return '<option' + (m === d.month ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select></div>' +
      '<p class="sec-desc">지역별 수치는 파이썬 결과 요약(stats_region)에서, 사용자·배정 수치는 users·allocations 시트에서 집계합니다. 고객 정보는 포함되지 않습니다.</p>';
    var tot = { extC: 0, extCust: 0, asC: 0, asCust: 0 };
    d.region.forEach(function (r) { tot.extC += r.extC; tot.extCust += r.extCust; tot.asC += r.asC; tot.asCust += r.asCust; });
    h += '<div class="kpis"><div class="kpi"><span class="kpi-label">추출 고아계약</span><span class="kpi-value mono">' + tot.extC.toLocaleString() + '<small>건</small></span></div><div class="kpi"><span class="kpi-label">추출 고객</span><span class="kpi-value mono">' + tot.extCust.toLocaleString() + '<small>명</small></span></div><div class="kpi accent"><span class="kpi-label">배정 계약</span><span class="kpi-value mono">' + tot.asC + '<small>건</small></span></div><div class="kpi accent"><span class="kpi-label">배정 고객</span><span class="kpi-value mono">' + tot.asCust + '<small>명</small></span></div></div>' +
      '<h3 class="sec-title" style="font-size:13.5px">지역별 고아계약 추출 · 배정</h3><div class="table-wrap"><table><thead><tr><th>지역</th><th style="text-align:right">추출 계약</th><th style="text-align:right">추출 고객</th><th style="text-align:right">배정 계약</th><th style="text-align:right">배정 고객</th><th>배정률(고객)</th></tr></thead><tbody>';
    if (!d.region.length) h += '<tr><td colspan="6" class="dash">이 달의 지역별 요약이 아직 업로드되지 않았습니다 (관리 탭 → 파이프라인 → 효율 요약 업로드).</td></tr>';
    d.region.forEach(function (r) { h += '<tr><td class="name">' + esc(r.region) + '</td><td class="num mono">' + r.extC.toLocaleString() + '</td><td class="num mono">' + r.extCust.toLocaleString() + '</td><td class="num mono">' + r.asC + '</td><td class="num mono">' + r.asCust + '</td><td>' + meterCell(pct(r.asCust, r.extCust)) + '</td></tr>'; });
    if (d.region.length) h += '<tr><td class="name">합계</td><td class="num mono">' + tot.extC.toLocaleString() + '</td><td class="num mono">' + tot.extCust.toLocaleString() + '</td><td class="num mono">' + tot.asC + '</td><td class="num mono">' + tot.asCust + '</td><td class="mono" style="font-size:12px">' + pct(tot.asCust, tot.extCust) + '%</td></tr>';
    h += '</tbody></table></div></div><hr class="rule">';
    h += '<div class="sec"><h2 class="sec-title">본부별 사용자 수 <span class="helper">' + esc(d.month) + '</span></h2><div class="table-wrap"><table><thead><tr><th>본부</th><th style="text-align:right">사용인</th><th style="text-align:right">신청</th><th style="text-align:right">배정 인원</th><th style="text-align:right" title="배정받은 계약자 수(명)">배정 계약자 수</th><th>사용률</th></tr></thead><tbody>';
    if (!d.byHq.length) h += '<tr><td colspan="6" class="dash">등록된 사용인이 없습니다.</td></tr>';
    d.byHq.forEach(function (g) { h += '<tr><td class="name">' + esc(g.hq) + '</td><td class="num mono">' + g.users + '</td><td class="num mono">' + g.applied + '</td><td class="num mono">' + g.assigned + '</td><td class="num mono">' + g.count + estMark(g.count_est) + '</td><td>' + meterCell(pct(g.assigned, g.users)) + '</td></tr>'; });
    h += '</tbody></table></div><p class="helper">사용률 = 배정 인원 ÷ 사용인 수. 배정 계약자 수 = 배정받은 계약자 수(명). ' + EST_NOTE + ' 이 탭은 어드민 관리자에게만 보입니다.</p></div><hr class="rule">';
    h += '<div class="sec"><h2 class="sec-title">월별 배정 계약자 수 <span class="helper">명 · 계약자 수 기준</span></h2><div class="table-wrap"><table><thead><tr><th>본부</th>' + months.map(function (m) { return '<th style="text-align:right">' + m.slice(2).replace('-', '.') + '</th>'; }).join('') + '<th style="text-align:right">합계</th></tr></thead><tbody>';
    d.byHq.forEach(function (g) { var tot2 = 0, est2 = false; h += '<tr><td class="name">' + esc(g.hq) + '</td>' + months.map(function (m) { var v = g.months[m] || 0; tot2 += v; if (v && (g.months_est || {})[m]) est2 = true; return '<td class="num mono">' + custCell(v, (g.months_est || {})[m]) + '</td>'; }).join('') + '<td class="num mono"><b>' + tot2 + '</b>' + estMark(est2) + '</td></tr>'; });
    h += '</tbody></table></div><div class="table-wrap"><table><thead><tr><th>사용자</th>' + months.map(function (m) { return '<th style="text-align:right">' + m.slice(2).replace('-', '.') + '</th>'; }).join('') + '<th style="text-align:right">합계</th></tr></thead><tbody>';
    if (!d.byUser.length) h += '<tr><td colspan="' + (months.length + 2) + '" class="dash">배정 이력이 없습니다.</td></tr>';
    d.byUser.forEach(function (x) { h += '<tr><td class="name">' + esc(x.user.name) + '<span class="cell-sub">' + esc(x.user.hq + ' · ' + (x.user.br || x.user.unit)) + '</span></td>' + months.map(function (m) { var v = x.months[m] || 0; return '<td class="num mono">' + custCell(v, (x.months_est || {})[m]) + '</td>'; }).join('') + '<td class="num mono"><b>' + x.total + '</b>' + estMark(x.total_est) + '</td></tr>'; });
    h += '</tbody></table></div><p class="helper">월별 숫자는 배정받은 계약자 수(명)입니다. ' + EST_NOTE + '</p></div>';
    el.innerHTML = h;
    $('s-month').addEventListener('change', function () { S.statMonth = $('s-month').value; renderStats(); });
  }

  /* ───────── 파일 마우스오버 미리보기 (관리자) ───────── */
  var THUMB = { cache: {}, el: null, cur: '' };
  function thumbBox() {
    if (!THUMB.el) { THUMB.el = document.createElement('div'); THUMB.el.className = 'thumb-pop'; THUMB.el.hidden = true; document.body.appendChild(THUMB.el); }
    return THUMB.el;
  }
  function thumbMove(e) { var b = thumbBox(), x = e.clientX + 16, y = e.clientY + 16; if (x + 340 > window.innerWidth) x = e.clientX - 356; if (y + 460 > window.innerHeight) y = Math.max(8, window.innerHeight - 468); b.style.left = x + 'px'; b.style.top = y + 'px'; }
  document.addEventListener('mouseover', async function (e) {
    var a = e.target.closest && e.target.closest('.thumb-hover'); if (!a || !a.dataset.thumb) return;
    var id = a.dataset.thumb, b = thumbBox(); THUMB.cur = id; b.hidden = false; thumbMove(e);
    if (!THUMB.cache[id]) {
      b.innerHTML = '<div class="thumb-msg">미리보기 불러오는 중…</div>';
      try { var r = await call('admin.thumb', { id: id }); THUMB.cache[id] = { src: 'data:' + r.mime + ';base64,' + r.base64, name: r.name }; }
      catch (err) { THUMB.cache[id] = { err: err.message }; }
    }
    if (THUMB.cur !== id) return;
    var t = THUMB.cache[id];
    b.innerHTML = t.err ? '<div class="thumb-msg">' + esc(t.err) + '</div>' : '<img src="' + t.src + '" alt=""><div class="thumb-name">' + esc(t.name) + ' · 클릭하면 원본</div>';
  });
  document.addEventListener('mousemove', function (e) { if (THUMB.el && !THUMB.el.hidden) thumbMove(e); });
  document.addEventListener('mouseout', function (e) { var a = e.target.closest && e.target.closest('.thumb-hover'); if (a && THUMB.el) { THUMB.el.hidden = true; THUMB.cur = ''; } });

  /* ───────── 6. 관리 (관리자) ───────── */
  var A = {};
  async function renderAdmin() {
    var el = $('admin');
    el.innerHTML = loadingHtml('관리 데이터를 불러오는 중…');
    try {
      var r = await Promise.all([call('admin.applications'), call('admin.pipeline'), call('admin.mail'), call('admin.config'), call('admin.logs', { limit: 100 }), call('admin.users')]);
      A = { apps: r[0].applications, month: r[0].month, toByHq: r[0].to_by_hq || {}, mgrs: r[0].managers_by_hq || {}, steps: r[1].steps, mails: r[2].mails, cfg: r[3].config, logs: r[4].rows, users: r[5].users || [] };
    } catch (e) { el.innerHTML = errorHtml(e); return; }
    var h = '';

    /* 설정 요약 */
    h += '<div class="sec"><div class="result-top"><h2 class="sec-title">현재 배정월 <span class="month-chip">' + esc(A.month) + '</span></h2><div class="btn-row" style="flex:0 0 auto"><input id="c-month" class="mono" value="' + esc(A.month) + '" style="width:110px"><button class="btn-ghost btn-sm" type="button" id="c-month-save">배정월 변경</button></div></div>' +
      '<p class="sec-desc">사이트 계정 ' + A.cfg.user_count + '명' + (A.cfg.user_breakdown ? ' (관리직 ' + A.cfg.user_breakdown.managers + ' · 신청으로 생긴 계정 ' + A.cfg.user_breakdown.pending + ' · 사용 중지 ' + A.cfg.user_breakdown.blocked + ')' : '') + ' · Drive 폴더 <a class="link" href="' + esc(A.cfg.folder_url) + '" target="_blank" rel="noopener">열기</a>' + (A.cfg.user_count ? '' : ' · <b style="color:var(--stop)">사이트 계정·권한 명단을 먼저 업로드하세요 (아래 2번)</b>') + '</p></div><hr class="rule">';


    /* 접수함 → 신청 탭 */
    h += '<div class="sec"><h2 class="sec-title">신청 접수함 <span class="helper">' + A.apps.length + '건</span></h2><p class="sec-desc">신청서 확인·상태 변경은 <a class="link" href="#" data-goto="apply">신청 탭</a>에서 합니다.</p></div><hr class="rule">';

    /* 검토함 → 배정·피드백 탭 */
    h += '<div class="sec"><h2 class="sec-title">피드백 검토함</h2><p class="sec-desc">제출된 피드백의 확인완료·보완요청은 <a class="link" href="#" data-goto="feed">배정·피드백 탭</a>에서 합니다.</p></div><hr class="rule">';

    /* 파이프라인 */
    var PY = { 1: ['db_logic_v3_1_fixed.run_all_steps', true, 'DW 추출 xlsx (a·b 시트)', '1단계_DB필터링 (jis/va/del)'], 2: ['applicant_mapper.py', false, '인사정보 + 신청리스트', '관리리스트 + 배정자 마스터'], 3: ['region_supply.py', false, '1단계 jis 시트', '지역별_DB수량.xlsx'], 4: ['assignment_plan_builder.build_plan', true, '3번 + 관리리스트 + 기준월', '배정표.xlsx'], 5: ['db_assign_v3_1.auto_assignment_logic', true, 'DB 시트 + 배정표', '자동배정 결과 + 배정결과요약 + 효율요약'], 6: ['split_and_mask.py', false, '5번 DB_처리결과 + 배정자 마스터', '배정본_*.xlsx (사용인별 시트)'] };
    h += '<div class="sec"><h2 class="sec-title">' + monthKo(A.month) + ' 작업 파이프라인</h2><p class="sec-desc">파이썬은 실무자 PC 에서 실행합니다. 여기에는 단계별 완료 상태와 요약만 기록하고, 결과 중 허용된 열만 업로드합니다.</p>' +
      '<div class="bulkbar"><button class="btn-ghost btn-sm" type="button" data-up="users">② 사이트 계정·권한 명단 업로드</button><button class="btn-ghost btn-sm" type="button" data-up="allocations">⑤ 배정 결과 요약 업로드</button><button class="btn-ghost btn-sm" type="button" data-up="stats">⑤ 지역별 효율 요약 업로드</button><button class="btn-ghost btn-sm" type="button" id="u-export">applications 내보내기 (csv)</button></div><div class="pipe">';
    A.steps.forEach(function (p) {
      var py = PY[p.step];
      h += '<div class="pipe-card' + (p.done ? ' done' : '') + '"><div class="ph"><div class="pn"><em>' + p.step + '</em>' + esc(p.name) + '</div>' + pillOf(p.done ? '완료' : '대기') + '</div>' +
        '<div class="py"><span class="tag ' + (py[1] ? 'have' : 'new') + '">' + (py[1] ? '있음' : '신규') + '</span> ' + esc(py[0]) + '</div><div class="io"><b>입력</b> ' + esc(py[2]) + '<br><b>출력</b> ' + esc(py[3]) + '</div>' +
        (p.done ? '<div class="io"><b>완료</b> <span class="mono">' + esc(p.at.replace('T', ' ').slice(0, 16)) + '</span>' + (p.summary ? ' · ' + esc(p.summary) : '') + '</div>' : '') +
        '<div class="btn-row"><input data-sum="' + p.step + '" placeholder="요약 (예: jis 1,284건)" value="' + esc(p.summary) + '" style="flex:1;min-width:100px"><button class="btn-ghost btn-sm" type="button" data-toggle="' + p.step + '" data-done="' + (p.done ? 1 : 0) + '">' + (p.done ? '완료 해제' : '완료 처리') + '</button></div></div>';
    });
    h += '</div><div class="boundary"><div class="bx local"><b>실무자 PC 에만 두는 것</b><ul><li>인사정보 원본 (주민번호 · 주소 · 계좌)</li><li>DW 추출본 · 필터링 결과 · 배정 결과(고객 계약정보)</li><li>배정본 xlsx (메일 발송용)</li></ul></div>' +
      '<div class="bx site"><b>사이트에 올라가는 것</b><ul><li><b>사이트 계정·권한 명단</b>: 로그인 계정과 조회 범위(본부·사업단·지점·역할)만 등록합니다. 관리직이 들어 있어도 신청·배정 대상이 되지 않습니다. 실제 배정 대상 = 이번 달 신청(신규·계속) 기록 → PC 도구 관리리스트. 열: 사용인번호 · 이름 · 본부 · 사업단 · 지점 · 역할 · 휴대폰번호(서버가 즉시 해시로 변환) · 위촉상태 · 보험사코드_* · 연락처(관리직만 원문 보관 · 접수함 표시용)</li><li>배정 결과 요약: 사용인번호 · 배정건수(계약 행 수, 피드백 행 수 검사 기준) · 배정고객수(계약자 수, 사이트 배정 숫자 표시 기준 · 없으면 빈값) · 상태 · 미배정사유</li><li>지역별 효율 요약: 지역 · 추출계약수 · 추출고객수 · 배정계약수 · 배정고객수</li></ul></div></div><div id="adm-checks"></div></div><hr class="rule">';

    /* 메일 기록 */
    h += '<div class="sec"><h2 class="sec-title">배정목록 메일 발송 기록</h2><div class="fields"><div class="row3">' +
      '<div class="field"><label for="m-unit">분리 단위</label><select id="m-unit"><option selected>본부</option><option>사업단</option><option>지점</option><option>사용인</option></select></div>' +
      '<div class="field"><label for="m-target">대상 (조직명 또는 이름)</label><input id="m-target" list="m-targets" placeholder="리치본부 / 김민준" autocomplete="off"><datalist id="m-targets"></datalist></div>' +
      '<div class="field"><label for="m-count">배정 건수(계약자)</label><input id="m-count" class="mono" inputmode="numeric" placeholder="예: 10"></div></div>' +
      '<div class="row2"><div class="field"><label for="m-to">수신 메일 (선택 · 기록용, 비워도 됨)</label><input id="m-to" placeholder="비워도 됩니다"></div><div class="field"><label>&nbsp;</label><button class="btn-ghost" type="button" id="m-add">발송 기록 추가</button></div></div></div>' +
      '<div class="table-wrap"><table><thead><tr><th>발송일시</th><th>단위</th><th>대상</th><th>수신</th><th style="text-align:right">배정 건수(계약자)</th><th style="text-align:right">대상 사용인</th><th>담당</th></tr></thead><tbody>';
    if (!A.mails.length) h += '<tr><td colspan="7" class="dash">기록이 없습니다.</td></tr>';
    A.mails.forEach(function (m) { h += '<tr><td class="mono">' + esc(String(m['발송일시']).replace('T', ' ').slice(0, 16)) + '</td><td>' + esc(m['분리단위']) + '</td><td class="name">' + esc(m['대상']) + '</td><td class="mono">' + esc(m['수신자']) + '</td><td class="num mono">' + esc(m['건수']) + '</td><td class="num mono">' + (m.covered === undefined ? '-' : (m.covered + (m.covered_assigned !== undefined ? '<span class="cell-sub">배정 ' + m.covered_assigned + '명</span>' : ''))) + '</td><td>' + esc(m['담당자']) + '</td></tr>'; });
    h += '</tbody></table></div><p class="helper">분리 단위를 <b>본부</b>로 두고 본부명만 적어 기록하면, 그 본부 소속 사용인 전원의 화면에 "메일 발송 완료 · 본부장에게 전달" 로 표시됩니다 (사업단·지점도 같음). 사용인 단위는 이름이 일치하는 사람에게만 표시됩니다. 수신 메일 주소는 기록용이라 비워도 됩니다. 「대상 사용인」은 그 기록이 덮는 사용인 수(이번 달 배정자 수)입니다.</p></div><hr class="rule">';

    /* 일정 · 유의사항 */
    h += '<div class="sec"><h2 class="sec-title">일정 · 유의사항 · 공지</h2><p class="sec-desc">일정은 항목 4줄입니다. 유의사항은 한 줄에 하나씩 적습니다.</p><div class="cfg-grid">' +
      '<div class="fields"><b style="font-size:12.5px">' + parseInt(A.month.slice(5), 10) + '월 일정</b><div id="sch-rows"></div><button class="btn-ghost btn-sm" type="button" id="sch-save">일정 저장</button></div>' +
      '<div class="fields"><div class="field"><label for="n-main">메인 유의사항 (신청 탭 상단)</label><textarea id="n-main" style="min-height:110px"></textarea></div>' +
      '<div class="field"><label for="n-file">배정파일 유의사항 (배정·피드백 탭)</label><textarea id="n-file" style="min-height:110px"></textarea></div>' +
      '<div class="field"><label for="n-notice">공지 (일정 탭 · "제목 | 내용" 형식)</label><textarea id="n-notice" style="min-height:70px"></textarea></div><button class="btn-ghost btn-sm" type="button" id="n-save">유의사항·공지 저장</button></div></div></div><hr class="rule">';

    /* 사용인 관리 (휴대폰 변경) */
    h += '<div class="sec"><h2 class="sec-title">사용인 휴대폰 변경 <span class="helper">' + A.users.length + '명 등록</span></h2>' +
      '<p class="sec-desc">사용인번호나 이름으로 찾아 새 번호를 넣고 <b>변경</b>을 누르면 서버가 해시로 저장합니다. 번호 원문은 어디에도 남지 않으며, 로그에는 뒤 4자리만 기록됩니다.</p>' +
      '<div class="bulkbar"><input id="u-q" placeholder="사용인번호 · 이름 · 본부로 검색" style="flex:1;min-width:200px" autocomplete="off"><span class="helper" id="u-cnt"></span></div>' +
      '<div class="table-wrap"><table><thead><tr><th>사용인번호</th><th>이름</th><th>소속</th><th>역할 · 상태</th><th>휴대폰</th><th>새 번호</th><th></th></tr></thead><tbody id="u-body"><tr><td colspan="7" class="dash">검색어를 입력하면 해당 사용인이 표시됩니다.</td></tr></tbody></table></div></div><hr class="rule">';

    /* 설정 */
    var roles = String(A.cfg.enabled_roles || '').split(',');
    h += '<div class="sec"><h2 class="sec-title">설정</h2><div class="cfg-grid">' +
      '<div class="fields"><b style="font-size:12.5px">로그인 허용 역할 (config.enabled_roles)</b>' + ['본부장', '사업단장', '지점장', '사용인'].map(function (r) { return '<label class="switch"><input type="checkbox" data-role="' + r + '"' + (roles.indexOf(r) >= 0 ? ' checked' : '') + '> ' + r + ' 로그인 허용</label>'; }).join('') +
      '<label class="switch"><input type="checkbox" id="c-sitedl"' + (A.cfg.site_download === 'Y' ? ' checked' : '') + '> 배정목록 사이트 다운로드 (미구현 · 사용자 화면에는 아직 아무것도 표시되지 않음)</label><button class="btn-ghost btn-sm" type="button" id="c-roles-save">권한 저장</button></div>' +
      '<div class="fields"><div class="field"><label for="c-form">신청서 양식 파일</label><div class="btn-row" style="margin:0"><button class="btn-ghost btn-sm" type="button" data-up="form">📎 양식 파일 업로드 (PDF·DOCX·XLSX)</button>' + (A.cfg.form_file_id ? '<a class="btn-ghost btn-sm" href="https://drive.google.com/file/d/' + esc(A.cfg.form_file_id) + '/view" target="_blank" rel="noopener" style="text-decoration:none">현재 양식 열기</a>' : '<span class="helper" style="color:var(--warn)">아직 등록된 양식이 없습니다</span>') + '</div>' +
      '<span class="helper">업로드하면 Drive 「양식」 폴더(<a class="link" href="' + esc(A.cfg.forms_folder_url) + '" target="_blank" rel="noopener">열기</a>)에 저장되고 링크 보기 권한으로 공유돼 사용인 화면의 「신청서 양식 열기」에 바로 연결됩니다. 직접 올린 파일은 아래 ID 칸에 붙여 넣어도 됩니다.</span>' +
      '<input id="c-form" class="mono" value="' + esc(A.cfg.form_file_id || '') + '" placeholder="Drive 파일 ID (링크의 /d/ 와 /view 사이)"></div>' +
      '<div class="row3"><div class="field"><label for="c-regions">희망지역 목록 (쉼표, 표시 순서)</label><input id="c-regions" value="' + esc(A.cfg.regions || REGIONS.join(',')) + '"></div>' +
      '<div class="field"><label for="c-qty">기본 배정수량</label><input id="c-qty" class="mono" inputmode="numeric" value="' + esc(A.cfg.apply_qty_default || '13') + '"></div>' +
      '<div class="field"><label>수량 적용 기준</label><p class="helper">직책과 관계없이 모든 신청자에게 설정한 수량을 동일하게 적용합니다.</p></div></div>' +
      '<div class="row3"><div class="field"><label for="c-to">본부 TO 기본값 (명)</label><input id="c-to" class="mono" inputmode="numeric" value="' + esc(A.cfg.hq_to_default || '10') + '"></div>' +
      '<div class="field"><label for="c-torules">본부별 TO 예외 (본부명=수, 쉼표)</label><input id="c-torules" value="' + esc(A.cfg.hq_to_rules || '') + '" placeholder="예: 리치본부=12"></div>' +
      '<div class="field"><label for="c-hqlist">신청 가능한 기존 DB 사용 본부 (쉼표)</label><input id="c-hqlist" value="' + esc(A.cfg.hq_list || '') + '" placeholder="비우면 본부장 계정의 본부 자동 사용"><span class="helper">여기에 등록한 본부만 신청할 수 있습니다. 비우면 사용 중인 본부장 계정의 본부가 자동으로 쓰이고, 본부장 계정도 없으면 신규 신청이 중지됩니다. 사용자 업로드와 관리자 로그인 권한은 별도로 관리합니다.</span></div></div>' +
      '<b style="font-size:12.5px;display:block;margin-top:6px">접수 기간 <span class="helper">(비우면 상시 접수 · 시작일 00:00 ~ 종료일 23:59 · 기간 밖 제출은 화면·서버에서 모두 막힘 · 종료일을 저장하면 아래 「일정」의 신청서/피드백 마감 줄에 자동 반영)</span></b>' +
      '<div class="row2"><div class="field"><label for="c-aopen">신청서 접수 시작</label><input id="c-aopen" type="date" value="' + esc(A.cfg.apply_open || '') + '"></div><div class="field"><label for="c-aclose">신청서 접수 종료</label><input id="c-aclose" type="date" value="' + esc(A.cfg.apply_close || '') + '"></div></div>' +
      '<div class="row2"><div class="field"><label for="c-fopen">피드백 접수 시작</label><input id="c-fopen" type="date" value="' + esc(A.cfg.feedback_open || '') + '"></div><div class="field"><label for="c-fclose">피드백 접수 종료</label><input id="c-fclose" type="date" value="' + esc(A.cfg.feedback_close || '') + '"></div></div>' +
      '<p class="helper" style="margin:0">지금 상태 — 신청서: ' + esc(windowLabel(((A.cfg.windows || {}).apply) || windowOf('apply'))) + ' · 피드백: ' + esc(windowLabel(((A.cfg.windows || {}).feedback) || windowOf('feedback'))) + '</p>' +
      '<div class="field"><label for="c-pw">관리자 비밀번호 변경 (8자 이상, 비우면 유지)</label><input id="c-pw" type="password" autocomplete="new-password"></div>' +
      '<div class="field"><label for="c-results">컨택결과 허용값 (EXE와 동일)</label><input id="c-results" readonly value="' + esc(A.cfg.feedback_results || '') + '"></div>' +
      '<div class="field"><label for="c-headers">피드백 열 제목 (EXE 표준 양식)</label><input id="c-headers" readonly value="' + esc(A.cfg.feedback_headers || '') + '"></div>' +
      '<button class="btn-ghost btn-sm" type="button" id="c-save">설정 저장</button></div></div></div><hr class="rule">';

    /* 로그 */
    h += '<div class="sec"><h2 class="sec-title">접속 · 업로드 로그 <span class="helper">최근 ' + A.logs.length + '건 · 10건씩</span></h2><div class="table-wrap"><table><thead><tr><th>일시</th><th>누가</th><th>동작</th><th>결과</th><th>상세</th></tr></thead><tbody id="log-body"></tbody></table></div>' +
      '<div class="bulkbar" style="justify-content:flex-end"><button class="btn-ghost btn-sm" type="button" id="log-prev">‹ 이전</button><span class="helper" id="log-page"></span><button class="btn-ghost btn-sm" type="button" id="log-next">다음 ›</button></div></div>';

    el.innerHTML = h;
    bindAdmin();
  }

  function bindAdmin() {
    var el = $('admin');
    var busy = false;
    async function run(fn, okMsg) { if (busy) return; busy = true; try { await fn(); if (okMsg) toast(okMsg, 'ok'); await renderAdmin(); } catch (e) { toast(e.message, 'stop'); } finally { busy = false; } }
    $('c-month-save').addEventListener('click', function () { var m = $('c-month').value.trim(); run(async function () { await call('admin.config', { set: { current_month: m } }); S.boot.month = m; $('m-sub').textContent = monthKo(m) + ' 배정분'; }, '배정월을 ' + m + ' 로 바꿨습니다.'); });
    el.querySelectorAll('[data-goto]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); selectTab(a.dataset.goto); }); });

    $('u-export').addEventListener('click', function () {
      try {
        // 최초신청월·직전배정월·직전피드백 = PC 도구의 업적 컷오프 유예(신청 3개월 이내) · 피드백 미제출 제외 판정에 쓰는 열
        var aoa = [['접수번호', '배정월', '구분', '사용인번호', '이름', '본부', '사업단', '지점', '희망지역', '희망수량', '메모', '상태', '사유', '접수일시', '대리신청자', '최초신청월', '직전배정월', '직전피드백', '관리본부', '관리사업단', '관리지점', '소속확인', 'TO순번', 'TO구분', 'TO본부']];
        A.apps.forEach(function (a) { aoa.push([a.id, a.month, a.type, a.no, a.name, a.hq, a.unit, a.br, a.regions, a.qty, a.memo, a.status, a.reason, a.at, a.by, a.first_month || '', a.prev_alloc || '', a.prev_fb || '', a.mhq || '', a.munit || '', a.mbr || '', a.org || '', a.to_rank === undefined ? '' : a.to_rank, a.to_in || '', a.to_hq || '']); });
        var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'applications');
        XLSX.writeFile(wb, 'applications_' + A.month.replace('-', '') + '.csv', { bookType: 'csv' });
      } catch (e) { toast('파일 저장에 실패했습니다.', 'stop'); }
    });
    el.querySelectorAll('[data-up]').forEach(function (b) { b.addEventListener('click', function () { $('adm-input').dataset.kind = b.dataset.up; $('adm-input').value = ''; $('adm-input').click(); }); });

    /* 파이프라인 */
    el.querySelectorAll('[data-toggle]').forEach(function (b) { b.addEventListener('click', function () { var step = +b.dataset.toggle, done = b.dataset.done !== '1', sum = el.querySelector('input[data-sum="' + step + '"]').value.trim(); run(async function () { await call('admin.pipeline', { set: { step: step, done: done, summary: sum } }); }); }); });

    /* 메일 */
    $('m-add').addEventListener('click', function () { var t = $('m-target').value.trim(), c = parseInt($('m-count').value, 10); if (!t || !(c >= 0)) { toast('대상과 배정 건수(계약자)를 입력해 주세요.', 'stop'); return; } run(async function () { await call('admin.mail', { add: { unit: $('m-unit').value, target: t, count: c, to: $('m-to').value.trim() } }); }, '발송 기록을 추가했습니다.'); });

    /* 일정 · 공지 */
    (async function () {
      try {
        var s = await call('admin.schedule'), n = await call('admin.notices');
        var rows = s.schedule.slice(0, 4); while (rows.length < 4) rows.push({ '항목': '', '날짜': '' });
        $('sch-rows').innerHTML = rows.map(function (r, i) { return '<div class="row2"><input data-sch-item="' + i + '" value="' + esc(r['항목']) + '" placeholder="항목"><input data-sch-date="' + i + '" value="' + esc(r['날짜']) + '" placeholder="12월 ○일"></div>'; }).join('');
        $('n-main').value = n.rows.filter(function (x) { return x['구분'] === '메인'; }).map(function (x) { return x['내용']; }).join('\n');
        $('n-file').value = n.rows.filter(function (x) { return x['구분'] === '배정파일'; }).map(function (x) { return x['내용']; }).join('\n');
        $('n-notice').value = n.rows.filter(function (x) { return x['구분'] !== '메인' && x['구분'] !== '배정파일'; }).map(function (x) { return (x['제목'] ? x['제목'] + ' | ' : '') + x['내용']; }).join('\n');
      } catch (e) { toast(e.message, 'stop'); }
    })();
    $('sch-save').addEventListener('click', function () {
      var rows = [0, 1, 2, 3].map(function (i) { return { '항목': el.querySelector('input[data-sch-item="' + i + '"]').value.trim(), '날짜': el.querySelector('input[data-sch-date="' + i + '"]').value.trim() }; });
      run(async function () { await call('admin.schedule', { rows: rows }); }, '일정을 저장했습니다.');
    });
    $('n-save').addEventListener('click', function () {
      var today = new Date().toISOString().slice(0, 10), rows = [];
      $('n-main').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (t) { rows.push({ '구분': '메인', '게시일': today, '제목': '유의사항', '내용': t, '노출여부': 'Y' }); });
      $('n-file').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (t) { rows.push({ '구분': '배정파일', '게시일': today, '제목': '배정파일 유의사항', '내용': t, '노출여부': 'Y' }); });
      $('n-notice').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (t) { var p = t.split('|'); rows.push({ '구분': '공지', '게시일': today, '제목': p.length > 1 ? p[0].trim() : '공지', '내용': (p.length > 1 ? p.slice(1).join('|') : t).trim(), '노출여부': 'Y' }); });
      run(async function () { var r = await call('admin.notices', { rows: rows }); var b = await call('me.bootstrap'); S.boot = b; }, '유의사항·공지를 저장했습니다.');
    });

    /* 로그 페이지 넘김 (10건) */
    (function () {
      var PER = 10, body = $('log-body'), total = Math.max(1, Math.ceil(A.logs.length / PER));
      S.admLogPage = Math.min(S.admLogPage || 1, total);
      function draw() {
        var pg = S.admLogPage, rows = A.logs.slice((pg - 1) * PER, pg * PER);
        body.innerHTML = rows.length ? rows.map(function (l) { return '<tr><td class="mono">' + esc(String(l['일시']).replace('T', ' ').slice(5, 16)) + '</td><td class="name">' + esc(l['이름'] || l['사용인번호']) + '</td><td>' + esc(l['동작']) + '</td><td>' + pillOf(l['결과']) + '</td><td class="why">' + esc(l['상세']) + '</td></tr>'; }).join('') : '<tr><td colspan="5" class="dash">로그가 없습니다.</td></tr>';
        $('log-page').textContent = pg + ' / ' + total;
        $('log-prev').disabled = pg <= 1; $('log-next').disabled = pg >= total;
      }
      $('log-prev').addEventListener('click', function () { if (S.admLogPage > 1) { S.admLogPage--; draw(); } });
      $('log-next').addEventListener('click', function () { if (S.admLogPage < total) { S.admLogPage++; draw(); } });
      draw();
    })();

    /* 메일 기록: 대상 자동완성 (분리 단위에 따라 본부/사업단/지점/이름 목록) */
    (function () {
      var unitSel = $('m-unit'), dl = $('m-targets'); if (!unitSel || !dl) return;
      function fill() {
        var u = unitSel.value, key = { '본부': 'hq', '사업단': 'unit', '지점': 'br', '사용인': 'name' }[u] || 'name', seen = {};
        var vals = (A.users || []).filter(function (x) { return u === '사용인' ? x.role === '사용인' && x.active : true; }).map(function (x) { return String(x[key] || '').trim(); }).filter(function (v) { if (!v || seen[v]) return false; seen[v] = 1; return true; }).sort();
        dl.innerHTML = vals.map(function (v) { return '<option value="' + esc(v) + '">'; }).join('');
        $('m-target').placeholder = u === '사용인' ? '이름' : u + '명';
      }
      unitSel.addEventListener('change', fill); fill();
    })();

    /* 사용인 휴대폰 변경 */
    (function () {
      var q = $('u-q'), body = $('u-body'), cnt = $('u-cnt');
      function renderUsers() {
        var kw = q.value.trim().toLowerCase();
        if (!kw) { body.innerHTML = '<tr><td colspan="7" class="dash">검색어를 입력하면 해당 사용인이 표시됩니다.</td></tr>'; cnt.textContent = ''; return; }
        var hit = A.users.filter(function (u) { return [u.no, u.name, u.hq, u.unit, u.br].some(function (v) { return String(v || '').toLowerCase().indexOf(kw) >= 0; }); });
        cnt.textContent = hit.length ? hit.length + '명' + (hit.length > 30 ? ' (30명까지 표시)' : '') : '일치하는 사용인이 없습니다';
        body.innerHTML = hit.slice(0, 30).map(function (u) {
          return '<tr><td class="mono">' + esc(u.no) + '</td><td class="name">' + esc(u.name) + '</td><td>' + esc([u.hq, u.unit, u.br].filter(Boolean).join(' · ')) + '</td>' +
            '<td>' + esc(u.role) + (u.status ? ' · ' + esc(u.status) : '') + (u.active ? '' : ' <span class="helper" style="color:var(--warn)">사용 N</span>') + '</td>' +
            '<td>' + (u.has_phone ? pillOf('등록됨') : '<span class="dash">없음</span>') + (u.contact ? '<span class="cell-sub mono">' + esc(u.contact) + '</span>' : '') + '</td>' +
            '<td><input data-phone="' + esc(u.no) + '" inputmode="tel" placeholder="010-0000-0000" style="min-width:140px" autocomplete="off"></td>' +
            '<td><button class="btn btn-sm" type="button" data-setphone="' + esc(u.no) + '">변경</button></td></tr>';
        }).join('') || '<tr><td colspan="7" class="dash">일치하는 사용인이 없습니다.</td></tr>';
      }
      q.addEventListener('input', renderUsers);
      body.addEventListener('keydown', function (e) { var t = e.target; if (e.key === 'Enter' && t.dataset && t.dataset.phone) { e.preventDefault(); var b = body.querySelector('[data-setphone="' + t.dataset.phone + '"]'); if (b) b.click(); } });
      body.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-setphone]'); if (!b) return;
        var no = b.dataset.setphone, inp = body.querySelector('[data-phone="' + no + '"]'), phone = (inp.value || '').replace(/\D/g, '');
        var u = A.users.filter(function (x) { return x.no === no; })[0] || {};
        if (phone.length < 9) { toast('휴대폰번호를 다시 확인해 주세요. (숫자 9자리 이상)', 'stop'); inp.focus(); return; }
        if (!window.confirm((u.name || no) + ' (' + no + ') 의 휴대폰번호를\n' + inp.value.trim() + ' 로 바꿀까요?\n\n이후 로그인·신청서 제출은 이 번호로만 됩니다.')) return;
        var kw = q.value;
        run(async function () { var r = await call('admin.setPhone', { no: no, phone: phone }); S.admUserQ = kw; if (!r.changed) toast('기존 번호와 같아 바뀐 내용이 없습니다.', 'warn'); }, u.name + ' 휴대폰번호를 바꿨습니다.');
      });
      if (S.admUserQ) { q.value = S.admUserQ; S.admUserQ = ''; renderUsers(); }
    })();

    /* 설정 */
    $('c-roles-save').addEventListener('click', function () {
      var roles = ['관리자'].concat(Array.prototype.filter.call(el.querySelectorAll('input[data-role]'), function (c) { return c.checked; }).map(function (c) { return c.dataset.role; }));
      run(async function () { await call('admin.config', { set: { enabled_roles: roles.join(','), site_download: $('c-sitedl').checked } }); }, '권한 설정을 저장했습니다.');
    });
    $('c-save').addEventListener('click', function () {
      var set = { form_file_id: $('c-form').value.trim(), feedback_results: $('c-results').value.trim(), feedback_headers: $('c-headers').value.trim(),
                  regions: $('c-regions').value.trim(), apply_qty_default: $('c-qty').value.trim(),
                  hq_to_default: $('c-to').value.trim(), hq_to_rules: $('c-torules').value.trim(), hq_list: $('c-hqlist').value.trim(),
                  apply_open: $('c-aopen').value.trim(), apply_close: $('c-aclose').value.trim(), feedback_open: $('c-fopen').value.trim(), feedback_close: $('c-fclose').value.trim() };
      var pw = $('c-pw').value.trim(); if (pw) set.admin_password = pw;
      run(async function () { await call('admin.config', { set: set }); S.boot = await call('me.bootstrap'); }, '설정을 저장했습니다.');
    });
  }

  /* 관리자 업로드 (xlsx/csv → 객체 배열 → 서버) */
  function activePanel() { var p = document.querySelector('.panel.active'); return p ? p.id : ''; }
  async function rerenderActive() { if (activePanel() === 'apply') await renderInbox(); else await renderAdmin(); }
  function checksBox() { return activePanel() === 'apply' ? $('apply-checks') : $('adm-checks'); }
  $('adm-input').addEventListener('change', async function (e) {
    var f = e.target.files && e.target.files[0], kind = e.target.dataset.kind;
    if (!f) return;
    if (kind === 'form') {   // 신청서 양식: 표가 아니라 파일 자체를 Drive 「양식」 폴더에 저장
      try {
        await call('admin.uploadForm', { file: { name: f.name, type: f.type || 'application/octet-stream', base64: await DB.fileToBase64(f) } });
        S.boot = await call('me.bootstrap');
        toast('신청서 양식을 등록했습니다. 사용인 화면의 「신청서 양식 열기」에 연결됩니다.', 'ok');
        await rerenderActive();
      } catch (err) { toast(err.message, 'stop'); }
      return;
    }
    var box = checksBox();
    function fail(msg) { box.innerHTML = '<div class="checks"><div class="check fail"><span class="ic">✕</span><div><b>업로드 거부</b><small>' + esc(msg) + '</small></div></div></div>'; toast('업로드가 거부되었습니다.', 'stop'); }
    try {
      var wb = XLSX.read(new Uint8Array(await DB.fileToArrayBuffer(f)), { type: 'array' });
      var ws = wb.Sheets[wb.SheetNames[0]];
      var rows = XLSX.utils.sheet_to_json(ws, { raw: false, defval: '' }).map(function (r) { var o = {}; Object.keys(r).forEach(function (k) { var kk = String(k).trim(); if (kk) o[kk] = String(r[k]).trim(); }); return o; }).filter(function (r) { return Object.keys(r).some(function (k) { return r[k] !== ''; }); });
      if (!rows.length) return fail('데이터 행이 없습니다.');
      var header = Object.keys(rows[0]);
      var forbidden = header.filter(function (c) { return FORBIDDEN_COLS.some(function (fc) { return c.indexOf(fc) >= 0; }); });
      if (forbidden.length) return fail('개인정보 열이 포함되어 있습니다: ' + forbidden.join(', ') + '. 파이썬 출력(허용 열만)을 올려 주세요.');
      if (kind === 'users') {
        var extra = header.filter(function (c) { return USERS_ALLOWED.indexOf(c) < 0 && c.indexOf('보험사코드') !== 0; });
        if (extra.length) return fail('허용되지 않은 열: ' + extra.join(', ') + ' (허용: ' + USERS_ALLOWED.join(' · ') + ' · 보험사코드_*)');
        var nN = rows.filter(function (r) { return String(r['사용여부'] || '').toUpperCase() === 'N'; }).length;
        if (/관리리스트|배정결과|배정표/.test(f.name) && !window.confirm('이 파일은 배정 대상 파일로 보입니다 (' + f.name + ').\n계정·권한 명단(사이트계정_권한명단_…)을 올려 주세요.\n그래도 올릴까요?')) { box.innerHTML = ''; toast('업로드하지 않았습니다.', 'stop'); return; }
        if (!window.confirm('이 파일은 사이트 계정·권한 명단입니다 (배정 대상 명단이 아닙니다).\n' + f.name + ' · ' + rows.length + '명' + (nN ? ' (그중 사용여부 N ' + nN + '명)' : '') + '\n파일에 있는 사람은 정보를 고치고, 처음 보는 사람은 추가합니다. 파일에 없는 사람은 그대로 둡니다. 이번 달 신청의 소속(본부·사업단·지점)도 함께 연결합니다.')) { box.innerHTML = ''; toast('업로드하지 않았습니다.', 'stop'); return; }
        box.innerHTML = loadingHtml('업로드 중… (' + rows.length + '명)');
        var r1 = await call('admin.uploadUsers', { rows: rows, mode: 'merge' });
        var sy = r1.app_sync || {};
        box.innerHTML = '<div class="checks"><div class="check pass"><span class="ic">✓</span><div><b>사이트 계정·권한 명단 업로드 완료</b><small>계정 ' + r1.count + '명 (관리직 ' + (r1.managers || 0) + ' · 신청자 등 ' + (r1.others || 0) + ') · 신청·배정 대상 생성 0건 · 바뀐 내용만 반영 · 신청 소속 연결: 확인 ' + (sy.matched || 0) + ' · 본부불일치 ' + (sy.mismatch_hq || 0) + ' · 이름불일치 ' + (sy.mismatch_name || 0) + ' · 파일에 없음 ' + (sy.not_in_file || 0) + (r1.blocked ? ' · 로그인 차단 ' + r1.blocked + '명' : '') + (r1.no_phone ? ' · 휴대폰 없음 ' + r1.no_phone + '명 (로그인 불가)' : '') + '</small></div></div>' +
          ((r1.role_conflict || []).length ? '<div class="check fail"><span class="ic">!</span><div><b>역할 확인 필요 ' + r1.role_conflict.length + '명</b><small>신청 확정 대기자의 인사 역할이 현재 역할과 달라 역할은 바꾸지 않았습니다: ' + esc(r1.role_conflict.slice(0, 10).join(', ')) + '</small></div></div>' : '') + '</div>';
        toast('사이트 계정·권한 명단 ' + r1.count + '명을 올렸습니다. (신청·배정 대상은 만들지 않음)', 'ok');
      } else if (kind === 'allocations') {
        var month = (rows[0]['배정월'] || A.month || S.boot.month);
        box.innerHTML = loadingHtml('일괄 반영 중… (' + rows.length + '명)');
        var r2 = await call('admin.uploadAllocations', { rows: rows, month: month });
        box.innerHTML = '<div class="checks"><div class="check pass"><span class="ic">✓</span><div><b>배정 결과 일괄 반영 완료</b><small>' + r2.month + ' · ' + r2.count + '명 · 신청 상태도 함께 갱신' + (r2.rejected ? ' · 반려 ' + r2.rejected + '명 (업적미달 등)' : '') + '</small></div></div></div>';
        toast(r2.count + '명의 배정 결과를 반영했습니다.', 'ok');
      } else {
        var month2 = (rows[0]['배정월'] || A.month || S.boot.month);
        box.innerHTML = loadingHtml('업로드 중…');
        var r3 = await call('admin.uploadStats', { rows: rows, month: month2 });
        box.innerHTML = '<div class="checks"><div class="check pass"><span class="ic">✓</span><div><b>지역별 효율 요약 업로드 완료</b><small>' + month2 + ' · ' + r3.count + '지역</small></div></div></div>';
        toast('효율 요약을 올렸습니다.', 'ok');
      }
      var keep = box.innerHTML;
      await rerenderActive();
      var nb = checksBox(); if (nb) nb.innerHTML = keep;
    } catch (err) { fail(err.message); }
  });

  init();
})();
