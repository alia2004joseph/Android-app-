import React, { useState } from 'react';
import {
  AlarmClock,
  BatteryCharging,
  Bell,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Flashlight,
  ListMusic,
  Lock,
  Mic,
  Phone,
  Play,
  Power,
  Send,
  Settings as SettingsIcon,
  ShieldCheck,
  Smartphone,
  Volume2,
  X,
} from 'lucide-react';
import {
  AlarmRecord,
  BatteryChecklistState,
  BatteryStepKey,
  HandsetTab,
  InteractionEntry,
  ListeningPhase,
  PermissionsState,
} from '../types/alia';
import { OFFLINE_CONTACTS, SUPPORTED_COMMANDS } from '../data/localIntentMatcher';

interface AndroidPhoneSimulatorProps {
  permissions: PermissionsState;
  phase: ListeningPhase;
  secondsLeft: number;
  notificationPresent: boolean;
  screenLocked: boolean;
  flashlightOn: boolean;
  alarms: AlarmRecord[];
  lastHeard: string;
  lastResponse: string;
  history: InteractionEntry[];
  batteryChecklist: BatteryChecklistState;
  pendingPermissionPrompt: 'contacts_call' | 'exact_alarm' | null;
  pendingCommandLabel: string | null;
  activeAppPreview: { name: string; packageName: string } | null;
  activeCallPreview: { name: string; phone: string } | null;
  onGrantMicPermission: () => void;
  onResolvePendingPermission: (granted: boolean) => void;
  onTriggerWakeWord: () => void;
  onSubmitVoicePhrase: (phrase: string) => void;
  onSwipeAwayNotification: () => void;
  onResumeService: () => void;
  onToggleScreenLock: () => void;
  onCompleteBatteryStep: (step: BatteryStepKey) => void;
  onToggleDisplayOverApps: () => void;
  onCloseAppPreview: () => void;
  onEndCallPreview: () => void;
}

const QUICK_PHRASES = [
  'Lights on',
  'Lights off',
  'Battery level',
  'Set timer for 5 minutes',
  'Volume up',
  'What day is today',
  'Call Mom',
  'Open WhatsApp',
];

export const AndroidPhoneSimulator: React.FC<AndroidPhoneSimulatorProps> = ({
  permissions,
  phase,
  secondsLeft,
  notificationPresent,
  screenLocked,
  flashlightOn,
  alarms,
  lastHeard,
  lastResponse,
  history,
  batteryChecklist,
  pendingPermissionPrompt,
  pendingCommandLabel,
  activeAppPreview,
  activeCallPreview,
  onGrantMicPermission,
  onResolvePendingPermission,
  onTriggerWakeWord,
  onSubmitVoicePhrase,
  onSwipeAwayNotification,
  onResumeService,
  onToggleScreenLock,
  onCompleteBatteryStep,
  onToggleDisplayOverApps,
  onCloseAppPreview,
  onEndCallPreview,
}) => {
  const [activeTab, setActiveTab] = useState<HandsetTab>('assistant');
  const [shadeOpen, setShadeOpen] = useState(false);
  const [customPhrase, setCustomPhrase] = useState('');
  const [settingsSheet, setSettingsSheet] = useState<{
    step: BatteryStepKey;
    title: string;
    intentAction: string;
    oemGuide: string;
  } | null>(null);

  const isCommandWindow = phase === 'command_window';
  const isWakeListening = phase === 'wake_listening';
  const completedBatteryCount = Object.values(batteryChecklist).filter(Boolean).length;

  const currentClock = new Date().toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customPhrase.trim();
    if (!trimmed) return;
    onSubmitVoicePhrase(trimmed);
    setCustomPhrase('');
  };

  return (
    <div className="flex flex-col items-center">
      {/* External quick hardware controls above handset */}
      <div className="mb-3 flex w-full max-w-[390px] items-center justify-between gap-2 text-xs text-[#A69CC4]">
        <button
          type="button"
          onClick={onToggleScreenLock}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#261D40] bg-[#171128] px-3 py-1.5 font-medium text-[#F3F0FF] transition-colors hover:border-violet-500/50 whitespace-nowrap shrink-0"
        >
          <Power className="h-3.5 w-3.5 text-violet-400" />
          {screenLocked ? 'Wake Screen' : 'Lock Screen (Test Sleep)'}
        </button>

        <button
          type="button"
          onClick={() => setShadeOpen((prev) => !prev)}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#261D40] bg-[#171128] px-3 py-1.5 font-medium text-[#F3F0FF] transition-colors hover:border-violet-500/50 whitespace-nowrap shrink-0"
        >
          <Bell className="h-3.5 w-3.5 text-violet-400" />
          {shadeOpen ? 'Close Shade' : 'Notification Shade'}
        </button>
      </div>

      {/* Android Handset Frame */}
      <div className="relative flex h-[760px] w-full max-w-[390px] flex-col overflow-hidden rounded-[38px] border-[3px] border-[#2E234D] bg-[#0E091A] shadow-[0_24px_80px_rgba(88,28,135,0.28)]">
        {/* Android Status Bar (Click to pull down Notification Shade) */}
        <button
          type="button"
          onClick={() => setShadeOpen((prev) => !prev)}
          aria-label="Toggle Android notification shade"
          className="relative z-30 flex h-9 w-full shrink-0 items-center justify-between bg-[#090611]/95 px-5 text-[11px] font-medium text-[#E9E4FA] transition-colors hover:bg-[#130D24]"
        >
          <div className="flex items-center gap-2 font-mono-tabular">
            <span>{currentClock}</span>
            {notificationPresent && (
              <Mic className="h-3 w-3 text-violet-400" aria-label="Alia notification active" />
            )}
            {flashlightOn && (
              <Flashlight className="h-3 w-3 text-amber-300" aria-label="Flashlight active" />
            )}
          </div>
          <div className="flex items-center gap-2 text-[#A69CC4]">
            <span>No Network</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">88%</span>
            <ChevronDown className="h-3.5 w-3.5 text-[#A69CC4]" />
          </div>
        </button>

        {/* Flashlight Beam Overlay Indicator */}
        {flashlightOn && (
          <div className="pointer-events-none relative z-20 flex items-center justify-center gap-2 border-b border-amber-400/25 bg-amber-400/10 py-1.5 text-[11px] font-medium text-amber-200">
            <Flashlight className="h-3.5 w-3.5 text-amber-300" />
            <span>Rear Camera Torch ON (CameraManager.setTorchMode)</span>
          </div>
        )}

        {/* Main Screen Content Area */}
        <div className="relative flex flex-1 flex-col overflow-hidden">
          {/* Lock Screen Simulation (Proves background listening when screen is off, no wakelock) */}
          {screenLocked ? (
            <div className="flex flex-1 flex-col items-center justify-between bg-[#05030A] px-6 py-12 text-center">
              <div className="space-y-1">
                <p className="font-mono-tabular text-5xl font-semibold tracking-tight text-[#E9E4FA]">
                  {currentClock}
                </p>
                <p className="text-xs text-[#A69CC4]">
                  Screen off · Phone sleeping normally (no wakelock)
                </p>
              </div>

              <div className="w-full space-y-4 rounded-2xl border border-[#261D40] bg-[#120C22]/90 p-5">
                <div className="flex items-center justify-center gap-2 text-xs text-[#A69CC4]">
                  <Lock className="h-3.5 w-3.5 text-violet-400" />
                  <span>
                    {notificationPresent
                      ? 'AliaListeningService active in background'
                      : 'Alia background service is stopped'}
                  </span>
                </div>

                {isCommandWindow && (
                  <div className="space-y-2 rounded-xl border border-violet-500/40 bg-violet-500/15 p-3">
                    <p className="font-mono-tabular text-sm font-semibold text-violet-200">
                      Wake word detected · Listening ({secondsLeft}s)
                    </p>
                    <div className="flex flex-wrap justify-center gap-1.5">
                      {QUICK_PHRASES.slice(0, 4).map((phrase) => (
                        <button
                          key={phrase}
                          type="button"
                          onClick={() => onSubmitVoicePhrase(phrase)}
                          className="rounded-lg border border-violet-400/30 bg-[#1B1233] px-2.5 py-1.5 text-[11px] font-medium text-violet-100 hover:bg-violet-600/30"
                        >
                          {phrase}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {!isCommandWindow && notificationPresent && (
                  <button
                    type="button"
                    onClick={onTriggerWakeWord}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-500"
                  >
                    <Mic className="h-4 w-4" />
                    Say &ldquo;Alia&rdquo; or &ldquo;Hey Alia&rdquo; While Screen Off
                  </button>
                )}

                {lastResponse && (
                  <p className="text-xs text-violet-300">
                    Last offline action: {lastResponse}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={onToggleScreenLock}
                className="min-h-[44px] rounded-xl border border-[#261D40] px-5 py-2 text-xs font-medium text-[#F3F0FF] hover:bg-[#171128]"
              >
                Unlock Phone
              </button>
            </div>
          ) : (
            <>
              {/* Scrollable App Body */}
              <div className="flex-1 overflow-y-auto px-5 py-4">
                {activeTab === 'assistant' && (
                  <div className="flex min-h-full flex-col justify-between gap-4">
                    {/* Top Heading & Service Status */}
                    <div className="text-center">
                      <h2 className="font-display text-2xl font-bold tracking-tight text-[#F3F0FF]">
                        Alia
                      </h2>
                      <p className="mt-1 text-xs text-[#A69CC4]">
                        {!permissions.recordAudio
                          ? 'Microphone permission needed to listen offline'
                          : phase === 'stopped_by_swipe'
                            ? 'Listening stopped · Notification was swiped away'
                            : isCommandWindow
                              ? `10s command window active · ${secondsLeft}.0s left`
                              : isWakeListening
                                ? 'Say "Alia" or "Hey Alia" · 100% offline'
                                : 'Standby · Tap Test Alia'}
                      </p>
                    </div>

                    {/* Swipe-Away Explanation Card */}
                    {phase === 'stopped_by_swipe' && (
                      <div className="rounded-2xl border border-amber-400/30 bg-[#1A132D] p-4 text-center">
                        <p className="text-sm font-semibold text-[#F3F0FF]">
                          Background listening stopped
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-[#A69CC4]">
                          You swiped away the &ldquo;Alia is listening... Tap to open&rdquo;
                          notification. Swiping away the foreground notification stops
                          wake-word listening to keep transparency with Android.
                        </p>
                        <button
                          type="button"
                          onClick={onResumeService}
                          className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-500"
                        >
                          Resume Listening Service
                        </button>
                      </div>
                    )}

                    {/* Center Glowing Violet Microphone Orb */}
                    <div className="flex flex-col items-center justify-center py-2">
                      <div className="relative flex h-44 w-44 items-center justify-center">
                        {/* Outer Glow Halo */}
                        <div
                          className={`absolute inset-0 rounded-full bg-radial from-violet-500/45 via-violet-600/15 to-transparent blur-md ${
                            isCommandWindow
                              ? 'orb-active-pulse'
                              : isWakeListening
                                ? 'orb-breathe'
                                : 'opacity-30'
                          }`}
                        />
                        {/* Ring Border when 5s Window is Active */}
                        {isCommandWindow && (
                          <div className="absolute inset-2 rounded-full border-2 border-violet-400/75" />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (!permissions.recordAudio) {
                              onGrantMicPermission();
                            } else {
                              onTriggerWakeWord();
                            }
                          }}
                          aria-label="Glowing Alia Microphone Button"
                          className="relative z-10 flex h-32 w-32 flex-col items-center justify-center rounded-full border border-white/25 bg-gradient-to-b from-[#A78BFA] to-[#7C3AED] text-white shadow-[0_0_48px_rgba(139,92,246,0.6)] transition-transform active:scale-95"
                        >
                          <Mic className="h-11 w-11" />
                          {isCommandWindow && (
                            <span className="font-mono-tabular mt-1 text-xs font-semibold">
                              {secondsLeft}s
                            </span>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* What Alia Heard + Spoken Action Area */}
                    <div className="space-y-3">
                      <div className="rounded-2xl border border-[#261D40] bg-[#171128] p-4">
                        <div className="flex items-center justify-between text-[11px] text-[#A69CC4]">
                          <span>What Alia heard</span>
                          {alarms.length > 0 && (
                            <span className="font-mono-tabular text-violet-300">
                              {alarms.length} alarm{alarms.length > 1 ? 's' : ''} set
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-base font-semibold text-[#F3F0FF]">
                          {lastHeard || 'Waiting for "Alia" or "Hey Alia"...'}
                        </p>
                        {lastResponse && (
                          <div className="mt-2 flex items-start gap-2 border-t border-[#261D40] pt-2 text-xs text-violet-300">
                            <Volume2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-400" />
                            <span>{lastResponse}</span>
                          </div>
                        )}
                      </div>

                      {/* Simulated 5-Second Command Input & Quick Phrases */}
                      <form onSubmit={handleSubmitForm} className="flex gap-2">
                        <input
                          type="text"
                          value={customPhrase}
                          onChange={(e) => setCustomPhrase(e.target.value)}
                          placeholder={
                            isCommandWindow
                              ? 'Speak/type command now (10s window)...'
                              : 'Type command or tap Test Alia...'
                          }
                          className="min-h-[44px] flex-1 rounded-xl border border-[#261D40] bg-[#130D24] px-3.5 text-xs text-[#F3F0FF] placeholder-[#7B6F9C] focus:border-violet-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label="Send simulated voice command"
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#261D40] bg-[#171128] text-violet-300 transition-colors hover:border-violet-500 hover:text-white"
                        >
                          <Send className="h-4 w-4" />
                        </button>
                      </form>

                      <div className="flex gap-1.5 overflow-x-auto pb-1">
                        {QUICK_PHRASES.map((phrase) => (
                          <button
                            key={phrase}
                            type="button"
                            onClick={() => onSubmitVoicePhrase(phrase)}
                            className="shrink-0 rounded-lg border border-[#261D40] bg-[#171128] px-2.5 py-1.5 text-[11px] font-medium text-[#D6CEEE] transition-colors hover:border-violet-500/60 hover:text-white whitespace-nowrap"
                          >
                            {phrase}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={onTriggerWakeWord}
                        disabled={!permissions.recordAudio}
                        className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Play className="h-4 w-4" />
                        Test Alia (10s Command Window)
                      </button>

                      <p className="text-center text-[11px] text-[#A69CC4]">
                        Chime + subtle vibrate · 10s max window (~2–5% battery/day)
                      </p>
                    </div>
                  </div>
                )}

                {activeTab === 'commands' && (
                  <div className="space-y-3">
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#F3F0FF]">
                        Commands Alia Understands
                      </h2>
                      <p className="mt-0.5 text-xs text-[#A69CC4]">
                        Matched 100% locally via LocalIntentMatcher · No Google Speech API
                      </p>
                    </div>

                    <div className="divide-y divide-[#261D40] rounded-2xl border border-[#261D40] bg-[#171128]">
                      {SUPPORTED_COMMANDS.map((cmd) => (
                        <div
                          key={cmd.id}
                          className="flex items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-[#F3F0FF]">
                              &ldquo;{cmd.phrase}&rdquo;
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#A69CC4]">
                              {cmd.description}
                            </p>
                            <p className="mt-0.5 text-[11px] text-violet-300">
                              {cmd.permissionNote}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('assistant');
                              onSubmitVoicePhrase(cmd.phrase);
                            }}
                            aria-label={`Test ${cmd.phrase}`}
                            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#261D40] bg-[#120C22] text-violet-300 transition-colors hover:border-violet-500 hover:text-white"
                          >
                            <Play className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Offline Contacts Preview */}
                    <div className="rounded-2xl border border-[#261D40] bg-[#171128] p-4">
                      <p className="text-xs font-semibold text-[#F3F0FF]">
                        Sample Local Contacts (On-Device)
                      </p>
                      <div className="mt-2 space-y-1.5 text-xs text-[#A69CC4]">
                        {OFFLINE_CONTACTS.map((c) => (
                          <div key={c.id} className="flex items-center justify-between">
                            <span>
                              {c.name} · {c.label}
                            </span>
                            <span className="font-mono-tabular text-[#D6CEEE]">{c.phone}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Recent Local Command Log */}
                    {history.length > 0 && (
                      <div className="rounded-2xl border border-[#261D40] bg-[#171128] p-4">
                        <p className="text-xs font-semibold text-[#F3F0FF]">
                          Recent Offline Actions
                        </p>
                        <div className="mt-2 space-y-2">
                          {history.slice(0, 4).map((entry) => (
                            <div
                              key={entry.id}
                              className="border-b border-[#261D40] pb-2 last:border-b-0 last:pb-0"
                            >
                              <div className="flex items-center justify-between text-[11px] text-[#A69CC4]">
                                <span>&ldquo;{entry.heard}&rdquo;</span>
                                <span className="font-mono-tabular">{entry.timestamp}</span>
                              </div>
                              <p className="mt-0.5 text-xs text-violet-300">{entry.response}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'settings' && (
                  <div className="space-y-4">
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#F3F0FF]">
                        Settings &amp; Battery Setup
                      </h2>
                      <p className="mt-0.5 text-xs text-[#A69CC4]">
                        Prevent Tecno, Infinix, Itel, and Samsung cleaners from killing Alia
                      </p>
                    </div>

                    {/* Siri-Style Floating Overlay Card */}
                    <div className="rounded-2xl border border-[#261D40] bg-[#171128] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#F3F0FF]">
                          Siri-Style Floating Overlay
                        </span>
                        {permissions.displayOverApps && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Enabled
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#A69CC4]">
                        Shows a glowing violet listening bar over any app when &ldquo;Hey Alia&rdquo;
                        triggers, paired with a chime and gentle vibration.
                      </p>
                      <button
                        type="button"
                        onClick={onToggleDisplayOverApps}
                        className="mt-2.5 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-violet-500"
                      >
                        {permissions.displayOverApps
                          ? 'Overlay Enabled (Tap to Toggle)'
                          : 'Enable Floating Glow'}
                      </button>
                    </div>

                    {/* Privacy & Play Protect Description */}
                    <div className="rounded-2xl border border-[#261D40] bg-[#171128] p-4">
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F0FF]">
                        <ShieldCheck className="h-4 w-4 text-emerald-400" />
                        <span>Offline Privacy Guarantee</span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#D6CEEE]">
                        Alia works 100% offline. Your voice never leaves your phone. No internet
                        permission.
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 border-t border-[#261D40] pt-2.5 text-[11px] text-[#A69CC4]">
                        <span>Chime + vibrate + offline voice reply</span>
                        <span aria-hidden="true">·</span>
                        <span>10s max command window</span>
                      </div>
                    </div>

                    {/* 3-Step Battery Setup Checklist */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#F3F0FF]">
                          Battery Setup Checklist
                        </span>
                        <span className="font-mono-tabular text-[#A69CC4]">
                          {completedBatteryCount}/3 complete
                        </span>
                      </div>

                      {/* Step 1 */}
                      <div className="rounded-2xl border border-[#261D40] bg-[#171128] p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#F3F0FF]">
                            Step 1: Battery Optimization
                          </span>
                          {batteryChecklist.batteryOptimizationUnrestricted && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Done
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-[#A69CC4]">
                          Set Alia to Unrestricted / Don&apos;t optimize
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setSettingsSheet({
                              step: 'batteryOptimizationUnrestricted',
                              title: 'Ignore Battery Optimizations',
                              intentAction: 'ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
                              oemGuide:
                                'Allow Alia to stay active in the background for wake-word detection? Select "Unrestricted" or "Don\'t optimize".',
                            })
                          }
                          className="mt-2.5 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-violet-500"
                        >
                          <BatteryCharging className="h-3.5 w-3.5" />
                          Open Battery Optimization
                        </button>
                      </div>

                      {/* Step 2 */}
                      <div className="rounded-2xl border border-[#261D40] bg-[#171128] p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#F3F0FF]">
                            Step 2: Auto-start
                          </span>
                          {batteryChecklist.autoStartEnabled && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Done
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-[#A69CC4]">
                          For Tecno/Infinix: Go to Settings &gt; App Management &gt; Alia &gt;
                          Auto-start &gt; ON
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setSettingsSheet({
                              step: 'autoStartEnabled',
                              title: 'App Management · Auto-start',
                              intentAction: 'ACTION_APPLICATION_DETAILS_SETTINGS',
                              oemGuide:
                                'In HiOS / XOS / One UI App Info: toggle "Auto-start" ON so Alia can restart cleanly after memory cleanup.',
                            })
                          }
                          className="mt-2.5 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#261D40] bg-[#120C22] px-3.5 py-2 text-xs font-medium text-[#F3F0FF] transition-colors hover:border-violet-500"
                        >
                          <ExternalLink className="h-3.5 w-3.5 text-violet-400" />
                          Open App Settings
                        </button>
                      </div>

                      {/* Step 3 */}
                      <div className="rounded-2xl border border-[#261D40] bg-[#171128] p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#F3F0FF]">
                            Step 3: Cleaner Whitelist
                          </span>
                          {batteryChecklist.cleanerWhitelisted && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Done
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-[#A69CC4]">
                          For Phone Master / HiOS Cleaner: Add Alia to Whitelist / Don&apos;t clean,
                          otherwise it will kill Alia at 2am
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setSettingsSheet({
                              step: 'cleanerWhitelisted',
                              title: 'Phone Master / HiOS Cleaner Whitelist',
                              intentAction: 'ACTION_APPLICATION_DETAILS_SETTINGS',
                              oemGuide:
                                'Open Phone Master > Toolbox > Memory Cleanup Whitelist and protect Alia so overnight cleaning skips it.',
                            })
                          }
                          className="mt-2.5 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#261D40] bg-[#120C22] px-3.5 py-2 text-xs font-medium text-[#F3F0FF] transition-colors hover:border-violet-500"
                        >
                          <ExternalLink className="h-3.5 w-3.5 text-violet-400" />
                          Open App Settings
                        </button>
                      </div>
                    </div>

                    {/* Progressive Permissions Audit */}
                    <div className="rounded-2xl border border-[#261D40] bg-[#171128] p-4">
                      <p className="text-xs font-semibold text-[#F3F0FF]">
                        Progressive Permissions Status
                      </p>
                      <div className="mt-2 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-mono-tabular text-[#A69CC4]">RECORD_AUDIO</span>
                          <span
                            className={
                              permissions.recordAudio ? 'text-emerald-400' : 'text-amber-300'
                            }
                          >
                            {permissions.recordAudio ? 'Granted (First Open)' : 'Pending'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-mono-tabular text-[#A69CC4]">
                            CONTACTS + CALL_PHONE
                          </span>
                          <span
                            className={
                              permissions.readContacts && permissions.callPhone
                                ? 'text-emerald-400'
                                : 'text-[#A69CC4]'
                            }
                          >
                            {permissions.readContacts && permissions.callPhone
                              ? 'Granted on Call'
                              : 'Not asked yet'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-mono-tabular text-[#A69CC4]">
                            SCHEDULE_EXACT_ALARM
                          </span>
                          <span
                            className={
                              permissions.scheduleExactAlarm ? 'text-emerald-400' : 'text-[#A69CC4]'
                            }
                          >
                            {permissions.scheduleExactAlarm ? 'Granted on Alarm' : 'Not asked yet'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between border-t border-[#261D40] pt-1.5">
                          <span className="font-mono-tabular text-[#A69CC4]">INTERNET</span>
                          <span className="text-emerald-400">Removed (Never requested)</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Handset Bottom Navigation Bar (Thumb Zone) */}
              <nav className="grid h-16 shrink-0 grid-cols-3 border-t border-[#261D40] bg-[#130D24]">
                <button
                  type="button"
                  onClick={() => setActiveTab('assistant')}
                  className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                    activeTab === 'assistant'
                      ? 'text-violet-300'
                      : 'text-[#A69CC4] hover:text-[#F3F0FF]'
                  }`}
                >
                  <Mic className="h-5 w-5" />
                  <span>Alia</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('commands')}
                  className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                    activeTab === 'commands'
                      ? 'text-violet-300'
                      : 'text-[#A69CC4] hover:text-[#F3F0FF]'
                  }`}
                >
                  <ListMusic className="h-5 w-5" />
                  <span>Commands</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                    activeTab === 'settings'
                      ? 'text-violet-300'
                      : 'text-[#A69CC4] hover:text-[#F3F0FF]'
                  }`}
                >
                  <SettingsIcon className="h-5 w-5" />
                  <span>Settings</span>
                </button>
              </nav>
            </>
          )}

          {/* First-Open Single Permission Gate (ONLY RECORD_AUDIO) */}
          {!permissions.recordAudio && !screenLocked && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-5 backdrop-blur-xs">
              <div className="w-full rounded-3xl border border-[#2D224A] bg-[#171128] p-6 text-center shadow-2xl">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-violet-600/20 text-violet-300">
                  <Mic className="h-6 w-6" />
                </div>
                <h3 className="font-display mt-4 text-lg font-bold text-[#F3F0FF]">
                  Allow Microphone Access?
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#D6CEEE]">
                  Alia needs mic to listen for Hey Alia offline.
                </p>
                <p className="mt-2 text-[11px] text-[#A69CC4]">
                  Only RECORD_AUDIO is requested on first open so Play Protect stays clean.
                </p>
                <button
                  type="button"
                  onClick={onGrantMicPermission}
                  className="mt-5 min-h-[46px] w-full rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-500"
                >
                  Allow Microphone Only
                </button>
              </div>
            </div>
          )}

          {/* Just-in-time Permission Dialogs (Contacts+Call OR Exact Alarm) */}
          {pendingPermissionPrompt && (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/75 p-5 backdrop-blur-xs">
              <div className="w-full rounded-3xl border border-[#2D224A] bg-[#171128] p-6 shadow-2xl">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-violet-600/20 text-violet-300">
                    {pendingPermissionPrompt === 'contacts_call' ? (
                      <Phone className="h-5 w-5" />
                    ) : (
                      <AlarmClock className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold text-[#F3F0FF]">
                      {pendingPermissionPrompt === 'contacts_call'
                        ? 'Allow Contacts & Phone?'
                        : 'Allow Exact Alarms?'}
                    </h3>
                    <p className="text-[11px] text-[#A69CC4]">
                      Requested just-in-time for &ldquo;{pendingCommandLabel}&rdquo;
                    </p>
                  </div>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-[#D6CEEE]">
                  {pendingPermissionPrompt === 'contacts_call'
                    ? 'Alia asks for READ_CONTACTS + CALL_PHONE only when you ask to call someone. Contacts stay strictly on your phone.'
                    : 'Alia asks for SCHEDULE_EXACT_ALARM only when you set an alarm by voice.'}
                </p>

                <div className="mt-5 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => onResolvePendingPermission(false)}
                    className="min-h-[44px] flex-1 rounded-xl border border-[#261D40] px-3 py-2 text-xs font-medium text-[#A69CC4] hover:text-white"
                  >
                    Deny
                  </button>
                  <button
                    type="button"
                    onClick={() => onResolvePendingPermission(true)}
                    className="min-h-[44px] flex-1 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                  >
                    {pendingPermissionPrompt === 'contacts_call'
                      ? 'Allow Call Access'
                      : 'Allow Alarms'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Simulated Android Battery / OEM Settings Deep-Link Sheet */}
          {settingsSheet && (
            <div className="absolute inset-0 z-40 flex flex-col justify-end bg-black/70 backdrop-blur-xs">
              <div className="rounded-t-3xl border-t border-[#2D224A] bg-[#171128] p-5">
                <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#3A2E5C]" />
                <p className="font-mono-tabular text-[11px] text-violet-300">
                  {settingsSheet.intentAction}
                </p>
                <h3 className="font-display mt-1 text-base font-bold text-[#F3F0FF]">
                  {settingsSheet.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#D6CEEE]">
                  {settingsSheet.oemGuide}
                </p>
                <div className="mt-5 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSettingsSheet(null)}
                    className="min-h-[44px] flex-1 rounded-xl border border-[#261D40] px-3 py-2 text-xs font-medium text-[#A69CC4]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onCompleteBatteryStep(settingsSheet.step);
                      setSettingsSheet(null);
                    }}
                    className="min-h-[44px] flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Enable &amp; Return to Alia
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Simulated App Launch Modal (WhatsApp / YouTube / Camera) */}
          {activeAppPreview && (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/75 p-5">
              <div className="w-full rounded-3xl border border-[#2D224A] bg-[#171128] p-6 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-600/20 text-violet-300">
                  {activeAppPreview.name === 'Camera' ? (
                    <Camera className="h-6 w-6" />
                  ) : (
                    <Smartphone className="h-6 w-6" />
                  )}
                </div>
                <h3 className="font-display mt-3 text-lg font-bold text-[#F3F0FF]">
                  Opening {activeAppPreview.name}
                </h3>
                <p className="font-mono-tabular mt-1 text-[11px] text-[#A69CC4]">
                  {activeAppPreview.packageName}
                </p>
                <p className="mt-2 text-xs text-[#D6CEEE]">
                  Resolved locally via Android &lt;queries&gt; and PackageManager.
                </p>
                <button
                  type="button"
                  onClick={onCloseAppPreview}
                  className="mt-5 min-h-[44px] w-full rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                >
                  Return to Alia
                </button>
              </div>
            </div>
          )}

          {/* Simulated Offline Phone Call Screen */}
          {activeCallPreview && (
            <div className="absolute inset-0 z-40 flex flex-col items-center justify-between bg-[#0B0617] p-8 text-center">
              <div className="mt-8">
                <p className="text-xs text-violet-300">ACTION_CALL · Offline Dialer</p>
                <h3 className="font-display mt-2 text-2xl font-bold text-[#F3F0FF]">
                  {activeCallPreview.name}
                </h3>
                <p className="font-mono-tabular mt-1 text-sm text-[#A69CC4]">
                  {activeCallPreview.phone}
                </p>
              </div>
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                <Phone className="h-9 w-9" />
              </div>
              <button
                type="button"
                onClick={onEndCallPreview}
                className="mb-4 min-h-[48px] w-full rounded-full bg-rose-600 px-6 py-3 text-sm font-semibold text-white hover:bg-rose-500"
              >
                End Simulated Call
              </button>
            </div>
          )}

          {/* Android Notification Shade Drawer Overlay */}
          {shadeOpen && (
            <div className="absolute inset-0 z-35 flex flex-col justify-between bg-[#080511]/95 p-4 backdrop-blur-md">
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1 text-xs text-[#A69CC4]">
                  <span className="font-mono-tabular">{currentClock} · Notifications</span>
                  <button
                    type="button"
                    onClick={() => setShadeOpen(false)}
                    className="inline-flex min-h-[36px] items-center gap-1 text-xs text-[#F3F0FF]"
                  >
                    <X className="h-4 w-4" />
                    Close
                  </button>
                </div>

                {notificationPresent ? (
                  <div className="rounded-2xl border border-[#2D224A] bg-[#171128] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShadeOpen(false);
                          if (screenLocked) onToggleScreenLock();
                        }}
                        className="flex flex-1 items-start gap-3 text-left"
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-600/25 text-violet-300">
                          <Mic className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-[#F3F0FF]">
                            Alia Offline Assistant
                          </p>
                          <p className="mt-0.5 text-xs text-[#D6CEEE]">
                            Alia is listening... Tap to open
                          </p>
                          <p className="mt-1 text-[10px] text-[#A69CC4]">
                            Foreground Service · START_STICKY · Low power
                          </p>
                        </div>
                      </button>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-[#261D40] pt-2.5">
                      <span className="text-[11px] text-[#A69CC4]">
                        Swiping away stops listening
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onSwipeAwayNotification();
                          setShadeOpen(false);
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1 text-[11px] font-medium text-rose-200 transition-colors hover:bg-rose-500/20"
                      >
                        Swipe Away Notification
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[#261D40] bg-[#140E24] p-5 text-center">
                    <p className="text-xs text-[#A69CC4]">
                      No ongoing Alia notification. Background listening is stopped.
                    </p>
                  </div>
                )}

                {alarms.length > 0 && (
                  <div className="rounded-2xl border border-[#261D40] bg-[#171128] p-3.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#F3F0FF]">
                      <Clock className="h-3.5 w-3.5 text-violet-400" />
                      <span>Upcoming Offline Alarms</span>
                    </div>
                    <div className="mt-2 space-y-1">
                      {alarms.map((a) => (
                        <div
                          key={a.id}
                          className="flex items-center justify-between text-xs text-[#D6CEEE]"
                        >
                          <span>Alia Offline Alarm</span>
                          <span className="font-mono-tabular text-violet-300">{a.timeLabel}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShadeOpen(false)}
                className="mx-auto mb-1 h-1.5 w-16 rounded-full bg-[#3A2E5C]"
                aria-label="Close notification shade"
              />
            </div>
          )}
          {/* Siri-Style Floating Glowing Listening Pill (Over Any Screen) */}
          {isCommandWindow && permissions.displayOverApps && !screenLocked && !shadeOpen && (
            <div className="pointer-events-none absolute inset-x-4 bottom-20 z-30 flex items-center gap-3 rounded-full border-2 border-violet-400 bg-[#171128]/95 px-4 py-3 shadow-[0_0_28px_rgba(167,139,250,0.45)]">
              <span className="h-4 w-4 shrink-0 rounded-full bg-violet-400 orb-active-pulse" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-[#F3F0FF]">
                  Alia is listening · {secondsLeft}s
                </p>
                <p className="truncate text-[11px] text-violet-300">
                  Chime + vibrate · Say a command...
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
