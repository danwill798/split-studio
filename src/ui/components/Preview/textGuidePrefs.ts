import { create } from 'zustand';

export interface TextGuidePrefs {
  card: boolean;
  text: boolean;
  maxHeight: boolean;
  split: boolean;
}

const STORAGE_KEY = 'vk_text_guides';

const DEFAULT_PREFS: TextGuidePrefs = {
  card: true,
  text: false,
  maxHeight: true,
  split: true,
};

function loadInitialPrefs(): TextGuidePrefs {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PREFS };
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_PREFS };
    return {
      card: typeof parsed.card === 'boolean' ? parsed.card : DEFAULT_PREFS.card,
      text: typeof parsed.text === 'boolean' ? parsed.text : DEFAULT_PREFS.text,
      maxHeight: typeof parsed.maxHeight === 'boolean' ? parsed.maxHeight : DEFAULT_PREFS.maxHeight,
      split: typeof parsed.split === 'boolean' ? parsed.split : DEFAULT_PREFS.split,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs(prefs: TextGuidePrefs) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // ignore storage errors
  }
}

export const useTextGuidePrefs = create<TextGuidePrefs>(() => loadInitialPrefs());

export function setTextGuidePref(key: keyof TextGuidePrefs, val: boolean): void {
  useTextGuidePrefs.setState((prev) => {
    const next: TextGuidePrefs = { ...prev, [key]: val };
    savePrefs(next);
    return next;
  });
}
