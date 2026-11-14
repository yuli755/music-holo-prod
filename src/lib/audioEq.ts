/**
 * Web Audio 动态均衡器
 * ------------------------------------------------------------------
 * 在共享频谱链路里插三段 BiquadFilter：
 *   低架 120Hz（低频下潜/浑浊） → 峰值 1kHz（人声厚度） → 高架 8kHz（空气感/齿音）
 *
 * 设计取舍：
 *   · 只做三段，不做 10 段图形 EQ —— 手机端十个拉杆没法精准操作，
 *     三档增益既够用又不会让用户调出刺耳的组合；
 *   · 预设是**相对增益**（dB），切回"原声"全部归零，不做静音降级；
 *   · 节点链注册在模块级 Set 里：音频元素可能被重建（每次 play 新建 Audio），
 *     任何一次切预设都要同步到所有链，避免"切了没反应"。
 *
 * 注意：createMediaElementSource 每个 <audio> 只能调用一次，所以本模块只负责
 * 建链与调增益，挂载由 useLyricEnergy 的统一共享链路完成（不能重复建 source）。
 */

export type EqPresetId = "flat" | "vocal" | "bass" | "pop" | "electronic" | "classical";

export interface EqPreset {
  id: EqPresetId;
  label: string;
  /** 各段增益（dB），-12 ~ +12 */
  bass: number;
  mid: number;
  treble: number;
  hint: string;
}

export const EQ_PRESETS: EqPreset[] = [
  { id: "flat", label: "原声", bass: 0, mid: 0, treble: 0, hint: "不染色 · 还原录音原貌" },
  { id: "vocal", label: "人声", bass: -2, mid: 4, treble: 1, hint: "突出中频 · 人声更贴耳" },
  { id: "bass", label: "重低音", bass: 8, mid: -1, treble: 1, hint: "鼓点更深 · 低频下潜" },
  { id: "pop", label: "流行", bass: 3, mid: 2, treble: 2, hint: "三段微抬 · 通吃流行编曲" },
  { id: "electronic", label: "电子", bass: 6, mid: -2, treble: 5, hint: "低频包裹 + 高频空气感" },
  { id: "classical", label: "古典", bass: 2, mid: 1, treble: -1, hint: "收敛齿音 · 保留器乐层次" },
];

export const EQ_PRESET_IDS: readonly EqPresetId[] = EQ_PRESETS.map((p) => p.id);
export const DEFAULT_EQ_PRESET: EqPresetId = "flat";

export interface EqChain {
  bass: BiquadFilterNode;
  mid: BiquadFilterNode;
  treble: BiquadFilterNode;
}

/** 所有在用的节点链（音源可能多次重建，切换要覆盖全部） */
const chains = new Set<EqChain>();
let currentPreset: EqPresetId = DEFAULT_EQ_PRESET;

function presetOf(id: EqPresetId): EqPreset {
  return EQ_PRESETS.find((p) => p.id === id) ?? EQ_PRESETS[0];
}

function applyToChain(chain: EqChain, id: EqPresetId): void {
  const p = presetOf(id);
  // 增益用 setTargetAtTime 平滑过渡（80ms），避免切预设时"咔"一声
  const now = chain.bass.context.currentTime;
  const smooth = (param: AudioParam, v: number) => {
    try {
      param.setTargetAtTime(v, now, 0.08);
    } catch {
      param.value = v;
    }
  };
  smooth(chain.bass.gain, p.bass);
  smooth(chain.mid.gain, p.mid);
  smooth(chain.treble.gain, p.treble);
}

/** 建一条三段滤波链（由共享音频链路在 source 与 analyser 之间插入） */
export function createEqChain(ctx: AudioContext): EqChain {
  const bass = ctx.createBiquadFilter();
  bass.type = "lowshelf";
  bass.frequency.value = 120;
  bass.gain.value = 0;

  const mid = ctx.createBiquadFilter();
  mid.type = "peaking";
  mid.frequency.value = 1000;
  mid.Q.value = 0.9;
  mid.gain.value = 0;

  const treble = ctx.createBiquadFilter();
  treble.type = "highshelf";
  treble.frequency.value = 8000;
  treble.gain.value = 0;

  const chain: EqChain = { bass, mid, treble };
  chains.add(chain);
  applyToChain(chain, currentPreset);
  return chain;
}

/** 切换预设：记录当前值并同步到所有活跃链路（新链创建时自动继承） */
export function setEqPreset(id: EqPresetId): void {
  currentPreset = EQ_PRESET_IDS.includes(id) ? id : DEFAULT_EQ_PRESET;
  for (const c of chains) applyToChain(c, currentPreset);
}

export function getEqPreset(): EqPresetId {
  return currentPreset;
}
