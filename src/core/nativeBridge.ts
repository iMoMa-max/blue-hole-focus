import { AudioInputDevice } from '../audio/AudioMonitor';

export interface NativeAudioSample {
  dbfs: number;
  instantDbfs?: number;
  peakDbfs: number;
  bands: number[];
  wave?: number[];
  pitchHz?: number;
  centroidHz?: number;
  flatness?: number;
  zcr?: number;
}

export interface NativeAudioDebugInfo {
  permission: string;
  running: boolean;
  device: string;
  sampleRate: number;
  frames: number;
  rawDbfs: number;
}

export interface QuietGuardNativeBridge {
  isNativeMacApp: boolean;
  getMicStatus: () => Promise<'authorized' | 'notDetermined' | 'denied'>;
  getAudioDebugInfo?: () => Promise<NativeAudioDebugInfo>;
  requestMicrophone: (deviceId?: string) => Promise<{
    ok: boolean;
    error?: string;
    devices?: AudioInputDevice[];
  }>;
  stopMicrophone: () => Promise<void>;
  listDevices: () => Promise<AudioInputDevice[]>;
  updateMenuBar?: (db: number, status: string, active: boolean) => Promise<void>;
  exportFile: (filename: string, base64Data: string) => Promise<boolean>;
}

declare global {
  interface Window {
    __quietGuardNative?: QuietGuardNativeBridge;
    __onNativeAudioSample?: (sample: NativeAudioSample) => void;
  }
}

export function getNativeBridge(): QuietGuardNativeBridge | null {
  if (typeof window === 'undefined') return null;
  return window.__quietGuardNative?.isNativeMacApp ? window.__quietGuardNative : null;
}
