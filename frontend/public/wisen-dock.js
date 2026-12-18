/*!
 * WiseN AI Assist 도킹 스크립트 (CCAP 페이지에 넣는 한 줄)
 *
 *   <script src="https://{WiseN 주소}/wisen-dock.js"></script>
 *   <script>
 *     WisenDock.init({
 *       src: 'https://{WiseN 주소}/embed',      // AI Assist 화면
 *       ratio: 0.26, min: 380, max: 640,         // 기본 폭 = 화면 폭 × ratio (min~max px)
 *       onFill: function (d) {                   // "CCAP에 반영" 을 눌렀을 때. true 를 돌려주면 반영 완료로 알린다
 *         // d = { callId, consultType:{code,large,middle,small}, inquiry, action, result }
 *         return true
 *       }
 *     })
 *     // CTI 통화 연결 시: WisenDock.call('C20261219-XXXXXX')
 *   </script>
 *
 * 방식 1 (iframe, 기본): 화면 오른쪽에 패널을 붙이고 CCAP 본문은 그만큼 왼쪽으로 줄인다.
 *   경계를 끌면 CCAP 와 패널이 함께 조절되고, 폭은 화면 대비 비율로 기억해 모니터가 바뀌어도 같은 비율로 열린다.
 *   더블클릭하면 기본 비율로 돌아간다.
 *   CCAP 의 position:fixed 요소(팝업 배경 등)는 right: var(--wisen-dock-w, 0) 으로 패널을 비켜 갈 수 있다.
 * 방식 2 (별도 창): WisenDock.openWindow() 로 새 창을 띄우면 CCAP 창 오른쪽에 자석처럼 붙고,
 *   CCAP 창을 옮기거나 크기를 바꾸면 따라간다. 화면 오른쪽에 자리가 없으면 CCAP 창 안쪽 오른쪽에 겹쳐 붙는다.
 *   (브라우저는 스크립트가 연 창만 옮길 수 있어, CCAP 창 자체의 크기는 바꾸지 않는다)
 */
(function () {
  'use strict'
  var KEY = 'wisen-dock-ratio', o = null, panel = null, frame = null, bar = null, pop = null, timer = null, last = ''
  function clamp(w) { return Math.max(o.min, Math.min(o.max, Math.min(w, window.innerWidth - 320))) }
  function ratio() { var r = parseFloat(localStorage.getItem(KEY) || ''); return r > 0.1 && r < 0.7 ? r : o.ratio }
  function width() { return Math.round(clamp(window.innerWidth * ratio())) }
  function origin() { try { return new URL(o.src, location.href).origin } catch (e) { return '*' } }
  function tgt() { var x = origin(); return x === 'null' || x.indexOf('file:') === 0 ? '*' : x } // file:// 로 연 단독 HTML 데모
  function url() { var u = new URL(o.src, location.href); u.searchParams.set('origin', location.origin); if (o.user) u.searchParams.set('user', o.user); if (o.callId) u.searchParams.set('callId', o.callId); return u.toString() }

  function layout() {
    if (!panel || !o) return
    var w = width()
    panel.style.width = w + 'px'; bar.style.right = w + 'px'
    document.documentElement.style.setProperty('--wisen-dock-w', (w + 6) + 'px')
    ;(o.target || document.body).style.marginRight = (w + 6) + 'px'
  }

  function mount() {
    var css = document.createElement('style')
    css.textContent = '.wisen-dock{position:fixed;top:0;right:0;bottom:0;z-index:2147483000;background:#fff;box-shadow:-2px 0 8px rgba(0,0,0,.08)}' +
      '.wisen-dock iframe{border:0;width:100%;height:100%;display:block}' +
      '.wisen-dock-bar{position:fixed;top:0;bottom:0;width:6px;z-index:2147483001;cursor:col-resize;background:#d0d7de;transition:background .15s}' +
      '.wisen-dock-bar:hover,.wisen-dock-bar.on{background:#08806d}' +
      '.wisen-dock-bar::after{content:"";position:absolute;top:50%;left:1px;width:4px;height:36px;margin-top:-18px;border-radius:2px;background:rgba(255,255,255,.8)}' +
      'body.wisen-dock-drag,body.wisen-dock-drag *{cursor:col-resize!important;user-select:none!important}' +
      'body.wisen-dock-drag .wisen-dock iframe{pointer-events:none}'
    document.head.appendChild(css)
    panel = document.createElement('div'); panel.className = 'wisen-dock'
    frame = document.createElement('iframe'); frame.title = 'WiseN AI Assist'; frame.src = url(); frame.allow = 'clipboard-write'
    panel.appendChild(frame)
    bar = document.createElement('div'); bar.className = 'wisen-dock-bar'; bar.title = '끌어서 CCAP 와 AI Assist 폭 조절 · 더블클릭 시 기본값'
    bar.setAttribute('role', 'separator'); bar.setAttribute('aria-orientation', 'vertical'); bar.tabIndex = 0
    document.body.appendChild(panel); document.body.appendChild(bar)
    bar.addEventListener('pointerdown', function (e) {
      bar.setPointerCapture(e.pointerId); bar.classList.add('on'); document.body.classList.add('wisen-dock-drag')
      function mv(ev) { var w = clamp(window.innerWidth - ev.clientX); localStorage.setItem(KEY, String(w / window.innerWidth)); layout() }
      function up() { bar.classList.remove('on'); document.body.classList.remove('wisen-dock-drag'); bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up) }
      bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up)
    })
    bar.addEventListener('dblclick', function () { localStorage.removeItem(KEY); layout() })
    bar.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowLeft' ? 20 : e.key === 'ArrowRight' ? -20 : 0; if (!d) return
      e.preventDefault(); localStorage.setItem(KEY, String(clamp(width() + d) / window.innerWidth)); layout()
    })
    window.addEventListener('resize', layout)
    layout()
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

  // 별도 창 자석: CCAP 창 위치·크기를 새 창에 알려 주면 새 창이 스스로 옮긴다(교차 출처라 CCAP 가 직접 옮길 수 없다)
  function dock() {
    if (!pop || pop.closed) { WisenDock.closeWindow(); return }
    var r = { x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight, sl: screen.availLeft || 0, sw: screen.availWidth, st: screen.availTop || 0, sh: screen.availHeight }
    var k = JSON.stringify(r); if (k === last) return; last = k
    pop.postMessage({ type: 'wisen:dock', rect: r, w: width() }, tgt())
  }

  window.WisenDock = {
    init: function (opts) {
      o = Object.assign({ src: '/embed', ratio: 0.26, min: 380, max: 640, mode: 'iframe', target: null }, opts || {})
      window.addEventListener('message', onMessage)
      if (o.mode === 'iframe') { if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount) }
      return this
    },
    /** CTI 통화 연결 시 호출: AI Assist 가 그 통화를 따라간다 */
    call: function (callId) {
      o.callId = callId
      var m = { type: 'wisen:call', callId: callId }
      if (frame && frame.contentWindow) frame.contentWindow.postMessage(m, tgt())
      if (pop && !pop.closed) pop.postMessage(m, tgt())
    },
    /** 별도 창으로 띄워 CCAP 창 오른쪽에 붙인다. iframe 패널은 닫는다 */
    openWindow: function () {
      var w = width(), x = window.screenX + window.outerWidth, y = window.screenY, h = window.outerHeight
      pop = window.open(url() + '&dock=window', 'wisen-assist', 'popup=yes,width=' + w + ',height=' + h + ',left=' + x + ',top=' + y)
      if (!pop) return false
      if (panel) { panel.style.display = 'none'; bar.style.display = 'none'; (o.target || document.body).style.marginRight = '0'; document.documentElement.style.removeProperty('--wisen-dock-w') }
      last = ''; clearInterval(timer); timer = setInterval(dock, 250)
      return true
    },
    /** 별도 창을 닫고 iframe 패널로 돌아간다 */
    closeWindow: function () {
      if (pop && !pop.closed) pop.close(); pop = null; clearInterval(timer); timer = null
      if (panel) { panel.style.display = ''; bar.style.display = ''; layout() }
    },
    width: width,
    /** 패널·별도 창을 모두 걷어 내고 원래 화면으로 돌린다 */
    destroy: function () {
      if (pop && !pop.closed) pop.close(); pop = null; clearInterval(timer); timer = null
      window.removeEventListener('message', onMessage); window.removeEventListener('resize', layout)
      if (panel) { panel.remove(); bar.remove(); (o.target || document.body).style.marginRight = '' }
      document.documentElement.style.removeProperty('--wisen-dock-w')
      panel = frame = bar = null; o = null
    },
    active: function () { return !!o }
  }
})()
