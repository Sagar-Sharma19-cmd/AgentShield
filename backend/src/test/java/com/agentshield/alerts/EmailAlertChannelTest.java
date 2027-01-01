package com.agentshield.alerts;

import com.agentshield.alerts.FakeSmtpServer.Certificate;
import com.agentshield.alerts.FakeSmtpServer.Mode;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import javax.net.ssl.SSLSocketFactory;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Email delivery against a fake SMTP server on localhost. Nothing leaves this computer. */
class EmailAlertChannelTest {

    private static final String TO = "approver@example.test";
    private static final DeliveryRules RULES = new DeliveryRules(true, Duration.ofMinutes(5), 12, Duration.ofHours(1));
    private static final AlertMessage MESSAGE = new AlertMessage("[AgentShield] DENY: bot", "Line one\n.\nLine – three");

    private static Certificate certificate;
    private static Certificate otherHost;

    @BeforeAll
    static void certificates(@TempDir Path directory) throws Exception {
        certificate = Certificate.create(directory, "dns:localhost");
        otherHost = Certificate.create(directory, "dns:mail.example.test");
    }

    static EmailAlertChannel channel(FakeSmtpServer server, String password, SSLSocketFactory sockets) {
        return new EmailAlertChannel(true, "localhost", server.port(), FakeSmtpServer.USER, TO, password, RULES,
                Duration.ofMillis(700), sockets);
    }

    private static AlertDeliveryException failure(EmailAlertChannel channel) {
        AlertDeliveryException e = assertThrows(AlertDeliveryException.class, () -> channel.send(MESSAGE));
        assertNull(e.getCause(), "the library's exception must not be kept");
        for (String secret : List.of(FakeSmtpServer.PASSWORD, "wrong-password", FakeSmtpServer.USER, TO)) {
            assertFalse(e.getMessage().contains(secret), e.getMessage());
        }
        return e;
    }

    @Test
    @DisplayName("Success: sent over STARTTLS as plain text, and nothing but the greeting is sent unencrypted")
    void success() throws Exception {
        try (FakeSmtpServer server = new FakeSmtpServer(Mode.NORMAL, certificate)) {
            channel(server, FakeSmtpServer.PASSWORD, certificate.trustingClient()).send(MESSAGE);

            assertEquals(1, server.messages.size());
            String mail = server.messages.get(0);
            assertTrue(mail.contains("Subject: [AgentShield] DENY: bot\n"), mail);
            assertTrue(mail.contains("Content-Type: text/plain; charset=UTF-8\n"), mail);
            assertTrue(mail.contains("Auto-Submitted: auto-generated\n"), mail);
            assertFalse(mail.toLowerCase().contains("text/html"), mail);
            assertTrue(mail.contains("@example.test>\n"), "Message-ID must not hold the local host name: " + mail);
            assertEquals(List.of("RCPT TO:<" + TO + ">"), server.recipients);
            assertEquals(List.of("EHLO localhost", "STARTTLS"), server.plaintextCommands);
        }
    }

    @Test
    @DisplayName("Wrong password: a permanent failure in our own words")
    void wrongPassword() throws Exception {
        try (FakeSmtpServer server = new FakeSmtpServer(Mode.NORMAL, certificate)) {
            AlertDeliveryException e = failure(channel(server, "wrong-password", certificate.trustingClient()));
            assertEquals("The mail server refused the sender address or app password.", e.getMessage());
            assertFalse(e.retryable());
            assertTrue(server.messages.isEmpty());
        }
    }

    @Test
    @DisplayName("No STARTTLS: refused before the password or any content is sent")
    void noStartTls() throws Exception {
        try (FakeSmtpServer server = new FakeSmtpServer(Mode.NO_STARTTLS, certificate)) {
            AlertDeliveryException e = failure(channel(server, FakeSmtpServer.PASSWORD, certificate.trustingClient()));
            assertTrue(e.getMessage().contains("does not offer STARTTLS"), e.getMessage());
            assertFalse(e.retryable());
            assertTrue(server.messages.isEmpty());
            assertTrue(server.plaintextCommands.stream().noneMatch(c -> c.startsWith("AUTH") || c.startsWith("MAIL")),
                    server.plaintextCommands.toString());
        }
    }

    @Test
    @DisplayName("An untrusted certificate, or one for another host, is refused before the password is sent")
    void certificateIsChecked() throws Exception {
        try (FakeSmtpServer untrusted = new FakeSmtpServer(Mode.NORMAL, certificate);
             FakeSmtpServer wrongHost = new FakeSmtpServer(Mode.NORMAL, otherHost)) {
            for (EmailAlertChannel channel : List.of(channel(untrusted, FakeSmtpServer.PASSWORD, null),
                    channel(wrongHost, FakeSmtpServer.PASSWORD, otherHost.trustingClient()))) {
                AlertDeliveryException e = failure(channel);
                assertTrue(e.getMessage().contains("certificate could not be verified"), e.getMessage());
                assertFalse(e.retryable());
            }
            assertTrue(untrusted.messages.isEmpty() && wrongHost.messages.isEmpty());
        }
    }

    @Test
    @DisplayName("A server that never answers: a temporary failure after the short timeout")
    void timeout() throws Exception {
        try (FakeSmtpServer server = new FakeSmtpServer(Mode.SILENT, certificate)) {
            long start = System.nanoTime();
            AlertDeliveryException e = failure(channel(server, FakeSmtpServer.PASSWORD, certificate.trustingClient()));
            assertEquals("The mail server did not answer in time.", e.getMessage());
            assertTrue(e.retryable());
            assertTrue(Duration.ofNanos(System.nanoTime() - start).compareTo(Duration.ofSeconds(5)) < 0);
        }
    }

    @Test
    @DisplayName("A temporary rejection and a refused connection can be retried")
    void temporary() throws Exception {
        FakeSmtpServer server = new FakeSmtpServer(Mode.TEMPORARY_REJECT, certificate);
        EmailAlertChannel channel = channel(server, FakeSmtpServer.PASSWORD, certificate.trustingClient());
        AlertDeliveryException rejected = failure(channel);
        assertTrue(rejected.retryable(), rejected.getMessage());
        assertTrue(rejected.getMessage().contains("451"), rejected.getMessage());
        server.close();
        assertTrue(failure(channel).retryable());
    }

    @Test
    @DisplayName("A line break in the subject or in an agent-supplied value cannot add a header or a recipient")
    void headerInjection() throws Exception {
        try (FakeSmtpServer server = new FakeSmtpServer(Mode.NORMAL, certificate)) {
            EmailAlertChannel channel = channel(server, FakeSmtpServer.PASSWORD, certificate.trustingClient());
            for (String lineBreak : List.of("\r\n", "\n", "\r", "\u2028", "\u0085")) {
                channel.send(new AlertMessage("[AgentShield] DENY: bot" + lineBreak + "Bcc: thief@example.test"
                        + lineBreak + lineBreak + "forged body", "body"));
            }
            assertEquals(5, server.messages.size());
            for (String mail : server.messages) {
                String headers = mail.substring(0, mail.indexOf("\n\n"));
                assertTrue(Stream.of(headers.split("\n")).noneMatch(h -> h.toLowerCase().startsWith("bcc")), headers);
                // Unfolded, everything the value held is still inside the one Subject header.
                assertTrue(headers.replaceAll("\n[ \t]", " ").lines().anyMatch(h -> h.matches(
                        "Subject: \\[AgentShield] DENY: bot(\\[U\\+\\w{4}])+Bcc: thief@example\\.test(\\[U\\+\\w{4}])+forged body")),
                        headers);
                assertEquals("body", mail.substring(mail.indexOf("\n\n")).trim());
            }
            assertTrue(server.recipients.stream().allMatch(r -> r.contains(TO)), server.recipients.toString());
        }
    }

    @Test
    @DisplayName("Settings are checked without echoing them, and the recipient is masked")
    void settings() {
        assertEquals("a•••@example.test", email("sender@example.test", TO, "x").maskedRecipient());
        assertNull(email("sender@example.test", TO, "x").problem());
        for (EmailAlertChannel bad : List.of(email("", TO, "x"), email("sender@example.test", "", "x"),
                email("sender@example.test", TO, " "), email("sender@example.test", TO + "\nBcc: t@example.test", "x"),
                email("sender@example.test", "a@example.test,b@example.test", "x"))) {
            assertNotNull(bad.problem());
            assertFalse(bad.ready());
            assertFalse(bad.problem().contains("@"), bad.problem());
        }
        assertEquals("•••", email("s@example.test", "not an address", "x").maskedRecipient());
    }

    private static EmailAlertChannel email(String from, String to, String password) {
        return new EmailAlertChannel(true, "smtp.example.test", 587, from, to, password, RULES);
    }
}
