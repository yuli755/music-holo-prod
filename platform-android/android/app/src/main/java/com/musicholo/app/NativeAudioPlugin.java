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

    /**
     * ★ 后台媒体按键必须原生直控，不能只转发给网页 ★
     * ------------------------------------------------------------------
     * 真机故障（2026-11-05）：通知栏 / 锁屏的暂停键按下去没反应。
     *
     * 原因：MediaSession 回调原先只做一件事 —— 把指令
     * `dispatchToWeb("pause")` 转发给网页。而 App 切到后台后，
     * WebView 的 JS 定时器与事件处理被系统冻结，指令送到了却没人执行，
     * 于是「按了暂停，音乐还在放」。
     *
     * 解法：ExoPlayer 就在这个插件里，把它暴露成静态单例，
     * 让 BackgroundAudioService 直接控制音频，不再依赖网页是否活着。
     * 转发给网页的那条路保留 —— 前台时网页需要知道状态变了。
     */
    private static volatile NativeAudioPlugin instance;

    /** 取当前插件实例（未创建时返回 null） */
    public static NativeAudioPlugin getInstance() {
        return instance;
    }

    private ExoPlayer player;
    private Handler handler;
    private SpectrumAudioProcessor spectrumProcessor;
    /** 前端是否订阅了频谱：没人看就不推，省掉整条链路的开销 */
    private volatile boolean spectrumWanted;

    /* ------------------------------------------------------------------ */
    /* 后台队列推进（2026-11-17）                                           */
    /* ------------------------------------------------------------------ */
    /**
     * 真机故障：App 息屏 / 挂后台一段时间后，只会播 1~3 首就停住，
     * 重新进入 App 才继续。旧链路是「播放器 STATE_ENDED → 通知网页 →
     * 网页 step(1) → 网页解析 URL → 再 load」，整条推进链都在 WebView 里。
     * 一旦系统冻结 WebView 的 JS，ended 送到了也没人执行，播放就停在原地。
     *
     * 修法：网页在每首开始时把后面几首的解析结果交给原生（setNextItem），
     * 原生把它们作为 ExoPlayer 播放列表项追加进去，播完当前项就自动过渡，
     * 完全不依赖网页是否活着；网页恢复后再通过 advanced 事件/状态对齐接管 UI。
     *
     * 解析 URL 仍只能由网页完成，所以预置深度有限：网页冻结期间原生日程
     * 每走一首就消耗一项，网页恢复后会按当前曲目重新预置整段。
     */
    private static class QueuedTrack {
        final String url;
        final String key;
        final String title;
        final String artist;
        final String artwork;
        QueuedTrack(String url, String key, String title, String artist, String artwork) {
            this.url = url;
            this.key = key;
            this.title = title;
            this.artist = artist;
            this.artwork = artwork;
        }
    }

    /** 与 ExoPlayer 媒体项一一对应；下标 0 为当前曲目。只在播放器线程读写。 */
    private final java.util.ArrayList<QueuedTrack> queue = new java.util.ArrayList<>();
    /** load/清列表期间抑制 onMediaItemTransition，避免误报 advanced */
    private boolean suppressTransition;
    /** 最近一次已通知的媒体项下标 */
    private int notifiedIndex = -1;
    /** 播放列表里还有几项（跨线程只读的乐观判断，媒体键用） */
    private volatile int bufferedCount;

    /** 原生当前装载的曲目信息：供网页回前台时对齐「现在播到哪一首」 */
    private volatile String currentKey;
    private volatile String currentUrl;
    private volatile String currentTitle = "";
    private volatile String currentArtist = "";
    private volatile String currentArtwork = "";

    private final Runnable progress = new Runnable() {
        @Override public void run() {
            if (player != null) {
                JSObject data = state();
                notifyListeners("progress", data);
                /**
                 * 退到后台/熄屏后降到 1s：通知栏进度由原生服务的心跳负责，
                 * 网页侧只需要维持心跳与状态，500ms 级的桥回调纯属浪费电量。
                 */
                handler.postDelayed(this, appVisible ? 500 : 1000);
            }
        }
    };

    /**
     * 应用是否对用户可见（前台 Activity 处于 resumed）。
     *
     * 由 MainActivity 的 onResume/onPause 维护。频谱推送是 25fps 的高频桥事件，
     * 页面不可见时没有任何消费者，继续推送会白白占用渲染进程 CPU ——
     * 这正是 MIUI 熄屏 CPU 配额最先盯上的那类开销。
     */
    private static volatile boolean appVisible = true;

    /**
     * 渲染进程死亡后正在重建 Activity。
     * 重建后的网页会读这个标记，并把上次听到的曲目与进度自动续上 ——
     * 否则页面虽然恢复可用，播放却停在原地，用户还得手动找歌。
     */
    private static volatile boolean rendererRecoveryPending = false;

    /** 由 MainActivity 在 recreate() 之前调用 */
    public static void markRendererRecovery() {
        rendererRecoveryPending = true;
    }

    /** 网页在启动续播流程时读取并清除该标记 */
    @PluginMethod public void consumeRendererRecovery(PluginCall call) {
        boolean pending = rendererRecoveryPending;
        rendererRecoveryPending = false;
        JSObject ret = new JSObject();
        ret.put("recovered", pending);
        call.resolve(ret);
    }

    /** 供 MainActivity 在前后台切换时调用；只在主线程执行。 */
    public static void setAppVisible(boolean visible) {
        appVisible = visible;
        NativeAudioPlugin inst = instance;
        if (inst == null || inst.handler == null) return;
        if (visible) {
            if (inst.spectrumWanted) inst.handler.post(inst.spectrumPump);
        } else {
            inst.handler.removeCallbacks(inst.spectrumPump);
        }
    }

    /**
     * 频谱推送：约 25fps 把 32 段频带能量发给前端。
     * 只在前端订阅且确实在播放时跑，暂停或无人订阅时自动停摆。
     */
    private final Runnable spectrumPump = new Runnable() {
        @Override public void run() {
            // 不可见时直接停摆：页面没有可视化消费者，25fps 桥事件只会烧 CPU
            if (!appVisible || !spectrumWanted || player == null) return;
            if (player.isPlaying() && spectrumProcessor != null) {
                byte[] snap = spectrumProcessor.snapshot();
                if (snap != null) {
                    StringBuilder sb = new StringBuilder(snap.length * 4);
                    for (int i = 0; i < snap.length; i++) {
                        if (i > 0) sb.append(',');
                        sb.append(snap[i] & 0xFF);
                    }
                    JSObject data = new JSObject();
                    data.put("bands", sb.toString());
                    notifyListeners("spectrum", data);
                }
            }
            handler.postDelayed(this, 40);
        }
    };

    @Override public void load() {
        super.load();
        handler = new Handler(Looper.getMainLooper());
        instance = this;
    }

    /* ------------------------------------------------------------------ */
    /* 原生级播放控制（供 BackgroundAudioService 的媒体按键直接调用）      */
    /* ------------------------------------------------------------------ */

    /** 当前是否有可控制的播放器 */
    public boolean hasPlayer() {
        return player != null;
    }

    /**
     * Media3 规定所有 Player 调用必须发生在创建它的线程上。
     * 插件方法跑在 CapacitorPlugins 线程，而 MediaSession 回调 / Activity.onDestroy
     * 来自主线程，直接调用会抛 "Player is accessed on the wrong thread" 并闪退
     * （真机 2026-11-17 01:40–01:52 连续 6 次崩溃即此原因）。统一切回播放器线程。
     */
    private static void onPlayerThread(ExoPlayer p, Runnable action) {
        Looper looper = p.getApplicationLooper();
        if (Looper.myLooper() == looper) action.run();
        else new Handler(looper).post(action);
    }

    /** 原生直接暂停（后台媒体键专用，不经过网页） */
    public void nativePause() {
        final ExoPlayer p = player;
        if (p != null) onPlayerThread(p, p::pause);
    }

    /** 原生直接播放（后台媒体键专用，不经过网页） */
    public void nativePlay() {
        final ExoPlayer p = player;
        if (p != null) onPlayerThread(p, p::play);
    }

    /**
     * 原生直接跳到下一首；没有下一首时返回 false。
     *
     * 下一首来自网页预置进 ExoPlayer 播放列表的项，
     * 因此锁屏/通知栏按「下一首」在后台也能立刻生效，不再依赖网页。
     */
    public boolean nativeSeekNext() {
        final ExoPlayer p = player;
        if (p == null) return false;
        if (p.getApplicationLooper() == Looper.myLooper()) {
            if (!p.hasNextMediaItem()) return false;
            p.seekToNextMediaItem();
            return true;
        }
        // 跨线程时乐观返回：媒体键走原生路径，不在主线程同步等待播放器线程
        if (bufferedCount <= 1) return false;
        onPlayerThread(p, () -> {
            if (p.hasNextMediaItem()) p.seekToNextMediaItem();
        });
        return true;
    }

    /** 用队列里下标对应的元数据刷新「当前曲目」字段（播放器线程） */
    private void applyCurrentMeta(int index) {
        QueuedTrack t = index >= 0 && index < queue.size() ? queue.get(index) : null;
        if (t == null) return;
        currentUrl = t.url;
        currentKey = t.key;
        currentTitle = t.title != null ? t.title : "";
        currentArtist = t.artist != null ? t.artist : "";
        currentArtwork = t.artwork != null ? t.artwork : "";
    }

    /** 刷新「还有几项可播」（含当前项），供跨线程媒体键做乐观判断 */
    private void refreshBufferedCount() {
        ExoPlayer p = player;
        bufferedCount = p == null ? 0 : Math.max(0, p.getMediaItemCount() - p.getCurrentMediaItemIndex());
    }

    /** 把原生自己切歌后的元数据同步给前台服务，通知栏不会停留在上一首。 */
    private void syncServiceMetadata() {
        try {
            android.content.Intent svc = new android.content.Intent(getContext(), BackgroundAudioService.class);
            svc.setAction(BackgroundAudioService.ACTION_UPDATE);
            svc.putExtra(BackgroundAudioService.EXTRA_TITLE, currentTitle);
            svc.putExtra(BackgroundAudioService.EXTRA_ARTIST, currentArtist);
            svc.putExtra(BackgroundAudioService.EXTRA_ARTWORK, currentArtwork);
            svc.putExtra(BackgroundAudioService.EXTRA_PLAYING, true);
            // 新曲目刚开始装载：位置/时长归零，避免通知栏沿用上一首的进度
            svc.putExtra(BackgroundAudioService.EXTRA_POSITION, 0L);
            svc.putExtra(BackgroundAudioService.EXTRA_DURATION, 0L);
            getContext().startService(svc);
        } catch (Throwable t) {
            Log.w(TAG, "原生切歌后通知同步失败（不影响播放）：" + t);
        }
    }

    /**
     * 「上一首」不交给原生播放列表：预置队列里的历史项没有经过网页的解析/队列状态，
     * 原生回退会和网页 step(-1) 各退一次。统一返回 false，让服务转发给网页重建队列。
     */
    public boolean nativeSeekPrevious() {
        return false;
    }

    /** 原生直接定位到指定毫秒 */
    public void nativeSeekTo(long positionMs) {
        final ExoPlayer p = player;
        final long target = Math.max(0, positionMs);
        if (p != null) onPlayerThread(p, () -> p.seekTo(target));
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

            /*
             * 频谱分析链：把 SpectrumAudioProcessor 插进音频处理链，
             * 解码后的 PCM 原样透传（音质零影响），顺带算出 32 段频带能量，
             * 再通过 spectrum 事件推给前端驱动 3D 可视化。
             * App 内 WebView 没有 <audio> 元素，这是唯一能拿到真实频谱的途径。
             */
            spectrumProcessor = new SpectrumAudioProcessor();
            androidx.media3.exoplayer.audio.DefaultAudioSink audioSink =
                new androidx.media3.exoplayer.audio.DefaultAudioSink.Builder(getContext())
                    .setAudioProcessors(new androidx.media3.common.audio.AudioProcessor[] { spectrumProcessor })
                    .build();
            androidx.media3.exoplayer.DefaultRenderersFactory renderersFactory =
                new androidx.media3.exoplayer.DefaultRenderersFactory(getContext()) {
                    @Override
                    protected androidx.media3.exoplayer.audio.AudioSink buildAudioSink(
                            android.content.Context context,
                            boolean enableFloatOutput,
                            boolean enableAudioTrackPlaybackParams) {
                        return audioSink;
                    }
                };

            player = new ExoPlayer.Builder(getContext(), renderersFactory)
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
                    if (state == Player.STATE_ENDED) {
                        /*
                         * 播放列表里没有下一项了：交给网页决定（末首续播/循环）。
                         * 有预置项时 ExoPlayer 会自己过渡，不会走到这里；
                         * 网页被冻结时这条事件没人处理，但已在播放列表里的曲目
                         * 仍会继续播（2026-11-17 后台停播故障的修复点）。
                         */
                        notifyListeners("ended", state());
                        return;
                    }
                    notifyListeners("state", state());
                }
                /**
                 * 原生播完当前项、自动过渡到预置的下一首：
                 * 网页若活着就接管 UI；若被冻结，音频照常继续。
                 */
                @Override public void onMediaItemTransition(MediaItem mediaItem, int reason) {
                    if (suppressTransition || reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT) return;
                    if (player == null) return;
                    final int index = player.getCurrentMediaItemIndex();
                    if (index == notifiedIndex) return;
                    notifiedIndex = index;
                    applyCurrentMeta(index);
                    refreshBufferedCount();
                    Log.i(TAG, "auto-advanced: " + currentTitle + " / " + currentArtist + " index=" + index);
                    JSObject data = state();
                    data.put("key", currentKey);
                    data.put("title", currentTitle);
                    data.put("artist", currentArtist);
                    data.put("artwork", currentArtwork);
                    data.put("url", currentUrl);
                    notifyListeners("advanced", data);
                    syncServiceMetadata();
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
        if (player == null) {
            data.put("playing", false);
            data.put("position", 0);
            data.put("duration", 0);
            data.put("key", currentKey);
            data.put("url", currentUrl);
            data.put("title", currentTitle);
            data.put("artist", currentArtist);
            data.put("ended", false);
            return data;
        }
        data.put("playing", player.isPlaying());
        data.put("position", player.getCurrentPosition());
        data.put("duration", Math.max(0, player.getDuration()));
        data.put("buffered", player.getBufferedPosition());
        /*
         * 供网页回前台时对齐：key 标识原生当前播到哪一首，
         * ended=true 表示「上一首已经放完、原生没有可推进的预置项」，
         * 网页需要补跑自己的队列推进（相似续播等）。
         */
        data.put("key", currentKey);
        data.put("url", currentUrl);
        data.put("title", currentTitle);
        data.put("artist", currentArtist);
        data.put("ended", player.getPlaybackState() == Player.STATE_ENDED);
        return data;
    }

    @PluginMethod public void load(PluginCall call) {
        String url = call.getString("url", "");
        String title = call.getString("title", "Music Holo");
        String artist = call.getString("artist", "");
        String artwork = call.getString("artwork", "");
        String key = call.getString("key");
        if (url.isEmpty()) { call.reject("URL_REQUIRED"); return; }
        try {
            ExoPlayer p = ensurePlayer();
            /*
             * 网页主动装载新曲目：原生播放列表重置成「只有这一首」，
             * 之前的预置项全部作废；随后网页会按新队列重新预置。
             */
            suppressTransition = true;
            try {
                queue.clear();
                queue.add(new QueuedTrack(url, key, title, artist, artwork));
                applyCurrentMeta(0);
                p.setMediaItem(MediaItem.fromUri(url));
                p.prepare();
            } finally {
                suppressTransition = false;
                notifiedIndex = p.getCurrentMediaItemIndex();
                refreshBufferedCount();
            }
            Log.i(TAG, "loaded: " + title + " / " + artist + " url=" + url.substring(0, Math.min(url.length(), 80)));
            call.resolve(state());
        } catch (Throwable t) { Log.e(TAG, "load failed", t); call.reject("LOAD_FAILED", t.getMessage()); }
    }

    /**
     * 一次性替换「当前曲目之后」的全部预置项。
     *
     * 旧链路是 clearNext + 逐首 setNextItem：解析要打网络，中间那段窗口里原生
     * 一首缓冲都没有，当前曲目恰好在窗口内唱完就直接停住 —— 深度越大越危险。
     * 现在网页先整批解析好，再一次性交过来，原生只做一次「删旧 + 追加」，
     * 空窗期缩短到一次桥调用。空的 items 等于清空后续预置（单曲循环/队列变更）。
     */
    @PluginMethod public void setNextItems(PluginCall call) {
        String expectedKey = call.getString("expectedKey", null);
        if (expectedKey != null && !expectedKey.equals(currentKey)) {
            call.reject("STALE_PREFETCH", "native already advanced beyond " + currentKey);
            return;
        }
        com.getcapacitor.JSArray items = call.getArray("items");
        if (items == null) { call.reject("ITEMS_REQUIRED"); return; }
        ExoPlayer p = ensurePlayer();
        try {
            suppressTransition = true;
            try {
                final int currentIndex = p.getCurrentMediaItemIndex();
                final int count = p.getMediaItemCount();
                if (count > currentIndex + 1) p.removeMediaItems(currentIndex + 1, count);

                int keep = currentIndex + 1;
                if (keep < 0) keep = 0;
                if (keep > queue.size()) keep = queue.size();
                while (queue.size() > keep) queue.remove(queue.size() - 1);

                int added = 0;
                for (int i = 0; i < items.length(); i++) {
                    org.json.JSONObject o = items.optJSONObject(i);
                    if (o == null) continue;
                    String url = o.optString("url", "");
                    if (url.isEmpty()) continue;
                    String key = o.has("key") && !o.isNull("key") ? o.optString("key", null) : null;
                    if (key != null) {
                        boolean dup = false;
                        for (QueuedTrack q : queue) {
                            if (key.equals(q.key)) { dup = true; break; }
                        }
                        if (dup) continue;
                    }
                    queue.add(new QueuedTrack(
                            url,
                            key,
                            o.has("title") && !o.isNull("title") ? o.optString("title", "") : "",
                            o.has("artist") && !o.isNull("artist") ? o.optString("artist", "") : "",
                            o.has("artwork") && !o.isNull("artwork") ? o.optString("artwork", "") : ""));
                    p.addMediaItem(MediaItem.fromUri(url));
                    added++;
                }
                notifiedIndex = p.getCurrentMediaItemIndex();
                refreshBufferedCount();
                Log.i(TAG, "next items replaced: added=" + added + " queued=" + (queue.size() - keep));
            } finally {
                suppressTransition = false;
            }
            call.resolve(state());
        } catch (Throwable t) {
            Log.e(TAG, "setNextItems failed", t);
            call.reject("QUEUE_FAILED", t.getMessage());
        }
    }

    /**
     * 判断一次「当前曲目之后」的预置批次是否仍可接受。
     * 原生若已推进到别的曲目（currentKey 变更），或播放器已释放（currentKey 为 null），
     * 旧批次不得再覆盖原生队列，避免网页恢复后把过期 URL 重新塞回播放列表。
     */
    public static boolean acceptsQueueReplacement(String expectedKey, String currentKey) {
        if (currentKey == null) return false;
        return expectedKey == null || expectedKey.equals(currentKey);
    }

    /** 单曲循环直接交给 ExoPlayer，网页冻结时也一直循环 */
    @PluginMethod public void setRepeatOne(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        ExoPlayer p = ensurePlayer();
        p.setRepeatMode(enabled ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
        Log.i(TAG, "repeat mode: " + (enabled ? "one" : "off"));
        call.resolve(state());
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
        ExoPlayer p = ensurePlayer();

        /*
         * 保持 seek 前的播放意图。
         *
         * 真机实测（2026-10-31）：拖到接近结尾时播放会停在 PAUSED 不再前进，
         * 于是永远到不了 STATE_ENDED，自动续播也就无从触发。
         * seekTo 本身不改播放状态，但跨越缓冲边界后需要显式续播，
         * 所以这里先记下意图，定位完成后恢复它。
         */
        boolean wasPlaying = p.getPlayWhenReady();
        p.seekTo(position);
        if (wasPlaying) p.setPlayWhenReady(true);
        Log.i(TAG, "seek to " + position + "ms, resume=" + wasPlaying);
        call.resolve(state());
    }
    @PluginMethod public void getState(PluginCall call) { call.resolve(state()); }

    /**
     * 开关频谱推送。沉浸式视觉打开时订阅，关闭时退订，
     * 避免在普通列表页白跑一条 25fps 的事件通道。
     */
    @PluginMethod public void setSpectrumEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        boolean was = spectrumWanted;
        spectrumWanted = enabled;
        if (enabled) {
            ensurePlayer();
            if (!was) handler.post(spectrumPump);
            Log.i(TAG, "spectrum enabled");
        } else {
            handler.removeCallbacks(spectrumPump);
            Log.i(TAG, "spectrum disabled");
        }
        call.resolve(state());
    }

    /**
     * 网页端音量 / 倍速同步到原生播放器。
     *
     * 背景（真机 2026-12-08 复核）：设置页拖动音量、切换播放倍速时，
     * 旧代码只改了 WebView 里的 HTMLAudioElement —— 而 App 内的音频由
     * Media3/ExoPlayer 直接播放，那个元素根本不存在。结果是「按钮数值变了，
     * 音量/倍速没变」，用户侧表现为设置项失控。
     *
     * 这里把网页侧的取值透传给 ExoPlayer，两条链路从此一致。
     */
    @PluginMethod public void setVolume(PluginCall call) {
        Double raw = call.getDouble("volume");
        float volume = raw == null ? 1f : (float) Math.max(0d, Math.min(1d, raw));
        final ExoPlayer p = player;
        if (p != null) onPlayerThread(p, () -> p.setVolume(volume));
        Log.i(TAG, "volume set: " + volume);
        call.resolve(state());
    }

    @PluginMethod public void setPlaybackRate(PluginCall call) {
        Double raw = call.getDouble("rate");
        float rate = raw == null ? 1f : (float) Math.max(0.25d, Math.min(3d, raw));
        final ExoPlayer p = player;
        if (p != null) onPlayerThread(p, () -> p.setPlaybackSpeed(rate));
        Log.i(TAG, "playback speed set: " + rate);
        call.resolve(state());
    }

    @Override protected void handleOnDestroy() {
        if (handler != null) handler.removeCallbacksAndMessages(null);
        final ExoPlayer p = player;
        player = null;
        // release() 同样受线程约束：onDestroy 在主线程，播放器在 CapacitorPlugins 线程
        if (p != null) onPlayerThread(p, p::release);
        // 清掉静态单例：否则 service 会拿到已销毁插件的引用
        if (instance == this) instance = null;
        super.handleOnDestroy();
    }
}
