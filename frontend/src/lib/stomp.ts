import { Client } from '@stomp/stompjs'
import { useEffect } from 'react'
import { api } from './api'
import { useCall } from './session'
import type { CallEvent, Snapshot } from './types'

// IF-10: /topic/call/{callId} 구독. 끊기면 다시 붙고 스냅샷으로 놓친 상태를 채운다.
export function useCallStream(callId: string | undefined) {
  useEffect(() => {
    if (!callId) return
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const client = new Client({
      brokerURL: `${proto}://${location.host}/ws`,
      reconnectDelay: 2000,
      onConnect: async () => {
        client.subscribe(`/topic/call/${callId}`, (m) => {
          const ev = JSON.parse(m.body) as CallEvent
          const st = useCall.getState()
          if (st.snap && ev.seq > st.snap.seq + 1 && ev.type !== 'partial') {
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
