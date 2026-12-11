package com.musicholo.app;

import android.content.Intent;
import android.os.Build;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 后台播放插件 · Music Holo
 * ==================================================================
 * 把原生前台服务的开关暴露给网页 JS：
 *
 *   MusicHolo.BackgroundAudio.start({ title, artist, artwork })  开始保活
 *   MusicHolo.BackgroundAudio.update({ title, artist, artwork }) 同步正在播的歌
 *   MusicHolo.BackgroundAudio.stop()                             停止保活并撤下通知
 *
 * 设计原则：**插件绝不影响核心播放链路**。
 * 即使 start/update 失败（例如用户拒绝了通知权限），网页里的 <audio>
 * 仍会照常播放；本插件只决定「系统会不会在锁屏后冻结这个 App」。
 * 所以所有异常都吞掉并只写日志，绝不向 JS 抛错中断播放。
 */
@CapacitorPlugin(name = "BackgroundAudio")
public class BackgroundAudioPlugin extends Plugin {

    private static final String TAG = "MusicHoloPlugin";

    /**
     * 插件被 Capacitor 装载时回调。
     *
     * 这条日志是「原生桥到底通没通」的唯一可靠判据：
     * 网页那边调用失败时不会报错（我们刻意吞掉了异常），
     * 所以只能靠这里打印的一条日志区分
     * 「桥没装上」和「桥装上了但服务启动失败」。
     */
    @Override
    public void load() {
        Log.i(TAG, "BackgroundAudio 插件已装载，原生保活桥可用");
    }

    @PluginMethod
    public void start(PluginCall call) {
        Log.i(TAG, "收到 start 请求");
        try {
            Intent intent = new Intent(getContext(), BackgroundAudioService.class);
            intent.setAction(BackgroundAudioService.ACTION_START);
            applyExtras(intent, call);
            /**
             * 服务已在前台运行时重新调用 start 只用于刷新内容，
             * 普通 startService 即可；startForegroundService 会给系统
             * 重新挂一个 5 秒内必须 startForeground 的计时器，
             * 而纯位置同步路径刻意跳过了通知重建，两者叠加会被系统判崩溃。
             */
            if (BackgroundAudioService.isRunning()) {
                getContext().startService(intent);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
            Log.i(TAG, "前台服务已启动");
            call.resolve(result(true));
        } catch (Exception e) {
            // 关键：保活失败不影响播放，只如实上报，由网页决定是否降级
            Log.e(TAG, "前台服务启动失败（播放不受影响）：" + e.getMessage());
            call.resolve(result(false, e.getMessage()));
        }
    }

    @PluginMethod
    public void update(PluginCall call) {
        try {
            Intent intent = new Intent(getContext(), BackgroundAudioService.class);
            intent.setAction(BackgroundAudioService.ACTION_UPDATE);
            applyExtras(intent, call);
            /**
             * 服务已在运行时用普通 startService：它本来就在前台，
             * 再走 startForegroundService 会让系统重新走一遍前台资格校验，
             * 是「每秒一次同步 → 每秒重建通知」耗电的直接来源。
             * 服务不在时才需要 startForegroundService 来拉起前台状态。
             */
            if (BackgroundAudioService.isRunning()) {
                getContext().startService(intent);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
            call.resolve(result(true));
        } catch (Exception e) {
            // 关键：保活失败不影响播放，只如实上报，由网页决定是否降级
            Log.e(TAG, "通知更新失败（播放不受影响）：" + e.getMessage());
            call.resolve(result(false, e.getMessage()));
        }
    }

    /**
     * 轻量探活：只回答「前台服务还在不在」，**绝不触发任何重建**。
     *
     * ★ 为什么必须单独开一个方法，而不是拿 update 当探活 ★
     * 真机日志暴露过严重问题：看门狗每 20 秒调一次 update，
     * 而 update 内部走的是 startForegroundService() ——
     * 哪怕服务已经在跑，系统也要重新验证前台服务资格、重建通知、
     * 重新分配音频资源。日志里留下 43 条一模一样的
     * 「前台服务已就绪」，音频线程被反复挤占，
     * 用户听感就是「卡死、听不清」。
     *
     * 探活必须是**只读**的：查一个内存标记就返回，
     * 不 startService、不建通知、不碰 MediaSession、不碰音频。
     */
    @PluginMethod
    public void ping(PluginCall call) {
        try {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("running", BackgroundAudioService.isRunning());
            call.resolve(ret);
        } catch (Throwable t) {
            // 探活失败按「没在跑」处理，让网页决定要不要重新拉起
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("running", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try {
            Intent intent = new Intent(getContext(), BackgroundAudioService.class);
            intent.setAction(BackgroundAudioService.ACTION_STOP);
            getContext().startService(intent);
            call.resolve(result(true));
        } catch (Exception e) {
            Log.e(TAG, "前台服务停止失败：" + e.getMessage());
            call.resolve(result(false, e.getMessage()));
        }
    }

    /**
     * 由网页注册「锁屏/耳机按键」的回调。
     *
     * 链路是单向且明确的：
     *   锁屏按钮 -> 系统 MediaSession -> 服务回调 -> 这里 -> 通知网页
     * 网页收到后再调用自己的 play/pause/切歌逻辑，
     * 保证**只有网页一个音源**，原生绝不碰音频，避免两套状态打架。
     */
    @PluginMethod
    public void setMediaCallback(PluginCall call) {
        try {
            BackgroundAudioService.setMediaCallback(new BackgroundAudioService.MediaCallbackBridge() {
                @Override
                public void onMediaCommand(String command) {
                    try {
                        JSObject data = new JSObject();
                        data.put("command", command);
                        notifyListeners("mediaCommand", data, true);
                    } catch (Throwable t) {
                        Log.w(TAG, "回调网页失败：" + t);
                    }
                }
            });
            Log.i(TAG, "媒体按键回调已注册");
            call.resolve(result(true));
        } catch (Throwable t) {
            Log.e(TAG, "注册媒体按键回调失败：" + t);
            call.resolve(result(false, t.getMessage()));
        }
    }

    /**
     * 跨应用悬浮歌词窗口开关（第 ③ 层悬浮歌词）。
     *
     * 参数：on=true 显示并携带歌词；on=false 收起窗口。
     * color 直接传解析后的 "#RRGGBB"（网页持有配色表，原生不复制一份，
     * 避免两处配色漂移）。canDraw / request 两个方法负责权限链路。
     */
    @PluginMethod
    public void overlay(PluginCall call) {
        try {
            Boolean on = call.getBoolean("on");
            Intent intent = new Intent(getContext(), OverlayLyricService.class);
            if (on == null || !on) {
                intent.setAction(OverlayLyricService.ACTION_HIDE);
                getContext().startService(intent);
                syncOverlayStateToNotification(false);
                call.resolve(result(true));
                return;
            }
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M
                    && !android.provider.Settings.canDrawOverlays(getContext())) {
                call.resolve(result(false, "no-permission"));
                return;
            }
            intent.setAction(OverlayLyricService.ACTION_SHOW);
            String line = call.getString("line");
            String next = call.getString("next");
            String color = call.getString("color");
            Double size = call.getDouble("sizeSp");
            Boolean dual = call.getBoolean("dual");
            if (line != null) intent.putExtra(OverlayLyricService.EXTRA_LINE, line);
            if (next != null) intent.putExtra(OverlayLyricService.EXTRA_NEXT, next);
            if (color != null) intent.putExtra(OverlayLyricService.EXTRA_COLOR, color);
            if (size != null) intent.putExtra(OverlayLyricService.EXTRA_SIZE_SP, (int) size.doubleValue());
            if (dual != null) intent.putExtra(OverlayLyricService.EXTRA_DUAL, dual);
            /* 桌面小窗的三项个性化：不透明度、背景底衬、位置锁定。
             * 同样走 getDouble：见下方逐字扫色那段的事故复盘 —— getInt 在
             * JS 传来浮点型数字时会返回 null，且不报错，extra 会静默丢失。 */
            Double alpha = call.getDouble("alpha");
            if (alpha != null) intent.putExtra(OverlayLyricService.EXTRA_ALPHA, (int) Math.round(alpha));
            Double bg = call.getDouble("bg");
            if (bg != null) intent.putExtra(OverlayLyricService.EXTRA_BG, (int) Math.round(bg));
            Boolean lock = call.getBoolean("lock");
            if (lock != null) intent.putExtra(OverlayLyricService.EXTRA_LOCK, lock);
            /* 播放控制按钮行（对标网易云桌面歌词的切歌按钮）+ 当前播放状态 */
            Boolean controls = call.getBoolean("controls");
            if (controls != null) intent.putExtra(OverlayLyricService.EXTRA_CONTROLS, controls);
            Boolean playingNow = call.getBoolean("playing");
            if (playingNow != null) intent.putExtra(OverlayLyricService.EXTRA_PLAYING, playingNow);
            /* 逐字扫色（卡拉OK）：资源篮 + 锚点 + 倍速。
             * 网页只在换行/2 秒校准窗推送，不是高频通道；缺省不传 = 整行高亮兜底。
             *
             * ★ 数值参数一律用 getDouble，不要用 getLong / getInt ★
             *
             * 真机事故复盘（两轮才定位）：这里曾写 `Integer = call.getInt(...)`，
             * 后来改 `Long = call.getLong(...)`，两次都拿去 putExtra 给接收端，
             * 结果接收端 getLongExtra 永远拿到 0 —— 逐字扫色时间轴完整、解析正常、
             * 也启用了扫色，就是一个字都不亮，只有整行暗色。
             *
             * 真正的原因是 Capacitor 的类型映射：JS 的数值经 JSON 送过来，
             * 只要带小数点（Math.round 的结果在 JNI 边界可能表现为浮点），
             * 就会被解析成 Double，而 getLong()/getInt() 只认整数型，
             * **取不到就返回 null，不报错**。于是 if 判空直接跳过、extra 根本没写。
             * 同文件里 sizeSp 一直用 getDouble 所以从未出过问题。
             *
             * 结论：JS → 原生的数值统一走 getDouble 取，再在 Java 侧收敛成 long/int。
             */
            String karaoke = call.getString("karaoke");
            if (karaoke != null) intent.putExtra(OverlayLyricService.EXTRA_KARAOKE, karaoke);
            Double anchorMs = call.getDouble("anchorAudioMs");
            if (anchorMs != null) {
                intent.putExtra(OverlayLyricService.EXTRA_ANCHOR_AUDIO_MS, Math.round(anchorMs));
            }
            Double anchorAt = call.getDouble("anchorAt");
            if (anchorAt != null) {
                intent.putExtra(OverlayLyricService.EXTRA_ANCHOR_AT, Math.round(anchorAt));
            }
            Double rate = call.getDouble("rate");
            if (rate != null) intent.putExtra(OverlayLyricService.EXTRA_RATE, rate.floatValue());
            getContext().startService(intent);
            /* 让通知栏那个「桌面歌词」按钮的文案/图标记住当前状态 */
            syncOverlayStateToNotification(true);
            call.resolve(result(true));
        } catch (Throwable t) {
            Log.e(TAG, "悬浮歌词开关失败：" + t);
            call.resolve(result(false, t.getMessage()));
        }
    }

    /**
     * 把桌面歌词的开关状态同步给前台服务的通知，让按钮文案/图标随之变化。
     *
     * 这只是「通知长什么样」的附属信息，任何失败都不该影响播放主链路，
     * 所以整段包在 try/catch 里静默降级：按钮文案不对无所谓，
     * 音乐不能因为画不出图标就停。
     */
    private void syncOverlayStateToNotification(final boolean on) {
        try {
            Intent svc = new Intent(getContext(), BackgroundAudioService.class);
            svc.setAction(BackgroundAudioService.ACTION_UPDATE);
            svc.putExtra(BackgroundAudioService.EXTRA_OVERLAY_ON, on);
            getContext().startService(svc);
        } catch (Throwable t) {
            Log.w(TAG, "通知按钮状态同步失败（不影响播放）：" + t);
        }
    }

    /** 查询是否已授予「显示在其他应用上层」。浏览器环境不会被调用到。 */
    @PluginMethod
    public void canDrawOverlays(PluginCall call) {
        try {
            boolean ok = android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.M
                    || android.provider.Settings.canDrawOverlays(getContext());
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("allowed", ok);
            call.resolve(ret);
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("allowed", false);
            call.resolve(ret);
        }
    }

    /**
     * 跳系统设置页让用户手动授权。
     * 这个权限无法弹窗申请（平台限制），只能跳设置页；
     * MIUI 上还可能在二级页面，网页侧要给出文字引导。
     */
    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        try {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                android.content.Intent intent = new android.content.Intent(
                        android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        android.net.Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            }
            call.resolve(result(true));
        } catch (Throwable t) {
            call.resolve(result(false, t.getMessage()));
        }
    }

    private void applyExtras(Intent intent, PluginCall call) {
        String title = call.getString("title");
        String artist = call.getString("artist");
        String artwork = call.getString("artwork");
        Boolean playing = call.getBoolean("playing");
        Boolean liked = call.getBoolean("liked");
        Double position = call.getDouble("position");
        Double duration = call.getDouble("duration");
        if (title != null) intent.putExtra(BackgroundAudioService.EXTRA_TITLE, title);
        if (artist != null) intent.putExtra(BackgroundAudioService.EXTRA_ARTIST, artist);
        if (artwork != null) intent.putExtra(BackgroundAudioService.EXTRA_ARTWORK, artwork);
        if (playing != null) intent.putExtra(BackgroundAudioService.EXTRA_PLAYING, playing);
        // 收藏状态：通知栏红心空心/实心的依据；切歌时必须由网页显式推送（含 false）
        if (liked != null) intent.putExtra(BackgroundAudioService.EXTRA_LIKED, liked);
        if (position != null) intent.putExtra(BackgroundAudioService.EXTRA_POSITION, (long) position.doubleValue());
        // 通知栏/锁屏进度条的总刻度。缺了它系统不画进度条，也就没法拖动。
        if (duration != null) intent.putExtra(BackgroundAudioService.EXTRA_DURATION, (long) duration.doubleValue());
    }

    /**
     * 进入画中画（PiP）。
     *
     * 系统要求由 Activity 发起：PictureInPictureParams 与
     * enterPictureInPictureMode() 都挂在 Activity 上（API 26+），
     * 插件从 Capacitor Bridge 取当前 Activity 执行。
     *
     * 设计红线：
     *   - 音频仍由 WebView 的 <audio> 负责，进入 PiP 不触碰音频；
     *   - 失败只如实上报（{ ok:false }），网页据此提示或降级，不抛错；
     *   - 非 Android 或 API < 26 直接返回不支持。
     *
     * 元数据（标题/副标题/封面）取自 BackgroundAudioService 的静态快照，
     * 与通知 / 锁屏共用同一份真值，保证小窗与通知栏口径一致。
     */
    @PluginMethod
    public void enterPiP(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                call.resolve(result(false, "api-too-low"));
                return;
            }
            android.app.Activity activity = getBridge() != null ? getBridge().getActivity() : null;
            if (activity == null) {
                call.resolve(result(false, "no-activity"));
                return;
            }
            android.app.PictureInPictureParams params = new android.app.PictureInPictureParams.Builder()
                    .setTitle(BackgroundAudioService.getPiPTitle())
                    .setSubtitle(BackgroundAudioService.getPiPSubtitle())
                    .build();
            boolean entered = activity.enterPictureInPictureMode(params);
            Log.i(TAG, "进入画中画：" + entered);
            call.resolve(result(entered));
        } catch (Throwable t) {
            Log.e(TAG, "进入画中画失败（不影响播放）：" + t);
            call.resolve(result(false, t.getMessage()));
        }
    }

    /**
     * 查询当前是否处于画中画。
     * 网页据此决定播放条按钮态与歌词推送策略（PiP 窗口不显示歌词行）。
     */
    @PluginMethod
    public void isInPiP(PluginCall call) {
        try {
            boolean in = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && getBridge() != null
                    && getBridge().getActivity() != null
                    && getBridge().getActivity().isInPictureInPictureMode();
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("inPiP", in);
            call.resolve(ret);
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("inPiP", false);
            call.resolve(ret);
        }
    }

    /**
     * 查询系统 API 级别（Web 侧 PiP 可用性判定需要）。
     * 非原生环境不会走到这里；失败时返回 -1，网页按「不支持」处理。
     */
    @PluginMethod
    public void getApiLevel(PluginCall call) {
        try {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("apiLevel", Build.VERSION.SDK_INT);
            call.resolve(ret);
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("apiLevel", -1);
            call.resolve(ret);
        }
    }

    private JSObject result(boolean ok) {
        return result(ok, null);
    }

    private JSObject result(boolean ok, String error) {
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        if (error != null) ret.put("error", error);
        return ret;
    }
}
