package game.bomberman.lan;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.net.BindException;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.attribute.FileTime;
import java.util.ArrayDeque;
import java.util.Locale;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public final class Desktop
{
    /** Runs the same room server on a desktop JVM.
     * @param args optional HTTP port, asset directory and initial player limit
     * @throws Exception if startup fails
     */
    public static void main(String[] args) throws Exception
    {
        boolean autoPort = args.length == 0 || "auto".equals(args[0]);
        int port = autoPort ? 80 : Integer.parseInt(args[0]);
        Path assets = args.length > 1 ? Paths.get(args[1]).toAbsolutePath() : null;
        ArenaServer.Assets files = name ->
        {
            if (assets != null)
            {
                return Files.newInputStream(assets.resolve(name));
            }
            InputStream stream = Desktop.class.getClassLoader().getResourceAsStream(name);
            if (stream == null)
            {
                throw new FileNotFoundException(name);
            }
            return stream;
        };
        ArenaServer server;
        try
        {
            server = openRoom(files, port, autoPort);
        }
        catch (BindException ex)
        {
            System.err.println("Could not open port " + port + " (" + ex.getMessage() + "). Choose another port or launch without a port.");
            System.exit(1);
            return;
        }
        if (args.length > 2)
        {
            int seats = Integer.parseInt(args[2]);
            server.control("{\"type\":\"settings\",\"config\":{\"seats\":" + seats + "}}");
        }
        String localUrl = ArenaServer.httpUrl("127.0.0.1", server.getListeningPort());
        System.out.println("Play on this computer: " + localUrl);
        System.out.println("Host controls: " + localUrl + "host");
        printJoinLinks(server);
        System.out.println("Keep this window open while playing. Press Ctrl+C to stop the host.");
        if (assets != null)
        {
            FileTime[] modified = new FileTime[]{Files.getLastModifiedTime(assets.resolve("arena.js")), Files.getLastModifiedTime(assets.resolve("room.js"))};
            Executors.newSingleThreadScheduledExecutor().scheduleWithFixedDelay(() ->
            {
                try
                {
                    FileTime rules = Files.getLastModifiedTime(assets.resolve("arena.js"));
                    FileTime room = Files.getLastModifiedTime(assets.resolve("room.js"));
                    if (!rules.equals(modified[0]) || !room.equals(modified[1]))
                    {
                        server.reloadRules();
                        modified[0] = rules;
                        modified[1] = room;
                    }
                }
                catch (Exception ex)
                {
                    ex.printStackTrace();
                }
            }, 2, 2, TimeUnit.SECONDS);
        }
        Runtime.getRuntime().addShutdownHook(new Thread(server::stop));
    }

    /**
     * Lists each join link with its network adapter and puts known Wi-Fi links first.
     * @param server room whose listener supplies the addresses
     */
    private static void printJoinLinks(ArenaServer server)
    {
        ArrayDeque<String> links = new ArrayDeque<>();
        for (String url : server.addresses())
        {
            String entry = "  " + url;
            try
            {
                InetAddress ip = InetAddress.getByName(URI.create(url).getHost());
                NetworkInterface network = NetworkInterface.getByInetAddress(ip);
                if (network != null)
                {
                    String label = network.getDisplayName() == null ? network.getName() : network.getDisplayName();
                    entry += "  (" + label + ")";
                    String name = (network.getName() + " " + label).toLowerCase(Locale.ROOT);
                    if (!network.isVirtual() && !name.contains("virtual") &&
                        (name.startsWith("wl") || name.contains("wi-fi") || name.contains("wifi") || name.contains("wireless")))
                    {
                        links.addFirst(entry);
                        continue;
                    }
                }
            }
            catch (IOException ignored)
            {
                // The adapter can disconnect after the server lists its address.
            }
            links.addLast(entry);
        }
        System.out.println("Join on Wi-Fi:");
        if (links.isEmpty())
        {
            System.out.println("  Connect this computer to the network, then relaunch the host.");
        }
        links.forEach(System.out::println);
    }

    /**
     * Starts the room on the preferred port or an available port in automatic mode.
     * @param files game rules and browser assets
     * @param port preferred listening port
     * @param autoPort whether the host can choose another port
     * @return the running room server
     * @throws IOException if opening the listener or loading the room fails
     */
    private static ArenaServer openRoom(ArenaServer.Assets files, int port, boolean autoPort) throws IOException
    {
        if (autoPort)
        {
            for (int preferred : new int[]{80, 8088})
            {
                try
                {
                    return new ArenaServer(files, preferred);
                }
                catch (BindException ex)
                {
                    System.out.println("Port " + preferred + " is unavailable. Trying another port.");
                }
            }
            return new ArenaServer(files, 0);
        }
        return new ArenaServer(files, port);
    }
}
