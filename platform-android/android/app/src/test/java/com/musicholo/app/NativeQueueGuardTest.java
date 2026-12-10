package com.musicholo.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import org.junit.Test;

public class NativeQueueGuardTest {
    @Test public void acceptsBatchForTheCurrentlyPlayingTrack() {
        assertTrue(NativeAudioPlugin.acceptsQueueReplacement("netease:1", "netease:1"));
    }

    @Test public void rejectsBatchAfterNativeHasAlreadyAdvanced() {
        assertFalse(NativeAudioPlugin.acceptsQueueReplacement("netease:1", "netease:2"));
    }

    @Test public void rejectsBatchAfterPlayerWasReleased() {
        assertFalse(NativeAudioPlugin.acceptsQueueReplacement("netease:1", null));
    }

    @Test public void keepsCompatibilityForUnguardedLegacyCalls() {
        assertTrue(NativeAudioPlugin.acceptsQueueReplacement(null, "netease:2"));
    }
}
