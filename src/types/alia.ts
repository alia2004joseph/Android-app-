export type PermissionKey =
  | 'recordAudio'
  | 'postNotifications'
  | 'readContacts'
  | 'callPhone'
  | 'scheduleExactAlarm'
  | 'displayOverApps'
  | 'readAudio'
  | 'writeSettings';

export type PermissionsState = Record<PermissionKey, boolean>;

export type ListeningPhase =
  | 'needs_mic_permission'
  | 'wake_listening'
  | 'command_window'
  | 'processing'
  | 'needs_clarification'
  | 'executing'
  | 'stopped_by_swipe'
  | 'paused';

export type HandsetTab = 'assistant' | 'commands' | 'voice' | 'settings';

export type WakeSensitivityPreset = 'quiet' | 'balanced' | 'noisy';

export type WakeWordPresetId =
  | 'hey_alia_both'
  | 'hey_alia'
  | 'hey_nova'
  | 'hey_buddy'
  | 'hey_jarvis'
  | 'custom';

export type TtsVoiceMode = 'default' | 'female' | 'male';

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  uri: string;
  durationSec: number;
}

export interface MusicPlaybackSnapshot {
  status: 'idle' | 'playing' | 'paused';
  currentTitle: string;
  currentArtist: string;
  currentIndex: number;
  queueSize: number;
}

export type RecognitionEngineMode =
  | 'auto_offline'
  | 'vosk_grammar'
  | 'vosk_open'
  | 'android_on_device';

export type BatteryStepKey =
  | 'batteryOptimizationUnrestricted'
  | 'autoStartEnabled'
  | 'cleanerWhitelisted';

export type BatteryChecklistState = Record<BatteryStepKey, boolean>;

export interface PhoneNumberEntry {
  number: string;
  label: string;
}

export interface ContactRecord {
  id: string;
  name: string;
  phones: PhoneNumberEntry[];
}

export interface ContactAlias {
  spokenAlias: string;
  targetName: string;
}

export interface AppAlias {
  spokenAlias: string;
  targetAppName: string;
  packageName?: string;
}

export interface InstalledAppEntry {
  packageName: string;
  displayName: string;
}

export interface ClarificationOption {
  id: string;
  displayName: string;
  phoneLabel: string;
  maskedNumber: string;
  rawNumber: string;
  packageName?: string;
  trackUri?: string;
}

export interface AlarmRecord {
  id: string;
  timeLabel: string;
  hour24: number;
  minute: number;
  enabled: boolean;
}

export interface InteractionEntry {
  id: string;
  timestamp: string;
  heard: string;
  response: string;
  intentLabel?: string;
  actionType:
    | 'flashlight_on'
    | 'flashlight_off'
    | 'time'
    | 'date'
    | 'battery'
    | 'volume'
    | 'timer'
    | 'math'
    | 'greeting'
    | 'call'
    | 'call_clarification'
    | 'teach_alias'
    | 'teach_app_alias'
    | 'open_app'
    | 'app_clarification'
    | 'close_app'
    | 'play_music'
    | 'music_clarification'
    | 'music_control'
    | 'brightness'
    | 'set_alarm'
    | 'permission_required'
    | 'unknown';
}

export interface AndroidProjectFile {
  path: string;
  name: string;
  category: 'manifest' | 'kotlin' | 'gradle' | 'docs';
  language: 'kotlin' | 'xml' | 'gradle' | 'markdown' | 'properties';
  summary: string;
  content: string;
}
