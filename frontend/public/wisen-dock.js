/*!
 * WiseN AI Assist 창 연동 스크립트 (CCAP 페이지에 넣는 한 줄)
 *
 * 고객사 12/18 질의답변: iFrame 방식은 본사 보안정책상 사용할 수 없고, SSO 기반 URL 호출(재로그인 없이)만 허용한다.
 * 그래서 AI Assist 는 CCAP 안에 넣지 않고 별도 창으로 띄워 CCAP 창 오른쪽에 자석처럼 붙인다.
 *
 *   <script src="https://{WiseN 주소}/wisen-dock.js"></script>
 *   <script>
 *     WisenDock.init({
 *       src: 'https://{WiseN 주소}/embed',      // AI Assist 화면
 *       sso: function () { return fetch('/sso/wisen-ticket').then(r => r.text()) },  // 일회용 SSO 티켓 (운영: SAML 2.0 + AD)
 *       ratio: 0.26, min: 380, max: 640,         // 창 폭 = CCAP 창 폭 × ratio (min~max px)
 *       onFill: function (d) {                   // "CCAP에 반영" 을 눌렀을 때. true 를 돌려주면 반영 완료로 알린다
 *         // d = { callId, consultType:{code,large,middle,small}, inquiry, action, result }
 *         return true
 *       }
 *     })
 *     // CCAP 메뉴 [AI Assist] 버튼:  WisenDock.open()
 *     // CTI 통화 연결 시:          WisenDock.call('C20261219-XXXXXX')
 *   </script>
 *
 * - open() 은 사용자가 누른 순간 창을 먼저 열고(팝업 차단 방지), SSO 티켓을 받은 뒤 AI Assist 주소(?sso=)로 보낸다.
 * - 창은 CCAP 창 오른쪽에 붙고, CCAP 창을 옮기거나 크기를 바꾸면 따라간다. 화면 오른쪽에 자리가 없으면 CCAP 창 안쪽 오른쪽에 겹쳐 붙는다.
 *   (브라우저는 스크립트가 연 창만 옮길 수 있어, CCAP 창 자체의 크기는 바꾸지 않는다)
 * - AI Assist 창 → CCAP: postMessage {type:'wisen:ccap-fill', ...}  · CCAP → 창: {type:'wisen:call', callId}, {type:'wisen:dock', rect}
 */
(function () {
  'use strict'
  var o = null, pop = null, timer = null, last = ''
  function width() { var w = Math.round((window.outerWidth || 1600) * o.ratio); return Math.max(o.min, Math.min(o.max, w)) }
  function origin() { try { return new URL(o.src, location.href).origin } catch (e) { return '*' } }
  function tgt() { var x = origin(); return x === 'null' || x.indexOf('file:') === 0 ? '*' : x } // file:// 로 연 단독 HTML 데모
  function url(ticket) {
    var u = new URL(o.src, location.href); u.searchParams.set('origin', location.origin === 'null' ? 'null' : location.origin); u.searchParams.set('dock', 'window')
    if (ticket) u.searchParams.set('sso', ticket); else if (o.user) u.searchParams.set('user', o.user)
    if (o.callId) u.searchParams.set('callId', o.callId)
    // 단독 HTML(#/embed): 해시 앞 쿼리에 붙인 값을 화면이 읽는다
    return u.toString()
  }

  function onMessage(e) {
    if (o.src && tgt() !== '*' && e.origin !== origin()) return
    var d = e.data || {}
    if (d.type !== 'wisen:ccap-fill') return
    var res = null
    try { res = o.onFill ? o.onFill(d) : null } catch (er) { res = false }
    if (res === null || res === undefined) return // 반영하지 않음: AI Assist 가 복사 버튼을 안내한다
    var to = e.source; if (to) to.postMessage({ type: 'wisen:ccap-fill:ack', ok: !!res }, e.origin === 'null' ? '*' : e.origin)
  }

  // 자석: CCAP 창 위치·크기를 새 창에 알려 주면 새 창이 스스로 옮긴다(교차 출처라 CCAP 가 직접 옮길 수 없다)
  function dock() {
    if (!pop || pop.closed) { stop(); if (o && o.onClose) o.onClose(); return }
    var r = { x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight, sl: screen.availLeft || 0, sw: screen.availWidth, st: screen.availTop || 0, sh: screen.availHeight }
    var k = JSON.stringify(r); if (k === last) return; last = k
    try { pop.postMessage({ type: 'wisen:dock', rect: r, w: width() }, tgt()) } catch (e) { /* 창이 아직 다른 주소 */ }
  }
  function stop() { clearInterval(timer); timer = null; pop = null; last = '' }

  window.WisenDock = {
    init: function (opts) {
      if (o) window.removeEventListener('message', onMessage)
      o = Object.assign({ src: '/embed', ratio: 0.26, min: 380, max: 640, sso: null }, opts || {})
      window.addEventListener('message', onMessage)
      return this
    },
    /** AI Assist 창을 연다 (버튼 클릭 안에서 불러야 팝업이 막히지 않는다). 열렸으면 true */
    open: function () {
      if (pop && !pop.closed) { pop.focus(); return true }
      var w = width(), x = window.screenX + window.outerWidth, y = window.screenY, h = window.outerHeight
      pop = window.open('about:blank', 'wisen-assist', 'popup=yes,width=' + w + ',height=' + h + ',left=' + x + ',top=' + y)
      if (!pop) return false
      try { pop.document.title = 'WiseN AI Assist'; pop.document.body.innerHTML = '<p style="font:14px sans-serif;color:#667;padding:24px">SSO 로그인 중…</p>' } catch (e) { /* 무시 */ }
      var p = pop
      Promise.resolve(o.sso ? o.sso() : null).then(function (t) { if (!p.closed) p.location.href = url(t) }, function () { if (!p.closed) p.location.href = url(null) })
      last = ''; clearInterval(timer); timer = setInterval(dock, 250)
      return true
    },
    /** 창을 닫는다 */
    close: function () { if (pop && !pop.closed) pop.close(); stop() },
    /** CTI 통화 연결 시 호출: AI Assist 가 그 통화를 따라간다 */
    call: function (callId) {
      o.callId = callId
      if (pop && !pop.closed) try { pop.postMessage({ type: 'wisen:call', callId: callId }, tgt()) } catch (e) { /* 무시 */ }
    },
    width: width,
    /** 창을 닫고 연결을 걷어 낸다 */
    destroy: function () { this.close(); if (o) window.removeEventListener('message', onMessage); o = null },
    active: function () { return !!(pop && !pop.closed) },
    // 예전 이름 (호환)
    openWindow: function () { return this.open() },
    closeWindow: function () { this.close() }
  }
})()
