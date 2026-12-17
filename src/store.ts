import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { NetworkSnapshot, Page } from './types'

type AppState = {
  page: Page
  selectedIp: string | null
  snapshot: NetworkSnapshot | null
  scanBusy: boolean
  error: string | null
  activity: { id: string; at: string; text: string }[]
  setPage: (page: Page) => void
  setSelectedIp: (ip: string | null) => void
  setSnapshot: (snapshot: NetworkSnapshot) => void
  setScanBusy: (busy: boolean) => void
  setError: (error: string | null) => void
  addActivity: (text: string) => void
}

export const useAppStore = create<AppState>()(persist((set) => ({
  page: 'dashboard', selectedIp: null, snapshot: null, scanBusy: false, error: null, activity: [],
  setPage: (page) => set({ page }), setSelectedIp: (selectedIp) => set({ selectedIp }),
  setSnapshot: (snapshot) => set((state) => ({ snapshot, activity: [{ id: crypto.randomUUID(), at: new Date().toISOString(), text: `Local neighbor table read · ${snapshot.devices.length} entries` }, ...state.activity].slice(0, 100) })),
  setScanBusy: (scanBusy) => set({ scanBusy }), setError: (error) => set({ error }),
  addActivity: (text) => set((state) => ({ activity: [{ id: crypto.randomUUID(), at: new Date().toISOString(), text }, ...state.activity].slice(0, 100) })),
}), { name: 'netscope-local-state', partialize: (state) => ({ page: state.page, activity: state.activity }) }))
