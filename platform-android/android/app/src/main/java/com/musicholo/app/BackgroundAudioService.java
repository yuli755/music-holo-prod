package com.musicholo.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.media.session.MediaButtonReceiver;

import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 后台播放前台服务 · Music Holo
 * ==================================================================
 * 这是本次打包的**唯一核心目的**。
 *
 * 为什么需要它：
 *   PWA / 普通网页在安卓上，一旦用户「返回桌面」或「锁屏」，系统会把整个页面
 *   冻结（定时器停摆、网络被掐），音乐随即中断。这是浏览器的身份限制，改不了。
 *
 *   原生应用则可以用「前台服务」（Foreground Service）——系统为音乐播放器预留的
 *   合法通道：只要服务在跑并挂着一条常驻通知，即便用户切到微信、返回桌面、锁屏，
 *   进程都不会被冻结或回收，WebView 里的音频得以持续播放、队列得以继续推进。
 *   网易云 / QQ 音乐走的就是这条机制。
 *
 * 同时把 WebView 的 MediaSession 升级为系统级媒体通知：
 *   Android 5.0+ 会自动把 WebView 里 navigator.mediaSession 的元数据
 *   （歌名 / 歌手 / 封面 / 播放状态）回填到本通知与锁屏界面，
 *   于是锁屏歌词、上一首/下一首、进度拖拽全部照旧生效。
 *
 * 注意：本服务不自己播放音频，音频仍由 WebView 内的 <audio> 负责。
 *       服务只做一件事——**让系统不要杀掉这个 App**。
 */
public class BackgroundAudioService extends Service {

    private static final String TAG = "MusicHoloBG";

    public static final String CHANNEL_ID = "music_holo_playback";
    public static final int NOTIFICATION_ID = 1001;

    /** 供 MainActivity / 插件调用的动作 */
    public static final String ACTION_START = "com.musicholo.app.action.START";
    public static final String ACTION_STOP = "com.musicholo.app.action.STOP";
    public static final String ACTION_UPDATE = "com.musicholo.app.action.UPDATE";
    /**
     * 通知栏「桌面歌词」按钮：点一下切换跨应用歌词小窗。
     * 不需要网页在前台——这正是它的价值所在（锁屏/其它应用里也能开歌词）。
     */
    public static final String ACTION_OVERLAY_LYRIC_TOGGLE = "com.musicholo.app.action.OVERLAY_LYRIC_TOGGLE";

    /**
     * 悬浮歌词长按 = 播放/暂停。
     * 由 OverlayLyricService 发过来，这里再走既有 dispatchToWeb 链路下发网页。
     * 不直接碰音频：音频归 WebView 管，原生越权操作会和网页状态打架。
     */
    public static final String ACTION_TOGGLE_PLAY = "com.musicholo.app.action.TOGGLE_PLAY";

    /**
     * 通知栏「收藏 / 喜欢」按钮。
     *
     * 对标网易云：实测它的 MediaSession 里注册了 5 个自定义动作，
     * 第一个就是 'like'（网易云通知栏最左边的红心）。我们至少要有
     * 收藏 + 桌面歌词这两个高频入口。
     */
    public static final String ACTION_LIKE = "com.musicholo.app.action.LIKE";

    /**
     * 悬浮歌词小窗上的「上一首 / 下一首」按钮。
     * 对标网易云：它的桌面歌词本身就带切歌按钮
     * （dex 常量 CLICK_NEXT_BUTTON_DESKTOP_LYRIC / CLICK_PREV_BUTTON_DESKTOP_LYRIC）。
     */
    public static final String ACTION_MEDIA_PREVIOUS = "com.musicholo.app.action.MEDIA_PREVIOUS";
    public static final String ACTION_MEDIA_NEXT = "com.musicholo.app.action.MEDIA_NEXT";
    /**
     * 悬浮窗设置面板 → 网页：把用户在小窗上改的某项设置原样转告网页。
     * payload 形如 {@code overlaySet:alpha=55}，网页解析后写进设置（单一事实源）。
     */
    public static final String ACTION_OVERLAY_SET = "com.musicholo.app.action.OVERLAY_SET";
    /** ACTION_OVERLAY_SET 的负载：形如 overlaySet:key=value */
    public static final String EXTRA_OVERLAY_PAYLOAD = "overlayPayload";

    /**
     * MediaSession 自定义动作的 ID —— 对标网易云的 `lyric`。
     * 通知栏/锁屏上由系统渲染成一个独立小按钮，不占通知 action 索引位。
     */
    public static final String CUSTOM_ACTION_OVERLAY_LYRIC = "com.musicholo.app.lyric";

    /**
     * 收藏 / 喜欢的自定义动作 ID —— 对标网易云 MediaSession 里的第一个
     * 自定义动作 'like'（通知栏最左侧那颗红心）。
     */
    public static final String CUSTOM_ACTION_LIKE = "com.musicholo.app.like";

    /** 通知文案（由 JS 侧同步过来，用于在没有系统 MediaSession 时兜底显示） */
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ARTWORK = "artwork";
    public static final String EXTRA_PLAYING = "playing";

    /**
     * 画中画（PiP）元数据快照。
     *
     * 进入画中画由插件在 Activity 上完成（系统 API 要求 Activity 上下文），
     * 但元数据（标题/副标题/封面）真值在服务里。这里用静态快照把两者解耦：
     * 服务每次收到元数据更新就同步刷新快照，插件进入 PiP 时直接读取，
     * 避免插件反向持有服务实例。
     *
     * 副标题沿用 artist 字段的口径：网页把当前歌词行放进 artist，
     * 于是 PiP 小窗与锁屏副标题展示同一份内容，不会出现两处口径打架。
     */
    private static volatile String pipTitle = "Music Holo";
    private static volatile String pipSubtitle = "";
    private static volatile String pipArtwork = "";
    /** 是否正在播放的静态快照：MainActivity 自动进 PiP 时据此判断 */
    private static volatile boolean pipPlaying = false;

    /** 供插件读取：进入画中画时的标题 / 副标题 / 封面 */
    public static String getPiPTitle() { return pipTitle; }
    public static String getPiPSubtitle() { return pipSubtitle; }
    public static String getPiPArtwork() { return pipArtwork; }
    /** 供 MainActivity 判断「播放中离开页面时是否自动进 PiP」 */
    public static boolean isPiPPlaying() { return pipPlaying; }

    /**
     * 把画中画的开合状态转交网页（经既有的媒体按键回调桥）。
     *
     * 网页收到 pip:on / pip:off 后可以更新播放条按钮态、
     * 决定是否继续高频歌词推送（PiP 窗口里歌词不显示，推送可降级）。
     * 网页没接入回调就静默忽略，与既有指令转发的容错口径一致。
     */
    public static void dispatchPiPMode(boolean inPiP) {
        try {
            if (mediaCallback != null) {
                mediaCallback.onMediaCommand(inPiP ? "pip:on" : "pip:off");
            } else {
                Log.w(TAG, "网页尚未接入媒体按键回调，忽略 PiP 状态：pip=" + inPiP);
            }
        } catch (Throwable t) {
            Log.w(TAG, "转发 PiP 状态失败：", t);
        }
    }
    /**
     * 当前曲目是否已被收藏：决定通知栏红心按钮是空心还是实心。
     * 真值在网页的收藏表里，原生只是把它显示出来。
     */
    public static final String EXTRA_LIKED = "liked";
    /** 播放进度（毫秒），用于锁屏进度条 */
    public static final String EXTRA_POSITION = "position";
    /** 时长（毫秒），用于锁屏进度条 */
    public static final String EXTRA_DURATION = "duration";
    /** 桌面歌词小窗是否开着：网页侧同步过来，决定通知按钮的文案与图标 */
    public static final String EXTRA_OVERLAY_ON = "overlayOn";

    private String currentTitle = "Music Holo";
    private String currentArtist = "正在播放";
    private String currentArtwork = "";
    private boolean isPlaying = true;
    /** 桌面歌词小窗当前是否开着（只用于决定通知按钮的文案/图标，真值在网页侧） */
    private boolean overlayLyricOn = false;
    /** 当前曲目是否已收藏（决定通知栏红心是空心还是实心，真值在网页收藏表里） */
    private boolean trackLiked = false;
    /** 封面内存缓存：主线程永远只读缓存，下载一律走后台线程（防 ANR） */
    private Bitmap cachedArtwork = null;
    private String artworkKey = null;
    /** 正在下载中的封面地址，避免同一张图重复排队 */
    private String pendingArtwork = null;

    /** 系统媒体会话：锁屏歌词与系统播放器通知的唯一来源 */
    private MediaSessionCompat mediaSession = null;

    /** 播放进度（毫秒），由网页同步过来，用于锁屏进度显示 */
    private long positionMs = 0;

    /**
     * ★ 后台进度冻结的根因与修法（真机实测 2026-11-04）★
     * ------------------------------------------------------------------
     * 现象：切到后台后通知栏 / 锁屏进度条冻结在同一个数值不动，
     * 用户以为「后台没在播」，但解码其实一直在跑（ExoPlayer 的 progress
     * 事件每 500ms 仍在推送）。
     *
     * 根因：页面被冻结 → 网页不再重渲染 → 不再把 position 同步过来 →
     * MediaSession 的 lastPositionUpdateTime 停在旧值，系统按
     * 「起点 + (now - 起点) × speed」外推的起点也是旧值，于是进度条不动。
     *
     * 修法：原生自己按 SystemClock.elapsedRealtime 外推位置并刷新
     * MediaSession，完全不依赖网页推送。网页在前景时仍会推真实位置，
     * 届时以真实值为准（外推只用于填补后台的空白）。
     *
     * 纯逻辑与网页侧 src/lib/mediaProgress.ts 的 projectPosition 等价，
     * 语义由 operations-deployment/deploy/tests/mediaProgress.test.mjs 钉死。
     */
    /** positionMs 是何时收到的（elapsedRealtime 基准），用于外推 */
    private long lastPositionStampMs = 0;
    /** 后台进度心跳：播放中每秒刷新一次 MediaSession */
    private final android.os.Handler progressHandler =
            new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable progressTicker = new Runnable() {
        @Override public void run() {
            try {
                if (!isPlaying) return;                       // 暂停不外推
                long now = android.os.SystemClock.elapsedRealtime();
                long elapsed = now - lastPositionStampMs;
                if (elapsed < 0) elapsed = 0;
                long projected = positionMs + (isPlaying ? elapsed : 0);
                if (durationMs > 0 && projected > durationMs) projected = durationMs;
                if (projected < 0) projected = 0;
                // 只更新对外显示的位置，基准保持不变（外推是相对的）
                updateMediaSessionWithPosition(projected, now);
            } catch (Throwable t) {
                Log.w(TAG, "进度心跳异常（不影响播放）：" + t);
            }
            progressHandler.postDelayed(this, 1000);
        }
    };

    /** 歌曲总时长（毫秒）。没有它，通知栏/锁屏的进度条不会渲染，也无法拖动。 */
    private long durationMs = 0;

    /**
     * 「服务是否存活」的内存标记。
     *
     * 用途：给插件提供一个**只读**的探活入口。
     * 早期版本让网页用 update() 当探活，而 update 会走 startForegroundService，
     * 等于每 20 秒把整个前台服务重建一遍 —— 真机表现为音频卡死。
     * 现在网页只需读这个布尔值，零副作用。
     */
    private static volatile boolean running = false;

    /**
     * 是否已经成功进入前台状态。
     * 前台状态只需建立一次；后续内容变化用 NotificationManager.notify 刷新即可，
     * 反复调用 startForeground 会让系统重新验证前台资格并重建通知。
     */
    private boolean foregroundStarted = false;

    public static boolean isRunning() {
        return running;
    }

    /**
     * 这次同步是否真的改变了通知内容（纯函数，供单元测试钉住）。
     *
     * 入参为 null 表示该字段没随本次 intent 下发（沿用当前值），
     * 与「下发了但值相同」区分开：后者也不该触发通知重建。
     * 位置（position）刻意不参与判断：通知不显示进度数字，
     * 锁屏进度由 MediaSession 的自走时钟负责。
     */
    static boolean isMetaChange(
            String newTitle, String newArtist, String newArtwork,
            Boolean newPlaying, Long newDuration, Boolean newLiked, Boolean newOverlay,
            String curTitle, String curArtist, String curArtwork,
            boolean curPlaying, long curDuration, boolean curLiked, boolean curOverlay) {
        if (newTitle != null && !newTitle.isEmpty() && !newTitle.equals(curTitle)) return true;
        if (newArtist != null && !newArtist.isEmpty() && !newArtist.equals(curArtist)) return true;
        if (newArtwork != null && !newArtwork.equals(curArtwork)) return true;
        if (newPlaying != null && newPlaying != curPlaying) return true;
        if (newDuration != null && newDuration != curDuration) return true;
        if (newLiked != null && newLiked != curLiked) return true;
        if (newOverlay != null && newOverlay != curOverlay) return true;
        return false;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        createNotificationChannel();
    }
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        /**
         * ★ 整个服务必须包在 try/catch 里 ★
         *
         * 为什么这是硬要求：服务由 startForegroundService 拉起，
         * 若 onStartCommand 里抛出任何未捕获异常，系统不仅会立刻杀掉服务，
         * 还会把整个进程判定为「崩溃」——用户看到的就是「打开 App 几秒后闪退」。
         *
         * 音乐播放是核心业务，绝不能因为「通知画不出来」这种次要问题而崩掉。
         * 出错时退化为「服务活着但不显示通知」，WebView 的音频仍能继续。
         */
        try {
            String action = intent != null ? intent.getAction() : ACTION_START;

            if (ACTION_STOP.equals(action)) {
                Log.i(TAG, "收到停止指令，服务退出");
                running = false;
                try {
                    progressHandler.removeCallbacks(progressTicker);
                } catch (Throwable ignored) {
                    /* 定时器清理失败不影响退出 */
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE);
                } else {
                    //noinspection deprecation
                    stopForeground(true);
                }
                stopSelf();
                return START_NOT_STICKY;
            }

            /**
             * 通知栏「桌面歌词」按钮。
             *
             * 这条分支刻意不依赖网页是否在前台：用户在锁屏或别的应用里
             * 也应该能一键开关歌词——这才是它存在的意义。
             *
             * ★ 之前这里只自己切窗口，忘了通知网页，结果「无法自由开/关」★
             * 网页的 overlayLyric 设置始终是 OFF，随后它下一次渲染就执行
             * overlay({ on:false })，把用户刚打开的小窗又关掉 ——
             * 观感就是按钮点了没反应、或者开了一下自己没了。
             *
             * 现在两边都做：
             *   ① 立刻切窗口（响应快，且网页不在场时也有效）
             *   ② dispatchToWeb("lyric") 让网页翻设置并持久化，
             *      由它把歌词推过来，状态从此收敛
             */
            if (ACTION_OVERLAY_LYRIC_TOGGLE.equals(action)) {
                toggleOverlayLyric();
                dispatchToWeb("lyric");
                // 保留前台服务本身，只处理完这次点击
                return START_STICKY;
            }

            /** 通知栏「收藏」按钮：真值归网页的收藏表，原生只转述用户点了一下 */
            if (ACTION_LIKE.equals(action)) {
                dispatchToWeb("like");
                return START_STICKY;
            }

            /**
             * 悬浮歌词小窗上的三个播放控制按钮：上一首 / 播放暂停 / 下一首。
             *
             * 和 MediaSession 的 onSkipToPrevious/onSkipToNext 走同一条路：
             * 一律 dispatchToWeb 转交网页执行。原生绝不自己动音频 —— 播放器在
             * WebView 里，两边各干各的会立刻出现"画面在放、通知栏却显示暂停"
             * 这种状态打架，属于自找麻烦。
             */
            if (ACTION_TOGGLE_PLAY.equals(action)) {
                dispatchToWeb(isPlaying ? "pause" : "play");
                return START_STICKY;
            }
            if (ACTION_MEDIA_PREVIOUS.equals(action)) {
                dispatchToWeb("previous");
                return START_STICKY;
            }
            if (ACTION_MEDIA_NEXT.equals(action)) {
                dispatchToWeb("next");
                return START_STICKY;
            }
            /**
             * 悬浮窗设置面板改了透明度：原样转告网页（"overlaySet:alpha=55"）。
             * 网页是唯一事实源 —— 它写进设置并回推，重启后小窗样式才留得住；
             * 原生自己存一份必然和网页打架（历史上字号就打过）。
             */
            if (ACTION_OVERLAY_SET.equals(action)) {
                String payload = intent != null ? intent.getStringExtra(EXTRA_OVERLAY_PAYLOAD) : null;
                if (payload != null && !payload.isEmpty()) {
                    dispatchToWeb(payload);
                }
                return START_STICKY;
            }

            /**
             * 判断这次同步是否真的改了通知内容。
             *
             * 网页每秒都会推一次 position，但歌名/歌词/封面/状态通常没变。
             * 旧实现无条件 buildNotification + startForeground：真机日志里
             * 「前台服务已就绪」每 2 秒刷一条，通知栏也被反复重建。
             * 现在只有元数据变化才重建通知；纯位置推进只刷新 MediaSession
             * （方法末尾的进度心跳本来就在按秒外推）。
             */
            boolean metaChanged = false;
            if (intent != null) {
                String t = intent.getStringExtra(EXTRA_TITLE);
                String a = intent.getStringExtra(EXTRA_ARTIST);
                String art = intent.getStringExtra(EXTRA_ARTWORK);
                Boolean playingExtra = intent.hasExtra(EXTRA_PLAYING)
                        ? intent.getBooleanExtra(EXTRA_PLAYING, true) : null;
                Long durationExtra = intent.hasExtra(EXTRA_DURATION)
                        ? intent.getLongExtra(EXTRA_DURATION, 0) : null;
                Boolean likedExtra = intent.hasExtra(EXTRA_LIKED)
                        ? intent.getBooleanExtra(EXTRA_LIKED, false) : null;
                Boolean overlayExtra = intent.hasExtra(EXTRA_OVERLAY_ON)
                        ? intent.getBooleanExtra(EXTRA_OVERLAY_ON, false) : null;
                metaChanged = isMetaChange(t, a, art, playingExtra, durationExtra,
                        likedExtra, overlayExtra, currentTitle, currentArtist, currentArtwork,
                        isPlaying, durationMs, trackLiked, overlayLyricOn);

                if (t != null && !t.isEmpty()) currentTitle = t;
                if (a != null && !a.isEmpty()) currentArtist = a;
                if (art != null) currentArtwork = art;
                if (playingExtra != null) isPlaying = playingExtra;
                /** 同步刷新画中画元数据快照（供插件进入 PiP 时读取） */
                pipTitle = currentTitle;
                pipSubtitle = currentArtist;
                pipArtwork = currentArtwork;
                pipPlaying = isPlaying;
                if (intent.hasExtra(EXTRA_POSITION)) {
                    positionMs = intent.getLongExtra(EXTRA_POSITION, 0);
                    // 记录基准时刻：后台时网页冻结不再推送，靠它外推进度
                    lastPositionStampMs = android.os.SystemClock.elapsedRealtime();
                }
                if (durationExtra != null) durationMs = durationExtra;
                if (overlayExtra != null) overlayLyricOn = overlayExtra;
                if (likedExtra != null) {
                    // 收藏是真状态，不提供"缺省沿用上一次"的隐式行为：
                    // 切歌后上一首的红心状态必须清掉，不能残留成下一首的红心
                    trackLiked = likedExtra;
                }
            }

            // 先把数据喂给系统媒体会话：锁屏的歌名/歌词/进度都来自这里
            updateMediaSession();
            syncProgressTicker();

            /**
             * 纯位置推进（标题/歌词/封面/播放态都没变）：媒体会话已在上方刷新，
             * 通知内容与上一帧完全相同，没有任何重建的必要。
             * 这是后台/熄屏时每秒一次的高频路径，也是 MIUI 熄屏 CPU 统计里
             * 渲染进程之外的重复开销来源之一。
             */
            if (foregroundStarted && !metaChanged && !ACTION_START.equals(action)) {
                return START_STICKY;
            }

            Notification notification;
            try {
                notification = buildNotification();
            } catch (Throwable bt) {
                // 通知都画不出来时，退回一个最朴素的通知：绝不能空手去 startForeground
                Log.e(TAG, "构建媒体通知失败，退回朴素通知：" + bt);
                notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                        .setContentTitle(currentTitle)
                        .setContentText(currentArtist)
                        .setSmallIcon(R.drawable.ic_notification_music)
                        .setOngoing(true)
                        .build();
            }

            // startForeground 在 Android 14+ 可能抛异常（典型场景：用户禁了通知权限）
            try {
                if (!foregroundStarted) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        // Android 10+ 必须声明具体的前台服务类型，音乐播放用 mediaPlayback
                        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                    } else {
                        startForeground(NOTIFICATION_ID, notification);
                    }
                    foregroundStarted = true;
                    Log.i(TAG, "前台服务已就绪：" + currentTitle + " - " + currentArtist);
                } else {
                    // 已在后台前台状态：只刷新通知内容，不重复走前台资格校验
                    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                    if (nm != null) nm.notify(NOTIFICATION_ID, notification);
                }
            } catch (Exception e) {
                Log.e(TAG, "startForeground 失败（大概率是通知权限被禁）：" + e.getMessage());
                // 退一步：用普通通知兜底，至少让用户能看到播放状态
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                    if (nm != null) nm.notify(NOTIFICATION_ID, notification);
                } catch (Exception ignored) {
                    /* 通知完全不可用也不影响播放 */
                }
            }
        } catch (Throwable t) {
            // 兜底：任何异常都不许把进程带崩。服务仍返回 START_STICKY 保持存活。
            //
            // ⚠️ 注意：这里的 try/catch 挡不住 RemoteServiceException。
            // 通知布局 inflate 失败是在**系统进程**里发生的，
            // 异常会由 Binder 回抛并直接终止本进程 —— 我们无从捕获。
            // 所以真正的防线是：buildNotification() 必须产出**合法**的通知
            // （这也是 setShowActionsInCompactView 那个崩溃只能靠删掉它来根治的原因）。
            Log.e(TAG, "onStartCommand 异常（已兜住，播放不受影响）：" + t);
        }

        // START_STICKY：被系统低内存回收后自动重建，保证长时间锁屏后回来仍在
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        Log.i(TAG, "前台服务销毁");
        running = false;
        try {
            progressHandler.removeCallbacks(progressTicker);
        } catch (Throwable ignored) {
            /* 定时器清理失败不影响退出 */
        }
        try {
            if (mediaSession != null) {
                mediaSession.setActive(false);
                mediaSession.release();
                mediaSession = null;
            }
        } catch (Throwable t) {
            Log.w(TAG, "释放 MediaSession 失败：" + t);
        }
        super.onDestroy();
    }

    /* ------------------------------------------------------------------ */
    /* 系统媒体会话（锁屏歌词 + 系统播放器通知的唯一来源）                    */
    /* ------------------------------------------------------------------ */

    /**
     * 建立系统级 MediaSession。
     *
     * ★ 为什么非做不可 ★
     * 实测真机得出：Android WebView（Chromium 内核）**没有把网页的
     * navigator.mediaSession 桥接到系统层**。所以哪怕网页里写了
     * mediaSession.metadata = ... 并在浏览器（PWA）中确实生效，
     * 一旦装进 APK 走 WebView，系统查询媒体会话列表也是空的：
     *     cmd media_session list-sessions  ->  Sessions: (空)
     * 系统不知道「有个播放器在放歌」，于是锁屏没有歌名/歌词，
     * 通知栏也不会变成系统播放器样式。
     *
     * 解法：由原生这边自己建一个真的 MediaSessionCompat，
     * 把网页同步过来的歌名 / 歌词 / 封面 / 播放状态喂进去。
     * 系统就会自动渲染锁屏信息与媒体通知 —— 这正是网易云的做法。
     *
     * 兼容性：MediaSessionCompat 属于 androidx.media，最低支持 API 14，
     * 全版本区间（API 24~36）行为一致，无需再写版本分支。
     */
    private void ensureMediaSession() {
        if (mediaSession != null) return;

        mediaSession = new MediaSessionCompat(this, "MusicHolo");
        mediaSession.setFlags(
                MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS
                        | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS
        );

        /**
         * 回调：用户在锁屏 / 通知栏 / 蓝牙耳机上点了控制键。
         * 这里不直接操作音频（音频在 WebView 里），而是通过静态桥
         * 转发给插件，再由插件触发网页里的对应方法 —— 保持单一音源，
         * 避免原生和网页两套播放状态打架。
         */
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                applyMediaCommand("play", true);
            }

            @Override
            public void onPause() {
                applyMediaCommand("pause", false);
            }

            @Override
            public void onSkipToNext() {
                applyMediaCommand("next", true);
            }

            @Override
            public void onSkipToPrevious() {
                applyMediaCommand("previous", true);
            }

            @Override
            public void onSeekTo(long pos) {
                /**
                 * 用户拖了通知栏进度条：原生直接定位（后台时网页被冻结，
                 * 只转发网页会没反应），同时把本地进度改成目标位置刷新一次
                 * 状态，让进度条立刻落位。
                 */
                NativeAudioPlugin audio = NativeAudioPlugin.getInstance();
                if (audio != null && audio.hasPlayer()) {
                    audio.nativeSeekTo(Math.max(0, pos));
                }
                positionMs = Math.max(0, pos);
                lastPositionStampMs = android.os.SystemClock.elapsedRealtime();
                updateMediaSession();
                dispatchToWeb("seek:" + pos);
            }

            @Override
            public void onStop() {
                dispatchToWeb("pause");
            }

            /**
             * 通知栏 / 锁屏里那些「自定义动作」（网易云风格的一排小按钮）点下来走这里。
             *
             * 现在有两个：收藏（红心）+ 桌面歌词。
             *
             * 两个都遵循同一条原则：**原生只负责把"用户点了什么"告诉网页**。
             * 桌面歌词例外——它还要在本地立刻开/关窗口，因为用户在锁屏时点的，
             * 网页可能被系统冻结，等它唤醒再执行会让人以为按钮失灵。
             * 但本地切完必须立刻 dispatchToWeb("lyric") 让网页翻设置，
             * 否则网页仍认为"关着"，下一次渲染就把窗口关掉（真踩过这个坑）。
             */
            @Override
            public void onCustomAction(String action, android.os.Bundle extras) {
                try {
                    if (CUSTOM_ACTION_LIKE.equals(action)) {
                        dispatchToWeb("like");
                        return;
                    }
                    if (CUSTOM_ACTION_OVERLAY_LYRIC.equals(action)) {
                        toggleOverlayLyric();
                        dispatchToWeb("lyric");
                    }
                } catch (Throwable t) {
                    Log.w(TAG, "自定义动作处理失败（不影响播放）：" + t);
                }
            }
        });

        try {
            mediaSession.setActive(true);
            Log.i(TAG, "系统 MediaSession 已建立并激活");
        } catch (Throwable t) {
            Log.e(TAG, "MediaSession 激活失败：" + t);
        }
    }

    /**
     * 切换桌面歌词小窗的显示状态。
     *
     * 设计要点：
     *   · **不依赖网页**。用户可能正在锁屏或别的应用里点这个按钮，
     *     此时 WebView 可能被冻结，转交网页大概率没反应。
     *     所以这里直接把 OverlayLyricService 开/关掉。
     *   · 状态同步是「最终一致」：网页下次推送 overlay 状态时会覆盖这里，
     *     两边不会长期打架。
     *   · 没权限时不硬开，只记日志——按钮点了没反应，
     *     比把用户强行弹去系统设置页打断当前操作要好。授权引导由网页侧负责。
     */
    private void toggleOverlayLyric() {
        try {
            boolean wantOn = !overlayLyricOn;

            if (wantOn && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    && !android.provider.Settings.canDrawOverlays(this)) {
                Log.w(TAG, "桌面歌词开关被忽略：未授予悬浮窗权限（SYSTEM_ALERT_WINDOW）");
                overlayLyricOn = false;
            } else {
                overlayLyricOn = wantOn;
            }

            Intent svc = new Intent(this, OverlayLyricService.class);
            if (overlayLyricOn) {
                svc.setAction(OverlayLyricService.ACTION_SHOW);
                svc.putExtra(OverlayLyricService.EXTRA_LINE,
                        currentTitle != null && !currentTitle.isEmpty() ? currentTitle : "Music Holo");
                svc.putExtra(OverlayLyricService.EXTRA_NEXT, currentArtist);
            } else {
                svc.setAction(OverlayLyricService.ACTION_HIDE);
            }
            startService(svc);

            // 通知按钮的文案/图标跟着变，用户才知道刚才那一下生效了
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIFICATION_ID, buildNotification());
            Log.i(TAG, "桌面歌词已" + (overlayLyricOn ? "开启" : "关闭"));
        } catch (Throwable t) {
            Log.e(TAG, "桌面歌词开关失败（已兜住，不影响播放）：" + t);
        }
    }

    /** 把媒体按键事件转交给网页层。网页没接就静默忽略，绝不能因此崩溃。 */
    /**
     * 执行一条系统媒体指令。
     *
     * ★ 关键：原生直控优先，不依赖网页 ★
     * ------------------------------------------------------------------
     * 真机故障（2026-11-05）：App 在后台时，通知栏 / 锁屏的暂停键无效。
     * 原因是旧实现只 `dispatchToWeb(...)`，而后台 WebView 的 JS 被冻结，
     * 指令送到网页没人执行 —— 音乐照放。
     *
     * 现在：ExoPlayer 就在 NativeAudioPlugin 里，这里直接调它，
     * 音频立刻响应；随后同步本地状态并刷新 MediaSession，
     * 最后仍把指令转发给网页（前台时网页需要知道状态变了，
     * 比如更新播放按钮文案；后台时网页冻结，转发无害）。
     *
     * @param command play / pause / next / previous / seek:<ms>
     * @param playing  期望的播放状态（用于同步 MediaSession；null 表示不变）
     */
    private void applyMediaCommand(String command, Boolean playing) {
        try {
            NativeAudioPlugin audio = NativeAudioPlugin.getInstance();
            boolean hasInstance = audio != null;
            boolean hasPlayer = hasInstance && audio.hasPlayer();
            // 诊断日志：区分「回调没触发」与「触发了但原生播放器不可用」
            Log.i(TAG, "媒体指令到达: cmd=" + command + " instance=" + hasInstance + " player=" + hasPlayer);
            boolean handled = false;
            if (audio != null && audio.hasPlayer()) {
                if ("play".equals(command)) {
                    audio.nativePlay();
                    handled = true;
                } else if ("pause".equals(command)) {
                    audio.nativePause();
                    handled = true;
                } else if ("next".equals(command)) {
                    handled = audio.nativeSeekNext();
                } else if ("previous".equals(command)) {
                    handled = audio.nativeSeekPrevious();
                } else if (command.startsWith("seek:")) {
                    try {
                        audio.nativeSeekTo(Long.parseLong(command.substring(5)));
                    } catch (NumberFormatException ignored) {
                        /* 解析失败就只做界面同步 */
                    }
                    handled = true;
                }
            }
            if (handled && playing != null) {
                isPlaying = playing;
                // 位置基准同步刷新：原生直控后基准要跟着当前实际位置走
                lastPositionStampMs = android.os.SystemClock.elapsedRealtime();
                updateMediaSession();
                syncProgressTicker();
            } else if (handled) {
                updateMediaSession();
            }
            /*
             * next 一旦由原生用预置项推进，就不要再转发给网页：
             * 网页的 step(1) 会又切一首，一次按键连跳两首。
             * 新曲目的界面状态由插件推的 advanced 事件接管。
             * 其余指令继续转发，网页在前台时需要据此对齐界面。
             */
            if (!(handled && "next".equals(command))) {
                dispatchToWeb(command);
            }
        } catch (Throwable t) {
            Log.w(TAG, "媒体指令执行失败，转发网页兜底：" + t);
            dispatchToWeb(command);
        }
    }

    private void dispatchToWeb(String command) {
        try {
            if (mediaCallback != null) {
                mediaCallback.onMediaCommand(command);
            } else {
                Log.w(TAG, "网页尚未接入媒体按键回调，忽略指令：" + command);
            }
        } catch (Throwable t) {
            Log.w(TAG, "转发媒体指令失败：" + t);
        }
    }

    /** 由插件在网页启动时注入，用于把锁屏按键回传给网页 */
    public interface MediaCallbackBridge {
        void onMediaCommand(String command);
    }

    private static MediaCallbackBridge mediaCallback;

    public static void setMediaCallback(MediaCallbackBridge bridge) {
        mediaCallback = bridge;
    }

    /**
     * 刷新 MediaSession 的元数据与播放状态。
     *
     * 这里承载了「锁屏显示歌词」的实现：网页把当前歌词放在 artist 字段里
     * （见 src/hooks/usePlayer.ts 的 MediaMetadata 写入逻辑），
     * 于是锁屏副标题就变成了歌词。
     */
    /**
     * 按播放状态启停后台进度心跳。
     *
     * 播放中才需要：暂停时进度不该继续走（否则锁屏进度条会自己往前爬）。
     * 重复调用是安全的 —— 先移除再按需挂上，不会叠加多个定时器。
     */
    private void syncProgressTicker() {
        try {
            progressHandler.removeCallbacks(progressTicker);
            if (isPlaying) {
                progressHandler.postDelayed(progressTicker, 1000);
            }
        } catch (Throwable t) {
            Log.w(TAG, "进度心跳启停失败（不影响播放）：" + t);
        }
    }

    private void updateMediaSession() {
        updateMediaSessionWithPosition(positionMs, android.os.SystemClock.elapsedRealtime());
    }

    /**
     * 用指定位置刷新系统媒体会话。
     *
     * @param displayPositionMs 这次要对外显示的位置（后台时是外推值）
     * @param stampMs            本次位置对应的 elapsedRealtime 基准
     */
    private void updateMediaSessionWithPosition(long displayPositionMs, long stampMs) {
        ensureMediaSession();
        if (mediaSession == null) return;

        try {
            MediaMetadataCompat.Builder md = new MediaMetadataCompat.Builder()
                    .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
                    .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentArtist)
                    .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, "Music Holo");

            Bitmap art = null;
            if (currentArtwork != null && !currentArtwork.isEmpty()
                    && currentArtwork.equals(artworkKey)) {
                art = cachedArtwork;
            }
            if (art != null) {
                md.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, art);
            }
            // 注意：这里先不 setMetadata —— 下面算出 duration 后一次性下发，
            // 避免通知/锁屏先画一版没有总时长的进度条再闪一次


            // 播放状态决定锁屏显示「播放」还是「暂停」
            int state = isPlaying
                    ? PlaybackStateCompat.STATE_PLAYING
                    : PlaybackStateCompat.STATE_PAUSED;

            /**
             * ★ 进度条能不能出现、能不能拖，全看这里 ★
             * 系统（MIUI 的播放器通知 / 锁屏播放器）渲染可拖动进度条的条件：
             *   1. metadata 带 METADATA_KEY_DURATION（总刻度）
             *   2. setActions 含 ACTION_SEEK_TO（允许拖动）
             *   3. setState 带 lastPositionUpdateTime —— 系统据此结合 speed
             *      自行推算「现在播到哪」，通知条才会平滑行走，
             *      不依赖网页高频推送位置。
             * 此前 metadata 没放时长、setState 用了 3 参重载 ——
             * 这就是「通知栏没有时长、无法拖动进度」的原因。
             *
             * 注意：androidx.media 1.7.0 的 Builder 只有
             * setState(state, position, speed) 与
             * setState(state, position, speed, lastPositionUpdateTime) 两个重载，
             * 平台原生 PlaybackState 的 5 参版本（多 bufferedPosition）这里没有，
             * 别照着系统文档写，编译不过。
             */
            PlaybackStateCompat.Builder pb = new PlaybackStateCompat.Builder()
                    .setActions(PlaybackStateCompat.ACTION_PLAY
                            | PlaybackStateCompat.ACTION_PAUSE
                            | PlaybackStateCompat.ACTION_PLAY_PAUSE
                            | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
                            | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                            | PlaybackStateCompat.ACTION_SEEK_TO);

            /**
             * 通知栏 / 锁屏的一排小按钮 —— 复刻网易云音乐的做法。
             * ------------------------------------------------------------------
             * 对照实测：网易云 9.3.40 的 MediaSession 里注册了 5 个自定义动作：
             *   Action:mName='like' / 'lyric' / '收藏' / '播放模式' / '播放倍速'
             * 我们取其中两个最高频的，顺序也照它摆 —— 收藏在左、桌面歌词在右。
             *
             * 用 CustomAction 而不是 NotificationCompat.addAction 的理由：
             *   · CustomAction 挂在 PlaybackState 上，由系统媒体控件渲染，
             *     不占通知的 action 索引位，因此**不需要**也是**不应该**调用
             *     setShowActionsInCompactView —— 那条路径索引写错就让系统
             *     在它自己进程里 inflate 越界、抛 BadForegroundServiceNotificationException
             *     直接杀掉本进程（我们 try/catch 拦不住，异常在系统侧抛的）。
             *   · 传输控件（播放/暂停/上下曲）与它共存，互不挤占。
             *
             * ⚠️ 但实测发现：只挂 CustomAction，**通知栏里根本不渲染**！
             * MediaStyle 只画 NotificationCompat.addAction 加进来的按钮，
             * CustomAction 只对锁屏/系统媒体控件/QSPad 生效。
             * 所以 buildNotification() 里会把这些按钮**再加一遍** addAction，
             * 两边各一份、各自渲染，互不影响。
             *
             * 点击分发不走 PendingIntent，而是 MediaSession.onCustomAction 回调
             * （见 setCallback），系统统一处理，少一层跨进程跳转。
             */
            try {
                // ① 收藏（左）—— 与通知栏按钮同一套图标，锁屏和通知栏长得一样
                PlaybackStateCompat.CustomAction likeAction =
                        new PlaybackStateCompat.CustomAction.Builder(
                                CUSTOM_ACTION_LIKE,
                                trackLiked ? "取消收藏" : "收藏",
                                trackLiked
                                        ? R.drawable.ic_notification_liked
                                        : R.drawable.ic_notification_like)
                                .build();
                pb.addCustomAction(likeAction);
            } catch (Throwable t) {
                Log.w(TAG, "收藏自定义动作添加失败（不影响播放）：" + t);
            }
            try {
                // ② 桌面歌词（右）
                PlaybackStateCompat.CustomAction lyricAction =
                        new PlaybackStateCompat.CustomAction.Builder(
                                CUSTOM_ACTION_OVERLAY_LYRIC,
                                overlayLyricOn ? "关闭桌面歌词" : "桌面歌词",
                                overlayLyricOn
                                        ? R.drawable.ic_notification_lyrics_off
                                        : R.drawable.ic_notification_lyrics)
                                .build();
                pb.addCustomAction(lyricAction);
            } catch (Throwable t) {
                Log.w(TAG, "桌面歌词自定义动作添加失败（不影响播放）：" + t);
            }
            if (durationMs > 0) {
                // 元数据里的时长：播放器的总刻度
                md.putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durationMs);
                /**
                 * ★ 进度条隔段时间清零的根因就在这行 ★
                 *
                 * lastPositionUpdateTime 必须用 SystemClock.elapsedRealtime()
                 * （开机至今的毫秒数），绝不能用 System.currentTimeMillis()
                 * （墙上时钟，1970 起算）。androidx 文档原文：
                 *   "as in SystemClock.elapsedRealtime()"
                 *
                 * 上一版误传了墙上时间：数值比 elapsedRealtime 大了几十年，
                 * 系统一看"这个时间戳在未来"，外推 (now - updateTime) * speed
                 * 得到巨大负数，位置被夹到 0 ——
                 * 于是每次同步后进度条短暂跳到正确位置，
                 * 下一次系统重算又滑回 0，观感就是"隔段时间自动清零"。
                 *
                 * 暂停时（speed=0）没有外推所以不受影响，
                 * 这也解释了为什么只有播放中出现清零。
                 */
                pb.setState(state, displayPositionMs, isPlaying ? 1.0f : 0.0f,
                        stampMs);
            } else {
                pb.setState(state, displayPositionMs, isPlaying ? 1.0f : 0.0f);
            }
            mediaSession.setMetadata(md.build());
            mediaSession.setPlaybackState(pb.build());

        } catch (Throwable t) {
            // 元数据刷新失败只影响锁屏展示，绝不能影响播放
            Log.w(TAG, "MediaSession 元数据刷新失败：" + t);
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    /* ------------------------------------------------------------------ */
    /* 通知构建                                                            */
    /* ------------------------------------------------------------------ */

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "音乐播放",
                NotificationManager.IMPORTANCE_LOW // LOW：不在状态栏弹横幅，但常驻可见
        );
        channel.setDescription("保持后台播放不被系统中断");
        channel.setShowBadge(false);
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC); // 锁屏可见
        nm.createNotificationChannel(channel);
    }

    private Notification buildNotification() {
        // 点击通知回到 App
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle(currentTitle)
                .setContentText(currentArtist)
                .setSmallIcon(R.drawable.ic_notification_music)
                .setContentIntent(contentIntent)
                .setOngoing(isPlaying)              // 播放中不可划掉，防误杀
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        // 不设 setSilent：保留系统媒体样式接管（MediaStyle 由 WebView 的 MediaSession 自动挂载）

        /**
         * 封面绝不能在这里同步下载！
         * 本方法运行在主线程（onStartCommand -> startForeground 就在主线程），
         * 而 loadArtwork 是 3 秒超时的阻塞网络请求 —— 隧道/网络一抖，
         * 主线程被卡住 3 秒就是一次 ANR，系统会直接把 App 判死，
         * 表现恰恰就是用户最怕的「切个应用回来音乐没了」。
         *
         * 改用内存缓存 + 后台线程：命中缓存立刻用；没命中就先用文字出通知，
         * 后台下载完再 notify() 一次把封面补上。
         */
        if (currentArtwork != null && !currentArtwork.isEmpty()) {
            Bitmap cached = currentArtwork.equals(artworkKey) ? cachedArtwork : null;
            if (cached != null) {
                builder.setLargeIcon(cached);
            } else {
                requestArtwork(currentArtwork);
            }
        }

        /**
         * 系统播放器样式（带封面 / 播放暂停 / 上一首下一首 / 进度条）
         * 不是靠手写按钮拼出来的，而是 MediaStyle + MediaSessionCompat 组合的结果：
         *   - setMediaSession(...) 让系统知道这条通知属于哪个媒体会话
         *   - 系统随后自动把该会话的元数据和传输控件渲染进通知与锁屏
         * 这正是网易云 / QQ 音乐的做法。
         *
         * ★ 通知栏按钮必须走 addAction，只挂 CustomAction 在通知里根本不渲染 ★
         * 曾经以为「MediaStyle + PlaybackState.CustomAction」就够，
         * 实测真机上通知栏干干净净一个按钮都没有：
         *   · MediaStyle 只渲染 NotificationCompat.addAction 加进来的按钮
         *   · CustomAction 只对锁屏 / 系统媒体控件 / 车机等生效
         * 所以两个入口都要加：这里 addAction 管通知栏，
         * updateMediaSession() 里的 addCustomAction 管锁屏与系统媒体控件。
         *
         * ⚠️ setShowActionsInCompactView 的铁律（真机踩过坑，异常在系统进程里抛，
         *    本进程 try/catch 拦不住，直接被杀）：
         *    索引引用的位置必须有对应的 addAction，否则 inflate 越界。
         * 因此下面的写法是「先 addAction，再按实际个数声明索引」，永远成对。
         *
         * ⚠️ 索引不能用 3/4/5 —— 那是 MediaStyle 预留给系统传输控件
         *    （上一首/播放暂停/下一首）的位置。只用 0 和 1，绝不冲突。
         */
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            /* ① 收藏（左）—— 空心心=未收藏，实心心=已收藏 */
            builder.addAction(
                    trackLiked ? R.drawable.ic_notification_liked : R.drawable.ic_notification_like,
                    trackLiked ? "取消收藏" : "收藏",
                    servicePendingIntent(ACTION_LIKE, 2001));

            /* ② 桌面歌词（右）—— 气泡=开着，气泡带斜杠=关着 */
            builder.addAction(
                    overlayLyricOn ? R.drawable.ic_notification_lyrics_off
                            : R.drawable.ic_notification_lyrics,
                    overlayLyricOn ? "关闭桌面歌词" : "桌面歌词",
                    servicePendingIntent(ACTION_OVERLAY_LYRIC_TOGGLE, 2002));

            androidx.media.app.NotificationCompat.MediaStyle style =
                    new androidx.media.app.NotificationCompat.MediaStyle();
            if (mediaSession != null) {
                style.setMediaSession(mediaSession.getSessionToken());
            }
            // 两个按钮都进折叠态；索引 0/1 与上面 addAction 的顺序严格对应
            style.setShowActionsInCompactView(0, 1);

            builder.setStyle(style);
        }

        return builder.build();
    }

    /**
     * 为通知栏按钮造一个指向自己的 PendingIntent（服务动作）。
     *
     * 为什么不直接用 setPendingIntent 之类：通知按钮的标准做法就是
     * PendingIntent.getService，点击后走 onStartCommand 分发。
     *
     * requestCode 必须不同 —— 两个按钮的 Intent 除了 action 之外完全一样，
     * 若共用一个 requestCode，PendingIntent 的 equality 判定会把它们当成同一个，
     * 后加的那条覆盖前一条，表现为「两个按钮点的都是同一个功能」。
     *
     * FLAG_IMMUTABLE（API 23+）：外部无法篡改 Intent 内容；
     * API 23 以下没有这个常量，只能退回 UPDATE_CURRENT，
     * 那时系统尚未强制该约束。
     *
     * 这里是构建通知的同一线程，任何异常都会被 buildNotification 的调用方兜住，
     * 不会把播放带崩。
     */
    private PendingIntent servicePendingIntent(String action, int requestCode) {
        Intent i = new Intent(this, BackgroundAudioService.class);
        i.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getService(this, requestCode, i, flags);
    }

    /**
     * 异步补封面：下载完成后重新发一次通知。
     *
     * ★ 注意线程创建写法 ★
     * 必须写成 new Thread(runnable) —— 早期版本误写成 new Thread(runnable, "名字")，
     * 那会命中「Runnable + 线程栈大小」的重载，把字符串当数字解析，
     * 在**主线程**抛 NumberFormatException 直接把进程带崩。
     * 线程名改用 setName，语义明确且不会有重载陷阱。
     */
    private void requestArtwork(final String url) {
        if (url.equals(pendingArtwork)) return;  // 同一张图正在下，别重复排队
        pendingArtwork = url;

        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                final Bitmap bm = loadArtwork(url);
                if (bm == null) {
                    pendingArtwork = null;
                    return;
                }
                cachedArtwork = bm;
                artworkKey = url;
                pendingArtwork = null;

                // 回到主线程刷新系统媒体会话 + 通知（通知只能在主线程发）
                new android.os.Handler(android.os.Looper.getMainLooper()).post(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            updateMediaSession();   // 封面进锁屏
                        } catch (Throwable ignored) {
                            /* 封面刷新失败不影响播放 */
                        }
                        try {
                            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                            if (nm != null) nm.notify(NOTIFICATION_ID, buildNotification());
                        } catch (Throwable ignored) {
                            /* 通知刷新失败无所谓，播放不受影响 */
                        }
                    }
                });
            }
        });
        t.setName("holo-artwork");
        t.setDaemon(true);
        t.start();
    }

    /**
     * 加载封面（失败无所谓，通知退化为纯文本）。
     * 注意：本方法只允许在**后台线程**调用 —— 它是阻塞网络请求。
     * 主线程路径见 buildNotification 的说明。
     */
    private Bitmap loadArtwork(String urlStr) {
        try {
            URL url = new URL(urlStr);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(3000);
            conn.setReadTimeout(3000);
            conn.setDoInput(true);
            conn.connect();
            InputStream in = conn.getInputStream();
            Bitmap bm = BitmapFactory.decodeStream(in);
            in.close();
            conn.disconnect();
            return bm;
        } catch (Exception e) {
            Log.w(TAG, "封面加载失败（不影响播放）：" + e.getMessage());
            return null;
        }
    }
}
