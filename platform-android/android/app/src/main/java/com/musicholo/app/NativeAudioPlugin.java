package com.musicholo.app;

import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Native Media3 transport used by Android to avoid WebView audio CORS. */
@CapacitorPlugin(name = "NativeAudio")
public class NativeAudioPlugin extends Plugin {
    private static final String TAG = "MusicHoloAudio";
    private ExoPlayer player;
    private Handler handler;
    private final Runnable progress = new Runnable() {
        @Override public void run() {
            if (player != null) {
                JSObject data = state();
                notifyListeners("progress", data);
                handler.postDelayed(this, 500);
            }
        }
    };

    @Override public void load() {
        super.load();
        handler = new Handler(Looper.getMainLooper());
    }

    private ExoPlayer ensurePlayer() {
        if (player == null) {
            Looper playerLooper = Looper.myLooper() != null ? Looper.myLooper() : Looper.getMainLooper();
            handler = new Handler(playerLooper);
            player = new ExoPlayer.Builder(getContext()).setLooper(playerLooper).build();
            player.addListener(new Player.Listener() {
                @Override public void onIsPlayingChanged(boolean playing) { notifyListeners("state", state()); }
                @Override public void onPlaybackStateChanged(int state) {
                    notifyListeners(state == Player.STATE_ENDED ? "ended" : "state", state());
                }
                @Override public void onPlayerError(androidx.media3.common.PlaybackException error) {
                    JSObject data = state(); data.put("error", error.getMessage()); notifyListeners("error", data);
                }
            });
            handler.post(progress);
        }
        return player;
    }

    private JSObject state() {
        JSObject data = new JSObject();
        if (player == null) { data.put("playing", false); data.put("position", 0); data.put("duration", 0); return data; }
        data.put("playing", player.isPlaying());
        data.put("position", player.getCurrentPosition());
        data.put("duration", Math.max(0, player.getDuration()));
        data.put("buffered", player.getBufferedPosition());
        return data;
    }

    @PluginMethod public void load(PluginCall call) {
        String url = call.getString("url", "");
        String title = call.getString("title", "Music Holo");
        String artist = call.getString("artist", "");
        String artwork = call.getString("artwork", "");
        if (url.isEmpty()) { call.reject("URL_REQUIRED"); return; }
        try {
            ExoPlayer p = ensurePlayer();
            p.setMediaItem(MediaItem.fromUri(url));
            p.prepare();
            Log.i(TAG, "loaded: " + title + " / " + artist + " url=" + url.substring(0, Math.min(url.length(), 80)));
            call.resolve(state());
        } catch (Throwable t) { Log.e(TAG, "load failed", t); call.reject("LOAD_FAILED", t.getMessage()); }
    }
    @PluginMethod public void play(PluginCall call) { ensurePlayer().play(); Log.i(TAG, "play invoked"); call.resolve(state()); }
    @PluginMethod public void pause(PluginCall call) { ensurePlayer().pause(); call.resolve(state()); }
    @PluginMethod public void stop(PluginCall call) { if (player != null) player.stop(); call.resolve(state()); }
    /**
     * Seek to an absolute position in milliseconds.
     *
     * Real-device bug (2026-10-31): the JS bridge delivers numbers as Double, so
     * {@code getLong("position")} returned null and the default 0L kicked in —
     * every drag-release restarted the track from the beginning. Read the value
     * as a Double and round it instead.
     */
    @PluginMethod public void seek(PluginCall call) {
        Double raw = call.getDouble("position");
        long position = raw == null ? 0L : Math.round(raw);
        if (position < 0) position = 0L;
        ensurePlayer().seekTo(position);
        Log.i(TAG, "seek to " + position + "ms");
        call.resolve(state());
    }
    @PluginMethod public void getState(PluginCall call) { call.resolve(state()); }

    @Override protected void handleOnDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (player != null) { player.release(); player = null; }
        super.handleOnDestroy();
    }
}
