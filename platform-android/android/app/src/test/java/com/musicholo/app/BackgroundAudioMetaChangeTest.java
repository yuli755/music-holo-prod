package com.musicholo.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/**
 * 纯位置同步不得触发通知重建（后台高频路径的省电护栏）。
 * 逻辑落在 BackgroundAudioService.isMetaChange，本测试不依赖 Android 运行时。
 */
public class BackgroundAudioMetaChangeTest {

    @Test
    public void unchangedFieldsWithNewPositionAreNotMetaChange() {
        // position 不在签名里：网页每秒推位置，通知内容不需要重建
        assertFalse(BackgroundAudioService.isMetaChange(
                null, null, null, null, null, null, null,
                "歌名", "歌手", "http://cover", true, 200_000L, false, false));
        // 下发相同值同样不算变化
        assertFalse(BackgroundAudioService.isMetaChange(
                "歌名", "歌手", "http://cover", true, 200_000L, false, false,
                "歌名", "歌手", "http://cover", true, 200_000L, false, false));
    }

    @Test
    public void titleArtistArtworkChangesAreMetaChanges() {
        assertTrue(BackgroundAudioService.isMetaChange(
                "新歌", null, null, null, null, null, null,
                "旧歌", "歌手", "http://cover", true, 200_000L, false, false));
        assertTrue(BackgroundAudioService.isMetaChange(
                null, "新歌手", null, null, null, null, null,
                "歌名", "旧歌手", "http://cover", true, 200_000L, false, false));
        assertTrue(BackgroundAudioService.isMetaChange(
                null, null, "http://cover2", null, null, null, null,
                "歌名", "歌手", "http://cover", true, 200_000L, false, false));
        // 空标题按「未提供」处理，不触发重建
        assertFalse(BackgroundAudioService.isMetaChange(
                "", null, null, null, null, null, null,
                "歌名", "歌手", "http://cover", true, 200_000L, false, false));
    }

    @Test
    public void stateFieldChangesAreMetaChanges() {
        assertTrue(BackgroundAudioService.isMetaChange(
                null, null, null, false, null, null, null,
                "歌名", "歌手", "http://cover", true, 200_000L, false, false));
        assertTrue(BackgroundAudioService.isMetaChange(
                null, null, null, null, 180_000L, null, null,
                "歌名", "歌手", "http://cover", true, 200_000L, false, false));
        assertTrue(BackgroundAudioService.isMetaChange(
                null, null, null, null, null, true, null,
                "歌名", "歌手", "http://cover", true, 200_000L, false, false));
        assertTrue(BackgroundAudioService.isMetaChange(
                null, null, null, null, null, null, true,
                "歌名", "歌手", "http://cover", true, 200_000L, false, false));
    }
}
