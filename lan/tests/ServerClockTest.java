package game.bomberman.lan;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

public final class ServerClockTest
{
    /** Checks that time spent building the arena cannot consume the next round's ticks.
     * @param args unused
     * @throws Exception if the test host cannot run
     */
    public static void main(String[] args) throws Exception
    {
        String script = "var count = 0; var generation = 0;"
            + "function tick()\n{\n    count++;\n}\n"
            + "function command()\n{\n    count = 0;\n    generation++;\n}\n"
            + "function hostStatus()\n{\n    return String(count);\n}\n";
        ArenaServer server = new ArenaServer(name -> new ByteArrayInputStream(
            ("room.js".equals(name) ? script : "").getBytes(StandardCharsets.UTF_8)), 0);
        try
        {
            long released;
            synchronized (server)
            {
                Thread.sleep(700);
                server.control("{}");
                released = System.nanoTime();
            }
            Thread.sleep(200);
            int ticks = Integer.parseInt(server.status());
            long elapsed = System.nanoTime() - released;
            long expected = elapsed * 30 / TimeUnit.SECONDS.toNanos(1);
            if (ticks < 1 || ticks > expected + 2)
            {
                throw new AssertionError("Ran " + ticks + " ticks in " + TimeUnit.NANOSECONDS.toMillis(elapsed) + " ms");
            }
        }
        finally
        {
            server.stop();
        }
    }
}
