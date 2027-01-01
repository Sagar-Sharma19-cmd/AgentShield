package com.agentshield.alerts;

import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManagerFactory;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;

/** A small SMTP server on localhost with STARTTLS, one accepted login, and the faults the tests need. */
final class FakeSmtpServer implements AutoCloseable {

    enum Mode { NORMAL, NO_STARTTLS, SILENT, TEMPORARY_REJECT }

    static final String USER = "sender@example.test";
    static final String PASSWORD = "abcdefghijklmnop";

    /** Accepted messages, headers and body, as received. */
    final List<String> messages = new CopyOnWriteArrayList<>();
    /** Commands received before the connection was encrypted. */
    final List<String> plaintextCommands = new CopyOnWriteArrayList<>();
    final List<String> recipients = new CopyOnWriteArrayList<>();
    final List<Socket> sockets = new CopyOnWriteArrayList<>();
    volatile Mode mode;

    private final ServerSocket server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
    private final SSLContext tls;

    FakeSmtpServer(Mode mode, Certificate certificate) throws IOException {
        this.mode = mode;
        this.tls = certificate.context;
        Thread thread = new Thread(this::accept, "fake-smtp");
        thread.setDaemon(true);
        thread.start();
    }

    int port() {
        return server.getLocalPort();
    }

    private void accept() {
        while (!server.isClosed()) {
            try {
                Socket socket = server.accept();
                sockets.add(socket);
                Thread thread = new Thread(() -> serve(socket), "fake-smtp-connection");
                thread.setDaemon(true);
                thread.start();
            } catch (IOException e) {
                return;
            }
        }
    }

    private void serve(Socket plain) {
        try {
            if (mode == Mode.SILENT) {
                return; // The connection stays open and nothing is ever said.
            }
            Socket socket = plain;
            BufferedReader in = reader(socket);
            say(socket, "220 fake ESMTP");
            boolean encrypted = false;
            boolean loggedIn = false;
            for (String line = in.readLine(); line != null; line = in.readLine()) {
                if (!encrypted) {
                    plaintextCommands.add(line);
                }
                String command = line.toUpperCase();
                if (command.startsWith("EHLO")) {
                    say(socket, encrypted ? "250-fake\r\n250 AUTH PLAIN"
                            : mode == Mode.NO_STARTTLS ? "250-fake\r\n250 AUTH PLAIN" : "250-fake\r\n250 STARTTLS");
                } else if (command.equals("STARTTLS")) {
                    say(socket, "220 go ahead");
                    SSLSocket secure = (SSLSocket) tls.getSocketFactory().createSocket(socket, null, socket.getPort(), true);
                    secure.setUseClientMode(false);
                    secure.startHandshake();
                    socket = secure;
                    in = reader(socket);
                    encrypted = true;
                } else if (command.startsWith("AUTH PLAIN")) {
                    String encoded = line.substring("AUTH PLAIN".length()).trim();
                    if (encoded.isEmpty()) {
                        say(socket, "334 ");
                        encoded = in.readLine();
                    }
                    String expected = "\0" + USER + "\0" + PASSWORD;
                    String given = new String(Base64.getDecoder().decode(encoded), StandardCharsets.UTF_8);
                    loggedIn = encrypted && given.endsWith(expected);
                    say(socket, loggedIn ? "235 ok" : "535 5.7.8 Username and Password not accepted for " + USER);
                } else if (command.startsWith("MAIL FROM")) {
                    say(socket, !loggedIn ? "530 login first" : mode == Mode.TEMPORARY_REJECT ? "451 try later" : "250 ok");
                } else if (command.startsWith("RCPT TO")) {
                    recipients.add(line);
                    say(socket, "250 ok");
                } else if (command.equals("DATA")) {
                    say(socket, "354 go");
                    StringBuilder message = new StringBuilder();
                    for (String data = in.readLine(); !".".equals(data); data = in.readLine()) {
                        message.append(data.startsWith(".") ? data.substring(1) : data).append('\n');
                    }
                    messages.add(message.toString());
                    say(socket, "250 accepted");
                } else {
                    say(socket, command.equals("QUIT") ? "221 bye" : "250 ok");
                }
            }
        } catch (IOException | RuntimeException e) {
            // The client went away.
        }
    }

    private static BufferedReader reader(Socket socket) throws IOException {
        return new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
    }

    private static void say(Socket socket, String line) throws IOException {
        OutputStream out = socket.getOutputStream();
        out.write((line + "\r\n").getBytes(StandardCharsets.UTF_8));
        out.flush();
    }

    @Override
    public void close() throws IOException {
        server.close();
        for (Socket socket : sockets) {
            socket.close();
        }
    }

    /** A self-signed certificate made for this test run, so no private key is stored in the repository. */
    static final class Certificate {
        private final SSLContext context;

        private Certificate(SSLContext context) {
            this.context = context;
        }

        static Certificate create(Path directory, String subjectAltName) throws Exception {
            Path file = directory.resolve("smtp-" + subjectAltName.replaceAll("[^a-z]", "") + ".p12");
            String password = "test-only";
            Process keytool = new ProcessBuilder(Path.of(System.getProperty("java.home"), "bin", "keytool").toString(),
                    "-genkeypair", "-alias", "smtp", "-keyalg", "EC", "-dname", "CN=fake-smtp", "-validity", "2",
                    "-ext", "san=" + subjectAltName, "-storetype", "PKCS12", "-keystore", file.toString(),
                    "-storepass", password).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
            if (!keytool.waitFor(60, TimeUnit.SECONDS) || keytool.exitValue() != 0) {
                throw new IllegalStateException("keytool failed");
            }
            KeyStore store = KeyStore.getInstance("PKCS12");
            try (InputStream in = Files.newInputStream(file)) {
                store.load(in, password.toCharArray());
            }
            KeyManagerFactory keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
            keys.init(store, password.toCharArray());
            KeyStore trusted = KeyStore.getInstance("PKCS12");
            trusted.load(null, null);
            trusted.setCertificateEntry("smtp", store.getCertificate("smtp"));
            TrustManagerFactory trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            trust.init(trusted);
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(keys.getKeyManagers(), trust.getTrustManagers(), null);
            return new Certificate(context);
        }

        SSLSocketFactory trustingClient() {
            return context.getSocketFactory();
        }
    }
}
