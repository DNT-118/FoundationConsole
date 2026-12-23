/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
import { create } from 'zustand'
import {
  capabilitiesFromAdaptedPlugins,
  canonicalCapability,
  capabilityForPath,
  emptyCapabilities,
  markCapability,
  type CapabilityId,
  type CapabilityState,
  type ServerCapabilities,
} from '../api/sldataCapabilities.ts'
import { moduleNotLoadedFrom } from '../api/moduleNotLoaded.ts'

interface CapabilityStore {
  byServer: Record<string, ServerCapabilities>
  get: (serverId: string) => ServerCapabilities
  noteLoaded: (serverId: string, id: CapabilityId) => void
  noteMissing: (serverId: string, id: CapabilityId) => void
  notePathSuccess: (serverId: string, path: string) => void
  noteError: (serverId: string, error: unknown, path?: string) => void
  noteAdaptedPlugins: (serverId: string, plugins: readonly { id?: string }[] | null | undefined) => void
  resetServer: (serverId: string) => void
  reset: () => void
}

function patch(
  byServer: Record<string, ServerCapabilities>,
  serverId: string,
  next: ServerCapabilities,
): Record<string, ServerCapabilities> {
  return { ...byServer, [serverId]: next }
}

export const useCapabilityStore = create<CapabilityStore>()((set, getState) => ({
  byServer: {},
  get: (serverId) => getState().byServer[serverId] ?? emptyCapabilities(),
  noteLoaded: (serverId, id) => set((s) => {
    const current = s.byServer[serverId] ?? emptyCapabilities()
    return { byServer: patch(s.byServer, serverId, markCapability(current, id, 'loaded')) }
  }),
  noteMissing: (serverId, id) => set((s) => {
    const current = s.byServer[serverId] ?? emptyCapabilities()
    return { byServer: patch(s.byServer, serverId, markCapability(current, id, 'missing', '2.6.5')) }
  }),
  notePathSuccess: (serverId, path) => {
    const id = capabilityForPath(path)
    if (id) getState().noteLoaded(serverId, id)
  },
  noteError: (serverId, error, path) => {
    const info = moduleNotLoadedFrom(error)
    if (!info) return
    const id = canonicalCapability(info.module) ?? (path ? capabilityForPath(path) : null) ?? (info.endpoint ? capabilityForPath(info.endpoint) : null)
    if (id) getState().noteMissing(serverId, id)
    else {
      set((s) => {
        const current = s.byServer[serverId] ?? emptyCapabilities()
        return { byServer: patch(s.byServer, serverId, { ...current, generation: '2.6.5' }) }
      })
    }
  },
  noteAdaptedPlugins: (serverId, plugins) => set((s) => {
    const current = s.byServer[serverId] ?? emptyCapabilities()
    return { byServer: patch(s.byServer, serverId, capabilitiesFromAdaptedPlugins(current, plugins)) }
  }),
  resetServer: (serverId) => set((s) => {
    const next = { ...s.byServer }
    delete next[serverId]
    return { byServer: next }
  }),
  reset: () => set({ byServer: {} }),
}))

export function capabilityState(serverId: string | null | undefined, id: CapabilityId): CapabilityState {
  if (!serverId) return 'unknown'
  return useCapabilityStore.getState().get(serverId).modules[id]
}
