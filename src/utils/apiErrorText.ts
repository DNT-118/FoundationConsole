/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
import { moduleNotLoadedFrom } from '../api/moduleNotLoaded.ts'
import { canonicalCapability, isCompanion } from '../api/sldataCapabilities.ts'
import { describeControlError, fill } from './controlHint.ts'
import type { TKey } from '../i18n/dict.ts'

type T = (key: TKey) => string

/** 把上游 / 平台错误转成界面文案；module_not_loaded 说明缺哪个模块或伴随插件。 */
export function describeApiError(error: unknown, t: T): string {
  const missing = moduleNotLoadedFrom(error)
  if (missing) {
    const canonical = canonicalCapability(missing.module)
    const name = canonical ?? (missing.module || t('mod.unknown'))
    const key: TKey = canonical && isCompanion(canonical) ? 'err.companionNotLoaded' : 'err.moduleNotLoaded'
    return fill(t(key), {
      module: name,
      endpoint: missing.endpoint || '—',
    })
  }
  return describeControlError(error, t)
}
