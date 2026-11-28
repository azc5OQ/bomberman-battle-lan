package game.bomberman.lan;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Predicate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class RulesReloadTest
{
    private static final Pattern TIME = Pattern.compile("\"time\":([0-9.]+)");
    private static final Pattern GENERATION = Pattern.compile("\"generation\":([0-9]+)");
    private static final Pattern PLAYER_X = Pattern.compile("\"players\":\\[\\[0,([0-9.]+)");

    private static double value(String packet, Pattern field)
    {
        Matcher match = field.matcher(packet);
        if (!match.find())
        {
            throw new AssertionError("Missing " + field);
        }
        return Double.parseDouble(match.group(1));
    }

    private static final class Browser implements WebSocket.Listener
    {
        final BlockingQueue<String> packets = new LinkedBlockingQueue<>();
        final StringBuilder message = new StringBuilder();
        final AtomicInteger hellos = new AtomicInteger();

        @Override
        public CompletionStage<?> onText(WebSocket socket, CharSequence part, boolean last)
        {
            message.append(part);
            if (last)
            {
                String packet = message.toString();
                if (packet.contains("\"type\":\"state\""))
                {
                    packets.offer(packet);
                }
                else if (packet.contains("\"type\":\"hello\""))
                {
                    hellos.incrementAndGet();
                }
                message.setLength(0);
            }
            socket.request(1);
            return null;
        }

        String await(Predicate<String> accept) throws InterruptedException
        {
            long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(8);
            while (true)
            {
                String packet = packets.poll(Math.max(0, end - System.nanoTime()), TimeUnit.NANOSECONDS);
                if (packet == null)
                {
                    throw new AssertionError("Timed out waiting for a matching room update");
                }
                if (accept.test(packet))
                {
                    return packet;
                }
            }
        }
    }

    /** Checks that a failed desktop rules edit leaves two connected players in the same live round.
     * @param args unused
     * @throws Exception if the private host or connections fail
     */
    public static void main(String[] args) throws Exception
    {
        AtomicInteger edition = new AtomicInteger();
        CountDownLatch reading = new CountDownLatch(1);
        CountDownLatch resume = new CountDownLatch(1);
        ExecutorService watcher = Executors.newSingleThreadExecutor();
        ArenaServer server = new ArenaServer(name ->
        {
            String source = Files.readString(Path.of("assets", name));
            if (edition.get() == 1 && name.equals("arena.js"))
            {
                reading.countDown();
                try
                {
                    if (!resume.await(12, TimeUnit.SECONDS))
                    {
                        throw new IOException("Candidate read timed out");
                    }
                }
                catch (InterruptedException ex)
                {
                    Thread.currentThread().interrupt();
                    throw new IOException(ex);
                }
                source += "\nvar originalAdvance = advance;\nadvance = function(g, dt)\n{\n"
                    + "    if (g.players.length === 2 && g.players.every(function(p)\n    {\n        return p.alive;\n    }))\n"
                    + "    {\n        missingContactHelper();\n    }\n    originalAdvance(g, dt);\n};";
            }
            if (edition.get() == 2 && name.equals("room.js"))
            {
                source += "\nfunction hostStatus()\n{\n    return 'edited';\n}";
            }
            return new ByteArrayInputStream(source.getBytes(StandardCharsets.UTF_8));
        }, 0);
        try
        {
            server.control("{\"type\":\"settings\",\"config\":{\"seats\":2,\"density\":0,\"balloons\":0,\"ghosts\":0}}");
            HttpClient client = HttpClient.newHttpClient();
            String url = "ws://127.0.0.1:" + server.getListeningPort() + "/room?name=";
            Browser first = new Browser();
            Browser second = new Browser();
            WebSocket bomber = client.newWebSocketBuilder().buildAsync(URI.create(url + "First"), first).join();
            WebSocket friend = client.newWebSocketBuilder().buildAsync(URI.create(url + "Second"), second).join();
            first.await(p -> p.contains("\"Second\""));
            bomber.sendText("{\"type\":\"color\",\"color\":12}", true).join();
            first.await(p -> p.contains(",0,true,12,"));
            server.control("{\"type\":\"start\"}");
            first.await(p -> p.contains("\"phase\":\"Playing\""));
            bomber.sendText("{\"type\":\"move\",\"dir\":2}", true).join();
            String moving = first.await(p -> value(p, PLAYER_X) > 1.25);
            bomber.sendText("{\"type\":\"move\",\"dir\":0}", true).join();
            String before = first.await(p -> value(p, TIME) > value(moving, TIME) + 0.2);
            double time = value(before, TIME);
            double x = value(before, PLAYER_X);
            double generation = value(before, GENERATION);
            edition.set(1);
            Future<?> attempt = watcher.submit(() ->
            {
                server.reloadRules();
                return null;
            });
            if (!reading.await(5, TimeUnit.SECONDS))
            {
                throw new AssertionError("The watcher did not start reading");
            }
            first.await(p -> value(p, TIME) > time + 0.25);
            resume.countDown();
            try
            {
                attempt.get(8, TimeUnit.SECONDS);
                throw new AssertionError("The invalid edit was accepted");
            }
            catch (ExecutionException ex)
            {
                if (!ex.getCause().toString().contains("missingContactHelper"))
                {
                    throw ex;
                }
            }
            String after = second.await(p -> value(p, TIME) > time + 0.5);
            if (!server.status().contains("\"joined\":2") || value(after, PLAYER_X) != x)
            {
                throw new AssertionError("The rejected edit disturbed the live players");
            }
            edition.set(2);
            server.reloadRules();
            String accepted = first.await(p -> p.contains("\"config\"") && p.contains(",0,true,12,") && value(p, TIME) >= value(after, TIME));
            if (!server.status().equals("edited") || value(accepted, PLAYER_X) != x
                || value(accepted, GENERATION) != generation || first.hellos.get() != 1 || second.hellos.get() != 1)
            {
                throw new AssertionError("The corrected edit lost the running round or its connections");
            }
            second.await(p -> value(p, TIME) > value(accepted, TIME) + 0.1);
            bomber.sendClose(WebSocket.NORMAL_CLOSURE, "Done").join();
            friend.sendClose(WebSocket.NORMAL_CLOSURE, "Done").join();
        }
        finally
        {
            resume.countDown();
            watcher.shutdownNow();
            server.stop();
        }
    }
}
