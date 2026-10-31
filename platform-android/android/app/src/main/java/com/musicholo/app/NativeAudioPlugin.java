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

            /*
             * 播放器配置（修复听感问题，2026-10-31）
             *
             * 原先是 new ExoPlayer.Builder(ctx).build() 的裸默认配置，造成三个听感缺陷：
             *
             * 1. 没声明 AudioAttributes：系统不知道这是音乐流，不走音乐音频路径，
             *    也没有音频焦点协作 —— 导航、通知音会和音乐混在一起抢输出。
             * 2. 默认 LoadControl 的缓冲偏小，而这里放的是公网流式直链，
             *    网络一抖就欠载，听起来就是卡顿、断音。音乐播放不需要低延迟，
             *    把缓冲放大到 30~120s 换取稳定是正确的取舍。
             * 3. 没有 WakeMode：息屏后 CPU 降频 + WiFi 休眠，解码和取流都不稳。
             */
            androidx.media3.common.AudioAttributes audioAttrs =
                new androidx.media3.common.AudioAttributes.Builder()
                    .setUsage(androidx.media3.common.C.USAGE_MEDIA)
                    .setContentType(androidx.media3.common.C.AUDIO_CONTENT_TYPE_MUSIC)
                    .build();

            androidx.media3.exoplayer.DefaultLoadControl loadControl =
                new androidx.media3.exoplayer.DefaultLoadControl.Builder()
                    .setBufferDurationsMs(
                        30_000,   // 最小缓冲：30s，远高于默认值，吸收公网抖动
                        120_000,  // 最大缓冲：120s
                        2_500,    // 起播缓冲：2.5s，兼顾首次出声速度
                        5_000     // 卡顿恢复后需重新攒够 5s 才继续，避免反复欠载
                    )
                    .setPrioritizeTimeOverSizeThresholds(true)
                    .build();

            player = new ExoPlayer.Builder(getContext())
                .setLooper(playerLooper)
                .setLoadControl(loadControl)
                .setAudioAttributes(audioAttrs, /* handleAudioFocus= */ true)
                .setHandleAudioBecomingNoisy(true)   // 拔耳机/断蓝牙自动暂停，不再从扬声器外放
                .build();
            // 息屏后保持 CPU 与 WiFi 唤醒，否则后台播放会断续
            player.setWakeMode(androidx.media3.common.C.WAKE_MODE_NETWORK);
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
