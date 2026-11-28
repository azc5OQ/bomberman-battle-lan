package game.bomberman.lan;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.Binder;
import android.os.IBinder;
import android.os.PowerManager;

public final class HostService extends Service
{
    final class LocalBinder extends Binder
    {
        HostService service()
        {
            return HostService.this;
        }
    }

    private final LocalBinder binder = new LocalBinder();
    volatile ArenaServer server;
    volatile String error;
    volatile boolean opening;
    private boolean closed;
    private PowerManager.WakeLock roomLock;
    private RoomPower currentPower;

    private final class RoomPower implements java.util.function.Consumer<Boolean>
    {
        boolean occupied;

        @Override
        public void accept(Boolean active)
        {
            synchronized (HostService.this)
            {
                occupied = active;
                if (currentPower == this)
                {
                    keepRoomAwake(active);
                }
            }
        }
    }

    @Override
    public void onCreate()
    {
        super.onCreate();
        roomLock = getSystemService(PowerManager.class).newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK, "BombermanLAN:Room");
        roomLock.setReferenceCounted(false);
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("arena", "LAN room", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, HostActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(this, "arena")
            .setSmallIcon(R.drawable.bomber).setContentTitle("Bomberman LAN")
            .setContentText("Hosting your local arena").setContentIntent(open).setOngoing(true).build();
        startForeground(1, notification);
        selectPort(preferredPort());
    }

    /** Returns the saved port, or zero for automatic selection. */
    int preferredPort()
    {
        return getSharedPreferences("hosting", MODE_PRIVATE).getInt("port", 0);
    }

    /**
     * Switches rooms only after the new listener opens successfully.
     * @param requested port to use, or zero for automatic selection
     */
    synchronized void selectPort(int requested)
    {
        if (closed || opening || requested < 0 || requested > 65535)
        {
            return;
        }
        opening = true;
        error = null;
        ArenaServer old = server;
        new Thread(() ->
        {
            RoomPower power = new RoomPower();
            ArenaServer candidate = null;
            boolean installed = false;
            try
            {
                int[] ports = requested == 0 ? new int[]{80, 8080, 0} : new int[]{requested};
                for (int port : ports)
                {
                    if (old != null && old.getListeningPort() == port)
                    {
                        candidate = old;
                        break;
                    }
                    try
                    {
                        candidate = openRoom(port, power);
                        break;
                    }
                    catch (java.net.SocketException unavailable)
                    {
                        if (requested != 0 || port == 0)
                        {
                            throw unavailable;
                        }
                    }
                }
                if (candidate == null)
                {
                    throw new java.io.IOException("No port available");
                }
                if (candidate != old)
                {
                    int soundtrack = getSharedPreferences("hosting", MODE_PRIVATE).getInt("soundtrack", 0);
                    candidate.control("{\"type\":\"music\",\"music\":" + soundtrack + "}");
                }
                synchronized (this)
                {
                    if (closed)
                    {
                        return;
                    }
                    if (candidate != old)
                    {
                        server = candidate;
                        installed = true;
                        currentPower = power;
                        keepRoomAwake(power.occupied);
                    }
                    getSharedPreferences("hosting", MODE_PRIVATE).edit().putInt("port", requested).apply();
                }
                if (old != null && old != candidate)
                {
                    old.stop();
                }
            }
            catch (Exception ex)
            {
                error = requested == 0 ? "Could not open a room. Choose a server port."
                    : "Port " + requested + " is unavailable. Choose another port.";
                android.util.Log.w("BombermanLAN", "Could not start room", ex);
            }
            finally
            {
                if (!installed && candidate != null && candidate != old)
                {
                    candidate.stop();
                }
                opening = false;
            }
        }, "arena-start").start();
    }

    /**
     * Starts the packaged rules on the requested port.
     * @param port listening port, or zero for an available port
     * @param power tracks the browsers connected to this listener
     * @return the running room
     * @throws java.io.IOException if the listener cannot open
     */
    private ArenaServer openRoom(int port, RoomPower power) throws java.io.IOException
    {
        return new ArenaServer(getAssets()::open, port, power,
            new game.bomberman.lan.rules.arena(), new game.bomberman.lan.rules.room());
    }

    private synchronized void keepRoomAwake(boolean occupied)
    {
        if (occupied && !closed)
        {
            if (!roomLock.isHeld())
            {
                roomLock.acquire();
            }
        }
        else if (roomLock.isHeld())
        {
            roomLock.release();
        }
    }

    /**
     * Selects music for this room and remembers the phone's choice for its next session.
     * @param track index in the room's soundtrack list
     */
    void setSoundtrack(int track)
    {
        ArenaServer host = server;
        if (host != null)
        {
            host.control("{\"type\":\"music\",\"music\":" + track + "}");
            getSharedPreferences("hosting", MODE_PRIVATE).edit().putInt("soundtrack", track).apply();
        }
    }

    @Override
    public IBinder onBind(Intent intent)
    {
        return binder;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId)
    {
        return START_NOT_STICKY;
    }

    @Override
    public synchronized void onDestroy()
    {
        closed = true;
        keepRoomAwake(false);
        ArenaServer active = server;
        server = null;
        if (active != null)
        {
            new Thread(active::stop, "arena-stop").start();
        }
        super.onDestroy();
    }
}
