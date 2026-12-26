import { Client } from '@stomp/stompjs'
import { useEffect } from 'react'
import { api } from './api'
import { useCall } from './session'
import type { CallEvent, Snapshot } from './types'
import { OFFLINE } from '../offline/env'

// IF-10: /topic/call/{callId} 구독. 끊기면 다시 붙고 스냅샷으로 놓친 상태를 채운다.
export function useCallStream(callId: string | undefined) {
  useEffect(() => {
    if (!callId) return
    if (OFFLINE) { // 단독 HTML 데모: 브라우저 안 가짜 서버의 이벤트를 받는다
      let off = () => {}
      import('../offline/server').then(({ bus }) => {
        off = bus.on(callId, (ev) => useCall.getState().apply(ev as CallEvent))
        api<Snapshot>(`/calls/${callId}/snapshot`).then((s) => { const cur = useCall.getState().snap; if (!cur || cur.callId !== s.callId || s.seq > cur.seq) useCall.getState().load(s) })
      })
      return () => off()
    }
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const client = new Client({
      brokerURL: `${proto}://${location.host}/ws`,
      reconnectDelay: 2000,
      onConnect: async () => {
        client.subscribe(`/topic/call/${callId}`, (m) => {
          const ev = JSON.parse(m.body) as CallEvent
          const st = useCall.getState()
          if (st.snap && ev.seq > st.snap.seq + 1 && ev.type !== 'partial' && ev.type !== 'partial_end') {
            api<Snapshot>(`/calls/${callId}/snapshot`).then((s) => useCall.getState().load(s))
            return
          }
          st.apply(ev)
        })
        const s = await api<Snapshot>(`/calls/${callId}/snapshot`)
        const cur = useCall.getState().snap
        if (!cur || cur.callId !== s.callId || s.seq > cur.seq) useCall.getState().load(s)
      },
    })
    client.activate()
    return () => { client.deactivate() }
  }, [callId])
}
