export type PermissionKey =
  | 'recordAudio'
  | 'postNotifications'
  | 'readContacts'
  | 'callPhone'
  | 'scheduleExactAlarm'
  | 'displayOverApps';

export type PermissionsState = Record<PermissionKey, boolean>;

export type ListeningPhase =
  | 'needs_mic_permission'
  | 'wake_listening'
  | 'command_window'
  | 'executing'
  | 'stopped_by_swipe'
  | 'paused';

export type HandsetTab = 'assistant' | 'commands' | 'settings';

export type BatteryStepKey =
  | 'batteryOptimizationUnrestricted'
  | 'autoStartEnabled'
  | 'cleanerWhitelisted';

export type BatteryChecklistState = Record<BatteryStepKey, boolean>;

export interface ContactRecord {
  id: string;
  name: string;
  phone: string;
  label: string;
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
    | 'open_app'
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
