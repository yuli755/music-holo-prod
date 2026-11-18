package com.musicholo.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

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

        // 通知权限：Android 13+ 才有意义，放到 Bridge 建好之后再问，
        // 避免权限弹窗抢走 Bridge 初始化期间的焦点
        requestNotificationPermissionIfNeeded();
    }

    @Override
    public void onResume() {
        super.onResume();
        NativeAudioPlugin.setAppVisible(true);
    }

    @Override
    public void onPause() {
        NativeAudioPlugin.setAppVisible(false);
        super.onPause();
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
