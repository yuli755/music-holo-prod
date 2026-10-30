package com.musicholo.app;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

/**
 * 跨应用悬浮歌词 · Music Holo
 * ==================================================================
 * 用户要的第 ③ 层悬浮歌词：显示在**其他应用之上**的系统级小窗
 * （网易云桌面歌词同款）。
 *
 * 为什么必须原生做：网页元素（包括 WebView 里的悬浮歌词）永远被困在
 * 自己的窗口内；想盖在微信/桌面之上，唯一合法通道是 WindowManager
 * 的 TYPE_APPLICATION_OVERLAY 类型窗口 + 用户手动授予
 * 「显示在其他应用上层」权限。这是平台安全模型，没有网页侧的等价物。
 *
 * 设计约束（与整个项目一致的红线）：
 *   1. 绝不碰音频 —— 歌词由网页通过 BackgroundAudioPlugin 推进来，
 *      本服务只渲染文字。哪怕悬浮窗整个挂掉，播放也毫发无损。
 *   2. 全程 try/catch —— 悬浮窗权限、窗口参数在不同 ROM 上差异极大
 *      （MIUI 的叠加层管控尤其严格），任何异常只写日志、撤窗重来，
 *      绝不向上抛崩进程。
 *   3. 低频更新 —— 网页侧已有 1.2 秒节流，这里是显示端不做二次加工。
 *
 * 交互：
 *   - 按住拖动：移动位置，落点存 SharedPreferences 下次恢复
 *   - 轻点：回到 App（用户想控制播放时的最短路径）
 */
public class OverlayLyricService extends Service {

    private static final String TAG = "MusicHoloOverlay";

    public static final String ACTION_SHOW = "com.musicholo.app.action.OVERLAY_SHOW";
    public static final String ACTION_HIDE = "com.musicholo.app.action.OVERLAY_HIDE";

    public static final String EXTRA_LINE = "line";
    public static final String EXTRA_NEXT = "next";
    public static final String EXTRA_COLOR = "color";      // "#RRGGBB"
    public static final String EXTRA_SIZE_SP = "sizeSp";   // 字号
    public static final String EXTRA_DUAL = "dual";        // 是否两行
    /** 整体不透明度 0~100（默认 100）。0 会让窗口彻底看不见，按 20 兜底 */
    public static final String EXTRA_ALPHA = "alpha";
    /** 背景底衬：0 无底（默认）/ 1 半透明黑 / 2 毛玻璃感深色圆角 */
    public static final String EXTRA_BG = "bg";
    /** 锁定位置：true 时不再响应拖动，且触摸直接穿透到下层应用 */
    public static final String EXTRA_LOCK = "lock";
    /**
     * 是否在小窗上显示一排播放控制（上一首 / 播放暂停 / 下一首）。
     * 对标网易云的 CLICK_NEXT_BUTTON_DESKTOP_LYRIC / CLICK_PREV_BUTTON_DESKTOP_LYRIC：
     * 它把切歌按钮直接放在桌面歌词上，用户在别的应用里不用回 App 就能切歌。
     */
    public static final String EXTRA_CONTROLS = "controls";
    /** 是否正在播放：决定播放/暂停按钮显示哪个图标 */
    public static final String EXTRA_PLAYING = "playing";
    /**
     * 逐字扫色（卡拉OK）时间轴：每字 "起,止"（曲目毫秒）逗号串接。
     * 对标网易云/QQ桌面歌词的灵魂交互 —— 当前句随演唱进度逐字点亮。
     * 网页只在换行时推一次（带锚点校准），原生自走时钟，不新增高频 IPC。
     */
    public static final String EXTRA_KARAOKE = "karaoke";
    /** 锚点：推送那一刻网页侧的音频位置（毫秒） */
    public static final String EXTRA_ANCHOR_AUDIO_MS = "anchorAudioMs";
    /** 锚点：推送那一刻的毫秒时间戳（System.currentTimeMillis 口径） */
    public static final String EXTRA_ANCHOR_AT = "anchorAt";
    /** 播放倍速：原生自推时钟要乘它（0.5x~2x） */
    public static final String EXTRA_RATE = "rate";

    private static final String PREFS = "holo_overlay_pos";

    /**
     * 当前是否在播放。
     *
     * 只有扫色需要它：暂停时要把 SweepLyricView 的时钟冻住，
     * 否则音频停了歌词还会继续"唱"下去。
     * 逐字扫色的时间轴/锚点/倍速全部存在 SweepLyricView 自己身上，
     * 这里不留副本 —— 两份状态必然不同步。
     */
    private boolean playingNow = false;

    private WindowManager windowManager;
    private LinearLayout root;
    /** 主行歌词：用 SweepLyricView 才有逐字扫色能力（普通 TextView 画不出） */
    private SweepLyricView lineView;
    private TextView nextView;
    private WindowManager.LayoutParams params;
    private boolean attached = false;
    /** 位置锁定：true 时忽略拖动。小窗面板上的「锁定」控制的就是它 */
    private boolean locked = false;
    /**
     * 触摸穿透：窗口加 FLAG_NOT_TOUCHABLE，触摸直接落到下层应用。
     *
     * **只由 App 设置里的「锁定位置」驱动，小窗面板不碰它。**
     * 理由是一条硬约束：窗口一旦 NOT_TOUCHABLE，小窗自己也收不到任何触摸，
     * 于是面板上的解锁键就永远点不到了 —— 如果面板也能开穿透，
     * 用户点一下就把自己关在门外，唯一出路是去 App 设置（而那时网页值可能没变化，
     * 触发不了解锁逻辑），最后只能卸载重装。
     *
     * 所以职责这么分：
     *   面板锁  = 只禁止拖动，窗口照样可触摸 → 面板随时能解锁
     *   App 设置 = 位置锁 + 穿透，解锁入口在网页侧，永远可达
     */
    private boolean touchThrough = false;
    /** 窗口当前**实际**是否可触摸，用来判断是否需要真的改 flags */
    private boolean windowTouchable = true;

    /** 当前生效的字号（sp）：双击/双指缩放都作用在它上面 */
    private int currentSizeSp = 20;
    /** 用户在这个小窗上手动缩放后的字号；0 表示没手动调过，跟随网页设置 */
    private int userSizeSp = 0;
    /** 上一次网页下发的字号，用来判断"是网页主动改了"→ 放弃本地覆盖 */
    private int lastWebSizeSp = -1;

    /** 是否显示播放控制按钮行（上一首/播放暂停/下一首/设置/关闭） */
    private boolean controls = false;
    /**
     * 工具栏显隐模式（对标网易云桌面歌词的交互模型，实测其默认行为）：
     *   平时只显示歌词本体，干净不挡视线；
     *   用户轻点歌词 → 浮现工具栏（含 logo 回 App / 切歌 / 设置 / 关闭），
     *   5.5 秒无操作自动收起。
     *
     * 之前工具栏要么常驻要么完全隐藏（由网页 controls 开关二选一），
     * 常驻显得笨重、隐藏则找不到设置入口 —— 这正是"没有网易云好用"的核心差距。
     * web 的 controls 参数保留：true = 常驻（老用户偏好），false = 点按浮现（新默认）。
     */
    private boolean controlsAlways = false;
    /** 工具栏当前是否可见（浮现模式下的实时状态） */
    private boolean toolbarVisible = false;
    /** 工具栏自动收起定时器回调（主线程） */
    private final Runnable hideToolbarTask = new Runnable() {
        @Override public void run() { setToolbarVisible(false); }
    };
    private final Handler toolbarHandler = new Handler(android.os.Looper.getMainLooper());
    /** 工具栏浮现驻留时长：网易云实测约 5s，取其值 */
    private static final long TOOLBAR_DWELL_MS = 5500L;
    /** 双击判定窗口（毫秒）；两次 ACTION_UP 间距小于它就按"双击"处理 */
    private static final long DOUBLE_TAP_MS = 320L;
    /** 上一次轻点的时刻（双击判定用） */
    private long lastTapAt = 0L;
    /** 当前是否在播放，决定播放暂停按钮的图标 */
    private boolean playing = false;
    /** 控制按钮容器；没开控制时是 null */
    private LinearLayout controlRow;

    /* ---- 设置面板（对标网易云 floatLyricSettingContainer）----
     * 网易云那套桌面歌词的完整组件树（从它的 APK 里挖出来的资源 ID）：
     *   floatLyricContainer 根容器
     *   ├─ floatLyricDrawArea     歌词绘制区
     *   │  ├─ firstFloatLyricLine  当前行（主）
     *   │  ├─ secondFloatLyricLine 下一行（次）
     *   │  └─ floatLyricMask       遮罩
     *   ├─ floatLyricController   控制器：Logo/Pre/Toggle/Next/Setting
     *   ├─ floatLyricCloseBtn     关闭
     *   └─ floatLyricSettingContainer 设置面板
     *      ├─ floatLyricPalette + 色块(蓝/绿/橙/紫/红)
     *      ├─ floatLyricTextLarger / TextSmaller   字号增减
     *      ├─ floatLyricControllerLockContainer    锁定
     *      └─ lyric_showOtherLyricMark             异站歌词标记
     * 前两版只做了「主行+次行+三个播放键」，缺的正是最后那一整块；
     * 这里按它的结构补齐（配色 / 字号 / 锁定 / 关闭），但不搬它的美术资产。
     */
    /** 设置面板容器；showSettings 控制显隐 */
    private LinearLayout settingsPanel;
    /** 「设置」按钮本身，需要跟着面板开合换图标 */
    private ImageButton btnSettings;
    /** 设置面板当前是否展开 */
    private boolean showSettings = false;
    /** 用户在小窗本地选的字幕颜色（0 = 没选过，跟随网页下发） */
    private int localColorArgb = 0;
    /** 选色后高亮那个色块，其余恢复常态 */
    private ImageButton selectedSwatch = null;
    /** 设置面板里显示当前字号的那个文本（A- / A+ 要跟着刷新） */
    private TextView sizeLabel;

    /* ---- 面板直调透明度（用户点名项："透明度只能在 App 深处调，小窗上够不着"）----
     * 与字号/配色同一套仲裁规则：面板改了立刻生效并**回写网页**（单一事实源，
     * 重启也留得住）；网页侧的值真的变了（用户回到 App 设置里调）则本地让位。
     */
    private TextView alphaLabel;
    private SeekBar alphaSeek;
    /** 当前生效的不透明度 20~100 */
    private int currentAlpha = 100;
    /** 用户在小窗面板上拖出来的不透明度（0 = 没拖过，跟随网页下发） */
    private int localAlpha = 0;
    /** 上一次网页下发的不透明度：判断"是网页主动改了" → 放弃本地覆盖 */
    private int lastWebAlpha = -1;
    /** 上一次网页下发的颜色 hex：同上，修"网页改了颜色、小窗永远不理"的死账 */
    private String lastWebColorHex = null;
    /** 上一次网页下发的底衬：面板拖透明度时要用它重画底衬 */
    private int lastWebBg = 0;
    private static final int ALPHA_MIN = 20;
    private static final int ALPHA_MAX = 100;
    /** 面板改动回写网页的防抖：滑块每移一格就发一轮 IPC 会把 WebView 敲醒太多次 */
    private static final long WEB_SYNC_DEBOUNCE_MS = 420L;
    private final Handler webSyncHandler = new Handler(android.os.Looper.getMainLooper());
    /** 待回写的键值（面板上连改透明度+颜色时合并成一条命令，少一次往返） */
    private final java.util.LinkedHashMap<String, String> pendingOverlaySet =
            new java.util.LinkedHashMap<String, String>();
    private final Runnable pushOverlaySetTask = new Runnable() {
        @Override public void run() {
            if (pendingOverlaySet.isEmpty()) return;
            StringBuilder sb = new StringBuilder("overlaySet:");
            boolean first = true;
            for (java.util.Map.Entry<String, String> e : pendingOverlaySet.entrySet()) {
                if (!first) sb.append(',');
                first = false;
                sb.append(e.getKey()).append('=').append(e.getValue());
            }
            pendingOverlaySet.clear();
            try {
                Intent i = new Intent(OverlayLyricService.this, BackgroundAudioService.class);
                i.setAction(BackgroundAudioService.ACTION_OVERLAY_SET);
                i.putExtra(BackgroundAudioService.EXTRA_OVERLAY_PAYLOAD, sb.toString());
                startService(i);
            } catch (Throwable t) {
                android.util.Log.w(TAG, "回写网页设置失败（本地仍生效）：" + t);
            }
        }
    };
    /**
     * 单击 SeekBar 轨道（零位移）时的提交兜底：见监听器注释。
     * 只 commit 当前值；若 onProgressChanged 之后真的来了 onStopTrackingTouch，
     * 那边会 removeCallbacks 并抢先提交，这里自然撤销（幂等）。
     */
    private final Runnable commitAlphaPending = new Runnable() {
        @Override public void run() {
            applyLocalAlpha(currentAlpha, true);
        }
    };
    /** 开窗后工具条自动浮现一次：让用户发现"点一下还有这层"，之后不再打扰 */
    private boolean toolbarAutoShown = false;    private final Runnable autoShowToolbarTask = new Runnable() {
        @Override public void run() {
            // 常驻模式本来就看得见；窗口可能已经在这 400ms 里被撤掉
            if (attached && !controlsAlways) setToolbarVisible(true);
        }
    };

    /** 歌词配色 —— 与网页 FLOATING_COLOR_STYLES 的 solid 一一对齐（两端同一张色板）。
     *  以前原生自造六色（#7EC8F0 之类），和网页设置页的色板谁也对不上谁，
     *  小窗上选完色、回到 App 里高亮的却是另一个色块 —— 统一成网页那一份。 */
    private static final int[] LYRIC_COLORS = {
            0xFFFFFFFF, // 通透纯白 white（默认）
            0xFF38EF7D, // 赛博青 cyan
            0xFFFF0844, // 全息绯红 crimson
            0xFFF6D365, // 流金岁月 gold
            0xFFB224EF, // 幻梦紫罗兰 violet
            0xFF00B09B, // 翠玉微光 emerald
    };
    private static final String[] LYRIC_COLOR_NAMES = {
            "通透纯白", "赛博青", "全息绯红", "流金岁月", "幻梦紫罗兰", "翠玉微光",
    };
    /** 与网页 FloatingLyricColor 的键名对齐：回写网页时用这个，不用 hex */
    private static final String[] LYRIC_COLOR_KEYS = {
            "white", "cyan", "crimson", "gold", "violet", "emerald",
    };

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // 与 BackgroundAudioService 同样的铁律：任何异常不许崩进程
        try {
            String action = intent != null ? intent.getAction() : ACTION_SHOW;
            if (ACTION_HIDE.equals(action)) {
                detach();
                stopSelf();
                return START_NOT_STICKY;
            }

            String line = intent != null ? intent.getStringExtra(EXTRA_LINE) : null;
            String next = intent != null ? intent.getStringExtra(EXTRA_NEXT) : null;
            String color = intent != null ? intent.getStringExtra(EXTRA_COLOR) : null;
            int sizeSp = intent != null ? intent.getIntExtra(EXTRA_SIZE_SP, 16) : 16;
            boolean dual = intent != null && intent.getBooleanExtra(EXTRA_DUAL, false);
            // 新增三项可配置：不透明度、背景底衬、位置锁定
            int alpha = intent != null ? intent.getIntExtra(EXTRA_ALPHA, 100) : 100;
            int bg = intent != null ? intent.getIntExtra(EXTRA_BG, 0) : 0;
            boolean lock = intent != null && intent.getBooleanExtra(EXTRA_LOCK, false);
            boolean showControls = intent != null && intent.getBooleanExtra(EXTRA_CONTROLS, false);
            boolean playingNow = intent != null && intent.getBooleanExtra(EXTRA_PLAYING, false);

            /* ---- 逐字扫色（卡拉OK）----
             * 四个参数必须一起更新：只有 span 没有锚点，原生不知道"现在唱到哪"，
             * 扫色会从 0 开始乱跳；只有锚点没有 span，则没有可点亮的对象。
             * 所以 hasExtra(EXTRA_KARAOKE) 才采信，否则退回整行高亮兜底。
             */
            if (intent != null && intent.hasExtra(EXTRA_KARAOKE)) {
                String kStr = intent.getStringExtra(EXTRA_KARAOKE);
                long anchorMs = intent.getLongExtra(EXTRA_ANCHOR_AUDIO_MS, 0L);
                /* 锚点为 0 且时间轴指向较后的位置 —— 扫色必然一个字都不亮
                 * （算出来的播放位置追不上任何一个字）。
                 *
                 * 这个告警真机上抓到过一次真实事故：BackgroundAudioPlugin 用
                 * putExtra(Integer) 写入、这里用 getLongExtra 读取，Bundle 类型
                 * 不匹配会静默返回默认值 0。所以看到这条日志先怀疑"链路类型
                 * 没对齐"，其次才是"网页侧 currentTime 还没就绪"。 */
                if (anchorMs == 0L && kStr != null && kStr.length() > 8) {
                    android.util.Log.w(TAG, "逐字时间轴锚点为 0，扫色将无法推进："
                            + "检查 EXTRA_ANCHOR_AUDIO_MS 的存取类型是否一致（Long/Long）。len="
                            + kStr.length());
                }
                updateKaraoke(
                        kStr,
                        anchorMs,
                        intent.getLongExtra(EXTRA_ANCHOR_AT, 0L),
                        intent.getFloatExtra(EXTRA_RATE, 1.0f));
            }
            this.playingNow = playingNow;

            if (!attached) attach();
            if (!attached) {
                // attach 失败（大概率是权限刚被撤销）：自我了断，网页侧探活后会知道
                stopSelf();
                return START_NOT_STICKY;
            }
            render(line, next, color, sizeSp, dual, alpha, bg, lock, showControls, playingNow);
        } catch (Throwable t) {
            android.util.Log.e(TAG, "悬浮歌词处理异常（已兜住）：" + t);
        }
        return START_STICKY;
    }

    /* ------------------------------------------------------------------ */

    private void attach() {
        try {
            root = new LinearLayout(this);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setGravity(Gravity.CENTER_HORIZONTAL);
            int padH = dp(14);
            int padV = dp(6);
            root.setPadding(padH, padV, padH, padV);
            /**
             * 窗口最小宽度（真机实测踩出来的）：窗宽由歌词行决定，短句时只有
             * 319px(Android实测116dp) —— 而工具条 6 键要 6×40dp=240dp 内容宽、
             * 面板色板行要 ≈168dp，超出部分全在窗口表面外被裁：短句歌词下
             * 「下一首/设置/关闭」和透明度滑块都摸不着。取 270dp
             * （240dp 内容 + 28dp 内边距），所有子行都放进窗宽里。
             */
            root.setMinimumWidth(dp(270));

            GradientDrawable bg = new GradientDrawable();
            bg.setCornerRadius(dp(18));
            // 半透明深色圆角底：任何壁纸上文字都读得清（配合文字描边双保险）
            bg.setColor(0x66000000);
            root.setBackground(bg);

            /**
             * 主行必须用 SweepLyricView：它是 TextView 的子类，多出来的能力就是
             * 逐字扫色（同一行画两遍 + clipRect 裁切）。没有时间轴时
             * onDraw 直接走 super，行为与普通 TextView 完全一致，
             * 所以这里替换掉 TextView 对非扫色路径零影响。
             */
            lineView = new SweepLyricView(this);
            lineView.setSingleLine(true);
            lineView.setTextColor(Color.WHITE);
            /* 主行加粗：网易云桌面歌词当前句明显比次句重一档，
             * 我们此前两行同字重，远距离（歌词在屏幕边缘、背后还有壁纸）就读不出主次。 */
            lineView.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
            // 描边近似：阴影双层（原生 TextView 无 stroke，浅色壁纸下够用）
            lineView.setShadowLayer(dp(3), 0, 0, 0xAA000000);

            nextView = new TextView(this);
            nextView.setSingleLine(true);
            nextView.setTextColor(0xAAFFFFFF);
            nextView.setTypeface(Typeface.DEFAULT, Typeface.NORMAL);
            nextView.setShadowLayer(dp(3), 0, 0, 0xAA000000);
            nextView.setVisibility(View.GONE);

            /* 两行之间留 2dp：原来紧贴着，加粗后基线视觉上更挤 */
            LinearLayout.LayoutParams nextLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT);
            nextLp.topMargin = dp(2);

            root.addView(lineView);
            root.addView(nextView, nextLp);

            /* ---- 播放控制按钮行 ----
             * 对标网易云 floatLyricController：它把「上一首 / 播放暂停 / 下一首」
             * 直接放在桌面歌词上（dex 常量 CLICK_NEXT_BUTTON_DESKTOP_LYRIC /
             * CLICK_PREV_BUTTON_DESKTOP_LYRIC），用户在微信/桌面上不打断当前应用
             * 就能切歌 —— 这是悬浮窗比通知栏更顺手的地方，因为通知栏要下拉才能看到，
             * 而小窗一直摆在眼前。
             *
             * 这一版按它的完整结构补齐为 **5 个按钮**：
             *   上一首 / 播放暂停 / 下一首 / 设置 / 关闭
             * 后两个是之前缺的 —— 网易云有 floatLyricControllerSetting 和
             * floatLyricCloseBtn，我们只有三个播放键，用户想改配色/字号/锁定
             * 或者关掉小窗，都只能退回 App 里翻设置。
             *
             * 尺寸：5 个按钮 + 2dp 边距 ≈ 200dp，正好落在网易云实测出来
             * 的悬浮歌词窗宽（552px @ 2.75 = 201dp）上，不会撑得比歌词还宽。
             */
            controlRow = new LinearLayout(this);
            controlRow.setOrientation(LinearLayout.HORIZONTAL);
            controlRow.setGravity(Gravity.CENTER);
            controlRow.setVisibility(View.GONE);
            // 网易云工具栏第一位是 logo（点它回到 App）。我们此前只能"轻点歌词回 App"，
            // 一旦工具栏模式改了就必须留显式入口，否则回 App 这条路就藏没了。
            controlRow.addView(makeControlButton(
                    R.drawable.ic_notification_music, "打开 Music Holo", "__openapp", false));
            controlRow.addView(makeControlButton(
                    R.drawable.ic_media_previous, "上一首", "previous", false));
            controlRow.addView(makeControlButton(
                    R.drawable.ic_media_play, "播放/暂停", "toggle", true));
            controlRow.addView(makeControlButton(
                    R.drawable.ic_media_next, "下一首", "next", false));
            // 设置键单独留引用：面板开合时要给它换图标/改说明
            btnSettings = makeControlButton(
                    R.drawable.ic_settings, "歌词设置", "__settings", false);
            controlRow.addView(btnSettings);
            controlRow.addView(makeControlButton(
                    R.drawable.ic_close, "关闭桌面歌词", "__close", false));
            root.addView(controlRow);

            /* ---- 设置面板（对标 floatLyricSettingContainer）----
             * 网易云那里面放着：调色盘（蓝/绿/橙/紫/红）、字号增减、
             * 锁定开关、以及"显示其他平台歌词标记"。这里实现前三项。
             *
             * 默认收起，点「设置」才展开。做成竖直线性布局塞在控制行下面，
             * 而不是做成浮层 —— 浮层在小窗这种 WRAP_CONTENT 窗口里定位很容易
             * 越界或被裁剪，直接改窗口内容最稳。
             */
            settingsPanel = new LinearLayout(this);
            settingsPanel.setOrientation(LinearLayout.VERTICAL);
            settingsPanel.setGravity(Gravity.CENTER_HORIZONTAL);
            settingsPanel.setVisibility(View.GONE);
            buildSettingsPanel(settingsPanel);
            root.addView(settingsPanel);

            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    //noinspection deprecation
                    : WindowManager.LayoutParams.TYPE_PHONE;

            params = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                            | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                    PixelFormat.TRANSLUCENT);
            params.gravity = Gravity.TOP | Gravity.START;

            // 新窗口默认是可触摸的；applyTouchThrough 靠"窗口实际状态"做短路，
            // 所以这里必须把 windowTouchable 对齐到真实 flags，否则会短路、设不上。
            // 颜色/字号/面板开合都从此处恢复 —— 用户选完颜色，下次开窗如果全丢了，
            // 那就是"设置没记住"。
            SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
            localColorArgb = sp.getInt("colorArgb", 0);
            userSizeSp = sp.getInt("sizeSp", 0);
            /**
             * 透明度不恢复 —— 本地临时值刻意只活一个会话，和"锁定不恢复"同一考量：
             * 万一它和网页设置长期打架（prefs 卡在 20%、用户在 App 里怎么调都
             * "没反应"），没有第三扇门可以救。会话级 + 回写网页才是闭环。
             */
            localAlpha = 0;
            showSettings = sp.getBoolean("showSettings", false);
            /**
             * 锁定**刻意不跨会话恢复**。
             *
             * 曾经在这里 sp.getBoolean("locked", false) —— 那会造成一个真死锁：
             * 面板上锁 → 写进 prefs → 窗口加 NOT_TOUCHABLE（触摸穿透）
             * → 面板上的解锁键自己也点不到了 → 重启后又恢复成锁定，
             * 而网页侧 overlayLock 一直是 false、没有"变化"，
             * 触发不了"网页改主意就跟随"那条分支 → 用户只能卸载重装。
             *
             * 现在锁是**会话级**的：网页设置负责跨会话持久化（App 设置 → 锁定位置），
             * 小窗面板只负责本次会话的临时锁定。这样任何一次上锁都必然有
             * 一条可达的解锁路径（网页开关翻转 → render 看到变化 → 跟随）。
             */
            locked = false;

            // 恢复上次落点；默认停在屏幕上方 1/4 处
            params.x = sp.getInt("x", dp(12));
            params.y = sp.getInt("y", (getResources().getDisplayMetrics().heightPixels * 1) / 8);

            // flags 必须在 addView 之前定好：锁定时加 NOT_TOUCHABLE，让触摸直接穿透到下层
            int baseFlags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
            params.flags = locked ? (baseFlags | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
                    : baseFlags;
            // 与实际 flags 对齐，否则 applyTouchThrough 的短路判断会失真
            windowTouchable = !locked;

            installGestures();

            windowManager.addView(root, params);
            attached = true;
            android.util.Log.i(TAG, "悬浮歌词窗口已挂载（锁定=" + locked + "）");

            // 把恢复出来的本地偏好真正涂到视图上 —— 状态读回来不算完，
            // 视图还是默认的白字/收起面板，用户看到的就是"没记住"
            if (showSettings && settingsPanel != null && controlsAlways) {
                settingsPanel.setVisibility(View.VISIBLE);
            }
            if (localColorArgb != 0) {
                if (lineView != null) lineView.setTextColor(localColorArgb);
                if (nextView != null) nextView.setTextColor(localColorArgb);
                markSelectedSwatch(localColorArgb);
            }

            /* ---- 工具条自动浮现一次（可发现性）----
             * 点按浮现模式下，新用户根本不知道"点一下歌词有工具条"，
             * 设置入口等于不存在（"悬浮窗口不方便用户设置"的病根之一）。
             * 开窗后自动浮现一次 + 5.5s 驻留，看过一次就不再打扰；
             * 常驻模式本来一直可见，无需多此一举。
             */
            if (!toolbarAutoShown) {
                toolbarAutoShown = true;
                toolbarHandler.postDelayed(autoShowToolbarTask, 400L);
            }
        } catch (Throwable t) {
            // SecurityException = 用户没给/撤销了悬浮窗权限，正常降级
            android.util.Log.e(TAG, "挂载悬浮窗失败：" + t);
            attached = false;
            root = null;
        }
    }

    /**
     * 手势：拖动 / 轻点回 App / 双指缩放字号 / 长按播放暂停。
     *
     * 与网易云桌面对齐的地方：
     *   · 双指缩放调字号 —— 网易云有，我们原来只能进设置里拖滑块，
     *     在小窗上调更"顺手"，而且不需要离开当前应用。
     *   · 长按播放/暂停 —— 网易云把一整排传输控件塞进小窗，
     *     好处是齐全，代价是小窗变高变吵、挡住更多内容。
     *     这里用"长按"换"按钮"：零视觉成本，覆盖最高频的那个操作。
     *
     * 单击（<260ms 且几乎没移动）仍然是"回 App"，不做延迟判定 ——
     * 一旦为了识别双击而拖长单击响应，每次点都慢半拍，体验更差。
     */
    /**
     * 手势安装：拖动 / 双指缩放 / 轻点回 App / 长按播放暂停。
     *
     * Lint 的 ClickableViewAccessibility 还要求"自定义 View 类覆写
     * performClick"。这里刻意抑制而不去造一个自定义 View 子类，理由：
     *   · 这是一个 **TYPE_APPLICATION_OVERLAY 悬浮窗**，它的全部价值
     *     就在手势上 —— 拖动定位、双指缩放字号、长按切播放。
     *     这些手势 TalkBack 本来就无法执行（读屏模式下不能拖窗口）。
     *   · 真正能听的那一个动作（轻点回 App）已经按标准修法接上：
     *     setOnClickListener + performClick()，无障碍与手指同路。
     *   · 为了消一条 structural 警告而把 LinearLayout 换成自定义 View 子类，
     *     是把简单代码改复杂，收益为负。
     * 所以：修复已做，剩余那条属于"结构洁癖"，显式抑制并留此说明。
     */
    @SuppressLint("ClickableViewAccessibility")
    private void installGestures() {
        final float[] downX = new float[1];
        final float[] downY = new float[1];
        final int[] startX = new int[1];
        final int[] startY = new int[1];
        final long[] downAt = new long[1];
        final boolean[] moved = new boolean[1];

        // 双指缩放：ScaleGestureDetector 自己处理多指，单指事件不受影响
        final android.view.ScaleGestureDetector scaleDetector =
                new android.view.ScaleGestureDetector(this,
                        new android.view.ScaleGestureDetector.SimpleOnScaleGestureListener() {
                            @Override
                            public boolean onScale(android.view.ScaleGestureDetector d) {
                                try {
                                    float f = d.getScaleFactor();
                                    int next = Math.round(currentSizeSp * f);
                                    next = Math.max(12, Math.min(40, next));
                                    if (next != currentSizeSp) {
                                        currentSizeSp = next;
                                        userSizeSp = next;
                                        applyTextSize();
                                        applyTextSizePersist();
                                    }
                                } catch (Throwable ignored) {
                                }
                                return true;
                            }
                        });

        /**
         * 无障碍（TalkBack）必须能触发同一个「轻点回 App」动作。
         *
         * onTouch 是自己解析 ACTION_UP 判轻点/长按的，没走 View 的点击分发，
         * 所以无障碍服务拿到这个 View 时不知道"点一下会发生什么"。
         * 标准修法：把动作挂到 OnClickListener 上，onTouch 判出轻点时改调
         * performClick() —— 它会转交给 OnClickListener，普通触摸和无障碍
         * 走的是同一条路，不会再出现"手指点得了、读屏点不了"。
         */
        root.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                /* 交互对标网易云桌面歌词（dex 里 FLOAT_LYRIC_CLICK_TO_SETTING 系列）：
                 * 轻点 = 在小窗上唤出/收起工具栏，不离开当前应用；
                 * 双击 = 回到 Music Holo。
                 *
                 * 之前是"单击直接 openApp"——在微信里点到歌词就被弹回音乐 App，
                 * 这是用户反馈"没有网易云好用"最直接的体感来源。
                 * openApp 现在挂在工具栏第一个按钮（logo）上，双保险。 */
                long now = System.currentTimeMillis();
                if (now - lastTapAt <= DOUBLE_TAP_MS) {
                    lastTapAt = 0L;
                    setToolbarVisible(false);
                    openApp();
                    return;
                }
                lastTapAt = now;
                if (controlsAlways) {
                    // 常驻模式没有"浮现"可言，沿用旧语义前先留双击回 App 的路径
                    openApp();
                    return;
                }
                setToolbarVisible(!toolbarVisible);
            }
        });

        root.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent e) {
                try {
                    // 多指缩放优先：喂给 detector 后就不再当拖动处理
                    if (e.getPointerCount() > 1) {
                        scaleDetector.onTouchEvent(e);
                        return true;
                    }
                    switch (e.getActionMasked()) {
                        case MotionEvent.ACTION_DOWN:
                            downX[0] = e.getRawX();
                            downY[0] = e.getRawY();
                            startX[0] = params.x;
                            startY[0] = params.y;
                            downAt[0] = System.currentTimeMillis();
                            moved[0] = false;
                            return true;
                        case MotionEvent.ACTION_MOVE:
                            // 锁定位置时吃掉移动事件，防止左手滑动把歌词拖走
                            if (!locked) {
                                int dx = (int) (e.getRawX() - downX[0]);
                                int dy = (int) (e.getRawY() - downY[0]);
                                if (Math.abs(dx) > dp(6) || Math.abs(dy) > dp(6)) moved[0] = true;
                                params.x = startX[0] + dx;
                                params.y = startY[0] + dy;
                                windowManager.updateViewLayout(root, params);
                            }
                            return true;
                        case MotionEvent.ACTION_UP: {
                            long held = System.currentTimeMillis() - downAt[0];
                            boolean tap = held < 260 && !moved[0]
                                    && Math.abs(e.getRawX() - downX[0]) < dp(6)
                                    && Math.abs(e.getRawY() - downY[0]) < dp(6);
                            boolean longPress = held >= 600 && !moved[0];

                            getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                                    .putInt("x", params.x).putInt("y", params.y).apply();

                            if (tap) {
                                // 不再直接 openApp()：交给 performClick 统一分发，
                                // 无障碍服务与手指点击从此走同一条路
                                v.performClick();
                            } else if (longPress) {
                                togglePlayViaService();
                            }
                            return true;
                        }
                        default:
                            return false;
                    }
                } catch (Throwable t) {
                    return false;
                }
            }
        });
    }

    /** 轻点回 App */
    private void openApp() {
        try {
            Intent open = new Intent(this, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            int fl = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) fl |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent.getActivity(this, 0, open, fl).send();
        } catch (Throwable t) {
            android.util.Log.w(TAG, "回到 App 失败：" + t);
        }
    }

    /**
     * 长按：播放 / 暂停。
     *
     * 不直接操作音频（音频在 WebView 里），而是让 BackgroundAudioService
     * 通过既有的 dispatchToWeb 链路下发 —— 那条链路锁屏时也在跑，可靠。
     */
    private void togglePlayViaService() {
        try {
            Intent i = new Intent(this, BackgroundAudioService.class);
            i.setAction(BackgroundAudioService.ACTION_TOGGLE_PLAY);
            startService(i);
        } catch (Throwable t) {
            android.util.Log.w(TAG, "长按播放/暂停失败：" + t);
        }
    }

    /** 只改字号，不动其他属性（缩放时高频调用，必须轻） */
    private void applyTextSize() {
        try {
            if (lineView != null) {
                lineView.setTextSize(TypedValue.COMPLEX_UNIT_SP, currentSizeSp);
            }
            if (nextView != null) {
                nextView.setTextSize(TypedValue.COMPLEX_UNIT_SP, Math.max(10, currentSizeSp - 2));
            }
        } catch (Throwable ignored) {
        }
    }

    private void applyTextSizePersist() {
        try {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                    .putInt("sizeSp", userSizeSp).apply();
        } catch (Throwable ignored) {
        }
    }

    /**
     * 把网页推来的逐字时间轴转交给 SweepLyricView。
     *
     * 这里刻意只做转交，不在 Service 里自己算"现在唱到第几个字"：
     * SweepLyricView 已经用 clipRect 双绘实现了扫色，还要处理暂停冻结、
     * 倍速、脱窗停表等细节。Service 再存一份时间轴副本，两份状态必然不同步。
     *
     * @param encoded  逗号串接的 "起,止" 毫秒对，如 "0,240,240,510"
     * @param audioMs  推送瞬间的音频位置（曲目毫秒）
     * @param anchorAt 推送瞬间的墙钟毫秒；SweepLyricView 内部按"收到即现在"处理
     * @param rate     播放倍速
     */
    private void updateKaraoke(String encoded, long audioMs, long anchorAt, float rate) {
        try {
            if (lineView != null) {
                // anchorAt 传进来但不用：IPC 延迟 <30ms 且换行会重新校齐，
                // 在 Service 里做墙钟换算反而引入两次取时的额外误差。
                lineView.setKaraokeTimeline(encoded, audioMs, rate);
            }
        } catch (Throwable t) {
            android.util.Log.w(TAG, "推送扫色时间轴失败（整行高亮兜底）：" + t);
        }
    }

    /**
     * 渲染一帧歌词。
     *
     * @param alpha 0~100 不透明度；低于 20 一律按 20 处理，避免用户把自己调成"彻底看不见"
     *              还以为功能坏了
     * @param bg    背景底衬：0 无底 / 1 半透明黑 / 2 圆角深色胶囊
     * @param lock  锁定位置：true 时不响应拖动，且触摸穿透到下层
     * @param controls 是否显示播放控制按钮（上一首/播放暂停/下一首）
     * @param playing 是否正在播放，决定播放暂停按钮图标
     */
    private void render(String line, String next, String color, int sizeSp, boolean dual,
                        int alpha, int bg, boolean lock, boolean controls, boolean playing) {
        try {
            /* ---- 字号：网页设置 vs 用户在小窗上双指缩放，谁说话算数 ----
             * 规则：用户手动缩放过就以本地的为准；
             * 但只要网页下发的字号**变了**（用户去设置里调了滑块），
             * 就认为他是想用新设置，丢掉本地覆盖值，避免"设置改了没反应"。
             * lastWebSizeSp == -1 是开窗后的第一帧：那次"变化"只是初始赋值，
             * 不算网页主动改主意，attach() 恢复的本地字号要保住。
             */
            if (lastWebSizeSp >= 0 && sizeSp != lastWebSizeSp) {
                userSizeSp = 0;    // 网页主动改了设置 → 放弃本地覆盖
            }
            lastWebSizeSp = sizeSp;
            currentSizeSp = userSizeSp > 0 ? userSizeSp : sizeSp;
            currentSizeSp = Math.max(10, Math.min(40, currentSizeSp));
            applyTextSize();

            /* ---- 颜色：与字号同一套仲裁 ----
             * 以前 localColorArgb 一旦设上就永远压着网页（"网页改了颜色、小窗
             * 永远不理"）；现在只要下发的 hex 变了就认为用户在 App 里改了设置，
             * 本地让位并同步清掉 prefs，两端从此不打架。
             */
            if (lastWebColorHex != null && color != null && !color.equals(lastWebColorHex)) {
                if (localColorArgb != 0) {
                    localColorArgb = 0;
                    getSharedPreferences(PREFS, MODE_PRIVATE)
                            .edit().putInt("colorArgb", 0).apply();
                }
            }
            if (color != null) lastWebColorHex = color;

            int c = Color.WHITE;
            if (localColorArgb != 0) {
                // 用户在小窗选过色、网页还没表态 → 本地优先，
                // 否则下一次歌词刷新（约 1.2 秒一次）就把刚选的色冲掉了。
                c = localColorArgb;
            } else if (color != null && color.length() == 7 && color.charAt(0) == '#') {
                try { c = Color.parseColor(color); } catch (Throwable ignored) { }
            }
            lineView.setTextColor(c);
            // 色板选中态跟随生效色（网页改色 / 本地选色都在此收敛）
            markSelectedSwatch(c);
            // 设置面板开着时同步字号读数（网页改设置 / 双指缩放都会走到这里）
            if (sizeLabel != null) sizeLabel.setText(getString(R.string.overlay_size_readout, currentSizeSp));

            /* ---- 不透明度：直接作用在整棵视图上，字色和底衬一起变淡，观感才统一 ----
             *
             * 对标网易云的 LYRIC_HIGHLIGHT_ALPHA（当前行）/ LYRIC_NORMAL_ALPHA（其余行）
             * 是两个独立可调项；这里保持"一个总杠杆 + 副行固定为 75%"
             * —— 我们已经验证过的观感平衡，且不为多一个滑块让设置页变乱。
             *
             * 仲裁与字号/颜色同款：面板拖过就以本地为准（并回写网页）；
             * 网页下发的值变了 → 用户在 App 设置里调了，本地让位。
             */
            int webAlpha = Math.max(ALPHA_MIN, Math.min(ALPHA_MAX, alpha));
            if (lastWebAlpha >= 0 && webAlpha != lastWebAlpha) {
                localAlpha = 0;    // 网页主动改了 → 放弃面板上的临时值
            }
            lastWebAlpha = webAlpha;
            lastWebBg = bg;
            // 本地读数再夹一次：万一 prefs/计算给出越界值，也不至于把视图搞成隐形
            if (localAlpha > 0) {
                localAlpha = Math.max(ALPHA_MIN, Math.min(ALPHA_MAX, localAlpha));
            }
            currentAlpha = localAlpha > 0 ? localAlpha : webAlpha;
            float a = currentAlpha / 100f;
            if (lineView != null) lineView.setAlpha(a);
            if (nextView != null) nextView.setAlpha(a * 0.75f);
            applyBackdrop(bg, a);
            // 面板开着时同步透明度读数（网页拖动 / 面板拖动都收敛到这里）
            if (alphaSeek != null && alphaSeek.getProgress() != currentAlpha - ALPHA_MIN) {
                alphaSeek.setProgress(currentAlpha - ALPHA_MIN);
            }
            if (alphaLabel != null) {
                alphaLabel.setText(getString(R.string.overlay_alpha_readout, currentAlpha));
            }

            /* ---- 播放控制行：常驻 / 点按浮现 双模式 ---- */
            this.controls = controls;
            this.playing = playing;
            boolean nowAlways = controls;
            if (controlRow != null) {
                if (nowAlways != controlsAlways) {
                    controlsAlways = nowAlways;
                    // 从"常驻"切回"浮现"时立刻收干净，避免残留一条孤零零的按钮行
                    if (!nowAlways) setToolbarVisible(false);
                }
                if (controlsAlways) {
                    controlRow.setVisibility(View.VISIBLE);
                } else {
                    controlRow.setVisibility(toolbarVisible ? View.VISIBLE : View.GONE);
                }
                if (controlsAlways || toolbarVisible) {
                    // 常驻/浮现态下同步设置面板：showSettings 只在工具栏可见时生效
                    if (settingsPanel != null) {
                        settingsPanel.setVisibility(showSettings ? View.VISIBLE : View.GONE);
                    }
                    // 播放/暂停键跟着播放状态换图标
                    for (int i = 0; i < controlRow.getChildCount(); i++) {
                        View child = controlRow.getChildAt(i);
                        if (child.getTag() != null && child instanceof ImageButton) {
                            ((ImageButton) child).setImageResource(
                                    playing ? R.drawable.ic_media_pause
                                            : R.drawable.ic_media_play);
                        }
                    }
                }
            }

            /* ---- 位置锁定：true 时不止禁止拖动，还要**点击穿透** ----
             *
             * 早期实现只做了「if (!locked) 跳过拖动」，窗口照样吞掉触摸事件。
             * 后果是：用户锁定歌词后，小窗覆盖的那块区域在微信/桌面里点不动了 ——
             * 明明是"锁定位置"，实际变成了"锁定整块屏幕"。
             *
             * 对标网易云的做法：锁定 = 位置固定 + 完全不干扰下层操作
             * （窗口加 FLAG_NOT_TOUCHABLE，触摸直接穿透给下面的 App）。
             * 解锁入口在 App 设置里（设置 → 歌词 → 悬浮歌词高级定制 → 锁定位置）。
             */
            /* ---- 触摸穿透：只跟随网页侧（App 设置里的「锁定位置」）----
             *
             * 这一段刻意**不看本地面板的 locked**。原因见 touchThrough 字段注释：
             * 穿透一开，小窗自己就收不到触摸，面板上的解锁键随之失效。
             * 所以穿透必须由"永远可达"的那扇门（App 设置）独占控制。
             * 本地面板的锁定只管"别被拖走"，窗口始终可触摸，随时能解开。
             */
            applyTouchThrough(lock);

            String cur = line == null ? "" : line;
            String nxt = next == null ? "" : next;
            lineView.setText(cur.isEmpty() ? "Music Holo" : cur);
            /**
             * 暂停/恢复扫色时钟。放在 setText 之后：setText 会让 Layout 失效重建，
             * 先停表再换字可以避免中间那一帧拿旧 Layout 算 clipRect 算出怪坐标。
             *
             * SweepLyricView 内部对重复调用是幂等的（paused / sweepWired 双重判断），
             * 所以这里每帧都调也不会重复累加 anchorElapsed。
             */
            if (playing) {
                lineView.resumeSweep();
            } else {
                lineView.pauseSweep();
            }
            if (dual && !nxt.isEmpty()) {
                nextView.setText(nxt);
                nextView.setVisibility(View.VISIBLE);
            } else {
                nextView.setVisibility(View.GONE);
            }
        } catch (Throwable t) {
            android.util.Log.w(TAG, "渲染歌词失败：" + t);
        }
    }

    /**
     * 切换窗口的「可触摸」状态 —— 锁定位置时让触摸穿透到下层应用。
     *
     * 为什么必须这么做：
     *   悬浮窗是盖在所有应用之上的独立窗口。只要它没有 FLAG_NOT_TOUCHABLE，
     *   系统就会把落在它矩形范围内的触摸全部投给它，下面的微信/桌面收不到。
     *   用户点「锁定」的本意是"别再拖走了"，不是"别再让我操作手机"。
     *
     * 注意：加上 NOT_TOUCHABLE 后窗口就收不到任何触摸，也就无法再靠点击解锁，
     *   这是刻意的——解锁走 App 内设置项，避免"误触一下就解锁"。
     */
    /**
     * 设置窗口的「触摸穿透」—— 只有 App 设置里的锁定会走这里。
     *
     * 为什么必须这么做：
     *   悬浮窗是盖在所有应用之上的独立窗口。只要它没有 FLAG_NOT_TOUCHABLE，
     *   系统就会把落在它矩形范围内的触摸全部投给它，下面的微信/桌面收不到。
     *   用户点「锁定」的本意是"别再拖走了"，不是"别再让我操作手机"，
     *   所以 App 设置里那个开关给的语义是"锁位置 + 完全不挡下层"。
     *
     * 注意：加上 NOT_TOUCHABLE 后窗口收不到任何触摸，也就无法再靠小窗面板解锁。
     *   这是把这个能力放在 App 设置里、而不是小窗面板上的原因 ——
     *   App 设置永远是可达的那扇门。
     *
     * 幂等：用 windowTouchable 记录窗口**实际**状态做短路，
     *   而不是拿调用方传的期望值。每帧都调用也没关系，不会反复 updateViewLayout 闪屏。
     */
    private void applyTouchThrough(boolean want) {
        try {
            this.touchThrough = want;
            if (root == null || params == null || !attached) return;
            boolean wantTouchable = !want;
            if (windowTouchable == wantTouchable) return;
            windowTouchable = wantTouchable;

            int baseFlags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
            params.flags = want
                    ? (baseFlags | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
                    : baseFlags;
            windowManager.updateViewLayout(root, params);
            android.util.Log.i(TAG, "悬浮窗触摸穿透：" + (want ? "开（触摸落到下层）" : "关（可操作小窗）"));
        } catch (Throwable t) {
            android.util.Log.w(TAG, "设置触摸穿透失败：" + t);
        }
    }

    /** Toast 反馈。runOnUiThread 不需要 —— startService 的处理本来就在主线程，
     *  但双指缩放等路径可能在其它线程，这里统一兜一下，绝不让 Toast 失败影响功能。 */
    private void showToast(final String msg) {
        try {
            android.widget.Toast.makeText(getApplicationContext(), msg,
                    android.widget.Toast.LENGTH_SHORT).show();
        } catch (Throwable ignored) {
        }
    }

    /**
     * 生成一个控制按钮（上一首 / 播放暂停 / 下一首 / 设置 / 关闭）。
     *
     * @param iconRes  图标资源（App 自有矢量图 res/drawable/ic_*），-1 表示运行时按播放状态切换
     * @param label    说明文字，用于无障碍
     * @param command  动作标识：previous / toggle / next 走播放链路；
     *                  __settings / __close 是本地面板动作，不下发给网页
     * @param isToggle 是否是播放/暂停键（需要在渲染时跟着播放状态换图标）
     */
    private ImageButton makeControlButton(final int iconRes, final String label,
                                           final String command, final boolean isToggle) {
        final ImageButton b = new ImageButton(this);
        // 36x30：五个按钮 + 2dp 边距 ≈ 200dp，和网易云实测窗宽 201dp 对齐。
        // 图标是 24dp 的 Lucide 矢量，CENTER_INSIDE 下按 24dp 居中渲染。
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(36), dp(30));
        lp.setMargins(dp(2), dp(4), dp(2), dp(1));
        b.setLayoutParams(lp);
        if (iconRes >= 0) b.setImageResource(iconRes);
        /**
         * 内边距把可绘制区从 36x30 收到 32x26 —— 配合 CENTER_INSIDE 的
         * "只缩不放"语义，24dp 图标会被压到 26dp 高更小一档，
         * 视觉尺寸对齐底部导航栏那 22px 的图标。
         *
         * 为什么用 padding 而不是改图标 width：按钮外壳 36x30 是用来保证
         * 五个键总宽约 200dp、与网易云 201dp 窗宽对上的，动外壳会让控制行溢出；
         * padding 只收绘制区，布局一个像素都不变。
         * 左右各 2dp、上下各 2dp ⇒ 绘制区 32x26，图标按 26 等比缩到 ≈22dp。
         */
        int padH = dp(2);
        int padV = dp(2);
        b.setPadding(padH, padV, padH, padV);
        // 透明底：不画厂家默认的按钮框，融入小窗
        b.setBackgroundColor(Color.TRANSPARENT);
        b.setColorFilter(0xCCFFFFFF);
        b.setContentDescription(label);
        b.setScaleType(ImageButton.ScaleType.CENTER_INSIDE);
        if (isToggle) b.setTag(command);   // 播放键打标签，渲染时按标签换图标
        b.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                handleControlClick(command);
            }
        });
        return b;
    }

    /**
     * 控制按钮点击分发。
     *
     * 为什么必须分两类，这是本方法存在的全部理由：
     *   · previous / toggle / next —— 音频在 WebView 里，原生不越权，
     *     一律转交 BackgroundAudioService.dispatchToWeb 由网页执行。
     *   · __settings / __close —— 纯本地面板动作，不该打扰网页。
     * 早期实现把五类动作混在一个 sendCommand 里；新增这两个按钮时，
     * "__settings" 会被当未知指令静默丢弃 —— 按钮看起来点了没反应。
     */
    private void handleControlClick(final String command) {
        try {
            touchToolbarDwell();
            if ("__settings".equals(command)) {
                toggleSettings();
            } else if ("__close".equals(command)) {
                closeOverlay();
            } else if ("__openapp".equals(command)) {
                setToolbarVisible(false);
                openApp();
            } else {
                sendCommand(command);
            }
        } catch (Throwable t) {
            android.util.Log.w(TAG, "控制按钮动作失败：" + t);
        }
    }

    /**
     * 工具栏显隐（浮现模式专用）。
     *
     * 为什么单独成方法：浮现要管三件事 —— 改可见性、重置倒计时、
     * 顺带在收起时把设置面板一起收掉（网易云收起工具栏时设置面板不会孤悬）。
     * 常驻模式不走这里，由 render() 直接决定可见性。
     */
    private void setToolbarVisible(boolean visible) {
        try {
            toolbarHandler.removeCallbacks(hideToolbarTask);
            toolbarVisible = visible;
            if (controlRow != null) {
                controlRow.setVisibility(visible ? View.VISIBLE : View.GONE);
            }
            if (!visible) {
                /**
                 * 面板跟着工具栏一起藏起来（网易云收起工具栏时设置面板不会孤悬），
                 * 但**不清 showSettings** —— 用户是"收起"不是"关掉"。
                 * 之前这里顺手把 showSettings 置了 false，结果轻点唤回工具条时
                 * 面板永远回不来（下面的 else 分支靠它恢复），想再调一次的
                 * 用户只能重开窗口 —— 恰是本轮要消灭的"够不着"。
                 */
                if (settingsPanel != null) settingsPanel.setVisibility(View.GONE);
            } else {
                // 面板展开状态要跟着工具栏一起回来（用户是收起而非关掉的）
                if (settingsPanel != null) {
                    settingsPanel.setVisibility(showSettings ? View.VISIBLE : View.GONE);
                }
                toolbarHandler.postDelayed(hideToolbarTask, TOOLBAR_DWELL_MS);
            }
        } catch (Throwable t) {
            android.util.Log.w(TAG, "切换工具栏失败：" + t);
        }
    }

    /** 用户触摸小窗时刷新浮现驻留计时（任何触摸都算"还在用"） */
    private void touchToolbarDwell() {
        if (controlsAlways || !toolbarVisible) return;
        toolbarHandler.removeCallbacks(hideToolbarTask);
        toolbarHandler.postDelayed(hideToolbarTask, TOOLBAR_DWELL_MS);
    }

    /** 展开 / 收起设置面板，并同步「设置」键的无障碍语义 */
    private void toggleSettings() {
        try {
            showSettings = !showSettings;
            if (settingsPanel != null) {
                settingsPanel.setVisibility(showSettings ? View.VISIBLE : View.GONE);
            }
            if (btnSettings != null) {
                btnSettings.setContentDescription(showSettings ? "收起歌词设置" : "歌词设置");
                btnSettings.setAlpha(showSettings ? 1f : 0.8f);
            }
            getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                    .putBoolean("showSettings", showSettings).apply();
            touchToolbarDwell();
        } catch (Throwable t) {
            android.util.Log.w(TAG, "切换设置面板失败：" + t);
        }
    }

    /**
     * 关闭桌面歌词小窗。
     *
     * 走 ACTION_OVERLAY_LYRIC_TOGGLE 而不是直接 stopSelf()，理由是
     * BackgroundAudioService 那条路径同时做两件事：
     *   ① toggleOverlayLyric() 立刻撤窗（响应快，网页不在场时也有效）
     *   ② dispatchToWeb("lyric") 让网页翻设置并持久化，状态从此收敛
     * 直接 stopSelf() 只做到 ①，于是出现"小窗关了、网页里开关还显示开着"，
     * 下次进设置一看状态是矛盾的。撤完窗这里也停掉自己，双保险。
     */
    private void closeOverlay() {
        try {
            Intent i = new Intent(this, BackgroundAudioService.class);
            i.setAction(BackgroundAudioService.ACTION_OVERLAY_LYRIC_TOGGLE);
            startService(i);
        } catch (Throwable t) {
            android.util.Log.w(TAG, "关闭悬浮歌词（下发失败）：" + t);
        }
        detach();
        stopSelf();
    }

    /**
     * 把播放指令下发给网页。
     * 音频在 WebView 里，原生不越权操作 —— 走 BackgroundAudioService 的既有链路，
     * 它里面有 dispatchToWeb 兜底，网页没接时只会打日志不会崩。
     */
    private void sendCommand(final String command) {
        try {
            Intent i = new Intent(this, BackgroundAudioService.class);
            if ("toggle".equals(command)) {
                i.setAction(BackgroundAudioService.ACTION_TOGGLE_PLAY);
            } else if ("previous".equals(command)) {
                i.setAction(BackgroundAudioService.ACTION_MEDIA_PREVIOUS);
            } else if ("next".equals(command)) {
                i.setAction(BackgroundAudioService.ACTION_MEDIA_NEXT);
            } else {
                return;
            }
            startService(i);
        } catch (Throwable t) {
            android.util.Log.w(TAG, "播放控制下发失败：" + t);
        }
    }

    /** 背景底衬：把圆角 drawable 挂到容器上，让歌词在浅色壁纸上也读得清 */
    private void applyBackdrop(int bg, float alpha) {
        try {
            if (root == null) return;
            if (bg <= 0) {
                root.setBackground(null);
                root.setPadding(0, 0, 0, 0);
                return;
            }
            int fill = bg == 2 ? 0xE6181B26 : 0x99101318;   // 胶囊更实、半透明更轻
            int fillAlpha = (int) ((Color.alpha(fill)) * alpha);
            android.graphics.drawable.GradientDrawable d = new android.graphics.drawable.GradientDrawable();
            d.setShape(android.graphics.drawable.GradientDrawable.RECTANGLE);
            d.setColor(Color.argb(fillAlpha, Color.red(fill), Color.green(fill), Color.blue(fill)));
            d.setCornerRadius(dp(bg == 2 ? 14 : 8));
            root.setBackground(d);
            int px = dp(bg == 2 ? 12 : 8);
            int py = dp(bg == 2 ? 6 : 4);
            root.setPadding(px, py, px, py);
        } catch (Throwable ignored) {
        }
    }

    /**
     * 构建设置面板（对标网易云 floatLyricSettingContainer）。
     *
     * 两行工具：
     *   ① 配色：六个圆形色块。网易云给的是蓝/绿/橙/紫/红五色，这里补一个白色
     *      作为默认 —— 纯音乐播放器默认白字是多数，且白色必须能一键回退。
     *   ② 字号与锁定：A- / 当前字号 / A+ / 锁定开关。
     *
     * 全部用代码造 View 而不是 inflate XML：这是悬浮窗，布局文件在 overlay
     * 进程里也能用，但这个小窗体量下代码建更直观，也没有"资源 id 写错"的风险。
     */
    private void buildSettingsPanel(LinearLayout panel) {
        /* ---- 第一行：配色 ---- */
        LinearLayout colorRow = new LinearLayout(this);
        colorRow.setOrientation(LinearLayout.HORIZONTAL);
        colorRow.setGravity(Gravity.CENTER);
        for (int i = 0; i < LYRIC_COLORS.length; i++) {
            final int argb = LYRIC_COLORS[i];
            ImageButton sw = new ImageButton(this);
            // 24dp×6 + 2dp×2×6 = 168dp，必须落在 180dp 最小窗宽内（见 attach 注释）
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(24), dp(24));
            lp.setMargins(dp(2), dp(2), dp(2), dp(2));
            sw.setLayoutParams(lp);
            // 椭圆底：直接用 GradientDrawable 造，不引资源
            android.graphics.drawable.GradientDrawable d =
                    new android.graphics.drawable.GradientDrawable();
            d.setShape(android.graphics.drawable.GradientDrawable.OVAL);
            d.setColor(argb);
            d.setStroke(dp(1), 0x66FFFFFF);
            sw.setBackground(d);
            /**
             * ImageButton 自带一块系统默认的"图片坑"，不显式清掉的话，
             * 圆色块上会浮着一层灰色浮雕，看起来像个抠坏的按钮。
             * 色块只要纯色圆，所以前景也置空。
             */
            sw.setImageDrawable(null);
            sw.setColorFilter(Color.TRANSPARENT);
            sw.setContentDescription("歌词颜色：" + LYRIC_COLOR_NAMES[i]);
            sw.setScaleType(ImageButton.ScaleType.FIT_CENTER);
            // 把色值写进 tag：恢复偏好时 markSelectedSwatch 靠这个反查是哪一枚
            sw.setTag(argb);
            sw.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    applyLocalColor(argb, (ImageButton) v);
                }
            });
            colorRow.addView(sw);
        }
        panel.addView(colorRow);

        /* ---- 第二行：字号增减 + 锁定 ---- */
        LinearLayout toolRow = new LinearLayout(this);
        toolRow.setOrientation(LinearLayout.HORIZONTAL);
        toolRow.setGravity(Gravity.CENTER);
        toolRow.addView(makeToolButton("A-", "减小字号", true, new Runnable() {
            @Override
            public void run() {
                bumpSize(-2);
            }
        }));

        sizeLabel = new TextView(this);
        sizeLabel.setTextColor(0xCCFFFFFF);
        sizeLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        sizeLabel.setGravity(Gravity.CENTER);
        sizeLabel.setMinWidth(dp(46));
        sizeLabel.setPadding(dp(6), 0, dp(6), 0);
        sizeLabel.setText(getString(R.string.overlay_size_readout, currentSizeSp));
        toolRow.addView(sizeLabel);

        toolRow.addView(makeToolButton("A+", "增大字号", true, new Runnable() {
            @Override
            public void run() {
                bumpSize(2);
            }
        }));

        toolRow.addView(makeLockButton());
        panel.addView(toolRow);

        /* ---- 第三行：不透明度（用户点名项："透明度只能回 App 深处调，够不着"）----
         * SeekBar 挂在面板里：面板是 root 的子 View，事件先分发到它，
         * 不会被 root 的拖动/缩放手势抢走（OnTouchListener 在 dispatch 前，
         * 只对 root 自身生效，子 View 收不到它 —— 实测过工具行按钮同理可点）。
         */
        LinearLayout alphaRow = new LinearLayout(this);
        alphaRow.setOrientation(LinearLayout.HORIZONTAL);
        alphaRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView aLabel = new TextView(this);
        aLabel.setText(R.string.overlay_alpha_label);
        aLabel.setTextColor(0xCCFFFFFF);
        aLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        aLabel.setPadding(dp(4), 0, dp(6), 0);
        alphaRow.addView(aLabel);

        alphaSeek = new SeekBar(this);
        // SeekBar 默认样式在深色面板上轨道太浅，换一层半透明白。
        // instanceof 防护：ROM 定制主题下 getBackground() 未必是 LayerDrawable，
        // 这里要是抛 CCE 会把整个 attach 带崩（buildSettingsPanel 在 attach 链路里）。
        if (alphaSeek.getBackground() instanceof android.graphics.drawable.LayerDrawable) {
            ((android.graphics.drawable.LayerDrawable) alphaSeek.getBackground()).setAlpha(0xAA);
        }
        // 轨道用固定宽度而不是 weight：面板在 WRAP_CONTENT 的悬浮窗里，
        // weight 子 View 会吃掉"剩余空间"把面板撑到近屏宽，歌词窗跟着变形。
        // 80dp 与 label/读数一起合计 ≈156dp 内容宽，不超最小窗宽（见 attach 注释）。
        LinearLayout.LayoutParams seekLp = new LinearLayout.LayoutParams(dp(80),
                LinearLayout.LayoutParams.WRAP_CONTENT);
        alphaSeek.setLayoutParams(seekLp);
        alphaSeek.setMax(ALPHA_MAX - ALPHA_MIN);
        alphaSeek.setProgress(Math.max(0, currentAlpha - ALPHA_MIN));
        alphaSeek.setContentDescription(getString(R.string.overlay_alpha_desc));
        alphaSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                int v = Math.max(ALPHA_MIN, Math.min(ALPHA_MAX, progress + ALPHA_MIN));
                if (fromUser && v != currentAlpha) {
                    applyLocalAlpha(v, false);
                    // 纯点击轨道只会走到这里，不会再有 onStopTrackingTouch
                    // （AbsSeekBar 没有位移就不派发 tracking 事件）——
                    // "松手才提交"会把它永远挂在未提交态：本地已变暗但网页收不到。
                    // 补一个防抖兜底，拖动场景则由抬手事件提前触发、此处撤销。
                    webSyncHandler.removeCallbacks(commitAlphaPending);
                    webSyncHandler.postDelayed(commitAlphaPending, 500L);
                }
            }

            @Override
            public void onStartTrackingTouch(SeekBar seekBar) {
                touchToolbarDwell();
            }

            @Override
            public void onStopTrackingTouch(SeekBar seekBar) {
                // 松手才 Toast / 回写：拖动过程只改视图，避免一路刷屏
                webSyncHandler.removeCallbacks(commitAlphaPending);
                touchToolbarDwell();
                applyLocalAlpha(currentAlpha, true);
            }
        });
        alphaSeek.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, android.view.MotionEvent e) {
                // 兜住"按下-抬起零位移"之外的边角（如抬手时系统派发顺序差异）；
                // 不消费事件，SeekBar 自己的处理照常进行
                if (e.getActionMasked() == android.view.MotionEvent.ACTION_UP) {
                    webSyncHandler.removeCallbacks(commitAlphaPending);
                    webSyncHandler.postDelayed(commitAlphaPending, 120L);
                }
                return false;
            }
        });
        alphaRow.addView(alphaSeek);

        alphaLabel = new TextView(this);
        alphaLabel.setTextColor(0xCCFFFFFF);
        alphaLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        alphaLabel.setGravity(Gravity.CENTER);
        alphaLabel.setMinWidth(dp(30));
        alphaLabel.setPadding(dp(6), 0, dp(4), 0);
        alphaLabel.setText(getString(R.string.overlay_alpha_readout, currentAlpha));
        alphaRow.addView(alphaLabel);

        panel.addView(alphaRow);
    }

    /**
     * 面板拖动透明度：本地立刻生效（整窗连同底衬一起变淡），松手时 Toast + 回写网页。
     *
     * 回写而不是只存 prefs：网页设置是唯一事实源，回写后 App 里的滑块跟着动、
     * 重启后样式也留得住；只存本地必然和网页长期打架（字号历史上就这么打过）。
     */
    private void applyLocalAlpha(final int value, final boolean commit) {
        try {
            localAlpha = value;
            currentAlpha = value;
            float a = value / 100f;
            if (lineView != null) lineView.setAlpha(a);
            if (nextView != null) nextView.setAlpha(a * 0.75f);
            applyBackdrop(lastWebBg, a);
            if (alphaLabel != null) {
                alphaLabel.setText(getString(R.string.overlay_alpha_readout, value));
            }
            touchToolbarDwell();
            if (commit) {
                showToast(getString(R.string.overlay_alpha_toast, value));
                pushOverlaySetting("alpha", String.valueOf(value));
            }
        } catch (Throwable t) {
            android.util.Log.w(TAG, "调整透明度失败：" + t);
        }
    }

    /** 面板上的设置改动回写网页（防抖合并）。命令形如 overlaySet:alpha=55,color=cyan */
    private void pushOverlaySetting(final String key, final String value) {
        try {
            pendingOverlaySet.put(key, value);
            webSyncHandler.removeCallbacks(pushOverlaySetTask);
            webSyncHandler.postDelayed(pushOverlaySetTask, WEB_SYNC_DEBOUNCE_MS);
        } catch (Throwable t) {
            android.util.Log.w(TAG, "排队回写网页设置失败：" + t);
        }
    }

    /** 设置面板里的文字小按钮（A- / A+） */
    private TextView makeToolButton(final String text, final String desc,
                                    final boolean pill, final Runnable action) {
        TextView t = new TextView(this);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(26));
        lp.setMargins(dp(3), dp(2), dp(3), dp(2));
        t.setLayoutParams(lp);
        t.setText(text);
        t.setTextColor(0xEEFFFFFF);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        t.setGravity(Gravity.CENTER);
        t.setMinWidth(dp(40));
        t.setPadding(dp(8), 0, dp(8), 0);
        t.setContentDescription(desc);
        android.graphics.drawable.GradientDrawable d =
                new android.graphics.drawable.GradientDrawable();
        d.setShape(pill ? android.graphics.drawable.GradientDrawable.RECTANGLE
                : android.graphics.drawable.GradientDrawable.OVAL);
        d.setCornerRadius(dp(13));
        d.setColor(0x33FFFFFF);
        t.setBackground(d);
        t.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                action.run();
            }
        });
        return t;
    }

    /** 设置面板里的锁定开关，文字随时反映当前状态 */
    private TextView makeLockButton() {
        final TextView t = new TextView(this);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(26));
        lp.setMargins(dp(3), dp(2), dp(3), dp(2));
        t.setLayoutParams(lp);
        t.setText(locked ? "已锁定" : "锁定");
        t.setTextColor(locked ? 0xFF101318 : 0xEEFFFFFF);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        t.setGravity(Gravity.CENTER);
        t.setMinWidth(dp(46));
        t.setPadding(dp(8), 0, dp(8), 0);
        t.setContentDescription("锁定或解锁歌词位置");
        android.graphics.drawable.GradientDrawable d =
                new android.graphics.drawable.GradientDrawable();
        d.setShape(android.graphics.drawable.GradientDrawable.RECTANGLE);
        d.setCornerRadius(dp(13));
        d.setColor(locked ? 0xCCFFFFFF : 0x33FFFFFF);
        t.setBackground(d);
        t.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                // 面板锁只禁拖动，不动窗口 flags —— 否则点一下就再也点不到了
                locked = !locked;
                t.setText(locked ? "已锁定" : "锁定");
                t.setTextColor(locked ? 0xFF101318 : 0xEEFFFFFF);
                ((android.graphics.drawable.GradientDrawable) t.getBackground())
                        .setColor(locked ? 0xCCFFFFFF : 0x33FFFFFF);
                showToast(locked ? "已锁定位置（拖动已禁用）" : "已解锁位置");
            }
        });
        return t;
    }

    /** 用户在本地面板选了颜色：立刻生效，并回写网页成为正式设置 */
    private void applyLocalColor(final int argb, final ImageButton swatch) {
        try {
            touchToolbarDwell();
            localColorArgb = argb;
            if (lineView != null) lineView.setTextColor(argb);
            if (nextView != null) nextView.setTextColor(argb);
            getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                    .putInt("colorArgb", argb).apply();
            showToast("歌词颜色：" + LYRIC_COLOR_NAMES[indexOfColor(argb)]);
            // 选中态：选中的那枚提亮、其余淡化，一眼看得出当前用的是哪个
            markSelectedSwatch(argb);
            // 回写网页：色键（cyan/gold…）两端同源，App 设置页的高亮跟着动
            pushOverlaySetting("color", LYRIC_COLOR_KEYS[indexOfColor(argb)]);
        } catch (Throwable t) {
            android.util.Log.w(TAG, "应用歌词颜色失败：" + t);
        }
    }

    private int indexOfColor(int argb) {
        for (int i = 0; i < LYRIC_COLORS.length; i++) {
            if (LYRIC_COLORS[i] == argb) return i;
        }
        return 0;
    }

    /**
     * 按颜色值把对应的色块标为"当前选中"。
     *
     * 单独抽出来是因为两处都要用：点击选色时，和下次开窗恢复偏好时。
     * 面板是在恢复 prefs 之前建好的，所以不能在建面板时顺手标 ——
     * 那时 localColorArgb 还是 0，标出来等于没标。
     */
    private void markSelectedSwatch(int argb) {
        try {
            if (settingsPanel == null) return;
            View row = settingsPanel.getChildAt(0);   // 第一行就是配色行
            if (!(row instanceof ViewGroup)) return;
            ViewGroup vg = (ViewGroup) row;
            for (int i = 0; i < vg.getChildCount(); i++) {
                View sw = vg.getChildAt(i);
                // 逐个 instanceof：面板结构将来若加了非按钮的子 View（分隔线之类），
                // 无脑强转会抛 ClassCastException。这里只是给色块描选中态，
                // 不该因为多了一个装饰性 View 就让整棵小窗崩掉。
                if (!(sw instanceof ImageButton)) continue;
                ImageButton sb = (ImageButton) sw;
                boolean hit = (sb.getTag() instanceof Integer)
                        && ((Integer) sb.getTag()) == argb;
                if (hit) {
                    selectedSwatch = sb;
                    sb.setAlpha(1f);
                } else {
                    sb.setAlpha(0.45f);
                }
            }
        } catch (Throwable ignored) {
        }
    }

    /** 字号增减：与双指缩放走同一套 currentSizeSp / userSizeSp 逻辑，并回写网页 */
    private void bumpSize(int delta) {
        try {
            touchToolbarDwell();
            int next = currentSizeSp + delta;
            next = Math.max(12, Math.min(40, next));
            if (next == currentSizeSp) return;
            currentSizeSp = next;
            userSizeSp = next;
            applyTextSize();
            applyTextSizePersist();
            if (sizeLabel != null) sizeLabel.setText(getString(R.string.overlay_size_readout, currentSizeSp));
            showToast(getString(R.string.overlay_size_toast, currentSizeSp));
            // 字号一并回写：网页滑块跟着动，下次开窗两端还是同一个值
            pushOverlaySetting("fontSize", String.valueOf(next));
        } catch (Throwable t) {
            android.util.Log.w(TAG, "调整字号失败：" + t);
        }
    }

    /** 锁定状态不写 prefs —— 理由见 attach() 里 locked = false 那段注释。
     *
     * 保留这个空方法只是为了让调用点不必知道"锁不持久化"这个决定；
     * 将来若要改成持久化，只动这里。 */
    private void persistLock() {
        // intentionally empty: 锁定是会话级状态，跨会话由网页设置负责
    }

    private void detach() {
        try {
            toolbarHandler.removeCallbacks(hideToolbarTask);
            toolbarHandler.removeCallbacks(autoShowToolbarTask);
            /* 撤窗时还在防抖窗口里的回写（420ms 内改了又秒关）就此丢弃：
             * 颜色/字号已落本地 prefs，透明度本来就是会话级；下次开窗两端照样收敛。
             * 不能改成"立刻补发"——closeOverlay 紧接着 stopSelf，
             * 在已销毁的 Context 上 startService 反而会抛。 */
            webSyncHandler.removeCallbacks(pushOverlaySetTask);
            webSyncHandler.removeCallbacks(commitAlphaPending);
            pendingOverlaySet.clear();
            toolbarVisible = false;
            // 下次开窗要再自动浮现一次："看过一次"是每个会话的事，不是装机终身
            toolbarAutoShown = false;
            if (attached && root != null) windowManager.removeView(root);
        } catch (Throwable ignored) {
        }
        /**
         * 显式停掉扫色时钟。
         *
         * SweepLyricView 自己在 onDetachedFromWindow 里也会 removeCallbacks，
         * 但那条路径依赖系统按序回调；这里直接调一次是双保险 ——
         * 一个每 80ms 触发、持有 View 引用的 Runnable 若漏停，
         * 反复开关桌面歌词会实打实地泄漏 Service 实例。
         */
        if (lineView != null) lineView.clearSweep();
        attached = false;
        root = null;
        lineView = null;
        nextView = null;
    }

    @Override
    public void onDestroy() {
        // detach() 内部已经清掉扫色时钟，这里不重复调用
        detach();
        super.onDestroy();
    }

    private int dp(float v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }
}
