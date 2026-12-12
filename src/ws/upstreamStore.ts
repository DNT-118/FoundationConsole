/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
/**
 * 上游 hello 能力信息（SLDataAPI 2.6.4 控制通道）：
 *  - version：上游插件版本串
 *  - features：已开启的扩展能力（adapted_actions / file_chunks / round_replay）
 *  - tls / certFingerprint：本连接是否加密 + 证书 SHA-256（tls_mode off 时为 null）
 * 平台 wsHub 在上游握手 hello 后推送 upstream_info 帧；断开时推空（字段回退未知）。
 * 仅 WS 控制通道可用时有信息 —— HTTP 回退模式下保持 unknown。
 * hello.features 缺失时，浏览器侧再回退 hello.beta（更早的服务器）。
 */
import { create } from 'zustand'
import { canonicalFeatures } from '@/api/sldataFeatures'

export interface UpstreamInfo {
  version: string
  features: string[]
  tls: boolean | null
  certFingerprint: string | null
}

export const UPSTREAM_UNKNOWN: UpstreamInfo = { version: '', features: [], tls: null, certFingerprint: null }

interface UpstreamState {
  byServer: Record<string, UpstreamInfo>
  apply: (serverId: string, info: Partial<UpstreamInfo> | null) => void
  reset: () => void
}

export const useUpstreamStore = create<UpstreamState>()((set) => ({
  byServer: {},
  apply: (serverId, info) =>
    set((state) => ({
      byServer: {
        ...state.byServer,
        [serverId]: info === null ? UPSTREAM_UNKNOWN : {
          version: typeof info.version === 'string' ? info.version : '',
          features: canonicalFeatures(Array.isArray(info.features) ? info.features.filter((x) => typeof x === 'string') : []),
          tls: info.tls === true ? true : info.tls === false ? false : null,
          certFingerprint: typeof info.certFingerprint === 'string' ? info.certFingerprint : null,
        },
      },
    })),
  reset: () => set({ byServer: {} }),
}))

/** 是否已经收到过该服务器的 hello（WS 控制通道）。TLS 布尔值只在握手后出现。 */
export function featuresKnown(info: UpstreamInfo | undefined): info is UpstreamInfo {
  return !!info && (info.tls === true || info.tls === false)
}
