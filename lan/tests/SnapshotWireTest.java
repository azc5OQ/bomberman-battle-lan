package game.bomberman.lan;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.zip.InflaterInputStream;

public final class SnapshotWireTest
{
    private record Message(boolean binary, String json)
    {
    }

    private static final class Receiver implements WebSocket.Listener
    {
        final BlockingQueue<Message> received = new LinkedBlockingQueue<>();
        final ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        final StringBuilder text = new StringBuilder();

        @Override
        public CompletionStage<?> onText(WebSocket socket, CharSequence data, boolean last)
        {
            text.append(data);
            if (last)
            {
                received.add(new Message(false, text.toString()));
                text.setLength(0);
            }
            socket.request(1);
            return null;
        }

        @Override
        public CompletionStage<?> onBinary(WebSocket socket, ByteBuffer data, boolean last)
        {
            byte[] chunk = new byte[data.remaining()];
            data.get(chunk);
            bytes.writeBytes(chunk);
            if (last)
            {
                try (InflaterInputStream input = new InflaterInputStream(new ByteArrayInputStream(bytes.toByteArray())))
                {
                    received.add(new Message(true, new String(input.readAllBytes(), StandardCharsets.UTF_8)));
                }
                catch (java.io.IOException ex)
                {
                    throw new AssertionError("Invalid zlib snapshot", ex);
                }
                bytes.reset();
            }
            socket.request(1);
            return null;
        }

        void expect(String json, boolean binary) throws InterruptedException
        {
            Message actual = received.poll(5, TimeUnit.SECONDS);
            if (!new Message(binary, json).equals(actual))
            {
                throw new AssertionError("Unexpected frame for " + json.length() + " bytes: " + actual);
            }
        }
    }

    /** Checks negotiated and legacy frame types and payloads on either side of the size threshold.
     * @param args unused
     * @throws Exception if an exchange fails
     */
    public static void main(String[] args) throws Exception
    {
        String script = """
            var generation = 0;
            var phase = "Playing";
            var json = "{}";
            var dirty = false;
            function tick()
            {
            }
            function enterRoom()
            {
            }
            function leaveRoom()
            {
            }
            function command(id, host, message)
            {
                json = message;
                dirty = true;
            }
            function publish()
            {
                if (!dirty)
                {
                    return "";
                }
                dirty = false;
                return "1";
            }
            function snapshot()
            {
                return json;
            }
            """;
        ArenaServer server = new ArenaServer(name -> new ByteArrayInputStream(
            ("room.js".equals(name) ? script : "").getBytes(StandardCharsets.UTF_8)), 0);
        try
        {
            String url = "ws://127.0.0.1:" + server.getListeningPort() + "/room?name=";
            HttpClient client = HttpClient.newHttpClient();
            Receiver modern = new Receiver();
            Receiver legacy = new Receiver();
            WebSocket first = client.newWebSocketBuilder().buildAsync(URI.create(url + "One&snapshots=zlib1"), modern).join();
            WebSocket second = client.newWebSocketBuilder().buildAsync(URI.create(url + "Two"), legacy).join();
            modern.expect("{\"type\":\"hello\",\"id\":1,\"heartbeat\":false}", false);
            legacy.expect("{\"type\":\"hello\",\"id\":2,\"heartbeat\":false}", false);
            for (int size : new int[]{511, 512, 8192, 300, 600})
            {
                String shell = "{\"type\":\"state\",\"name\":\"Mária\",\"data\":\"\"}";
                int padding = size - shell.getBytes(StandardCharsets.UTF_8).length;
                String json = shell.substring(0, shell.length() - 2) + "x".repeat(padding) + "\"}";
                server.control(json);
                modern.expect(json, size >= 512);
                legacy.expect(json, false);
            }
            first.sendClose(WebSocket.NORMAL_CLOSURE, "Done").join();
            second.sendClose(WebSocket.NORMAL_CLOSURE, "Done").join();
        }
        finally
        {
            server.stop();
        }
    }
}
