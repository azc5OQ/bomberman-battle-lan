package game.bomberman.lan;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.util.TypedValue;
import android.view.View;
import android.view.ViewGroup;
import android.widget.*;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.InputStream;
import java.util.List;

public final class HostActivity extends Activity
{
    private static final int MENU_GREEN = Color.rgb(0, 97, 0);
    private static final int PANEL = Color.rgb(0, 75, 7);
    private static final int FRAME = Color.rgb(146, 146, 0);
    private static final int PAPER = Color.rgb(255, 247, 219);
    private static final int GOLD = Color.rgb(255, 207, 85);
    private static final int MUTED = Color.rgb(225, 237, 191);
    private final Handler handler = new Handler();
    private Typeface gameFont;
    private HostService service;
    private boolean bound;
    private JSONObject state;
    private TextView address;
    private TextView facts;
    private TextView phase;
    private Button play;
    private Button copy;
    private Button soundtrack;
    private Button portSetting;
    private TextView portError;
    private String primary = "";
    private long lastNetwork;
    private int lastPort = -1;
    private final Runnable refresh = new Runnable()
    {
        @Override
        public void run()
        {
            update();
            handler.postDelayed(this, 500);
        }
    };
    private final ServiceConnection connection = new ServiceConnection()
    {
        @Override
        public void onServiceConnected(ComponentName name, IBinder binder)
        {
            service = ((HostService.LocalBinder) binder).service();
            update();
        }

        @Override
        public void onServiceDisconnected(ComponentName name)
        {
            service = null;
            update();
        }
    };

    @Override
    public void onCreate(Bundle saved)
    {
        super.onCreate(saved);
        gameFont = getResources().getFont(R.font.game);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(MENU_GREEN);
        LinearLayout body = column();
        body.setPadding(dp(22), dp(20), dp(22), dp(22));
        scroll.addView(body);
        scroll.setOnApplyWindowInsetsListener((v, insets) ->
        {
            v.setPadding(0, insets.getSystemWindowInsetTop(), 0, insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(scroll);
        TextView title = label("Bomberman", 30, GOLD);
        title.setMaxLines(1);
        title.setAutoSizeTextTypeUniformWithConfiguration(14, 30, 1, TypedValue.COMPLEX_UNIT_SP);
        body.addView(title);
        body.addView(label("LAN host", 16, PAPER));
        ImageView art = new ImageView(this);
        try (InputStream input = getAssets().open("web/banner.png"))
        {
            Bitmap bitmap = BitmapFactory.decodeStream(input);
            android.graphics.drawable.BitmapDrawable drawable = new android.graphics.drawable.BitmapDrawable(getResources(), bitmap);
            drawable.setFilterBitmap(false);
            art.setImageDrawable(drawable);
        }
        catch (Exception ignored)
        {
        }
        art.setScaleType(ImageView.ScaleType.CENTER_CROP);
        body.addView(art, new LinearLayout.LayoutParams(-1, dp(124)));
        LinearLayout network = card(body);
        network.addView(label("Join over Wi-Fi", 14, GOLD));
        address = label("Starting server", 13, PAPER);
        address.setTextIsSelectable(true);
        address.setTextDirection(View.TEXT_DIRECTION_LTR);
        network.addView(address);
        copy = button(network, "Copy join link", v ->
        {
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Bomberman", primary));
            showFeedback(copy, "Link copied");
        });
        LinearLayout match = card(body);
        phase = label("Lobby", 20, PAPER);
        facts = label("", 13, MUTED);
        match.addView(phase);
        match.addView(facts);
        match.addView(label("Server settings", 14, GOLD));
        portSetting = button(match, "Server port", v -> choosePort());
        portSetting.setEnabled(false);
        portError = label("", 13, GOLD);
        portError.setVisibility(View.GONE);
        portError.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        match.addView(portError);
        soundtrack = button(match, "Soundtrack", v -> chooseSoundtrack());
        soundtrack.setEnabled(false);
        play = button(body, "Play on this phone", v ->
        {
            ArenaServer host = server();
            if (host != null)
            {
                String url = ArenaServer.httpUrl("127.0.0.1", host.getListeningPort());
                try
                {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                }
                catch (android.content.ActivityNotFoundException ex)
                {
                    showFeedback(play, "Open the link in a browser");
                }
            }
        });
        play.setTextColor(Color.rgb(32, 32, 0));
        play.setBackgroundTintList(android.content.res.ColorStateList.valueOf(GOLD));
        button(body, "Stop hosting", v ->
        {
            stopService(new Intent(this, HostService.class));
            finish();
        });
        Intent intent = new Intent(this, HostService.class);
        startForegroundService(intent);
        bound = bindService(intent, connection, Context.BIND_AUTO_CREATE);
    }

    private ArenaServer server()
    {
        return service == null ? null : service.server;
    }

    /** Opens the port setting for the phone's LAN server. */
    private void choosePort()
    {
        HostService active = service;
        if (active == null || active.opening)
        {
            return;
        }
        LinearLayout form = column();
        form.setPadding(dp(20), dp(12), dp(20), dp(8));
        form.addView(label("Leave empty to try port 80 first. Changing ports starts a new room.", 13, PAPER));
        EditText field = new EditText(this);
        field.setSingleLine(true);
        field.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
        field.setTypeface(gameFont);
        field.setHint("Automatic");
        field.setSelectAllOnFocus(true);
        if (active.preferredPort() > 0)
        {
            field.setText(String.valueOf(active.preferredPort()));
        }
        form.addView(field);
        AlertDialog dialog = new AlertDialog.Builder(this)
            .setCustomTitle(label("Server port", 18, GOLD))
            .setView(form)
            .setPositiveButton("Apply", null)
            .setNegativeButton("Cancel", null)
            .show();
        Button apply = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        apply.setTypeface(gameFont);
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setTypeface(gameFont);
        apply.setOnClickListener(v ->
        {
            String value = field.getText().toString().trim();
            int port = 0;
            if (!value.isEmpty())
            {
                if (!value.matches("[0-9]{1,5}") || (port = Integer.parseInt(value)) < 1 || port > 65535)
                {
                    field.setError("Enter 1 to 65535");
                    return;
                }
            }
            active.selectPort(port);
            dialog.dismiss();
            update();
        });
    }

    private void chooseSoundtrack()
    {
        if (service == null || state == null)
        {
            return;
        }
        JSONArray tracks = state.optJSONArray("musicChoices");
        if (tracks == null)
        {
            return;
        }
        String[] names = new String[tracks.length()];
        for (int i = 0; i < names.length; i++)
        {
            names[i] = tracks.optString(i);
        }
        int selected = state.optJSONObject("config").optInt("music");
        TextView title = label("Soundtrack", 18, GOLD);
        title.setPadding(dp(24), dp(20), dp(24), dp(8));
        ArrayAdapter<String> choices = new ArrayAdapter<String>(this, android.R.layout.simple_list_item_single_choice, names)
        {
            @Override
            public View getView(int position, View recycled, ViewGroup parent)
            {
                CheckedTextView row = (CheckedTextView) super.getView(position, recycled, parent);
                row.setTypeface(gameFont);
                row.setTextSize(14);
                row.setSingleLine(false);
                row.setMinHeight(dp(48));
                row.setLayoutParams(new AbsListView.LayoutParams(-1, -2));
                return row;
            }
        };
        AlertDialog picker = new AlertDialog.Builder(this)
            .setCustomTitle(title)
            .setSingleChoiceItems(choices, selected, (dialog, which) ->
            {
                if (service != null)
                {
                    service.setSoundtrack(which);
                    update();
                }
                dialog.dismiss();
            })
            .setNegativeButton("Cancel", null)
            .show();
        Button cancel = picker.getButton(AlertDialog.BUTTON_NEGATIVE);
        cancel.setTypeface(gameFont);
        cancel.setLetterSpacing(0);
    }

    private void update()
    {
        ArenaServer host = server();
        portSetting.setEnabled(service != null && !service.opening);
        String portLabel = "Server port";
        if (host != null)
        {
            portLabel += "  " + host.getListeningPort() + (service.preferredPort() == 0 ? " (auto)" : "");
        }
        if (!portLabel.contentEquals(portSetting.getText()))
        {
            portSetting.setText(portLabel);
        }
        String error = service == null ? null : service.error;
        portError.setVisibility(error == null ? View.GONE : View.VISIBLE);
        if (error != null && !error.contentEquals(portError.getText()))
        {
            portError.setText(error);
        }
        if (host == null)
        {
            address.setContentDescription(null);
            address.setText(error == null ? "Starting server" : "Room offline");
            copy.setEnabled(false);
            play.setEnabled(false);
            soundtrack.setEnabled(false);
            return;
        }
        try
        {
            state = new JSONObject(host.status());
            JSONObject config = state.getJSONObject("config");
            JSONArray tracks = state.getJSONArray("musicChoices");
            String selection = "Soundtrack\n" + tracks.getString(config.getInt("music"));
            if (!selection.contentEquals(soundtrack.getText()))
            {
                soundtrack.setText(selection);
            }
            soundtrack.setEnabled(true);
            long now = android.os.SystemClock.elapsedRealtime();
            if (lastPort != host.getListeningPort() || now - lastNetwork > 3000)
            {
                List<String> urls = host.addresses();
                primary = urls.isEmpty() ? "" : urls.get(0);
                String links = android.text.TextUtils.join("\n", urls);
                String message = urls.isEmpty() ? "Connect to Wi-Fi or enable a hotspot." : links;
                if (!message.contentEquals(address.getText()))
                {
                    address.setText(message);
                }
                lastNetwork = now;
                lastPort = host.getListeningPort();
            }
            String phaseText = state.optString("result").isEmpty() ? state.getString("phase") : state.getString("result");
            if (!phaseText.contentEquals(phase.getText()))
            {
                phase.setText(phaseText);
            }
            String factsText = "Arena " + config.getInt("width") + " by " + config.getInt("height")
                + "\nPlayers " + state.getInt("joined") + " of " + config.getInt("seats");
            if (!factsText.contentEquals(facts.getText()))
            {
                facts.setText(factsText);
            }
            copy.setEnabled(!primary.isEmpty());
            play.setEnabled(true);

        }
        catch (Exception ex)
        {
            phase.setText(ex.getMessage());
        }
    }

    private int dp(int value)
    {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private LinearLayout column()
    {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    private LinearLayout card(LinearLayout parent)
    {
        LinearLayout box = column();
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(PANEL);
        shape.setStroke(dp(2), FRAME);
        box.setBackground(shape);
        box.setPadding(dp(16), dp(12), dp(16), dp(12));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(0, dp(10), 0, dp(4));
        parent.addView(box, params);
        return box;
    }

    private TextView label(String text, int size, int color)
    {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setTypeface(gameFont);
        view.setPadding(0, dp(3), 0, dp(5));
        return view;
    }

    private Button button(LinearLayout parent, String text, View.OnClickListener listener)
    {
        Button button = new Button(this);
        button.setTypeface(gameFont);
        button.setTextSize(14);
        button.setLetterSpacing(0);
        button.setAllCaps(false);
        button.setSingleLine(false);
        button.setTextColor(PAPER);
        button.setBackgroundTintList(android.content.res.ColorStateList.valueOf(PANEL));
        button.setText(text);
        button.setOnClickListener(listener);
        parent.addView(button);
        return button;
    }

    /** Shows a short confirmation in the button that was pressed. */
    private void showFeedback(Button button, String message)
    {
        CharSequence original = button.getText();
        if (message.contentEquals(original))
        {
            return;
        }
        button.setText(message);
        button.announceForAccessibility(message);
        button.postDelayed(() -> button.setText(original), 2200);
    }

    @Override
    protected void onResume()
    {
        super.onResume();
        handler.post(refresh);
    }

    @Override
    protected void onPause()
    {
        handler.removeCallbacks(refresh);
        super.onPause();
    }

    @Override
    protected void onDestroy()
    {
        if (bound)
        {
            unbindService(connection);
        }
        super.onDestroy();
    }
}
