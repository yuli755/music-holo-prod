package com.musicholo.app;

import android.content.Context;
import android.graphics.Canvas;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.Layout;
import android.text.TextPaint;

/**
 * 桌面歌词 · 逐字扫色（卡拉OK）TextView —— Music Holo
 * ==================================================================
 * 对标网易云/QQ音乐桌面歌词的灵魂交互：当前句随演唱进度**逐字点亮**。
 *
 * 为什么必须在原生做扫色，而不是网页逐字推进度：
 *   字与字之间只有 100~300 毫秒，走 Web→Native IPC 意味着每秒 10+ 次
 *   bridge 调用，播放器主线程和消息通道都会被拖垮。
 *   正确做法是「一次数据 + 本地时钟」：网页在**换行那一刻**推一次
 *   逐字时间轴 + 锚点（当时的音频位置、倍速），原生自走
 *   SystemClock.elapsedRealtime 推算当前唱到第几个字，零额外 IPC。
 *
 * 时钟口径：锚点用 SystemClock.elapsedRealtime（单调、不受用户改表影响，
 * 休眠唤醒语义也正确）。IPC 排队延迟通常 <30ms，落在人眼阈值以下，
 * 不做补偿；换行时下一次推送会重新校齐，误差不跨句累积。
 *
 * 绘制原理（网易云桌面歌词同款思路）：
 *   同一行字画两遍 —— 第一遍整句淡色打底，第二遍把画笔换成亮色、
 *   用 clipRect 裁到"已唱到的横坐标"再画一遍。两遍之间只动
 *   getPaint() 的内存色值（不碰 setTextColor，不触发二次 invalidate）。
 *
 * 兜底哲学（与整个悬浮窗一致）：时间轴缺失/解析失败 → 退回整行高亮
 * （即没有扫色之前的原样），播放永远不受影响。
 *
 * 为什么继承 AppCompatTextView 而不是 TextView：
 *   这是 lint 的 AppCompatCustomView 要求 —— 直接继承平台 TextView 时，
 *   某些 TextView 特性（如 4.x 上的 padding/行高修正）会随系统版本漂移；
 *   AppCompat 版本把这些统一了。它本身是 TextView 的子类，
 *   所以 getLayout() / getPaint() / getCompoundPaddingLeft() 全部照常可用。
 */
public class SweepLyricView extends androidx.appcompat.widget.AppCompatTextView {

    /** 每 80ms 重绘一帧：约 12fps 的扫色在文字动画上已经完全顺滑，省电优先 */
    private static final long TICK_MS = 80;
    /** 单句字数上限：极端脏数据也不该让我们分配大数组 */
    private static final int MAX_CHARS = 128;

    /** 逐字起止（曲目绝对毫秒）。charCount==0 表示无时间轴 = 整行高亮模式 */
    private final long[] charStart = new long[MAX_CHARS];
    private final long[] charEnd = new long[MAX_CHARS];
    private int charCount = 0;

    /** 锚点：anchorElapsed 那一刻，音频正处在 anchorAudioMs 毫秒处 */
    private long anchorAudioMs = 0;
    private long anchorElapsed = 0;
    /** 播放倍速（0.5x~2x）：自推的墙钟增量要乘它 */
    private float rate = 1f;

    private boolean paused = false;
    /** 上次打日志时的扫色横坐标，用于抑制重复日志 */
    private float lastLoggedSweep = Float.NaN;
    /** 暂停冻结的 elapsedRealtime：恢复时把它从锚点差里扣出去 */
    private long pausedElapsed = 0;
    /** 时间轴从未有效推过：连暂停/恢复都不必做 */
    private boolean sweepWired = false;

    private final Handler ticker = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (charCount == 0 || paused) return;
            invalidate();
            ticker.postDelayed(this, TICK_MS);
        }
    };

    public SweepLyricView(Context context) {
        super(context);
    }

    /* ------------------------------------------------------------------ */
    /* 数据入口                                                            */
    /* ------------------------------------------------------------------ */

    /**
     * 推入当前句的逐字时间轴 + 时钟锚点。
     *
     * @param csv           每字 "起,止"（曲目毫秒）逗号串接："0,240,240,510,..."
     * @param anchorAudioMs 推送那一刻网页侧的音频位置（毫秒）
     * @param pushRate      播放倍速；<=0 视为 1（脏数据兜底）
     *                      锚点即"收到即现在"：IPC 排队延迟 <30ms 忽略不计
     */
    public void setKaraokeTimeline(String csv, long anchorAudioMs, float pushRate) {
        try {
            rate = (pushRate > 0.1f && pushRate < 10f) ? pushRate : 1f;
            this.anchorAudioMs = Math.max(0, anchorAudioMs);
            this.anchorElapsed = SystemClock.elapsedRealtime();

            if (csv == null || csv.isEmpty()) {
                charCount = 0;
                ticker.removeCallbacks(tick);
                invalidate();  // 退回整行高亮
                return;
            }
            String[] parts = csv.split(",");
            int n = Math.min(parts.length / 2, MAX_CHARS);
            int got = 0;
            for (int i = 0; i < n; i++) {
                long s = Long.parseLong(parts[i * 2].trim());
                long e = Long.parseLong(parts[i * 2 + 1].trim());
                if (e < s) e = s;
                charStart[got] = Math.max(0, s);
                charEnd[got] = e;
                got++;
            }
            charCount = got;
            sweepWired = got > 1;   // 单字句没有"扫"的意义，走整行高亮
            android.util.Log.i("MusicHoloOverlay", "扫色就绪：字数=" + got
                    + " 启用=" + sweepWired
                    + " 首字=[" + charStart[0] + "," + charEnd[0] + "]"
                    + " 末字止=" + (got > 0 ? charEnd[got - 1] : -1)
                    + " 锚点=" + this.anchorAudioMs + "ms 倍速=" + rate);
            ticker.removeCallbacks(tick);
            if (sweepWired && !paused) ticker.post(tick);
            invalidate();
        } catch (Throwable t) {
            // 任何解析意外都只是"没有扫色"，绝不波及歌词显示本身
            charCount = 0;
            sweepWired = false;
            ticker.removeCallbacks(tick);
            android.util.Log.w("MusicHoloOverlay", "扫色时间轴解析失败（整行高亮兜底）：" + t);
        }
    }

    /** 暂停：扫色冻结在当前位置（音频停了，进度不该继续爬） */
    public void pauseSweep() {
        if (!sweepWired || paused) return;
        paused = true;
        pausedElapsed = SystemClock.elapsedRealtime();
        ticker.removeCallbacks(tick);
        invalidate();
    }

    /** 恢复：把冻结掉的墙钟时长从锚点里扣出去，扫色从冻结点无缝续爬 */
    public void resumeSweep() {
        if (!sweepWired || !paused) return;
        anchorElapsed += SystemClock.elapsedRealtime() - pausedElapsed;
        paused = false;
        ticker.removeCallbacks(tick);
        ticker.post(tick);
        invalidate();
    }

    /** 换到无时间轴的句/关窗：彻底停表 */
    public void clearSweep() {
        charCount = 0;
        sweepWired = false;
        paused = false;
        ticker.removeCallbacks(tick);
    }

    @Override
    protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        ticker.removeCallbacks(tick);
    }

    /* ------------------------------------------------------------------ */
    /* 绘制                                                                */
    /* ------------------------------------------------------------------ */

    /**
     * 当前扫色的横坐标（view 坐标）。-1 = 不扫色。
     * 曲中时间 → 字符下标 → 字间线性插值 → Layout 横坐标。
     */
    private float currentSweepX() {
        if (charCount == 0) return -1;
        Layout layout = getLayout();
        if (layout == null || layout.getLineCount() == 0) return -1;
        int textLen = getText() == null ? 0 : getText().length();
        if (textLen == 0) return -1;

        long elapsed = paused ? pausedElapsed : SystemClock.elapsedRealtime();
        long pos = anchorAudioMs + (long) ((elapsed - anchorElapsed) * rate);
        if (pos < charStart[0]) return layoutX(layout, 0, 0f);
        /* 整句唱完 → 全亮等待换行。
         * 这里必须是 getWidth()：View 本身没有 width() 方法
         * （那是 Kotlin 的合成属性，Java 里只有 getWidth()）。
         * 返回整个 view 宽度即可，onDraw 里的 clipRect 会自然裁满。
         * 若宽度还没测量出来（首次绘制前），退回用 Layout 自身宽度，
         * 避免返回 0 导致"唱完了却一个字都不亮"。 */
        if (pos >= charEnd[charCount - 1]) {
            return getWidth() > 0 ? getWidth() : layout.getWidth();
        }

        // 找到当前所在字：第一个"还没唱完"的字
        int idx = charCount - 1;
        for (int i = 0; i < charCount; i++) {
            if (pos < charEnd[i]) { idx = i; break; }
        }
        if (idx >= textLen) {
            return getWidth() > 0 ? getWidth() : layout.getWidth();
        }
        if (pos <= charStart[idx]) return layoutX(layout, idx, 0f);

        long span = charEnd[idx] - charStart[idx];
        float frac = span > 0 ? (float) (pos - charStart[idx]) / span : 1f;
        if (frac < 0f) frac = 0f;
        if (frac > 1f) frac = 1f;
        /* layoutX(idx, frac) 本身就是"第 idx 字横坐标 → 第 idx+1 字横坐标"
         * 按 frac 的线性插值 —— 正是"这个字唱到 frac 处"的扫色边界。
         * 之前外面再套一层向 next 的插值是 frac 的双重应用，
         *会给边界掺进 frac(1-frac)² 量级的偏差，删掉后语义精确且更省。 */
        return layoutX(layout, idx, frac);
    }

    /** 第 offset 个字在 view 内的横坐标（含 gravity 与内边距） */
    private float layoutX(Layout layout, int offset, float sub) {
        float x = layout.getPrimaryHorizontal(Math.min(offset, Math.max(0, getText().length() - 1)));
        if (sub > 0) {
            int after = Math.min(offset + 1, Math.max(0, getText().length() - 1));
            x += (layout.getPrimaryHorizontal(after) - x) * sub;
        }
        return getCompoundPaddingLeft() + x;
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float sweep = currentSweepX();
        /* 绘制诊断：只在值变化超过 8px 时打一条，避免每帧刷屏。
         * 用来回答"扫色到底有没有在推进"这个只有真机能看见的问题。
         *
         * 注意首帧：lastLoggedSweep 初值是 NaN，而 Math.abs(NaN - x) 仍是 NaN，
         * `NaN > 8f` 恒为 false —— 曾经因此一条日志都打不出来，白查了一轮。
         * 用 Float.isNaN 显式放行首帧。 */
        if (Float.isNaN(lastLoggedSweep) || Math.abs(sweep - lastLoggedSweep) > 8f) {
            lastLoggedSweep = sweep;
            android.util.Log.i("MusicHoloOverlay", "扫色绘制：x=" + (int) sweep
                    + " 宽=" + getWidth() + " 字数=" + charCount
                    + " 暂停=" + paused + " 文本长=" + (getText() == null ? 0 : getText().length()));
        }
        if (sweep < 0) {
            super.onDraw(canvas);   // 无时间轴：整行高亮（原样）
            return;
        }
        TextPaint p = getPaint();
        int hi = p.getColor();
        /* 打底：同一个色相、40% 透明度 —— 网易云的"当前行未唱部分"就是
         * 亮色的减淡版，而不是换色：用户在小窗选的颜色在整句上保持统一观感。 */
        int dim = (hi & 0x00FFFFFF) | ((int) (((hi >>> 24) & 0xFF) * 0.40f) << 24);
        p.setColor(dim);
        super.onDraw(canvas);
        p.setColor(hi);
        int saved = canvas.save();
        /* 裁到"已唱到的横坐标"。用 getWidth() 而不是 width()：
         * Java 的 View 没有 width()，只有 getWidth()。 */
        canvas.clipRect(0, 0, Math.min(sweep, getWidth()), getHeight());
        super.onDraw(canvas);
        canvas.restoreToCount(saved);
        // getPaint() 直接改色不触发 invalidate；下一帧仍以 hi 起步
    }
}
