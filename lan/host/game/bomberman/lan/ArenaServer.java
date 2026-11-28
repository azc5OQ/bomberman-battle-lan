package game.bomberman.lan;

import fi.iki.elonen.NanoHTTPD;
import fi.iki.elonen.NanoWSD;
import fi.iki.elonen.NanoWSD.WebSocketFrame.CloseCode;
import org.mozilla.javascript.Context;
import org.mozilla.javascript.Function;
import org.mozilla.javascript.Script;
import org.mozilla.javascript.Scriptable;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.zip.Deflater;

public final class ArenaServer extends NanoWSD
{
    private static final long PING_INTERVAL = TimeUnit.SECONDS.toNanos(8);
    private static final int READ_TIMEOUT_MS = 25_000;
    private static final byte[] EMPTY_PING = new byte[0];
    private static final byte[] ALIVE = "{\"type\":\"alive\"}".getBytes(StandardCharsets.UTF_8);
    private static final byte[] REPLACED = "{\"type\":\"replaced\"}".getBytes(StandardCharsets.UTF_8);

    private static final long TICK_NANOS = TimeUnit.SECONDS.toNanos(1) / 30;

    public interface Assets
    {
        InputStream open(String name) throws IOException;
    }

    private final Assets assets;
    private final Object reloadLock = new Object();
    private Deflater snapshotDeflater;
    private byte[] compressionBuffer = new byte[0];
    private final Consumer<Boolean> occupancyChanged;
    private Scriptable room;
    private final List<Peer> peers = new ArrayList<>();
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private final Map<String, String> routes = new HashMap<>();
    private int nextId;
    private int ticks;
    private long nextTick;
    private double timedGeneration = Double.NaN;
    private boolean stopped;

    /** Loads the shared match rules and opens the LAN listener.
     * @param assets packaged game assets
     * @param port listening port, or zero for an available port
     * @throws IOException if the rules or listener cannot be opened
     */
    public ArenaServer(Assets assets, int port) throws IOException
    {
        this(assets, port, null);
    }

    /** Starts a room and reports when its first browser joins or its last one leaves.
     * @param assets packaged game assets
     * @param port listening port, or zero for an available port
     * @param occupancyChanged optional listener for room occupancy
     * @throws IOException if the rules or listener cannot be opened
     */
    public ArenaServer(Assets assets, int port, Consumer<Boolean> occupancyChanged) throws IOException
    {
        this(assets, port, occupancyChanged, new Script[0]);
    }

    /**
     * Opens the room using the rules compiled into the Android application.
     * @param assets packaged game assets
     * @param port listening port, or zero for an available port
     * @param occupancyChanged optional listener for room occupancy
     * @param compiledRules scripts in load order, or an empty array to load the source
     * @throws IOException if the rules or listener cannot be opened
     */
    public ArenaServer(Assets assets, int port, Consumer<Boolean> occupancyChanged, Script... compiledRules) throws IOException
    {
        super(port);
        this.assets = assets;
        this.occupancyChanged = occupancyChanged;
        Context cx = enter();
        try
        {
            if (compiledRules.length == 0)
            {
                room = loadRules(cx, null);
            }
            else
            {
                room = cx.initSafeStandardObjects();
                for (Script script : compiledRules)
                {
                    script.exec(cx, room);
                }
            }
        }
        finally
        {
            Context.exit();
        }
        routes.put("index.html", "text/html; charset=utf-8");
        routes.put("style.css", "text/css");
        routes.put("client.js", "application/javascript");
        routes.put("rules.js", "application/javascript");
        routes.put("render.js", "application/javascript");
        routes.put("sprites.json", "application/json");
        routes.put("blast.wav", "audio/wav");
        routes.put("pickup.wav", "audio/wav");
        routes.put("out.wav", "audio/wav");
        routes.put("victory.wav", "audio/wav");
        routes.put("round-start.wav", "audio/wav");
        for (String name : new String[]{"battle-music", "level-music", "level-music-2", "level-music-3",
            "pc-battle", "pc-stage-1", "pc-stage-2", "round-win", "round-draw", "round-clear", "round-out"})
        {
            routes.put(name + ".flac", "audio/flac");
        }
        for (String name : new String[]{"sprites", "players", "kick", "icon", "banner"})
        {
            routes.put(name + ".png", "image/png");
        }
        start(READ_TIMEOUT_MS, false);
        nextTick = System.nanoTime();
        timer.execute(this::step);
    }

    /** Tests the edited rules in a separate match before updating the active room.
     * @throws IOException if the edited source cannot be read
     * @throws org.mozilla.javascript.RhinoException if the edited rules fail to compile or run
     */
    public void reloadRules() throws IOException
    {
        synchronized (reloadLock)
        {
            Context cx = enter();
            try
            {
                Scriptable probe = cx.initSafeStandardObjects();
                Scriptable next = loadRules(cx, probe);
                cx.evaluateString(probe,
                    "config = settings({width:9, height:9, seats:2, balloons:1, ghosts:0});\n"
                        + "enterRoom(1, 'first', 'First'); enterRoom(2, 'second', 'Second');\n"
                        + "startRound(); readyTicks = 1; tick(); snapshot(true); snapshot(false);",
                    "reload check", 1, null);
                applyRules(cx, next);
            }
            finally
            {
                Context.exit();
            }
        }
    }

    private Scriptable loadRules(Context cx, Scriptable probe) throws IOException
    {
        if (!"Dalvik".equals(System.getProperty("java.vm.name")))
        {
            cx.setOptimizationLevel(1);
        }
        Scriptable next = cx.initSafeStandardObjects();
        for (String name : new String[]{"arena.js", "room.js"})
        {
            try (InputStreamReader reader = new InputStreamReader(assets.open(name), StandardCharsets.UTF_8))
            {
                Script script = cx.compileReader(reader, name, 1, null);
                script.exec(cx, next);
                if (probe != null)
                {
                    script.exec(cx, probe);
                }
            }
        }
        return next;
    }

    private synchronized void applyRules(Context cx, Scriptable next)
    {
        for (String key : new String[]{"members", "game", "phase", "generation", "layoutSeed", "serial", "clock", "adminKey", "setupPage", "setupFocus", "readyTicks", "roundNumber"})
        {
            if (room.has(key, room))
            {
                next.put(key, next, room.get(key, room));
            }
        }
        Object config = call(cx, next, "settings", room.get("config", room));
        next.put("config", next, config);
        call(cx, next, "chooseAdmin");
        if ("Lobby".equals(Context.toString(next.get("phase", next))))
        {
            call(cx, next, "rebuild");
        }
        room = next;
        for (Peer peer : peers)
        {
            peer.version = "";
        }
    }

    private static Context enter()
    {
        Context cx = Context.enter();
        cx.setOptimizationLevel(-1);
        cx.setLanguageVersion(Context.VERSION_ES6);
        return cx;
    }

    private Object call(String name, Object... args)
    {
        Context cx = enter();
        try
        {
            return call(cx, room, name, args);
        }
        finally
        {
            Context.exit();
        }
    }

    private static Object call(Context cx, Scriptable scope, String name, Object... args)
    {
        Function fn = (Function) scope.get(name, scope);
        return fn.call(cx, scope, scope, args);
    }

    private synchronized void step()
    {
        if (stopped)
        {
            return;
        }
        try
        {
            call("tick");
            if (++ticks % 2 != 0 || peers.isEmpty())
            {
                return;
            }
            String version = Context.toString(call("publish"));
            if (version.isEmpty())
            {
                return;
            }
            String phase = Context.toString(room.get("phase", room));
            byte[] full = null;
            byte[] small = null;
            byte[] compressedFull = null;
            byte[] compressedSmall = null;
            for (Peer peer : peers)
            {
                if (peer.replaced || peer.closing)
                {
                    continue;
                }
                boolean transition = !phase.equals(peer.phase);
                if (transition || !version.equals(peer.version))
                {
                    if (full == null)
                    {
                        full = Context.toString(call("snapshot", true)).getBytes(StandardCharsets.UTF_8);
                    }
                    if (peer.compressedSnapshots && compressedFull == null)
                    {
                        compressedFull = compressSnapshot(full);
                    }
                    if (!peer.outgoing.offerFull(peer.compressedSnapshots ? compressedFull : full, transition))
                    {
                        peer.closeSlowConnection();
                        continue;
                    }
                    peer.version = version;
                    peer.phase = phase;
                }
                else
                {
                    if (small == null)
                    {
                        small = Context.toString(call("snapshot", false)).getBytes(StandardCharsets.UTF_8);
                    }
                    if (peer.compressedSnapshots && compressedSmall == null)
                    {
                        compressedSmall = compressSnapshot(small);
                    }
                    peer.outgoing.update(peer.compressedSnapshots ? compressedSmall : small);
                }
            }
        }
        catch (RuntimeException ex)
        {
            ex.printStackTrace();
        }
        finally
        {
            long now = System.nanoTime();
            nextTick += TICK_NANOS;
            double generation = Context.toNumber(room.get("generation", room));
            if (generation != timedGeneration)
            {
                // The round clock starts after the arena is ready.
                timedGeneration = generation;
                nextTick = now + TICK_NANOS;
            }
            else if (now - nextTick > 3 * TICK_NANOS)
            {
                // Recover brief jitter and discard a long suspension.
                nextTick = now;
            }
            timer.schedule(this::step, Math.max(0, nextTick - now), TimeUnit.NANOSECONDS);
        }
    }

    /** Returns the current host controls and room status.
     * @return JSON for the native host screen
     */
    public synchronized String status()
    {
        return Context.toString(call("hostStatus"));
    }

    /** Applies a command from the local native host.
     * @param message serialized host command
     */
    public synchronized void control(String message)
    {
        call("command", 0, true, message);
    }

    /** Lists addresses that friends can open on the same network.
     * @return HTTP addresses for active IPv4 interfaces
     */
    public List<String> addresses()
    {
        List<String> result = new ArrayList<>();
        try
        {
            for (NetworkInterface network : Collections.list(NetworkInterface.getNetworkInterfaces()))
            {
                if (!network.isUp() || network.isLoopback())
                {
                    continue;
                }
                for (InetAddress address : Collections.list(network.getInetAddresses()))
                {
                    if (address instanceof Inet4Address && !address.isLoopbackAddress() && !address.isLinkLocalAddress())
                    {
                        String url = httpUrl(address.getHostAddress(), getListeningPort());
                        if (network.getName().startsWith("wlan") || network.getName().startsWith("ap"))
                        {
                            result.add(0, url);
                        }
                        else
                        {
                            result.add(url);
                        }
                    }
                }
            }
        }
        catch (IOException ex)
        {
            ex.printStackTrace();
        }
        return result;
    }

    /**
     * Formats a browser link for the running room.
     * @param host IPv4 address or host name
     * @param port actual listening port
     * @return the complete join link
     */
    static String httpUrl(String host, int port)
    {
        return "http://" + host + (port == 80 ? "" : ":" + port) + "/";
    }

    @Override
    protected Response serveHttp(IHTTPSession session)
    {
        String path = session.getUri();
        String loopbackHost = "127.0.0.1:" + getListeningPort();
        String host = session.getHeaders().get("host");
        boolean localHost = loopbackHost.equals(host) || (getListeningPort() == 80 && "127.0.0.1".equals(host));
        if ("/host".equals(path) && "127.0.0.1".equals(session.getRemoteIpAddress()) && localHost)
        {
            Response response = newFixedLengthResponse(Response.Status.REDIRECT, "text/plain", "Opening host controls");
            response.addHeader("Location", "/");
            response.addHeader("Cache-Control", "no-store");
            return response;
        }
        String name = "/".equals(path) ? "index.html" : path.substring(1);
        if (session.getMethod() != Method.GET || !routes.containsKey(name))
        {
            return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "File unavailable");
        }
        try
        {
            Response response = newChunkedResponse(Response.Status.OK, routes.get(name), assets.open("rules.js".equals(name) ? "arena.js" : "web/" + name));
            boolean bundledAudio = routes.get(name).startsWith("audio/") && session.getParameters().containsKey("audio");
            response.addHeader("Cache-Control", bundledAudio ? "public, max-age=31536000, immutable" : "no-cache");
            response.addHeader("X-Content-Type-Options", "nosniff");
            return response;
        }
        catch (IOException ex)
        {
            return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "File unavailable");
        }
    }

    @Override
    public Response serve(IHTTPSession session)
    {
        if (isWebsocketRequested(session))
        {
            String origin = session.getHeaders().get("origin");
            String host = session.getHeaders().get("host");
            String name = session.getParms().get("name");
            if (name == null || name.trim().isEmpty() || name.length() > 24 || name.codePoints().anyMatch(c -> Character.isISOControl(c) || Character.getType(c) == Character.FORMAT))
            {
                return newFixedLengthResponse(Response.Status.BAD_REQUEST, "text/plain", "Enter a player name");
            }
            if (!"/room".equals(session.getUri()) || origin != null && !origin.equals("http://" + host))
            {
                return newFixedLengthResponse(Response.Status.FORBIDDEN, "text/plain", "Invalid room");
            }
        }
        return super.serve(session);
    }

    @Override
    protected synchronized WebSocket openWebSocket(IHTTPSession session)
    {
        return new Peer(session, ++nextId);
    }

    /** Compresses one independent snapshot when it saves bytes.
     * @param plain snapshot encoded as UTF-8 JSON
     * @return the smaller payload
     */
    private byte[] compressSnapshot(byte[] plain)
    {
        if (plain.length < 512)
        {
            return plain;
        }
        if (snapshotDeflater == null)
        {
            snapshotDeflater = new Deflater(Deflater.BEST_SPEED);
        }
        if (compressionBuffer.length < plain.length)
        {
            compressionBuffer = new byte[Integer.highestOneBit(plain.length - 1) * 2];
        }
        snapshotDeflater.reset();
        snapshotDeflater.setInput(plain);
        snapshotDeflater.finish();
        int size = snapshotDeflater.deflate(compressionBuffer);
        return snapshotDeflater.finished() && size < plain.length ? Arrays.copyOf(compressionBuffer, size) : plain;
    }

    @Override
    public void stop()
    {
        synchronized (this)
        {
            stopped = true;
            if (snapshotDeflater != null)
            {
                snapshotDeflater.end();
                snapshotDeflater = null;
            }
        }
        timer.shutdownNow();
        super.stop();
    }

    static final class Outbox<T>
    {
        private final ArrayDeque<T> controls = new ArrayDeque<>(2);
        private final ArrayDeque<T> transitions = new ArrayDeque<>();
        private T baseline;
        private T update;

        synchronized void control(T message)
        {
            if (!controls.contains(message))
            {
                controls.addLast(message);
            }
            notify();
        }

        synchronized boolean offerFull(T message, boolean transition)
        {
            if (transition)
            {
                if (transitions.size() >= 16)
                {
                    return false;
                }
                transitions.addLast(message);
                baseline = null;
            }
            else
            {
                baseline = message;
            }
            update = null;
            notify();
            return true;
        }

        synchronized void update(T message)
        {
            update = message;
            notify();
        }

        synchronized T takeUntil(long deadline) throws InterruptedException
        {
            while (controls.isEmpty() && transitions.isEmpty() && baseline == null && update == null)
            {
                long remaining = deadline - System.nanoTime();
                if (remaining <= 0)
                {
                    return null;
                }
                TimeUnit.NANOSECONDS.timedWait(this, remaining);
            }
            if (!controls.isEmpty())
            {
                return controls.removeFirst();
            }
            if (!transitions.isEmpty())
            {
                return transitions.removeFirst();
            }
            if (baseline != null)
            {
                T message = baseline;
                baseline = null;
                return message;
            }
            T message = update;
            update = null;
            return message;
        }
    }

    private final class Peer extends WebSocket
    {
        final int id;
        final String key;
        final String playerName;
        final boolean browserHeartbeat;
        final boolean compressedSnapshots;
        final boolean compactInputs;
        final Outbox<byte[]> outgoing = new Outbox<>();
        Thread writer;
        String version = "";
        String phase = "";
        volatile boolean replaced;
        volatile long lastResponse = System.nanoTime();
        boolean closing;

        Peer(IHTTPSession session, int id)
        {
            super(session);
            this.id = id;
            playerName = session.getParms().get("name").trim();
            browserHeartbeat = "1".equals(session.getParms().get("heartbeat"));
            compressedSnapshots = "zlib1".equals(session.getParms().get("snapshots"));
            compactInputs = "1".equals(session.getParms().get("inputs"));
            String supplied = session.getParms().get("client");
            key = supplied != null && supplied.matches("[a-zA-Z0-9-]{16,80}") ? supplied : UUID.randomUUID().toString();
        }

        private void closeSlowConnection()
        {
            closing = true;
            writer.interrupt();
            new Thread(this::disconnect, "slow-peer-close").start();
        }

        private void disconnect()
        {
            try
            {
                close(CloseCode.GoingAway, "Connection closed", false);
            }
            catch (IOException ignored)
            {
            }
        }

        @Override
        protected void onOpen()
        {
            synchronized (ArenaServer.this)
            {
                writer = new Thread(() ->
                {
                    try
                    {
                        long nextPing = System.nanoTime() + PING_INTERVAL;
                        while (!Thread.currentThread().isInterrupted())
                        {
                            if (System.nanoTime() - nextPing >= 0)
                            {
                                if (System.nanoTime() - lastResponse >= TimeUnit.MILLISECONDS.toNanos(READ_TIMEOUT_MS))
                                {
                                    disconnect();
                                    return;
                                }
                                if (browserHeartbeat)
                                {
                                    send("{\"type\":\"ping\"}");
                                }
                                else
                                {
                                    ping(EMPTY_PING);
                                }
                                nextPing = System.nanoTime() + PING_INTERVAL;
                            }
                            byte[] message = outgoing.takeUntil(nextPing);
                            if (message == null)
                            {
                                continue;
                            }
                            // All text frames carry JSON objects. Compressed snapshots have a zlib header.
                            WebSocketFrame.OpCode opcode = message[0] == '{' ? WebSocketFrame.OpCode.Text : WebSocketFrame.OpCode.Binary;
                            sendFrame(new WebSocketFrame(opcode, true, message));
                            if (replaced && message == REPLACED)
                            {
                                disconnect();
                                return;
                            }
                        }
                    }
                    catch (InterruptedException ex)
                    {
                        Thread.currentThread().interrupt();
                    }
                    catch (IOException ex)
                    {
                        disconnect();
                    }
                }, "arena-client-" + id);
                writer.setDaemon(true);
                writer.start();
                for (Peer previous : peers)
                {
                    if (previous.key.equals(key) && !previous.replaced)
                    {
                        previous.replaced = true;
                        previous.outgoing.control(REPLACED);
                    }
                }
                call("enterRoom", id, key, playerName);
                peers.add(this);
                if (!stopped && peers.size() == 1 && occupancyChanged != null)
                {
                    occupancyChanged.accept(true);
                }
                String hello = "{\"type\":\"hello\",\"id\":" + id + ",\"heartbeat\":" + browserHeartbeat
                    + (compactInputs ? ",\"inputs\":1" : "") + "}";
                outgoing.control(hello.getBytes(StandardCharsets.UTF_8));
            }
        }

        @Override
        protected void onClose(CloseCode code, String reason, boolean remote)
        {
            synchronized (ArenaServer.this)
            {
                if (writer != null)
                {
                    writer.interrupt();
                }
                if (peers.remove(this))
                {
                    call("leaveRoom", id);
                    if (peers.isEmpty() && occupancyChanged != null)
                    {
                        occupancyChanged.accept(false);
                    }
                }
            }
        }

        @Override
        protected void onMessage(WebSocketFrame frame)
        {
            if (compactInputs && frame.getOpCode() == WebSocketFrame.OpCode.Binary)
            {
                CompactInput input = CompactInput.decode(frame.getBinaryPayload());
                if (input != null)
                {
                    lastResponse = System.nanoTime();
                    synchronized (ArenaServer.this)
                    {
                        if (!replaced)
                        {
                            call("playInput", id, input.type, input.direction, (double) input.sequence, (double) input.generation);
                        }
                    }
                }
                return;
            }
            String body = frame.getTextPayload();
            if (body == null || body.length() > 4096)
            {
                disconnect();
                return;
            }
            lastResponse = System.nanoTime();
            if (browserHeartbeat && "{\"type\":\"pong\"}".equals(body))
            {
                return;
            }
            if (browserHeartbeat && "{\"type\":\"probe\"}".equals(body))
            {
                outgoing.control(ALIVE);
                return;
            }
            synchronized (ArenaServer.this)
            {
                try
                {
                    if (!replaced)
                    {
                        call("command", id, false, body);
                    }
                }
                catch (RuntimeException ignored)
                {
                }
            }
        }

        @Override
        protected void onPong(WebSocketFrame frame)
        {
            if (!browserHeartbeat)
            {
                lastResponse = System.nanoTime();
            }
        }

        @Override
        protected void onException(IOException exception)
        {
        }
    }
}
