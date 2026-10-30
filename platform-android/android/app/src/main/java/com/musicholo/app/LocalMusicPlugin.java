package com.musicholo.app;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.Manifest;
import android.content.pm.PackageManager;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Local device music library bridge. No server or account is required. */
@CapacitorPlugin(name = "LocalMusic", permissions = {
        @com.getcapacitor.annotation.Permission(alias = "audio", strings = {
                Manifest.permission.READ_MEDIA_AUDIO,
                Manifest.permission.READ_EXTERNAL_STORAGE
        })
})
public class LocalMusicPlugin extends Plugin {
    @PluginMethod
    public void requestPermission(PluginCall call) {
        try {
            String permission = android.os.Build.VERSION.SDK_INT >= 33
                    ? Manifest.permission.READ_MEDIA_AUDIO
                    : Manifest.permission.READ_EXTERNAL_STORAGE;
            if (ContextCompat.checkSelfPermission(getContext(), permission) != PackageManager.PERMISSION_GRANTED) {
                requestPermissionForAlias("audio", call, "audioPermissionCallback");
                return;
            }
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("AUDIO_PERMISSION_FAILED", e);
        }
    }

    @com.getcapacitor.annotation.PermissionCallback
    private void audioPermissionCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("audio") == com.getcapacitor.PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void scan(PluginCall call) {
        JSArray tracks = new JSArray();
        ContentResolver resolver = getContext().getContentResolver();
        String[] projection = {
                MediaStore.Audio.Media._ID,
                MediaStore.Audio.Media.TITLE,
                MediaStore.Audio.Media.ARTIST,
                MediaStore.Audio.Media.ALBUM,
                MediaStore.Audio.Media.DURATION,
                MediaStore.Audio.Media.MIME_TYPE
        };
        try (Cursor cursor = resolver.query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                projection,
                MediaStore.Audio.Media.IS_MUSIC + " != 0",
                null,
                MediaStore.Audio.Media.TITLE + " COLLATE NOCASE ASC")) {
            if (cursor != null) {
                int idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID);
                int titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE);
                int artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST);
                int albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM);
                int durationCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION);
                int mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE);
                while (cursor.moveToNext()) {
                    long id = cursor.getLong(idCol);
                    JSObject track = new JSObject();
                    track.put("id", String.valueOf(id));
                    track.put("title", cursor.getString(titleCol));
                    track.put("artist", cursor.getString(artistCol));
                    track.put("album", cursor.getString(albumCol));
                    track.put("duration", cursor.getLong(durationCol));
                    track.put("mimeType", cursor.getString(mimeCol));
                    track.put("uri", Uri.withAppendedPath(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, String.valueOf(id)).toString());
                    tracks.put(track);
                }
            }
            JSObject result = new JSObject();
            result.put("tracks", tracks);
            call.resolve(result);
        } catch (SecurityException e) {
            call.reject("AUDIO_PERMISSION_REQUIRED", e);
        } catch (Exception e) {
            call.reject("LOCAL_SCAN_FAILED", e);
        }
    }
}
