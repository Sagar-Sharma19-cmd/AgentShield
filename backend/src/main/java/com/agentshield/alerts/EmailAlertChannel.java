package com.agentshield.alerts;

import jakarta.mail.Address;
import jakarta.mail.AuthenticationFailedException;
import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.Session;
import jakarta.mail.Transport;
import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import org.eclipse.angus.mail.smtp.SMTPAddressFailedException;
import org.eclipse.angus.mail.smtp.SMTPSendFailedException;
import org.eclipse.angus.mail.smtp.SMTPSenderFailedException;

import javax.net.ssl.SSLException;
import javax.net.ssl.SSLSocketFactory;
import java.net.SocketTimeoutException;
import java.time.Duration;
import java.util.Date;
import java.util.Properties;
import java.util.regex.Pattern;

/**
 * Email over SMTP. STARTTLS is required and the server's certificate and host name are checked before the password or
 * any content is sent: without them nothing is sent. Plain text only.
 */
final class EmailAlertChannel implements AlertChannel {

    private static final Pattern ADDRESS = Pattern.compile("[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9.-]{1,253}");
    private static final Pattern HOST = Pattern.compile("[A-Za-z0-9.-]{1,253}");

    private final boolean enabled;
    private final String host;
    private final int port;
    private final String from;
    private final String to;
    private final String password;
    private final DeliveryRules rules;
    private final Duration timeout;
    private final SSLSocketFactory socketFactory;

    EmailAlertChannel(boolean enabled, String host, int port, String from, String to, String password,
                      DeliveryRules rules) {
        this(enabled, host, port, from, to, password, rules, Duration.ofSeconds(8), null);
    }

    /** Tests only: a shorter timeout, and a socket factory that trusts the test server's certificate. */
    EmailAlertChannel(boolean enabled, String host, int port, String from, String to, String password,
                      DeliveryRules rules, Duration timeout, SSLSocketFactory socketFactory) {
        this.enabled = enabled;
        this.host = host.trim();
        this.port = port;
        this.from = from.trim();
        this.to = to.trim();
        this.password = password;
        this.rules = rules;
        this.timeout = timeout;
        this.socketFactory = socketFactory;
    }

    @Override
    public String id() {
        return "email";
    }

    @Override
    public String name() {
        return "Email";
    }

    @Override
    public boolean enabled() {
        return enabled;
    }

    @Override
    public String problem() {
        if (!HOST.matcher(host).matches() || port < 1 || port > 65535) {
            return "AGENTSHIELD_ALERTS_EMAIL_SMTP_HOST or _SMTP_PORT is not valid.";
        }
        if (!isAddress(from)) {
            return "AGENTSHIELD_ALERTS_EMAIL_FROM is missing or not one email address.";
        }
        if (!isAddress(to)) {
            return "AGENTSHIELD_ALERTS_EMAIL_TO is missing or not one email address.";
        }
        if (password.isBlank()) {
            return "AGENTSHIELD_ALERTS_EMAIL_PASSWORD is missing.";
        }
        return null;
    }

    private static boolean isAddress(String text) {
        if (!ADDRESS.matcher(text).matches()) {
            return false;
        }
        try {
            new InternetAddress(text, true);
            return true;
        } catch (AddressException e) {
            return false;
        }
    }

    /** {@code c•••@example.com}. Something that is not an address shows nothing of itself. */
    @Override
    public String maskedRecipient() {
        if (to.isEmpty()) {
            return null;
        }
        return isAddress(to) ? to.charAt(0) + "•••" + to.substring(to.indexOf('@')) : "•••";
    }

    @Override
    public DeliveryRules rules() {
        return rules;
    }

    @Override
    public void send(AlertMessage message) throws AlertDeliveryException {
        try {
            Session session = Session.getInstance(properties());
            MimeMessage mail = new MimeMessage(session);
            mail.setFrom(new InternetAddress(from, true));
            mail.setRecipient(Message.RecipientType.TO, new InternetAddress(to, true));
            // Already one line; done again here so that no caller can add a header through the subject.
            mail.setSubject(AlertText.oneLine(message.subject(), 200), "UTF-8");
            mail.setText(message.body(), "UTF-8", "plain");
            mail.setHeader("Auto-Submitted", "auto-generated");
            mail.setSentDate(new Date());
            mail.saveChanges();

            Transport transport = session.getTransport("smtp");
            try {
                transport.connect(host, port, from, password);
                transport.sendMessage(mail, new Address[]{new InternetAddress(to, true)});
            } finally {
                closeQuietly(transport);
            }
        } catch (MessagingException e) {
            throw explain(e);
        }
    }

    private Properties properties() {
        String millis = String.valueOf(timeout.toMillis());
        Properties p = new Properties();
        p.setProperty("mail.smtp.auth", "true");
        p.setProperty("mail.smtp.starttls.enable", "true");
        p.setProperty("mail.smtp.starttls.required", "true");
        p.setProperty("mail.smtp.ssl.checkserveridentity", "true");
        p.setProperty("mail.smtp.ssl.protocols", "TLSv1.3 TLSv1.2");
        p.setProperty("mail.smtp.connectiontimeout", millis);
        p.setProperty("mail.smtp.timeout", millis);
        p.setProperty("mail.smtp.writetimeout", millis);
        p.setProperty("mail.smtp.quitwait", "false");
        // Otherwise the greeting would hold this computer's name.
        p.setProperty("mail.smtp.localhost", "localhost");
        // The Message-ID is built from this instead of the local user and computer name.
        p.setProperty("mail.from", from);
        if (socketFactory != null) {
            p.put("mail.smtp.ssl.socketFactory", socketFactory);
        }
        return p;
    }

    /** A failed goodbye after the server accepted the message must not count as a failed delivery. */
    private static void closeQuietly(Transport transport) {
        try {
            transport.close();
        } catch (MessagingException e) {
            // Nothing to do.
        }
    }

    /** Turns a mail error into our own words. The original text can hold addresses or server output, so it is dropped. */
    private static AlertDeliveryException explain(MessagingException error) {
        if (error instanceof AuthenticationFailedException) {
            return AlertDeliveryException.permanent("The mail server refused the sender address or app password.");
        }
        int depth = 0;
        for (Throwable t = error; t != null && depth++ < 10;
                t = t instanceof MessagingException m && m.getNextException() != null ? m.getNextException() : t.getCause()) {
            if (t instanceof SocketTimeoutException) {
                return AlertDeliveryException.temporary("The mail server did not answer in time.");
            }
            if (t instanceof SSLException) {
                return AlertDeliveryException.permanent(
                        "No secure connection: the mail server's certificate could not be verified. Nothing was sent.");
            }
            Integer code = t instanceof SMTPSendFailedException s ? Integer.valueOf(s.getReturnCode())
                    : t instanceof SMTPAddressFailedException a ? Integer.valueOf(a.getReturnCode())
                    : t instanceof SMTPSenderFailedException f ? Integer.valueOf(f.getReturnCode()) : null;
            if (code != null) {
                String text = "The mail server refused the message (code " + code + ").";
                return code >= 500 ? AlertDeliveryException.permanent(text) : AlertDeliveryException.temporary(text);
            }
            if (t.getMessage() != null && t.getMessage().contains("STARTTLS is required")) {
                return AlertDeliveryException.permanent(
                        "The mail server does not offer STARTTLS, so the connection would not be encrypted. Nothing was sent.");
            }
        }
        return AlertDeliveryException.temporary("Could not connect to the mail server, or the connection was lost.");
    }
}
