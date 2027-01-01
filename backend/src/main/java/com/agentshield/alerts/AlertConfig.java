package com.agentshield.alerts;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;

import java.time.Duration;

/** The alert channels. Both are off until scripts/setup-alerts.sh has written their settings to .env.alerts. */
@Configuration
public class AlertConfig {

    @Bean
    @Order(1)
    AlertChannel telegramAlertChannel(@Value("${agentshield.alerts.telegram.enabled:false}") boolean enabled,
                                      @Value("${agentshield.alerts.telegram.bot-token:}") String botToken,
                                      @Value("${agentshield.alerts.telegram.chat-id:}") String chatId,
                                      @Value("${agentshield.alerts.telegram.max-per-minute:10}") int maxPerMinute) {
        return new TelegramAlertChannel(enabled, botToken, chatId,
                new DeliveryRules(false, Duration.ofMinutes(1), maxPerMinute, Duration.ofMinutes(1)));
    }

    @Bean
    @Order(2)
    AlertChannel emailAlertChannel(@Value("${agentshield.alerts.email.enabled:false}") boolean enabled,
                                   @Value("${agentshield.alerts.email.smtp-host:smtp.gmail.com}") String host,
                                   @Value("${agentshield.alerts.email.smtp-port:587}") int port,
                                   @Value("${agentshield.alerts.email.from:}") String from,
                                   @Value("${agentshield.alerts.email.to:}") String to,
                                   @Value("${agentshield.alerts.email.password:}") String password,
                                   @Value("${agentshield.alerts.email.group-minutes:5}") int groupMinutes,
                                   @Value("${agentshield.alerts.email.max-per-hour:12}") int maxPerHour) {
        return new EmailAlertChannel(enabled, host, port, from, to, password,
                new DeliveryRules(true, Duration.ofMinutes(groupMinutes), maxPerHour, Duration.ofHours(1)));
    }
}
