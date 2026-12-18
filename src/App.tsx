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
import { matchLocalIntent, OFFLINE_CONTACTS } from './data/localIntentMatcher';
import {
  AlarmRecord,
  BatteryChecklistState,
  BatteryStepKey,
  InteractionEntry,
  ListeningPhase,
  PermissionsState,
} from './types/alia';

type WorkspaceSection = 'source' | 'permissions' | 'battery';

const STORAGE_KEY = 'alia_simulator_state_v1';

interface PersistedState {
  permissions: PermissionsState;
  batteryChecklist: BatteryChecklistState;
  alarms: AlarmRecord[];
  flashlightOn: boolean;
}

const DEFAULT_PERSISTED: PersistedState = {
  permissions: {
    recordAudio: false,
    postNotifications: false,
    readContacts: false,
    callPhone: false,
    scheduleExactAlarm: false,
    displayOverApps: true,
  },
  batteryChecklist: {
    batteryOptimizationUnrestricted: false,
    autoStartEnabled: false,
    cleanerWhitelisted: false,
  },
  alarms: [],
  flashlightOn: false,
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

  const [phase, setPhase] = useState<ListeningPhase>(
    initial.permissions.recordAudio ? 'wake_listening' : 'needs_mic_permission',
  );
  const [notificationPresent, setNotificationPresent] = useState<boolean>(
    initial.permissions.recordAudio,
  );
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [screenLocked, setScreenLocked] = useState<boolean>(false);
  const [lastHeard, setLastHeard] = useState<string>('');
  const [lastResponse, setLastResponse] = useState<string>('');
  const [history, setHistory] = useState<InteractionEntry[]>([]);

  const [pendingPermissionPrompt, setPendingPermissionPrompt] = useState<
    'contacts_call' | 'exact_alarm' | null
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

  // Persist simulator progress in localStorage
  useEffect(() => {
    try {
      const payload: PersistedState = {
        permissions,
        batteryChecklist,
        alarms,
        flashlightOn,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage unavailable
    }
  }, [permissions, batteryChecklist, alarms, flashlightOn]);

  // Clear 5-second countdown timer on unmount
  useEffect(() => {
    return () => {
      if (windowTimerRef.current !== null) {
        window.clearInterval(windowTimerRef.current);
      }
    };
  }, []);

  const clearCommandTimer = () => {
    if (windowTimerRef.current !== null) {
      window.clearInterval(windowTimerRef.current);
      windowTimerRef.current = null;
    }
  };

  const appendLog = (
    heard: string,
    response: string,
    actionType: InteractionEntry['actionType'],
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
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      [587.33, 880].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const start = now + idx * 0.1;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.12, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.13);
      });
      window.setTimeout(() => void ctx.close().catch(() => {}), 450);
    } catch {
      // AudioContext unavailable or blocked
    }
  };

  const handleTriggerWakeWord = useCallback(() => {
    if (!permissions.recordAudio) return;

    playSimulatorChime();
    clearCommandTimer();
    setNotificationPresent(true);
    setPhase('command_window');
    setSecondsLeft(10);
    setLastHeard('Listening for command...');
    setLastResponse('');

    let remaining = 10;
    windowTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearCommandTimer();
        setSecondsLeft(0);
        setPhase((current) => (current === 'command_window' ? 'wake_listening' : current));
        setLastHeard((prev) =>
          prev === 'Listening for command...' ? 'No command heard (10s timeout)' : prev,
        );
        setLastResponse((prev) => prev || 'Returned to low-power wake-word standby.');
      } else {
        setSecondsLeft(remaining);
      }
    }, 1000);
  }, [permissions.recordAudio]);

  const executeMatchedCommand = useCallback(
    (phrase: string, currentPermissions: PermissionsState) => {
      clearCommandTimer();
      setSecondsLeft(0);
      setLastHeard(phrase);

      const intent = matchLocalIntent(phrase, OFFLINE_CONTACTS);

      switch (intent.kind) {
        case 'flashlight': {
          const nextState = intent.enabled === 'toggle' ? !flashlightOn : intent.enabled;
          setFlashlightOn(nextState);
          const msg = nextState ? 'Flashlight turned on' : 'Flashlight turned off';
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, nextState ? 'flashlight_on' : 'flashlight_off');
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
          appendLog(phrase, msg, 'time');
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
          appendLog(phrase, msg, 'date');
          break;
        }

        case 'battery': {
          const msg = 'Battery is at 88%';
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'battery');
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
          appendLog(phrase, msg, 'volume');
          break;
        }

        case 'timer': {
          const msg = `Timer started for ${intent.label}`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'timer');
          break;
        }

        case 'math': {
          const msg = `${intent.expression} equals ${intent.result}`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'math');
          break;
        }

        case 'greeting': {
          setLastResponse(intent.reply);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, intent.reply, 'greeting');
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
            );
            return;
          }

          if (intent.contact) {
            const msg = `Calling ${intent.contact.name} (${intent.contact.phone})`;
            setLastResponse(msg);
            setActiveCallPreview({ name: intent.contact.name, phone: intent.contact.phone });
            setPhase(notificationPresent ? 'wake_listening' : 'paused');
            appendLog(phrase, msg, 'call');
          } else {
            const msg = `No local contact found for "${intent.contactQuery}".`;
            setLastResponse(msg);
            setPhase(notificationPresent ? 'wake_listening' : 'paused');
            appendLog(phrase, msg, 'call');
          }
          break;
        }

        case 'open_app': {
          const msg = `Opening ${intent.appName}`;
          setLastResponse(msg);
          setActiveAppPreview({ name: intent.appName, packageName: intent.packageName });
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'open_app');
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
          const msg = `Offline alarm set for ${intent.timeLabel}`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'set_alarm');
          break;
        }

        case 'unknown': {
          const msg = `No local match for "${intent.rawText}". Try "Lights on", "Battery level", or "Set timer for 5 minutes".`;
          setLastResponse(msg);
          setPhase(notificationPresent ? 'wake_listening' : 'paused');
          appendLog(phrase, msg, 'unknown');
          break;
        }
      }
    },
    [flashlightOn, notificationPresent],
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
    }
  };

  const handleSwipeAwayNotification = () => {
    clearCommandTimer();
    setSecondsLeft(0);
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
    setNotificationPresent(false);
    setPhase('needs_mic_permission');
    setSecondsLeft(0);
    setScreenLocked(false);
    setLastHeard('');
    setLastResponse('');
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
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-[#261D40] bg-[#0B0714]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-8 px-6 py-4">
          {/* Zone 1: Single text wordmark */}
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-[#F3F0FF] whitespace-nowrap shrink-0"
          >
            Alia
          </a>

          {/* Zone 2: 4 concise single-line text links */}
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

          {/* Zone 3: 1 primary CTA */}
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

      {/* Main Content Workspace */}
      <main id="top" className="mx-auto max-w-[1380px] px-6 py-8">
        {/* Clean Editorial Intro Row */}
        <section className="mb-8 flex flex-wrap items-end justify-between gap-6 border-b border-[#261D40] pb-6">
          <div className="max-w-2xl">
            <h1 className="font-display text-3xl font-bold tracking-tight text-[#F3F0FF] sm:text-4xl [text-wrap:balance]">
              Offline Android Voice Assistant in Kotlin &amp; Jetpack Compose
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#A69CC4]">
              Zero internet permission · Sherpa-ONNX &ldquo;Alia&rdquo; / &ldquo;Hey Alia&rdquo;
              wake-word loop · Chime + Siri-style glow · 10-second Vosk command window.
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

        {/* Two-Column Balanced Workspace */}
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[410px_1fr]">
          {/* Left Column: Live Interactive Android Simulator */}
          <div ref={simulatorRef} className="w-full">
            <AndroidPhoneSimulator
              permissions={permissions}
              phase={phase}
              secondsLeft={secondsLeft}
              notificationPresent={notificationPresent}
              screenLocked={screenLocked}
              flashlightOn={flashlightOn}
              alarms={alarms}
              lastHeard={lastHeard}
              lastResponse={lastResponse}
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

          {/* Right Column: Kotlin Project Studio & Architecture Audits */}
          <div ref={rightPanelRef} className="min-w-0 space-y-6">
            {/* Workspace Mode Switcher */}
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
                      Proves voice never leaves the device.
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
                      Mom&rdquo;. Never requested during onboarding.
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
                      Location / Camera / SMS
                    </span>
                    <p className="text-xs leading-relaxed text-[#D6CEEE]">
                      Never declared in{' '}
                      <code className="font-mono-tabular text-violet-300">AndroidManifest.xml</code>
                      . Flashlight uses{' '}
                      <code className="font-mono-tabular text-violet-300">
                        CameraManager.setTorchMode
                      </code>{' '}
                      which needs zero camera permission.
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
                      Alia combines a low-CPU foreground architecture with a 3-step setup screen.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-[#261D40] bg-[#0D0819] p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F0FF]">
                      <Smartphone className="h-4 w-4 text-violet-400" />
                      <span>Two-Stage Audio Budget</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[#D6CEEE]">
                      Alia never keeps full speech recognition running continuously and never holds
                      a screen wakelock. Sherpa-ONNX Keyword Spotting runs at minimal CPU until{' '}
                      <code className="font-mono-tabular text-violet-300">
                        onWakeWordDetected()
                      </code>
                      , plays a wake chime + vibration, shows the floating violet overlay, runs Vosk
                      for up to 10 seconds (stopping immediately once you speak), then sleeps
                      (~2–5% battery/day).
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#261D40] bg-[#0D0819] p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F0FF]">
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                      <span>START_STICKY &amp; Swipe Transparency</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[#D6CEEE]">
                      <code className="font-mono-tabular text-violet-300">
                        AliaListeningService
                      </code>{' '}
                      returns{' '}
                      <code className="font-mono-tabular text-violet-300">START_STICKY</code> with
                      the notification &ldquo;Alia is listening... Tap to open&rdquo;. An attached{' '}
                      <code className="font-mono-tabular text-violet-300">deleteIntent</code> stops
                      the service immediately if the user swipes the notification away.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-[#261D40] bg-[#0D0819] p-4">
                  <h3 className="text-sm font-semibold text-[#F3F0FF]">
                    Zero-Account GitHub Actions APK Build
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#D6CEEE]">
                    No Picovoice company email or AccessKey is required. The included{' '}
                    <code className="font-mono-tabular text-violet-300">
                      .github/workflows/build-apk.yml
                    </code>{' '}
                    automatically downloads the open-source Sherpa-ONNX 3.3M wake-word model (with{' '}
                    <code className="font-mono-tabular text-violet-300">HEY ALIA</code> tokenized)
                    and the offline Vosk English model when you push to GitHub.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
