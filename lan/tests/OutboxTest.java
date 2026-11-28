package game.bomberman.lan;

public final class OutboxTest
{
    private static void expect(String expected, String actual)
    {
        if (!expected.equals(actual))
        {
            throw new AssertionError("Expected " + expected + " but received " + actual);
        }
    }

    public static void main(String[] args) throws InterruptedException
    {
        ArenaServer.Outbox<String> outbox = new ArenaServer.Outbox<>();
        outbox.control("hello");
        outbox.offerFull("lobby", true);
        outbox.update("old lobby");
        outbox.offerFull("countdown", true);
        outbox.offerFull("playing", true);
        for (int revision = 0; revision < 100; revision++)
        {
            if (!outbox.offerFull("map " + revision, false))
            {
                throw new AssertionError("A newer map must supersede an unsent map");
            }
            for (int tick = 0; tick < 30; tick++)
            {
                outbox.update("tick " + revision + "/" + tick);
            }
        }
        long now = System.nanoTime();
        expect("hello", outbox.takeUntil(now));
        expect("lobby", outbox.takeUntil(now));
        expect("countdown", outbox.takeUntil(now));
        expect("playing", outbox.takeUntil(now));
        expect("map 99", outbox.takeUntil(now));
        expect("tick 99/29", outbox.takeUntil(now));
        if (outbox.takeUntil(now) != null)
        {
            throw new AssertionError("An idle writer must wake at the heartbeat deadline");
        }
        for (int phase = 0; phase < 16; phase++)
        {
            outbox.offerFull("round " + phase, true);
        }
        if (outbox.offerFull("excess", true))
        {
            throw new AssertionError("A stalled connection must have a bounded queue");
        }
        outbox.control("replaced");
        expect("replaced", outbox.takeUntil(now));
    }
}
