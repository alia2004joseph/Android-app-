import React, { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  BatteryCharging,
  Download,
  RotateCcw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { AndroidPhoneSimulator } from './components/AndroidPhoneSimulator';
import { KotlinStudioPanel } from './components/KotlinStudioPanel';
import { ANDROID_PROJECT_FILES } from './data/androidProjectFiles';
import {
  matchLocalIntent,
  OFFLINE_CONTACTS,
  resolveClarificationText,
  resolveLocalApp,
  SIMULATED_INSTALLED_APPS,
  SIMULATED_MUSIC_LIBRARY,
} from './data/localIntentMatcher';
import {
  AlarmRecord,
  AppAlias,
  BatteryChecklistState,
  BatteryStepKey,
  ClarificationOption,
  ContactAlias,
  InteractionEntry,
  ListeningPhase,
  MusicPlaybackSnapshot,
  PermissionsState,
  RecognitionEngineMode,
  TtsVoiceMode,
  WakeSensitivityPreset,
  WakeWordPresetId,
} from './types/alia';

type WorkspaceSection = 'source' | 'permissions' | 'battery';

const STORAGE_KEY = 'alia_simulator_state_v2';

interface PersistedState {
  permissions: PermissionsState;
  batteryChecklist: BatteryChecklistState;
  alarms: AlarmRecord[];
  flashlightOn: boolean;
  brightnessPercent: number;
  sensitivityPreset: WakeSensitivityPreset;
  wakeWordPreset: WakeWordPresetId;
  customWakePhrase: string;
  ttsVoiceMode: TtsVoiceMode;
  engineMode: RecognitionEngineMode;
  aliases: ContactAlias[];
  appAliases: AppAlias[];
}

const WAKE_PRESET_LABELS: Record<WakeWordPresetId, string> = {
  hey_alia_both: 'Hey Alia & Alia',
  hey_alia: 'Hey Alia',
  hey_nova: 'Hey Nova',
  hey_buddy: 'Hey Buddy',
  hey_jarvis: 'Hey Jarvis',
  custom: 'Custom phrase',
};

const DEFAULT_PERSISTED: PersistedState = {
  permissions: {
    recordAudio: false,
    postNotifications: false,
    readContacts: false,
    callPhone: false,
    scheduleExactAlarm: false,
    displayOverApps: true,
    readAudio: false,
    writeSettings: false,
  },
  batteryChecklist: {
    batteryOptimizationUnrestricted: false,
    autoStartEnabled: false,
    cleanerWhitelisted: false,
  },
  alarms: [],
  flashlightOn: false,
  brightnessPercent: 75,
  sensitivityPreset: 'balanced',
  wakeWordPreset: 'hey_alia_both',
  customWakePhrase: '',
  ttsVoiceMode: 'default',
  engineMode: 'auto_offline',
  aliases: [],
  appAliases: [],
};

function loadPersistedState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      permissions: { ...DEFAULT_PERSISTED.permissions, ...parsed.permissions },
      batteryChecklist: { ...DEFAULT_PERSISTED.batteryChecklist, ...parsed.batteryChecklist },
      alarms: Array.isArray(parsed.alarms) ? parsed.alarms : [],
      flashlightOn: Boolean(parsed.flashlightOn),
      brightnessPercent:
        typeof parsed.brightnessPercent === 'number'
          ? Math.max(5, Math.min(100, parsed.brightnessPercent))
          : 75,
      sensitivityPreset: parsed.sensitivityPreset ?? 'balanced',
      wakeWordPreset: parsed.wakeWordPreset ?? 'hey_alia_both',
      customWakePhrase: typeof parsed.customWakePhrase === 'string' ? parsed.customWakePhrase : '',
      ttsVoiceMode: parsed.ttsVoiceMode ?? 'default',
      engineMode: parsed.engineMode ?? 'auto_offline',
      aliases: Array.isArray(parsed.aliases) ? parsed.aliases : [],
      appAliases: Array.isArray(parsed.appAliases) ? parsed.appAliases : [],
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

export default function App() {
  const initial = loadPersistedState();

  const [permissions, setPermissions] = useState<PermissionsState>(initial.permissions);
  const [batteryChecklist, setBatteryChecklist] = useState<BatteryChecklistState>(
    initial.batteryChecklist,
  );
  const [alarms, setAlarms] = useState<AlarmRecord[]>(initial.alarms);
  const [flashlightOn, setFlashlightOn] = useState<boolean>(initial.flashlightOn);
  const [brightnessPercent, setBrightnessPercent] = useState<number>(initial.brightnessPercent);
  const [sensitivityPreset, setSensitivityPreset] = useState<WakeSensitivityPreset>(
    initial.sensitivityPreset,
  );
  const [wakeWordPreset, setWakeWordPreset] = useState<WakeWordPresetId>(initial.wakeWordPreset);
  const [customWakePhrase, setCustomWakePhrase] = useState<string>(initial.customWakePhrase);
  const [ttsVoiceMode, setTtsVoiceMode] = useState<TtsVoiceMode>(initial.ttsVoiceMode);
  const [engineMode, setEngineMode] = useState<RecognitionEngineMode>(initial.engineMode);
  const [aliases, setAliases] = useState<ContactAlias[]>(initial.aliases);
  const [appAliases, setAppAliases] = useState<AppAlias[]>(initial.appAliases);
  const [musicSnapshot, setMusicSnapshot] = useState<MusicPlaybackSnapshot>({
    status: 'idle',
    currentTitle: '',
    currentArtist: '',
    currentIndex: 0,
    queueSize: SIMULATED_MUSIC_LIBRARY.length,
  });

  const activeWakeLabel =
    wakeWordPreset === 'custom' && customWakePhrase.trim()
      ? customWakePhrase.trim()
      : WAKE_PRESET_LABELS[wakeWordPreset] ?? 'Hey Alia & Alia';

  const [phase, setPhase] = useState<ListeningPhase>(
    initial.permissions.recordAudio ? 'wake_listening' : 'needs_mic_permission',
  );
  const [notificationPresent, setNotificationPresent] = useState<boolean>(
    initial.permissions.recordAudio,
  );
  const [screenLocked, setScreenLocked] = useState<boolean>(false);
  const [lastHeard, setLastHeard] = useState<string>('');
  const [lastResponse, setLastResponse] = useState<string>('');
  const [selectedIntentLabel, setSelectedIntentLabel] = useState<string>('');
  const [clarificationPrompt, setClarificationPrompt] = useState<string>('');
  const [clarificationOptions, setClarificationOptions] = useState<ClarificationOption[]>([]);
  const [wakeHits, setWakeHits] = useState<number>(0);
  const [history, setHistory] = useState<InteractionEntry[]>([]);

  const [pendingPermissionPrompt, setPendingPermissionPrompt] = useState<
    'contacts_call' | 'exact_alarm' | 'read_audio' | 'write_settings' | null
  >(null);
  const [pendingCommandTranscript, setPendingCommandTranscript] = useState<string | null>(null);
  const [activeAppPreview, setActiveAppPreview] = useState<{
    name: string;
    packageName: string;
  } | null>(null);
  const [activeCallPreview, setActiveCallPreview] = useState<{
    name: string;
    phone: string;
  } | null>(null);

  const [workspaceSection, setWorkspaceSection] = useState<WorkspaceSection>('source');
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const windowTimerRef = useRef<number | null>(null);
  const rightPanelRef = useRef<HTMLDivElement | null>(null);
  const simulatorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const payload: PersistedState = {
        permissions,
        batteryChecklist,
        alarms,
        flashlightOn,
        brightnessPercent,
        sensitivityPreset,
        wakeWordPreset,
        customWakePhrase,
        ttsVoiceMode,
        engineMode,
        aliases,
        appAliases,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage unavailable
    }
  }, [
    permissions,
    batteryChecklist,
    alarms,
    flashlightOn,
    brightnessPercent,
    sensitivityPreset,
    wakeWordPreset,
    customWakePhrase,
    ttsVoiceMode,
    engineMode,
    aliases,
    appAliases,
  ]);

  useEffect(() => {
    return () => {
      if (windowTimerRef.current !== null) {
        window.clearTimeout(windowTimerRef.current);
      }
    };
  }, []);

  const clearCommandTimer = () => {
    if (windowTimerRef.current !== null) {
      window.clearTimeout(windowTimerRef.current);
      windowTimerRef.current = null;
    }
  };

  const appendLog = (
    heard: string,
    response: string,
    actionType: InteractionEntry['actionType'],
    intentLabel?: string,
  ) => {
    const nowLabel = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setHistory((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowLabel,
        heard,
        response,
        intentLabel,
        actionType,
      },
      ...prev.slice(0, 14),
    ]);
  };

  const handleGrantMicPermission = () => {
    setPermissions((prev) => ({
      ...prev,
      recordAudio: true,
      postNotifications: true,
    }));
    setNotificationPresent(true);
    setPhase('wake_listening');
    setLastHeard('Ready for "Alia" or "Hey Alia"');
    setLastResponse('AliaListeningService started offline.');
  };

  const playSimulatorChime = () => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);
      window.setTimeout(() => void ctx.close().catch(() => {}), 300);
    } catch {
      // AudioContext unavailable or blocked
    }
  };

  const handleTriggerWakeWord = useCallback(() => {
    if (!permissions.recordAudio) return;

    playSimulatorChime();
    clearCommandTimer();
    setNotificationPresent(true);
    setWakeHits((prev) => prev + 1);
    setPhase('command_window');
    setLastHeard('Listening for command...');
    setLastResponse('');
    setClarificationPrompt('');
    setClarificationOptions([]);

    windowTimerRef.current = window.setTimeout(() => {
      setPhase((current) => (current === 'command_window' ? 'wake_listening' : current));
      setLastHeard((prev) =>
        prev === 'Listening for command...' ? 'No command heard' : prev,
      );
      setLastResponse((prev) => prev || 'Returned to low-power wake-word standby.');
    }, 10000);
  }, [permissions.recordAudio]);

  const handleSaveAlias = useCallback((spokenAlias: string, targetName: string) => {
    setAliases((prev) => [
      ...prev.filter((a) => a.spokenAlias.toLowerCase() !== spokenAlias.toLowerCase()),
      { spokenAlias, targetName },
    ]);
  }, []);

  const handleRemoveAlias = useCallback((spokenAlias: string) => {
    setAliases((prev) =>
      prev.filter((a) => a.spokenAlias.toLowerCase() !== spokenAlias.toLowerCase()),
    );
  }, []);

  const handleSaveAppAlias = useCallback((spokenAlias: string, targetAppName: string) => {
    const resolved = resolveLocalApp(targetAppName, SIMULATED_INSTALLED_APPS);
    const pkg = resolved.kind === 'direct' ? resolved.app.packageName : undefined;
    const display = resolved.kind === 'direct' ? resolved.app.displayName : targetAppName;
    setAppAliases((prev) => [
      ...prev.filter((a) => a.spokenAlias.toLowerCase() !== spokenAlias.toLowerCase()),
      { spokenAlias, targetAppName: display, packageName: pkg },
    ]);
  }, []);

  const handleRemoveAppAlias = useCallback((spokenAlias: string) => {
    setAppAliases((prev) =>
      prev.filter((a) => a.spokenAlias.toLowerCase() !== spokenAlias.toLowerCase()),
    );
  }, []);

  const handleMusicControl = useCallback(
    (command: 'pause' | 'resume' | 'next' | 'previous' | 'stop') => {
      if (command === 'stop') {
        setMusicSnapshot({
          status: 'idle',
          currentTitle: '',
          currentArtist: '',
          currentIndex: 0,
          queueSize: SIMULATED_MUSIC_LIBRARY.length,
        });
        return 'Music stopped.';
      }
      if (command === 'pause') {
        setMusicSnapshot((prev) =>
          prev.status === 'idle' ? prev : { ...prev, status: 'paused' },
        );
        return musicSnapshot.status === 'idle' ? 'No music is playing right now.' : 'Music paused.';
      }
      if (command === 'resume') {
        if (musicSnapshot.status === 'idle') {
          const first = SIMULATED_MUSIC_LIBRARY[0];
          setMusicSnapshot({
            status: 'playing',
            currentTitle: first.title,
            currentArtist: first.artist,
            currentIndex: 0,
            queueSize: SIMULATED_MUSIC_LIBRARY.length,
          });
          return `Playing ${first.title} by ${first.artist}.`;
        }
        setMusicSnapshot((prev) => ({ ...prev, status: 'playing' }));
        return `Resuming ${musicSnapshot.currentTitle}.`;
      }
      const delta = command === 'next' ? 1 : -1;
      const nextIdx =
        (musicSnapshot.currentIndex + delta + SIMULATED_MUSIC_LIBRARY.length) %
        SIMULATED_MUSIC_LIBRARY.length;
      const track = SIMULATED_MUSIC_LIBRARY[nextIdx];
      setMusicSnapshot({
        status: 'playing',
        currentTitle: track.title,
        currentArtist: track.artist,
        currentIndex: nextIdx,
        queueSize: SIMULATED_MUSIC_LIBRARY.length,
      });
      return `Playing ${track.title} by ${track.artist}.`;
    },
    [musicSnapshot],
  );

  const handleTestVoice = useCallback(() => {
    try {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setLastResponse('Voice preview ready (Web Speech API unavailable in this browser).');
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(
        `Hi, I am listening offline. Just say ${activeWakeLabel} whenever you need help.`,
      );
      const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
      const wantsMale = ttsVoiceMode === 'male';
      const wantsFemale = ttsVoiceMode === 'female';
      const match = voices.find((v) => {
        const lower = v.name.toLowerCase();
        if (wantsMale) return /male|david|daniel|mark|george|alex/.test(lower) && !/female/.test(lower);
        if (wantsFemale) return /female|samantha|victoria|zira|karen|moira|aria|jenny/.test(lower);
        return false;
      });
      if (match) {
        utter.voice = match;
        utter.pitch = 1.0;
      } else if (wantsMale) {
        utter.pitch = 0.84;
      } else if (wantsFemale) {
        utter.pitch = 1.08;
      }
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech preview failure
    }
  }, [activeWakeLabel, ttsVoiceMode]);

  const handleSelectClarification = useCallback(
    (opt: ClarificationOption) => {
      if (opt.trackUri) {
        const idx = SIMULATED_MUSIC_LIBRARY.findIndex((t) => t.uri === opt.trackUri);
        const track = idx >= 0 ? SIMULATED_MUSIC_LIBRARY[idx] : SIMULATED_MUSIC_LIBRARY[0];
        setMusicSnapshot({
          status: 'playing',
          currentTitle: opt.displayName,
          currentArtist: track.artist,
          currentIndex: idx >= 0 ? idx : 0,
          queueSize: SIMULATED_MUSIC_LIBRARY.length,
        });
        const msg = `Playing ${opt.displayName}`;
        setClarificationPrompt('');
        setClarificationOptions([]);
        setSelectedIntentLabel('music_clarified');
        setLastHeard(`Selected ${opt.displayName}`);
        setLastResponse(msg);
        setPhase(notificationPresent ? 'wake_listening' : 'paused');
        appendLog(opt.displayName, msg, 'play_music', 'music_clarified');
        return;
      }
      if (opt.packageName) {
        const msg = `Opening ${opt.displayName}`;
        setClarificationPrompt('');
        setClarificationOptions([]);
        setSelectedIntentLabel('app_clarified');
        setLastHeard(`Selected ${opt.displayName}`);
        setLastResponse(msg);
        setActiveAppPreview({ name: opt.displayName, packageName: opt.packageName });
        setPhase(notificationPresent ? 'wake_listening' : 'paused');
        appendLog(opt.displayName, msg, 'app_clarification', 'app_clarified');
        return;
      }
      const msg = `Calling ${opt.displayName} (${opt.phoneLabel})`;
      setClarificationPrompt('');
      setClarificationOptions([]);
      setSelectedIntentLabel('call_clarified');
      setLastHeard(`Selected ${opt.displayName}`);
      setLastResponse(msg);
      setActiveCallPreview({ name: opt.displayName, phone: opt.rawNumber });
      setPhase(notificationPresent ? 'wake_listening' : 'paused');
      appendLog(opt.displayName, msg, 'call_clarification', 'call_clarified');
    },
    [notificationPresent],
  );

  const handleCancelClarification = useCallback(() => {
    const isAppOrMusic = clarificationOptions.some(
      (o) => Boolean(o.packageName) || Boolean(o.trackUri),
    );
    setClarificationPrompt('');
    setClarificationOptions([]);
    setSelectedIntentLabel(isAppOrMusic ? 'cancelled' : 'call_cancelled');
    setLastResponse(isAppOrMusic ? 'Cancelled.' : 'Call cancelled.');
    setPhase(notificationPresent ? 'wake_listening' : 'paused');
  }, [clarificationOptions, notificationPresent]);

  const executeMatchedCommand = useCallback(
    (phrase: string, currentPermissions: PermissionsState) => {
      clearCommandTimer();
      setLastHeard(phrase);

      if (clarificationOptions.length > 0) {
        const reply = resolveClarificationText(phrase, clarificationOptions);
        if (reply.action === 'selected') {
          handleSelectClarification(reply.option);
          return;
        }
        if (reply.action === 'cancelled') {
          handleCancelClarification();
          return;
        }
      }

      setClarificationPrompt('');
      setClarificationOptions([]);
      const intent = matchLocalIntent(
        phrase,
        OFFLINE_CONTACTS,
        aliases,
        appAliases,
        SIMULATED_INSTALLED_APPS,
      );
      setSelectedIntentLabel(intent.intentLabel);

      switch (intent.kind) {
        case 'brightness': {
          if (!currentPermissions.writeSettings) {
            setPendingCommandTranscript(phrase);
            setPendingPermissionPrompt('write_settings');
            setLastResponse('Requesting WRITE_SETTINGS just-in-time for screen brightness.');
            appendLog(
              phrase,
              'Prompted WRITE_SETTINGS just-in-time',
              'permission_required',
              intent.intentLabel,
            );
            return;
          }
          const nextPct =
            intent.mode === 'max'
              ? 100
              : intent.mode === 'min'
                ? 5
                : intent.mode === 'set'
                  ? intent.percent ?? 50
                  : intent.mode === 'up'
                    ? Math.min(100, brightnessPercent + 20)
                    : Math.max(5, brightnessPercent - 20);
          setBrightnessPercent(nextPct);
          const msg = `Brightness set to ${nextPct}%`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'brightness', intent.intentLabel);
          break;
        }

        case 'music_control': {
          const msg = handleMusicControl(intent.action);
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'music_control', intent.intentLabel);
          break;
        }

        case 'play_music': {
          if (intent.targetApp) {
            const msg = `Searching "${intent.query}" in ${intent.targetApp}`;
            setLastResponse(msg);
            setActiveAppPreview({
              name: `${intent.targetApp} Search`,
              packageName: 'android.media.action.MEDIA_PLAY_FROM_SEARCH',
            });
            setPhase(notificationPresent ? 'wake_listening' : 'paused');
            appendLog(phrase, msg, 'play_music', intent.intentLabel);
            break;
          }
          if (!currentPermissions.readAudio) {
            setPendingCommandTranscript(phrase);
            setPendingPermissionPrompt('read_audio');
            setLastResponse(
              `Requesting READ_MEDIA_AUDIO just-in-time to search "${intent.query}" offline.`,
            );
            appendLog(
              phrase,
              'Prompted READ_MEDIA_AUDIO just-in-time',
              'permission_required',
              intent.intentLabel,
            );
            return;
          }
          if (intent.resolution.kind === 'direct') {
            const { track, startIndex, queue } = intent.resolution;
            setMusicSnapshot({
              status: 'playing',
              currentTitle: track.title,
              currentArtist: track.artist,
              currentIndex: startIndex,
              queueSize: queue.length,
            });
            const msg = `Playing ${track.title} by ${track.artist}`;
            setLastResponse(msg);
            setPhase(notificationPresent ? 'wake_listening' : 'paused');
            appendLog(phrase, msg, 'play_music', intent.intentLabel);
          } else if (intent.resolution.kind === 'clarify') {
            setClarificationPrompt(intent.resolution.prompt);
            setClarificationOptions(intent.resolution.options);
            setLastResponse(intent.resolution.prompt);
            setPhase('needs_clarification');
            appendLog(phrase, intent.resolution.prompt, 'music_clarification', intent.intentLabel);
          } else {
            const msg = `Not found locally — handing "${intent.query}" to music app search.`;
            setLastResponse(msg);
            setActiveAppPreview({
              name: 'Music App Search',
              packageName: 'android.media.action.MEDIA_PLAY_FROM_SEARCH',
            });
            setPhase(notificationPresent ? 'wake_listening' : 'paused');
            appendLog(phrase, msg, 'play_music', 'play_music_fallback');
          }
          break;
        }

        case 'flashlight': {
          const nextState = intent.enabled === 'toggle' ? !flashlightOn : intent.enabled;
          setFlashlightOn(nextState);
          const msg = nextState ? 'Lights turned on' : 'Lights turned off';
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, nextState ? 'flashlight_on' : 'flashlight_off', intent.intentLabel);
          break;
        }

        case 'time': {
          const formattedTime = new Date().toLocaleTimeString([], {
            hour: 'numeric',
            minute: '2-digit',
          });
          const msg = `It is ${formattedTime}`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'time', intent.intentLabel);
          break;
        }

        case 'date': {
          const formattedDate = new Date().toLocaleDateString([], {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          });
          const msg = `Today is ${formattedDate}`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'date', intent.intentLabel);
          break;
        }

        case 'battery': {
          const msg = 'Battery is at 88%';
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'battery', intent.intentLabel);
          break;
        }

        case 'volume': {
          const msg =
            intent.action === 'up'
              ? 'Volume turned up'
              : intent.action === 'down'
                ? 'Volume turned down'
                : intent.action === 'mute'
                  ? 'Media volume muted'
                  : 'Media volume unmuted';
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'volume', intent.intentLabel);
          break;
        }

        case 'timer': {
          const msg = `Timer started for ${intent.label}`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'timer', intent.intentLabel);
          break;
        }

        case 'math': {
          const msg = `The answer is ${intent.result}`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'math', intent.intentLabel);
          break;
        }

        case 'teach_alias': {
          handleSaveAlias(intent.spokenAlias, intent.targetName);
          const msg = `Got it. When you say ${intent.spokenAlias}, I will match ${intent.targetName}.`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'teach_alias', intent.intentLabel);
          break;
        }

        case 'teach_app_alias': {
          handleSaveAppAlias(intent.spokenAlias, intent.targetAppName);
          const msg = `Saved! Saying "${intent.spokenAlias}" will open ${intent.targetAppName}.`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'teach_app_alias', intent.intentLabel);
          break;
        }

        case 'close_app': {
          setActiveAppPreview(null);
          setActiveCallPreview(null);
          const msg = 'Going home';
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'close_app', intent.intentLabel);
          break;
        }

        case 'greeting': {
          setLastResponse(intent.reply);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, intent.reply, 'greeting', intent.intentLabel);
          break;
        }

        case 'call': {
          if (!currentPermissions.readContacts || !currentPermissions.callPhone) {
            setPendingCommandTranscript(phrase);
            setPendingPermissionPrompt('contacts_call');
            setLastResponse(
              `Requesting READ_CONTACTS + CALL_PHONE just-in-time for "${intent.contactQuery}".`,
            );
            appendLog(
              phrase,
              'Prompted READ_CONTACTS + CALL_PHONE just-in-time',
              'permission_required',
              intent.intentLabel,
            );
            return;
          }

          if (intent.resolution.kind === 'direct') {
            const { contact, phone } = intent.resolution;
            const msg = `Calling ${contact.name} (${phone.label})`;
            setLastResponse(msg);
            setActiveCallPreview({ name: contact.name, phone: phone.number });
            setPhase(notificationPresent ? 'wake_listening' : 'paused');
            appendLog(phrase, msg, 'call', intent.intentLabel);
          } else if (intent.resolution.kind === 'clarify') {
            setClarificationPrompt(intent.resolution.prompt);
            setClarificationOptions(intent.resolution.options);
            setLastResponse(intent.resolution.prompt);
            setPhase('needs_clarification');
            appendLog(phrase, intent.resolution.prompt, 'call_clarification', intent.intentLabel);
          } else {
            const msg = `I could not find a contact matching "${intent.contactQuery}". Please repeat or teach a nickname.`;
            setLastResponse(msg);
            setPhase(notificationPresent ? 'wake_listening' : 'paused');
            appendLog(phrase, msg, 'call', intent.intentLabel);
          }
          break;
        }

        case 'open_app': {
          if (intent.resolution?.kind === 'clarify') {
            setClarificationPrompt(intent.resolution.prompt);
            setClarificationOptions(intent.resolution.options);
            setLastResponse(intent.resolution.prompt);
            setPhase('needs_clarification');
            appendLog(phrase, intent.resolution.prompt, 'app_clarification', intent.intentLabel);
          } else if (intent.resolution?.kind === 'none') {
            const msg = `I could not find an app matching "${intent.query ?? intent.appName}". Try teaching a nickname in Voice settings.`;
            setLastResponse(msg);
            setPhase(notificationPresent ? 'wake_listening' : 'paused');
            appendLog(phrase, msg, 'unknown', intent.intentLabel);
          } else {
            const msg = `Opening ${intent.appName}`;
            setLastResponse(msg);
            setActiveAppPreview({ name: intent.appName, packageName: intent.packageName });
            setPhase(notificationPresent ? 'wake_listening' : 'paused');
            appendLog(phrase, msg, 'open_app', intent.intentLabel);
          }
          break;
        }

        case 'set_alarm': {
          if (!currentPermissions.scheduleExactAlarm) {
            setPendingCommandTranscript(phrase);
            setPendingPermissionPrompt('exact_alarm');
            setLastResponse('Requesting SCHEDULE_EXACT_ALARM just-in-time.');
            appendLog(
              phrase,
              'Prompted SCHEDULE_EXACT_ALARM just-in-time',
              'permission_required',
              intent.intentLabel,
            );
            return;
          }

          const newAlarm: AlarmRecord = {
            id: `${Date.now()}`,
            timeLabel: intent.timeLabel,
            hour24: intent.hour24,
            minute: intent.minute,
            enabled: true,
          };
          setAlarms((prev) => [newAlarm, ...prev]);
          const msg = `Alarm set for ${intent.timeLabel}`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'set_alarm', intent.intentLabel);
          break;
        }

        case 'unknown': {
          const msg = `Heard "${intent.rawText}" — try "Lights on", "Open WhatsApp", "Close app", or "Call Mom".`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'unknown', intent.intentLabel);
          break;
        }
      }
    },
    [
      aliases,
      appAliases,
      brightnessPercent,
      clarificationOptions,
      flashlightOn,
      handleCancelClarification,
      handleMusicControl,
      handleSaveAlias,
      handleSaveAppAlias,
      handleSelectClarification,
      notificationPresent,
    ],
  );

  const handleSubmitVoicePhrase = (phrase: string) => {
    if (!permissions.recordAudio) return;
    executeMatchedCommand(phrase, permissions);
  };

  const handleResolvePendingPermission = (granted: boolean) => {
    const promptType = pendingPermissionPrompt;
    const queuedPhrase = pendingCommandTranscript;
    setPendingPermissionPrompt(null);
    setPendingCommandTranscript(null);

    if (!granted) {
      setLastResponse('Permission declined. Feature remains blocked without interrupting Alia.');
      setPhase(notificationPresent ? 'wake_listening' : 'paused');
      return;
    }

    if (promptType === 'contacts_call') {
      const updated: PermissionsState = {
        ...permissions,
        readContacts: true,
        callPhone: true,
      };
      setPermissions(updated);
      if (queuedPhrase) {
        executeMatchedCommand(queuedPhrase, updated);
      }
    } else if (promptType === 'exact_alarm') {
      const updated: PermissionsState = {
        ...permissions,
        scheduleExactAlarm: true,
      };
      setPermissions(updated);
      if (queuedPhrase) {
        executeMatchedCommand(queuedPhrase, updated);
      }
    } else if (promptType === 'read_audio') {
      const updated: PermissionsState = {
        ...permissions,
        readAudio: true,
      };
      setPermissions(updated);
      if (queuedPhrase) {
        executeMatchedCommand(queuedPhrase, updated);
      }
    } else if (promptType === 'write_settings') {
      const updated: PermissionsState = {
        ...permissions,
        writeSettings: true,
      };
      setPermissions(updated);
      if (queuedPhrase) {
        executeMatchedCommand(queuedPhrase, updated);
      }
    }
  };

  const handleSwipeAwayNotification = () => {
    clearCommandTimer();
    setNotificationPresent(false);
    setPhase('stopped_by_swipe');
    setLastResponse('Listening stopped because the foreground notification was swiped away.');
  };

  const handleResumeService = () => {
    if (!permissions.recordAudio) {
      handleGrantMicPermission();
      return;
    }
    setNotificationPresent(true);
    setPhase('wake_listening');
    setLastResponse('AliaListeningService resumed (START_STICKY).');
  };

  const handleCompleteBatteryStep = (step: BatteryStepKey) => {
    setBatteryChecklist((prev) => ({ ...prev, [step]: true }));
  };

  const handleResetDemo = () => {
    clearCommandTimer();
    setPermissions(DEFAULT_PERSISTED.permissions);
    setBatteryChecklist(DEFAULT_PERSISTED.batteryChecklist);
    setAlarms([]);
    setFlashlightOn(false);
    setBrightnessPercent(75);
    setSensitivityPreset('balanced');
    setWakeWordPreset('hey_alia_both');
    setCustomWakePhrase('');
    setTtsVoiceMode('default');
    setEngineMode('auto_offline');
    setAliases([]);
    setAppAliases([]);
    setMusicSnapshot({
      status: 'idle',
      currentTitle: '',
      currentArtist: '',
      currentIndex: 0,
      queueSize: SIMULATED_MUSIC_LIBRARY.length,
    });
    setNotificationPresent(false);
    setPhase('needs_mic_permission');
    setScreenLocked(false);
    setLastHeard('');
    setLastResponse('');
    setSelectedIntentLabel('');
    setClarificationPrompt('');
    setClarificationOptions([]);
    setWakeHits(0);
    setHistory([]);
    setPendingPermissionPrompt(null);
    setPendingCommandTranscript(null);
    setActiveAppPreview(null);
    setActiveCallPreview(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  const handleDownloadZip = async () => {
    setIsExporting(true);
    try {
      const zip = new JSZip();
      for (const file of ANDROID_PROJECT_FILES) {
        zip.file(file.path, file.content);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'AliaOfflineAssistant-Android.zip';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  };

  const navigateTopBar = (target: 'simulator' | WorkspaceSection) => {
    if (target === 'simulator') {
      simulatorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    setWorkspaceSection(target);
    rightPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-[#090611] text-[#F3F0FF]">
      <header className="border-b border-[#261D40] bg-[#0B0714]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-[#F3F0FF] whitespace-nowrap shrink-0"
          >
            Alia
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#A69CC4]">
            <button
              type="button"
              onClick={() => navigateTopBar('simulator')}
              className="hover:text-[#F3F0FF] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Simulator
            </button>
            <button
              type="button"
              onClick={() => navigateTopBar('source')}
              className="hover:text-[#F3F0FF] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Kotlin Source
            </button>
            <button
              type="button"
              onClick={() => navigateTopBar('permissions')}
              className="hover:text-[#F3F0FF] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Permissions
            </button>
            <button
              type="button"
              onClick={() => navigateTopBar('battery')}
              className="hover:text-[#F3F0FF] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Battery Guide
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={isExporting}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              {isExporting ? 'Exporting...' : 'Download Android ZIP'}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-[1380px] px-6 py-8">
        <section className="mb-8 flex flex-wrap items-end justify-between gap-6 border-b border-[#261D40] pb-6">
          <div className="max-w-2xl">
            <h1 className="font-display text-3xl font-bold tracking-tight text-[#F3F0FF] sm:text-4xl [text-wrap:balance]">
              Offline Android Voice Assistant in Kotlin &amp; Jetpack Compose
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#A69CC4]">
              Zero internet permission · Sherpa-ONNX Pre-Roll + Calibrated Wake · Vosk Grammar &amp;
              Android On-Device · Smart Contact Resolver &amp; Nicknames.
            </p>
          </div>

          <button
            type="button"
            onClick={handleResetDemo}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#261D40] bg-[#171128] px-4 py-2 text-xs font-medium text-[#D6CEEE] transition-colors hover:border-violet-500/60 hover:text-white whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5 text-violet-400" />
            Reset First-Open Demo
          </button>
        </section>

        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[410px_1fr]">
          <div ref={simulatorRef} className="w-full">
            <AndroidPhoneSimulator
              permissions={permissions}
              phase={phase}
              notificationPresent={notificationPresent}
              screenLocked={screenLocked}
              flashlightOn={flashlightOn}
              brightnessPercent={brightnessPercent}
              alarms={alarms}
              lastHeard={lastHeard}
              lastResponse={lastResponse}
              selectedIntentLabel={selectedIntentLabel}
              sensitivityPreset={sensitivityPreset}
              wakeWordPreset={wakeWordPreset}
              customWakePhrase={customWakePhrase}
              activeWakeLabel={activeWakeLabel}
              ttsVoiceMode={ttsVoiceMode}
              musicSnapshot={musicSnapshot}
              engineMode={engineMode}
              aliases={aliases}
              appAliases={appAliases}
              clarificationPrompt={clarificationPrompt}
              clarificationOptions={clarificationOptions}
              wakeHits={wakeHits}
              history={history}
              batteryChecklist={batteryChecklist}
              pendingPermissionPrompt={pendingPermissionPrompt}
              pendingCommandLabel={pendingCommandTranscript}
              activeAppPreview={activeAppPreview}
              activeCallPreview={activeCallPreview}
              onGrantMicPermission={handleGrantMicPermission}
              onResolvePendingPermission={handleResolvePendingPermission}
              onTriggerWakeWord={handleTriggerWakeWord}
              onSubmitVoicePhrase={handleSubmitVoicePhrase}
              onSelectClarification={handleSelectClarification}
              onCancelClarification={handleCancelClarification}
              onChangeSensitivity={setSensitivityPreset}
              onChangeWakePreset={setWakeWordPreset}
              onApplyCustomWakePhrase={(phrase) => {
                setCustomWakePhrase(phrase);
                setWakeWordPreset('custom');
              }}
              onChangeTtsVoiceMode={setTtsVoiceMode}
              onTestVoice={handleTestVoice}
              onMusicControl={(cmd) => {
                const msg = handleMusicControl(cmd);
                setLastResponse(msg);
              }}
              onChangeEngineMode={setEngineMode}
              onSaveAlias={handleSaveAlias}
              onRemoveAlias={handleRemoveAlias}
              onSaveAppAlias={handleSaveAppAlias}
              onRemoveAppAlias={handleRemoveAppAlias}
              onSwipeAwayNotification={handleSwipeAwayNotification}
              onResumeService={handleResumeService}
              onToggleScreenLock={() => setScreenLocked((prev) => !prev)}
              onCompleteBatteryStep={handleCompleteBatteryStep}
              onToggleDisplayOverApps={() =>
                setPermissions((prev) => ({
                  ...prev,
                  displayOverApps: !prev.displayOverApps,
                }))
              }
              onCloseAppPreview={() => setActiveAppPreview(null)}
              onEndCallPreview={() => setActiveCallPreview(null)}
            />
          </div>

          <div ref={rightPanelRef} className="min-w-0 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="inline-flex items-center gap-1 rounded-xl border border-[#261D40] bg-[#120C22] p-1">
                <button
                  type="button"
                  onClick={() => setWorkspaceSection('source')}
                  className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    workspaceSection === 'source'
                      ? 'bg-violet-600 text-white'
                      : 'text-[#A69CC4] hover:text-[#F3F0FF]'
                  }`}
                >
                  Kotlin Source &amp; ZIP
                </button>
                <button
                  type="button"
                  onClick={() => setWorkspaceSection('permissions')}
                  className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    workspaceSection === 'permissions'
                      ? 'bg-violet-600 text-white'
                      : 'text-[#A69CC4] hover:text-[#F3F0FF]'
                  }`}
                >
                  Play Protect &amp; Permissions
                </button>
                <button
                  type="button"
                  onClick={() => setWorkspaceSection('battery')}
                  className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    workspaceSection === 'battery'
                      ? 'bg-violet-600 text-white'
                      : 'text-[#A69CC4] hover:text-[#F3F0FF]'
                  }`}
                >
                  Tecno &amp; Infinix Survival Guide
                </button>
              </div>
            </div>

            {workspaceSection === 'source' && (
              <KotlinStudioPanel onDownloadZip={handleDownloadZip} isExporting={isExporting} />
            )}

            {workspaceSection === 'permissions' && (
              <div className="space-y-6 rounded-2xl border border-[#261D40] bg-[#120C22] p-6">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-emerald-400" />
                  <div>
                    <h2 className="font-display text-xl font-bold text-[#F3F0FF]">
                      Play Protect &amp; Zero-Internet Hygiene
                    </h2>
                    <p className="mt-1 text-sm text-[#A69CC4]">
                      Designed to avoid false spyware detections by requesting permissions strictly
                      one-by-one and stripping network capabilities at the manifest merger level.
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-[#261D40] rounded-xl border border-[#261D40] bg-[#0D0819]">
                  <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-[220px_1fr]">
                    <span className="font-mono-tabular text-xs font-semibold text-emerald-400">
                      INTERNET (Removed)
                    </span>
                    <p className="text-xs leading-relaxed text-[#D6CEEE]">
                      Explicitly removed via{' '}
                      <code className="font-mono-tabular text-violet-300">
                        tools:node=&quot;remove&quot;
                      </code>{' '}
                      so no third-party AAR manifest can merge internet permission into your APK.
                      Proves voice and contacts never leave the device.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-[220px_1fr]">
                    <span className="font-mono-tabular text-xs font-semibold text-violet-300">
                      1. RECORD_AUDIO
                    </span>
                    <p className="text-xs leading-relaxed text-[#D6CEEE]">
                      Requested alone on first launch with the explanation: &ldquo;Alia needs mic
                      to listen for Hey Alia offline.&rdquo;
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-[220px_1fr]">
                    <span className="font-mono-tabular text-xs font-semibold text-violet-300">
                      2. READ_CONTACTS + CALL_PHONE
                    </span>
                    <p className="text-xs leading-relaxed text-[#D6CEEE]">
                      Deferred until the user speaks a calling intent such as &ldquo;Call
                      Joseph&rdquo;. Ambiguous names prompt for confirmation instead of blind
                      dialing.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-[220px_1fr]">
                    <span className="font-mono-tabular text-xs font-semibold text-violet-300">
                      3. SCHEDULE_EXACT_ALARM
                    </span>
                    <p className="text-xs leading-relaxed text-[#D6CEEE]">
                      Deferred until the user asks to set an alarm, with automatic Clock app intent
                      fallback via{' '}
                      <code className="font-mono-tabular text-violet-300">
                        AlarmClock.ACTION_SET_ALARM
                      </code>
                      .
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-[220px_1fr]">
                    <span className="font-mono-tabular text-xs font-semibold text-[#A69CC4]">
                      App Launching (&lt;queries&gt;)
                    </span>
                    <p className="text-xs leading-relaxed text-[#D6CEEE]">
                      Uses explicit Android 11+{' '}
                      <code className="font-mono-tabular text-violet-300">&lt;queries&gt;</code>{' '}
                      package &amp; category entries instead of{' '}
                      <code className="font-mono-tabular text-violet-300">QUERY_ALL_PACKAGES</code>.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {workspaceSection === 'battery' && (
              <div className="space-y-6 rounded-2xl border border-[#261D40] bg-[#120C22] p-6">
                <div className="flex items-start gap-3">
                  <BatteryCharging className="mt-0.5 h-6 w-6 shrink-0 text-violet-400" />
                  <div>
                    <h2 className="font-display text-xl font-bold text-[#F3F0FF]">
                      Overnight Survival on Tecno, Infinix, Itel &amp; Samsung
                    </h2>
                    <p className="mt-1 text-sm text-[#A69CC4]">
                      HiOS, XOS, and Phone Master kill unwhitelisted background apps around 2:00 AM.
                      Alia combines a low-CPU foreground architecture, boot recovery, and a 3-step
                      setup screen.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-[#261D40] bg-[#0D0819] p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F0FF]">
                      <Smartphone className="h-4 w-4 text-violet-400" />
                      <span>Pre-Roll Zero-Clip Capture</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[#D6CEEE]">
                      A rolling 1.5s RAM buffer (<code className="font-mono-tabular text-violet-300">PcmPreRollBuffer</code>)
                      captures rapid follow-up words spoken right after &ldquo;Hey Alia&rdquo; and
                      replays them into the pre-initialized Vosk grammar session without reopening
                      the microphone.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#261D40] bg-[#0D0819] p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F0FF]">
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                      <span>Boot Resume &amp; Mic Recovery</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[#D6CEEE]">
                      <code className="font-mono-tabular text-violet-300">AliaBootReceiver</code>{' '}
                      restores wake listening after device reboot, and{' '}
                      <code className="font-mono-tabular text-violet-300">WakeWordEngine</code>{' '}
                      reopens <code className="font-mono-tabular text-violet-300">AudioRecord</code>{' '}
                      automatically after phone calls or audio interruptions.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
