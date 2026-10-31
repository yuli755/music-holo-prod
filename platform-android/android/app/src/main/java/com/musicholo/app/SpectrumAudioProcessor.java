package com.musicholo.app;

import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;

import java.nio.ByteBuffer;

/**
 * 直通式频谱分析处理器。
 *
 * 为什么需要它：App 内播放走原生 Media3，WebView 里没有 &lt;audio&gt; 元素，
 * 所以 Web Audio 的 AnalyserNode 根本拿不到数据 —— 3D 可视化一直在空转，
 * 既没有律动又白耗 GPU。要让沉浸式视觉真正跟着音乐动，频谱必须从
 * 解码后的 PCM 取，也就是这里。
 *
 * 工作方式：插在 ExoPlayer 的音频处理链上，把输入缓冲原样透传给输出
 * （不改变任何采样，因此对音质零影响），同时抽样做一次定点 FFT，
 * 得到 32 段对数频带能量供上层读取。
 *
 * 性能取舍：FFT 规模固定 512 点，且每 ~40ms 最多算一次（约 25fps，
 * 与前端消费频率同档），单次开销在百微秒级，不会拖累音频线程。
 */
public final class SpectrumAudioProcessor extends BaseAudioProcessor {

    /** FFT 点数，必须是 2 的幂 */
    private static final int FFT_SIZE = 512;
    /** 输出频带数（对数分组后的可视化频段） */
    public static final int BAND_COUNT = 32;
    /** 两次分析的最小间隔，约 25fps */
    private static final long MIN_INTERVAL_NS = 40_000_000L;

    private final float[] re = new float[FFT_SIZE];
    private final float[] im = new float[FFT_SIZE];
    private final float[] window = new float[FFT_SIZE];
    private final float[] sampleRing = new float[FFT_SIZE];
    private int ringWrite;

    /** 最近一次频带能量（0~255），供插件线程读取 */
    private final byte[] bands = new byte[BAND_COUNT];
    private final float[] smooth = new float[BAND_COUNT];
    private volatile boolean hasData;
    private long lastAnalysisNs;

    private int channelCount = 2;

    public SpectrumAudioProcessor() {
        // 汉宁窗，抑制频谱泄漏
        for (int i = 0; i < FFT_SIZE; i++) {
            window[i] = (float) (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (FFT_SIZE - 1)));
        }
    }

    @Override
    protected AudioFormat onConfigure(AudioFormat inputAudioFormat) throws UnhandledAudioFormatException {
        // 只处理 16 位 PCM；其他编码原样放行，不做分析也不破坏播放
        if (inputAudioFormat.encoding != androidx.media3.common.C.ENCODING_PCM_16BIT) {
            throw new UnhandledAudioFormatException(inputAudioFormat);
        }
        channelCount = Math.max(1, inputAudioFormat.channelCount);
        return inputAudioFormat;
    }

    @Override
    public void queueInput(ByteBuffer inputBuffer) {
        final int position = inputBuffer.position();
        final int limit = inputBuffer.limit();
        final int remaining = limit - position;
        if (remaining <= 0) return;

        final int frameBytes = 2 * channelCount;

        // 抽样填充环形缓冲：只取每帧第一个声道，足够驱动可视化。
        // 用绝对索引读取，不动 inputBuffer 的 position —— 下面透传还要用。
        for (int i = position; i + frameBytes <= limit; i += frameBytes) {
            int lo = inputBuffer.get(i) & 0xFF;
            int hi = inputBuffer.get(i + 1);
            sampleRing[ringWrite] = ((short) ((hi << 8) | lo)) / 32768f;
            ringWrite = (ringWrite + 1) % FFT_SIZE;
        }

        long now = System.nanoTime();
        if (now - lastAnalysisNs >= MIN_INTERVAL_NS) {
            lastAnalysisNs = now;
            analyseSafely();
        }

        /*
         * 原样透传。
         *
         * 关键契约（踩过的坑）：replaceOutputBuffer(size) 返回的缓冲 limit 恰好是 size，
         * 随后 put 的字节数必须与之完全一致，否则抛 BufferOverflowException 并让
         * 整个播放崩掉。而且必须把 inputBuffer 的 position 推进到 limit，
         * 表示输入已被完全消费，否则 AudioProcessingPipeline 会反复喂同一块数据。
         */
        ByteBuffer out = replaceOutputBuffer(remaining);
        out.put(inputBuffer);   // 消费 remaining 字节，inputBuffer.position 自动推到 limit
        out.flip();
    }

    /** 分析过程绝不能影响播放：任何异常都吞掉，最差只是可视化不动 */
    private void analyseSafely() {
        try {
            analyse();
        } catch (Throwable ignored) {
            hasData = false;
        }
    }

    /** 对环形缓冲里的最新一窗做 FFT，归并成对数频带 */
    private void analyse() {
        for (int i = 0; i < FFT_SIZE; i++) {
            int idx = (ringWrite + i) % FFT_SIZE;
            re[i] = sampleRing[idx] * window[i];
            im[i] = 0f;
        }
        fft(re, im);

        // 对数分频：低频段窄、高频段宽，更接近听觉感受
        final int usableBins = FFT_SIZE / 2;
        int prevEdge = 1;
        for (int b = 0; b < BAND_COUNT; b++) {
            float frac = (b + 1f) / BAND_COUNT;
            // 对数边界并钳到合法区间：from 必须严格小于 to，否则下面会除以 0
            int edge = (int) Math.pow(usableBins, frac);
            int from = Math.min(prevEdge, usableBins - 1);
            int to = Math.max(from + 1, Math.min(usableBins, edge));
            prevEdge = to;

            float sum = 0f;
            for (int i = from; i < to; i++) {
                sum += (float) Math.hypot(re[i], im[i]);
            }
            float mag = sum / (to - from);
            // 对数压缩到 0~1，经验系数让常见音乐落在舒适动态范围
            float level = (float) (Math.log10(1 + mag * 24) / Math.log10(25));
            level = Math.max(0f, Math.min(1f, level));
            // 快攻击慢释放，和前端的平滑策略保持一致
            smooth[b] = Math.max(level, smooth[b] * 0.82f);
            bands[b] = (byte) Math.round(smooth[b] * 255f);
        }
        hasData = true;
    }

    /** 原地迭代基 2 FFT */
    private static void fft(float[] re, float[] im) {
        int n = re.length;
        for (int i = 1, j = 0; i < n; i++) {
            int bit = n >> 1;
            for (; (j & bit) != 0; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) {
                float tr = re[i]; re[i] = re[j]; re[j] = tr;
                float ti = im[i]; im[i] = im[j]; im[j] = ti;
            }
        }
        for (int len = 2; len <= n; len <<= 1) {
            double ang = -2 * Math.PI / len;
            float wr = (float) Math.cos(ang);
            float wi = (float) Math.sin(ang);
            for (int i = 0; i < n; i += len) {
                float cr = 1f, ci = 0f;
                for (int k = 0; k < len / 2; k++) {
                    int a = i + k, b = i + k + len / 2;
                    float xr = re[b] * cr - im[b] * ci;
                    float xi = re[b] * ci + im[b] * cr;
                    re[b] = re[a] - xr;
                    im[b] = im[a] - xi;
                    re[a] += xr;
                    im[a] += xi;
                    float ncr = cr * wr - ci * wi;
                    ci = cr * wi + ci * wr;
                    cr = ncr;
                }
            }
        }
    }

    /** 拷出最近一次频带能量；无数据时返回 null */
    public byte[] snapshot() {
        if (!hasData) return null;
        byte[] copy = new byte[BAND_COUNT];
        System.arraycopy(bands, 0, copy, 0, BAND_COUNT);
        return copy;
    }

    @Override
    protected void onFlush() {
        ringWrite = 0;
        java.util.Arrays.fill(sampleRing, 0f);
    }

    @Override
    protected void onReset() {
        onFlush();
        java.util.Arrays.fill(smooth, 0f);
        java.util.Arrays.fill(bands, (byte) 0);
        hasData = false;
    }
}
