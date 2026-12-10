"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";

type LocalTrack = {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  uri: string;
  mimeType?: string;
};

type LocalMusicBridge = {
  requestPermission: () => Promise<{ granted?: boolean }>;
  scan: () => Promise<{ tracks?: LocalTrack[] }>;
};

const LocalMusic = registerPlugin<LocalMusicBridge>("LocalMusic");
const FAVORITES_KEY = "music-holo-local-favorites";

export default function LocalPlayerApp() {
  const [tracks, setTracks] = useState<LocalTrack[]>([]);
  const [current, setCurrent] = useState<LocalTrack | null>(null);
  const [playing, setPlaying] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [message, setMessage] = useState("正在准备本地音乐库…");
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const loadLibrary = async () => {
    try {
      if (!Capacitor.isNativePlatform()) {
        setMessage("请安装 Android App 后扫描本地音乐");
        return;
      }
      const permission = await LocalMusic.requestPermission();
      if (!permission.granted) {
        setMessage("请允许访问设备音乐文件");
        return;
      }
      const result = await LocalMusic.scan();
      const next = result.tracks ?? [];
      setTracks(next);
      setMessage(next.length ? `找到 ${next.length} 首本地音乐` : "设备中还没有可播放的音乐文件");
    } catch {
      setMessage("无法读取本地音乐，请重新授予音乐权限后重试");
    }
  };

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]");
      // 与 page.tsx 同理：收藏只存在于客户端 localStorage，静态导出的 HTML
      // 首次渲染必然为空。改用惰性初始化会造成 App 内 hydration 不一致。
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 客户端专属状态初始化，惰性初始化会造成 hydration 不一致
      if (Array.isArray(saved)) setFavorites(saved);
    } catch {}
    if (Capacitor.isNativePlatform()) void loadLibrary();
  }, []);

  const toggleFavorite = (id: string) => {
    setFavorites((previous) => {
      const next = previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id];
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      return next;
    });
  };

  const play = (track: LocalTrack) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (current?.id !== track.id) {
      audio.src = track.uri;
      setCurrent(track);
    }
    void audio.play().then(() => setPlaying(true)).catch(() => setMessage("该文件无法播放，请尝试其他音频文件"));
  };

  const visibleTracks = useMemo(() => tracks, [tracks]);
  return (
    <main className="min-h-screen bg-[#0b0d1a] px-4 py-8 text-white sm:px-8">
      <audio ref={audioRef} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <div className="mx-auto max-w-3xl">
        <header className="mb-6 flex items-center justify-between">
          <div><p className="text-xs uppercase tracking-[0.35em] text-white/45">Music Holo</p><h1 className="mt-2 text-3xl font-semibold">本地音乐</h1></div>
          <button onClick={() => void loadLibrary()} className="rounded-full bg-white/10 px-4 py-2 text-sm hover:bg-white/20">重新扫描</button>
        </header>
        <p className="mb-5 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-white/70">{message}。无需服务器，音乐和收藏只保存在本机。</p>
        {current && <section className="mb-5 rounded-2xl bg-gradient-to-r from-[#8e2146] to-[#353d78] p-5"><p className="text-xs text-white/60">正在播放</p><h2 className="mt-1 text-xl font-medium">{current.title}</h2><p className="text-sm text-white/70">{current.artist || "未知艺术家"}</p><button onClick={() => { if (playing) audioRef.current?.pause(); else void audioRef.current?.play(); }} className="mt-4 rounded-full bg-[var(--holo-surface)] px-5 py-2 text-sm font-medium text-black">{playing ? "暂停" : "播放"}</button></section>}
        <section className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]">
          {visibleTracks.length === 0 ? <div className="p-10 text-center text-sm text-white/50">把音乐文件放入手机后点击“重新扫描”</div> : visibleTracks.map((track) => <div key={track.id} className="flex items-center gap-3 border-b border-white/10 px-4 py-3 last:border-0"><button onClick={() => play(track)} className="min-w-0 flex-1 text-left"><p className="truncate text-sm">{track.title || "未命名歌曲"}</p><p className="truncate text-xs text-white/50">{track.artist || "未知艺术家"}{track.album ? ` · ${track.album}` : ""}</p></button><button aria-label="收藏" onClick={() => toggleFavorite(track.id)} className="px-2 text-xl">{favorites.includes(track.id) ? "♥" : "♡"}</button></div>)}
        </section>
      </div>
    </main>
  );
}
