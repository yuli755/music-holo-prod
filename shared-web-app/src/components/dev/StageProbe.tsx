/**
 * Dev-only stage probe: renders the LyricStage scene wiring directly on the page
 * so headless Chrome can verify `stage-prop-root` / `holo-scene-root` datasets
 * without a playable track. Mounted only when `?stageprobe=1` is present.
 */
"use client";

import { useMemo } from "react";
import { LyricSceneLayer } from "@/components/netease/LyricScene";
import { resolveScene, sceneStyleVars, stageTotalOf, LYRIC_SCENE_LIST, type LyricSceneId } from "@/lib/lyricScene";

export default function StageProbe() {
  const params = useMemo(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search);
  }, []);
  if (!params) return null;
  // 单参数设计：stageprobe=1 → auto 舞台；stageprobe=list → 全场景清单；
  // 其余值视为场景 ID（未知 ID 自动回落 auto），避免 URL 里出现 & 导致headless 引号转义问题
  const raw = params.get("stageprobe") ?? "";
  if (!raw) return null;
  const knownIds = LYRIC_SCENE_LIST.map((s) => s.id) as string[];
  const isList = raw === "list";
  const look = (raw === "1" || raw === "auto" || !knownIds.includes(raw) ? null : raw) as LyricSceneId | null;
  const track = {
    id: "probe",
    platform: "netease" as const,
    name: "星轨之夜 Sky Orbit",
    artist: "Dev Probe",
    album: "Stage Scene QA",
    duration: 240,
    picUrl: "",
    nativeParams: {},
  };
  const sceneId: LyricSceneId = look ?? "auto";
  const scene = resolveScene(sceneId, track);
  const total = stageTotalOf(scene);
  if (isList) {
    return (
      <div className="fixed inset-0 z-[80] overflow-auto bg-[#0b0c16] p-6 text-white" data-stageprobe="list">
        {LYRIC_SCENE_LIST.map((s) => (
          <div key={s.id} data-scene-row={s.id} data-prop={stageTotalOf(s).prop} data-motion={stageTotalOf(s).motion} data-backdrop={s.backdrop} style={sceneStyleVars(s)}>
            {s.id} · {s.name} · prop={stageTotalOf(s).prop} · motion={stageTotalOf(s).motion}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="fixed inset-0 z-[80] bg-[#0b0c16] text-white" data-stageprobe="stage" data-scene={scene.id} data-prop={total.prop} data-motion={total.motion} style={sceneStyleVars(scene)}>
      <LyricSceneLayer sceneId={sceneId} track={track} playing />
      <div className="stage-prop-root relative flex h-1/2 items-center justify-center" data-prop={total.prop} data-anim="full">
        <div className="text-center">
          <p className="text-lg font-bold">{scene.name}</p>
          <p className="text-xs text-white/60">{scene.hint}</p>
          <p className="mt-2 text-[11px] text-white/50">
            prop={total.prop} · motion={total.motion} · backdrop={scene.backdrop}
          </p>
        </div>
      </div>
    </div>
  );
}
