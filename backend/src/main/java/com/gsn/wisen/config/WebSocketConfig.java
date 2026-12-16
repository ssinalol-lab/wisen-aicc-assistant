package com.gsn.wisen.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.config.annotation.*;

/** IF-10: STOMP over WebSocket. 화면은 /ws 로 연결해 /topic/call/{callId} 를 구독한다. 다중 서버 운영 시 브로커를 Redis·RabbitMQ 중계로 바꾼다. */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {
    @Override
    public void registerStompEndpoints(StompEndpointRegistry r) { r.addEndpoint("/ws").setAllowedOriginPatterns("*"); }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry r) { r.enableSimpleBroker("/topic", "/queue"); r.setApplicationDestinationPrefixes("/app"); }
}
