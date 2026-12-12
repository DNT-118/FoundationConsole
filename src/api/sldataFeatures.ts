/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
/**
 * SLDataAPI 2.6.4 Profundis：WS hello 扩展能力。
 *
 * 正式版把 hello.beta 改名为 hello.features。能力名：
 *   adapted_actions、file_chunks、round_replay
 * 配置键别名（同一能力，旧横幅/配置文案里出现过）：
 *   adapted_plugin_actions → adapted_actions
 *   file_root_ws           → file_chunks
 *
 * 仅当 hello 上不存在 features 键时才回退读取 beta（兼容更早的服务器）。
 * features 键存在但为空数组时，表示已握手且没有开启任何扩展，不再读 beta。
 */

export const FEATURE_ADAPTED_ACTIONS = 'adapted_actions'
export const FEATURE_FILE_CHUNKS = 'file_chunks'
export const FEATURE_ROUND_REPLAY = 'round_replay'

const CANONICAL = new Set([
  FEATURE_ADAPTED_ACTIONS,
  FEATURE_FILE_CHUNKS,
  FEATURE_ROUND_REPLAY,
])

/** 配置键 / 历史别名 → hello 能力名。未知字符串丢弃，不猜测。 */
const ALIAS_TO_CANONICAL: Record<string, string> = {
  adapted_actions: FEATURE_ADAPTED_ACTIONS,
  adapted_plugin_actions: FEATURE_ADAPTED_ACTIONS,
  file_chunks: FEATURE_FILE_CHUNKS,
  file_root_ws: FEATURE_FILE_CHUNKS,
  round_replay: FEATURE_ROUND_REPLAY,
}

export function canonicalFeatureName(raw: string): string | null {
  return ALIAS_TO_CANONICAL[raw] ?? null
}

export function canonicalFeatures(names: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of names) {
    const canonical = ALIAS_TO_CANONICAL[raw]
    if (!canonical || seen.has(canonical)) continue
    seen.add(canonical)
    out.push(canonical)
  }
  return out
}

export function hasFeature(features: readonly string[] | undefined, name: string): boolean {
  if (!features || features.length === 0) return false
  const want = ALIAS_TO_CANONICAL[name] ?? (CANONICAL.has(name) ? name : null)
  if (!want) return false
  return features.includes(want)
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

/**
 * 从上游 hello（或平台转发的 upstream_info）读取能力列表。
 * featuresPresent === false，或对象上没有 features 键时，才使用 beta。
 */
export function readHelloCapabilities(hello: object | null | undefined): string[] {
  if (!hello) return []
  const record = hello as { features?: unknown; beta?: unknown; featuresPresent?: unknown }
  const featuresKeyPresent = record.featuresPresent === true
    || (record.featuresPresent == null && Object.prototype.hasOwnProperty.call(hello, 'features'))
  if (featuresKeyPresent) return canonicalFeatures(stringList(record.features))
  return canonicalFeatures(stringList(record.beta))
}
