package game.bomberman.lan;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public final class LivenessTest
{
    private static final class Browser implements WebSocket.Listener
    {
        final CountDownLatch disconnected = new CountDownLatch(1);
        final AtomicInteger pings = new AtomicInteger();
        final CompletableFuture<byte[]> sharedState = new CompletableFuture<>();
        final boolean responsive;
        private final StringBuilder message = new StringBuilder();

        Browser(boolean responsive)
        {
            this.responsive = responsive;
        }

        @Override
        public CompletionStage<?> onText(WebSocket socket, CharSequence data, boolean last)
        {
            message.append(data);
            if (last)
            {
                if (!sharedState.isDone() && message.indexOf("\"cells\":") >= 0 && message.indexOf("\"Stalled☃\"") >= 0)
                {
                    sharedState.complete(message.toString().getBytes(StandardCharsets.UTF_8));
                }
                if ("{\"type\":\"ping\"}".contentEquals(message))
                {
                    pings.incrementAndGet();
                    if (responsive)
                    {
                        socket.sendText("{\"type\":\"pong\"}", true);
                    }
                }
                message.setLength(0);
            }
            socket.request(1);
            return null;
        }

        @Override
        public CompletionStage<?> onClose(WebSocket socket, int status, String reason)
        {
            disconnected.countDown();
            return null;
        }

        @Override
        public void onError(WebSocket socket, Throwable error)
        {
            disconnected.countDown();
        }
    }

    public static void main(String[] args) throws Exception
    {
        CountDownLatch empty = new CountDownLatch(1);
        ArenaServer server = new ArenaServer(name -> Files.newInputStream(Path.of("assets", name)), 0, occupied ->
        {
            if (!occupied)
            {
                empty.countDown();
            }
        });
        try
        {
            String base = "ws://127.0.0.1:" + server.getListeningPort() + "/room?heartbeat=1&name=";
            HttpClient client = HttpClient.newHttpClient();
            Browser quiet = new Browser(true);
            Browser stalled = new Browser(false);
            WebSocket healthy = client.newWebSocketBuilder().buildAsync(URI.create(base + "Quiet"), quiet).join();
            WebSocket silent = client.newWebSocketBuilder().buildAsync(URI.create(base + "Stalled%E2%98%83"), stalled).join();
            if (!Arrays.equals(quiet.sharedState.get(10, TimeUnit.SECONDS), stalled.sharedState.get(10, TimeUnit.SECONDS)))
            {
                throw new AssertionError("Both browsers must receive the same UTF-8 text snapshot");
            }
            if (!stalled.disconnected.await(38, TimeUnit.SECONDS))
            {
                throw new AssertionError("The stalled browser kept its connection");
            }
            if (quiet.pings.get() < 2 || stalled.pings.get() < 2 || quiet.disconnected.getCount() == 0
                || empty.getCount() == 0 || !server.status().contains("\"joined\":1"))
            {
                throw new AssertionError("Only the responsive browser should remain online");
            }
            silent.abort();
            healthy.sendClose(WebSocket.NORMAL_CLOSURE, "Done").join();
            if (!empty.await(5, TimeUnit.SECONDS))
            {
                throw new AssertionError("The last browser left without clearing room occupancy");
            }
        }
        finally
        {
            server.stop();
        }
    }
}
