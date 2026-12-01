import { create } from 'zustand'
import { persist } from 'zustand/middleware'

// The header's brand dropdown is hidden. The chosen brand is persisted, so hiding only
// the control would leave a brand picked earlier silently steering AI design with no
// way to see or change it — this flag therefore gates both the dropdown (Toolbar) and
// whether AI requests send a brand at all (AiChatPanel). Set to true to restore both.
export const BRAND_PICKER_ENABLED = false

export const useUiStore = create(persist((set) => ({
  activeModal: null,
  modalData: null,
  canvasZoom: 100,
  ftLibrary: null,
  templateBuilder: null, // { snapshot, editingTemplateId } while active, else null
  activeBrandId: null,   // brand guide selected in the header, used by AI design/image generation
  brandListVersion: 0,   // bumped whenever brands are created/edited/deleted, so any
                          // component showing a brand list (e.g. the header select) can refetch
  // Animations copied from a timeline row, waiting to be pasted onto another layer.
  // Session-only (not in partialize below), like an ordinary clipboard.
  animClipboard: null,   // { anims: [...], fromName } | null
  setAnimClipboard: (v) => set({ animClipboard: v }),
  openModal: (name, data = null) => set({ activeModal: name, modalData: data }),
  closeModal: () => set({ activeModal: null, modalData: null }),
  setCanvasZoom: (zoom) => set({ canvasZoom: Math.min(200, Math.max(25, zoom)) }),
  setFtLibrary: (lib) => set({ ftLibrary: lib }),
  setTemplateBuilder: (v) => set((s) => ({ templateBuilder: typeof v === 'function' ? v(s.templateBuilder) : v })),
  setActiveBrandId: (id) => set({ activeBrandId: id }),
  refreshBrandList: () => set((s) => ({ brandListVersion: s.brandListVersion + 1 })),
}), {
  name: 'kult-adbuilder-ui',
  // Only the in-progress template draft and the selected brand need to survive a
  // refresh — modals/zoom/library selection should reset to their defaults on reload.
  partialize: (state) => ({ templateBuilder: state.templateBuilder, activeBrandId: state.activeBrandId }),
}))
