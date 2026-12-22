const KEY = 'dd_settings';

/** Player-facing display options, saved across visits. */
export interface Settings {
  /** Draw at most 60 frames a second, even on high-refresh monitors. */
  cap60: boolean;
  /** Smooth polygon edges (MSAA); costs GPU time at every pixel. */
  antialias: boolean;
}

export type SettingName = keyof Settings;

export const SETTING_LABELS: Record<SettingName, string> = {
  cap60: 'CAP 60 FPS',
  antialias: 'ANTIALIASING',
};

export function loadSettings(): Settings {
  const s: Settings = { cap60: false, antialias: true };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    for (const k of Object.keys(s) as SettingName[]) if (typeof saved[k] === 'boolean') s[k] = saved[k];
  } catch {
    // Corrupt entry: keep the defaults.
  }
  return s;
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}
