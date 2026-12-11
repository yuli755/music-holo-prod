package com.musicholo.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/**
 * Music Holo 安卓壳 · 主 Activity
 * ==================================================================
 * 这里只做两件事：
 *
 * 1. 注册原生插件，把 BackgroundAudio 暴露给网页 JS
 *
 * 2. 申请通知权限（Android 13+）。
 *    前台服务的常驻通知是「后台不被冻结」的保护条件之一，
 *    所以打开 App 就尽早问，而不是等播放时才问。
 *
 * ★ 稳定性铁律 ★
 * 整个 onCreate 不允许抛出任何未捕获异常。
 * Activity 创建阶段一崩，用户看到的就是「打开 App 立刻闪退」，
 * 而这属于次要功能（通知权限）拖垮核心业务（听歌），绝不能允许。
 * 因此所有与权限相关的操作都包在 try/catch 里。
 */
public class MainActivity extends BridgeActivity {

    /** 通知权限申请的请求码 */
    private static final int REQ_POST_NOTIFICATIONS = 1001;

    private static final String TAG = "MusicHoloMain";

    /**
     * WebView 渲染进程是否已经退出（MIUI 熄屏 CPU 配额 / 内存回收都会触发）。
     * Activity 与原生播放器仍活着，但 WebView 实例在渲染进程死后不可复用，
     * 必须在下次回到前台时重建 Activity 才能恢复页面。
     */
    private boolean rendererGone = false;
    /** 防止重建过程中重复触发 */
    private boolean recreating = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        /**
         * ★ 注册时机 —— 这一版最重要的修复，两次踩坑换来的结论 ★
         *
         * 真机日志证明：无论把 registerPlugin() 放在 super.onCreate() 之前
         * 还是之后，Capacitor 打印的插件清单里都没有 BackgroundAudio，
         * 网页那边因此永远拿不到原生桥（后台保活等于没写）。
         *
         * 翻 Capacitor 8 源码后确认原因：
         *
         *   protected void load() {
         *       bridge = bridgeBuilder.addPlugins(initialPlugins)...create();
         *       //                        ↑ 只有 initialPlugins 会被真正带进 Bridge
         *   }
         *
         * registerPlugin() 往 bridgeBuilder 上加，但 super.onCreate() 内部
         * 早就调用过 load()、Bridge 已经建好了，后续再加什么都不会生效。
         * 而 load() 只认 initialPlugins 这个列表。
         *
         * 所以唯一正确的写法是：在 super.onCreate() 之前
         * 往 initialPlugins 里塞类对象。
         */
        try {
            initialPlugins.add(BackgroundAudioPlugin.class);
            initialPlugins.add(LocalMusicPlugin.class);
            initialPlugins.add(NativeAudioPlugin.class);
            android.util.Log.i(TAG, "已加入 initialPlugins: BackgroundAudioPlugin + LocalMusicPlugin");
        } catch (Throwable t) {
            android.util.Log.e(TAG, "加入 initialPlugins 失败：" + t);
        }

        super.onCreate(savedInstanceState);
        android.util.Log.i(TAG, "onCreate 完成，原生桥构建结束");

        installRenderProcessGuard();

        // 通知权限：Android 13+ 才有意义，放到 Bridge 建好之后再问，
        // 避免权限弹窗抢走 Bridge 初始化期间的焦点
        requestNotificationPermissionIfNeeded();
    }

    @Override
    public void onResume() {
        super.onResume();
        NativeAudioPlugin.setAppVisible(true);
        recoverRendererIfNeeded();
    }

    @Override
    public void onPause() {
        NativeAudioPlugin.setAppVisible(false);
        autoEnterPiPIfNeeded();
        super.onPause();
    }

    /**
     * 播放中离开页面时自动进入画中画（PiP）。
     *
     * 为什么放 onPause：用户在播放中切到桌面 / 别的应用时，
     * 系统默认只是把 Activity 压入后台；开启 supportsPictureInPicture
     * 后，在 onPause 里发起 enterPictureInPictureMode 就能把画面
     * 收进角落小窗，配合前台服务（BackgroundAudioService）继续出声，
     * 体验与网易云 / QQ 音乐一致。
     *
     * 安全边界（缺一不可）：
     *   - 仅在「前台服务在跑且正在播放」时发起，暂停/无曲目时绝不自动进；
     *   - 已在 PiP 中则跳过，避免重复进入被系统拒绝；
     *   - 全流程包在 try/catch 里：自动进 PiP 是体验增强，
     *     任何异常（含个别定制 ROM 不支持）都不允许影响正常退后台。
     */
    private void autoEnterPiPIfNeeded() {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
            if (isInPictureInPictureMode()) return;
            if (!BackgroundAudioService.isRunning() || !BackgroundAudioService.isPiPPlaying()) return;

            android.app.PictureInPictureParams params = new android.app.PictureInPictureParams.Builder()
                    .setTitle(BackgroundAudioService.getPiPTitle())
                    .setSubtitle(BackgroundAudioService.getPiPSubtitle())
                    .build();
            enterPictureInPictureMode(params);
        } catch (Throwable t) {
            android.util.Log.w(TAG, "自动进入画中画失败（不影响播放）：", t);
        }
    }

    /**
     * 画中画开合状态变化 → 通知网页。
     *
     * 网页收到 pip:on / pip:off 后可以更新播放条按钮态、
     * 并降级歌词推送（PiP 小窗不显示歌词行，逐句刷新没有意义）。
     * 通知走 BackgroundAudioService 既有的媒体按键回调桥，网页没接入就静默。
     */
    @Override
    public void onPictureInPictureModeChanged(boolean inPictureInPictureMode, android.content.res.Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPictureInPictureMode, newConfig);
        try {
            BackgroundAudioService.dispatchPiPMode(inPictureInPictureMode);
        } catch (Throwable t) {
            android.util.Log.w(TAG, "转发 PiP 状态失败（不影响播放）：", t);
        }
    }

    /**
     * 渲染进程死亡自愈。
     *
     * Android 默认行为：WebView 渲染进程退出后若无人处理，系统会杀掉整个应用进程
     * （真机事件缓冲里的 `am_proc_died com.musicholo.app` 就是这样产生的）。
     * 这里把事件标记下来并延迟到下一次可见时重建 Activity：
     *  - 返回 true 即「已处理」，避免整进程被带走；
     *  - 后台期间不重建，避免无谓的资源消耗与后台启动限制；
     *  - 重建后网页按本地播放心跳恢复曲目与进度，原生播放器随之重新装载。
     */
    private void installRenderProcessGuard() {
        try {
            WebViewListener listener = new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                    boolean crashed = detail != null && detail.didCrash();
                    android.util.Log.e(TAG, "WebView 渲染进程退出（crash=" + crashed + "），等待前台重建");
                    rendererGone = true;
                    NativeAudioPlugin.setAppVisible(false);
                    if (hasWindowFocus()) {
                        recoverRendererIfNeeded();
                    }
                    return true;
                }
            };
            getBridge().addWebViewListener(listener);
        } catch (Throwable t) {
            // 注册失败不影响正常使用：最坏情况退回系统默认的进程重启行为
            android.util.Log.e(TAG, "渲染进程守卫注册失败：" + t);
        }
    }

    private void recoverRendererIfNeeded() {
        if (!rendererGone || recreating) return;
        recreating = true;
        rendererGone = false;
        // 放到下一帧执行：onResume 阶段直接 recreate 会打断当前生命周期
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
            try {
                // 先打标记：重建后的网页据此把上次的曲目与进度自动续上
                NativeAudioPlugin.markRendererRecovery();
                recreate();
            } catch (Throwable t) {
                android.util.Log.e(TAG, "Activity 重建失败，退回冷启动：" + t);
                try {
                    finish();
                    startActivity(getIntent());
                } catch (Throwable ignored) {
                    /* 重建与冷启动都失败：让用户手动重开 */
                }
            } finally {
                recreating = false;
            }
        });
    }

    /**
     * 申请通知权限（仅 Android 13+ 需要，低版本自动跳过）。
     * 全部包在 try/catch 里：个别定制 ROM 的权限实现不标准，
     * 一旦抛异常会直接把 App 带崩，不值得为这个次要功能冒风险。
     */
    private void requestNotificationPermissionIfNeeded() {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;

            int granted = ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS);
            if (granted == PackageManager.PERMISSION_GRANTED) return;

            ActivityCompat.requestPermissions(
                    this,
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    REQ_POST_NOTIFICATIONS
            );
        } catch (Throwable t) {
            android.util.Log.e(TAG, "通知权限申请失败（不影响播放）：" + t);
        }
    }

    /**
     * 给网页一个手动重新申请权限的入口。
     * 场景：用户第一次点了「不允许」，之后想通了又不想进系统设置翻菜单。
     *
     * @return 是否已经拥有权限（true = 无需再问）
     */
    public boolean ensureNotificationPermission() {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
            int granted = ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS);
            if (granted == PackageManager.PERMISSION_GRANTED) return true;
            ActivityCompat.requestPermissions(
                    this,
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    REQ_POST_NOTIFICATIONS
            );
            return false;
        } catch (Throwable t) {
            return false;
        }
    }

    /**
     * 直接跳到本应用的系统通知设置页。
     * 用户勾了「不再询问」后，requestPermissions 不会再弹框，
     * 这是唯一的补救路径。
     */
    public void openNotificationSettings() {
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
            } else {
                intent = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(android.net.Uri.fromParts("package", getPackageName(), null));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Throwable ignored) {
            // 个别定制系统没有这个页面：静默失败，不影响播放
        }
    }
}
