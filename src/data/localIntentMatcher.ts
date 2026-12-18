import { ContactRecord } from '../types/alia';

export type MatchedIntent =
  | { kind: 'flashlight'; enabled: boolean | 'toggle' }
  | { kind: 'time' }
  | { kind: 'date' }
  | { kind: 'battery' }
  | { kind: 'volume'; action: 'up' | 'down' | 'mute' | 'unmute' }
  | { kind: 'timer'; seconds: number; label: string }
  | { kind: 'math'; expression: string; result: string }
  | { kind: 'greeting'; reply: string }
  | { kind: 'call'; contactQuery: string; contact?: ContactRecord }
  | { kind: 'open_app'; appName: string; packageName: string }
  | { kind: 'set_alarm'; timeLabel: string; hour24: number; minute: number }
  | { kind: 'unknown'; rawText: string };

export const OFFLINE_CONTACTS: ContactRecord[] = [
  { id: 'c1', name: 'Mom', phone: '+256 772 418 902', label: 'Family' },
  { id: 'c2', name: 'Sarah Namukasa', phone: '+256 704 119 384', label: 'Mobile' },
  { id: 'c3', name: 'David Okello', phone: '+256 782 650 211', label: 'Work' },
  { id: 'c4', name: 'Bosco Ssemakula', phone: '+256 756 903 441', label: 'Friend' },
  { id: 'c5', name: 'Kampala Clinic', phone: '+256 414 250 119', label: 'Clinic' },
];

export interface CommandDefinition {
  id: string;
  phrase: string;
  description: string;
  permissionNote: string;
}

export const SUPPORTED_COMMANDS: CommandDefinition[] = [
  {
    id: 'lights_on',
    phrase: 'Lights on',
    description: 'Also understands "light on", "turn on flashlight", or "it is dark".',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'lights_off',
    phrase: 'Lights off',
    description: 'Also understands "light off", "kill the light", or "torch off".',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'time',
    phrase: 'What time is it',
    description: 'Speaks the local phone time offline.',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'date',
    phrase: 'What day is today',
    description: 'Speaks the current day and date offline.',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'battery',
    phrase: 'Battery level',
    description: 'Reads your battery percentage and charging state offline.',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'timer',
    phrase: 'Set timer for 5 minutes',
    description: 'Starts a countdown timer in the Clock app (seconds, minutes, or hours).',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'volume',
    phrase: 'Volume up',
    description: 'Also understands "louder", "volume down", "quieter", "mute", and "unmute".',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'math',
    phrase: 'What is 25 plus 17',
    description: 'Calculates arithmetic offline (plus, minus, times, divided by).',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'call_mom',
    phrase: 'Call Mom',
    description: 'Also understands "phone", "dial", or "ring" + contact name.',
    permissionNote: 'Asks READ_CONTACTS + CALL_PHONE on first call',
  },
  {
    id: 'open_apps',
    phrase: 'Open WhatsApp',
    description: 'Also opens YouTube, Camera, Messages, Calculator, Settings, Wi-Fi, or Bluetooth.',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'set_alarm',
    phrase: 'Set alarm for 6:30 AM',
    description: 'Also understands "wake me up at 7" or spoken times like "six thirty".',
    permissionNote: 'Asks SCHEDULE_EXACT_ALARM when setting alarm',
  },
];

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  a: 1,
  an: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

function normalizeSpokenNumbers(input: string): string {
  const tokens = input.toLowerCase().split(/\s+/);
  const out: string[] = [];
  let i = 0;

  while (i < tokens.length) {
    const t = tokens[i];
    if (t in NUMBER_WORDS && t !== 'a' && t !== 'an') {
      let val = NUMBER_WORDS[t];
      if (val >= 20 && i + 1 < tokens.length && tokens[i + 1] in NUMBER_WORDS) {
        const next = NUMBER_WORDS[tokens[i + 1]];
        if (next > 0 && next < 10) {
          val += next;
          i++;
        }
      }
      out.push(String(val));
    } else {
      out.push(t);
    }
    i++;
  }
  return out.join(' ');
}

function parseTimeFromSpeech(normalized: string): { timeLabel: string; hour24: number; minute: number } | null {
  const withDigits = normalizeSpokenNumbers(normalized);
  const match =
    withDigits.match(/\b(\d{1,2}):(\d{2})\s*(am|pm|a\.m\.|p\.m\.)?\b/i) ??
    withDigits.match(/\b(\d{1,2})\s+(\d{2})\s*(am|pm|a\.m\.|p\.m\.)?\b/i) ??
    withDigits.match(/\b(\d{1,2})\s*(am|pm|a\.m\.|p\.m\.)?\b/i);

  if (!match) {
    return null;
  }

  const hour = parseInt(match[1], 10);
  const hasMinuteGroup = match.length >= 4 && /^\d{2}$/.test(match[2] ?? '');
  const minute = hasMinuteGroup ? parseInt(match[2], 10) : 0;
  const meridiemRaw = hasMinuteGroup ? match[3] : match[2];
  const meridiem = meridiemRaw?.toLowerCase().replace(/\./g, '') ?? '';

  if (minute < 0 || minute > 59 || hour < 0 || hour > 23) {
    return null;
  }

  let hour24 = hour;
  if (meridiem === 'pm' && hour < 12) {
    hour24 = hour + 12;
  } else if (meridiem === 'am' && hour === 12) {
    hour24 = 0;
  }

  const displayPeriod = hour24 >= 12 ? 'PM' : 'AM';
  const displayHour = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const displayMinute = minute.toString().padStart(2, '0');

  return {
    timeLabel: `${displayHour}:${displayMinute} ${displayPeriod}`,
    hour24,
    minute,
  };
}

function parseTimerSeconds(lower: string): { seconds: number; label: string } | null {
  const withDigits = normalizeSpokenNumbers(lower);
  const match = withDigits.match(/\b(\d+)\s*(hour|hours|hr|hrs|minute|minutes|min|mins|second|seconds|sec|secs)\b/i);
  if (match) {
    const qty = Math.max(1, parseInt(match[1], 10));
    const unit = match[2].toLowerCase();
    if (unit.startsWith('hour') || unit.startsWith('hr')) {
      return { seconds: qty * 3600, label: `${qty} hour${qty > 1 ? 's' : ''}` };
    }
    if (unit.startsWith('min')) {
      return { seconds: qty * 60, label: `${qty} minute${qty > 1 ? 's' : ''}` };
    }
    return { seconds: qty, label: `${qty} second${qty > 1 ? 's' : ''}` };
  }
  if (lower.includes('half a minute')) {
    return { seconds: 30, label: '30 seconds' };
  }
  return null;
}

function trySolveOfflineMath(lower: string): { expression: string; result: string } | null {
  const normalized = normalizeSpokenNumbers(lower)
    .replace(/\bplus\b|\badd\b/g, '+')
    .replace(/\bminus\b|\bsubtract\b/g, '-')
    .replace(/\btimes\b|\bmultiplied by\b|\bx\b/g, '*')
    .replace(/\bdivided by\b|\bover\b/g, '/');

  const match = normalized.match(/(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)/);
  if (!match) return null;

  const a = parseFloat(match[1]);
  const op = match[2];
  const b = parseFloat(match[3]);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;

  let ans: number;
  if (op === '+') ans = a + b;
  else if (op === '-') ans = a - b;
  else if (op === '*') ans = a * b;
  else {
    if (b === 0) return { expression: `${a} / ${b}`, result: 'Cannot divide by zero' };
    ans = a / b;
  }

  const formatted = Number.isInteger(ans) ? String(ans) : Number(ans.toFixed(2)).toString();
  return { expression: `${a} ${op} ${b}`, result: formatted };
}

/**
 * Flexible 100% offline intent matcher mirroring Kotlin LocalIntentMatcher.kt.
 * No cloud NLP, no Gemini API, no external network calls.
 */
export function matchLocalIntent(
  rawTranscript: string,
  contacts: ContactRecord[] = OFFLINE_CONTACTS,
): MatchedIntent {
  const cleaned = rawTranscript
    .trim()
    .replace(/^(hey\s+alia|hi\s+alia|ok\s+alia|alia)[,\s]*/i, '')
    .trim();
  const lower = cleaned.toLowerCase();

  if (!lower) {
    return { kind: 'greeting', reply: 'Yes, I am listening.' };
  }

  // 1. Lights / Flashlight / Torch (supports "lights on", "lights off", "lights of", "turn it on/off", "dark here")
  const mentionsLight = /\b(light|lights|flashlight|torch|lamp|it)\b/.test(lower);
  const wantsOn = /\b(turn on|switch on|put on|on|zone|enable|open|need|shine)\b/.test(lower);
  const wantsOff = /\b(turn off|turn of|switch off|switch of|put off|shut off|off|of|disable|kill|close|stop)\b/.test(lower);

  if (
    (mentionsLight && wantsOff) ||
    lower.includes('lights off') ||
    lower.includes('light off') ||
    lower.includes('lights of') ||
    lower.includes('light of') ||
    lower.includes('torch off')
  ) {
    return { kind: 'flashlight', enabled: false };
  }

  if (
    (mentionsLight && wantsOn) ||
    lower.includes('lights on') ||
    lower.includes('light on') ||
    lower.includes('light zone') ||
    lower.includes('torch on') ||
    lower.includes('dark here') ||
    lower.includes('dark in here') ||
    lower.includes("can't see")
  ) {
    return { kind: 'flashlight', enabled: true };
  }

  if (lower === 'flashlight' || lower === 'torch' || lower === 'light' || lower === 'lights') {
    return { kind: 'flashlight', enabled: 'toggle' };
  }

  // 2. Time & Date
  if (
    lower.includes('what time') ||
    lower === 'time' ||
    lower.includes('current time') ||
    lower.includes('tell me the time') ||
    lower.includes("what's the time")
  ) {
    return { kind: 'time' };
  }

  if (
    lower.includes('what day') ||
    lower.includes("today's date") ||
    lower.includes('what is the date') ||
    lower.includes('what date') ||
    lower === 'date' ||
    lower === 'today'
  ) {
    return { kind: 'date' };
  }

  // 3. Battery
  if (
    lower.includes('battery') ||
    lower.includes('charge left') ||
    lower.includes('power left') ||
    lower.includes('charging')
  ) {
    return { kind: 'battery' };
  }

  // 4. Volume & Mute
  if (lower.includes('unmute') || lower.includes('sound on')) {
    return { kind: 'volume', action: 'unmute' };
  }
  if (lower.includes('mute') || lower.includes('silent') || lower.includes('quiet mode')) {
    return { kind: 'volume', action: 'mute' };
  }
  if (
    lower.includes('volume up') ||
    lower.includes('louder') ||
    lower.includes('increase volume') ||
    lower.includes('turn up') ||
    lower.includes('raise volume')
  ) {
    return { kind: 'volume', action: 'up' };
  }
  if (
    lower.includes('volume down') ||
    lower.includes('quieter') ||
    lower.includes('softer') ||
    lower.includes('decrease volume') ||
    lower.includes('lower volume') ||
    lower.includes('turn down')
  ) {
    return { kind: 'volume', action: 'down' };
  }

  // 5. Timers
  if (lower.includes('timer') || lower.includes('countdown') || lower.includes('remind me in')) {
    const timer = parseTimerSeconds(lower) ?? { seconds: 60, label: '1 minute' };
    return { kind: 'timer', seconds: timer.seconds, label: timer.label };
  }

  // 6. Phone calls
  if (/^(please\s+)?(call|dial|phone|ring)\s+/.test(lower)) {
    const query = cleaned
      .replace(/^(please\s+)?(call|dial|phone|ring)\s+(my\s+|the\s+)?/i, '')
      .trim();
    const matchedContact = contacts.find(
      (c) =>
        c.name.toLowerCase() === query.toLowerCase() ||
        c.name.toLowerCase().includes(query.toLowerCase()) ||
        c.label.toLowerCase() === query.toLowerCase(),
    );
    return {
      kind: 'call',
      contactQuery: query || 'Unknown',
      contact: matchedContact,
    };
  }

  // 7. Alarms
  if (lower.includes('alarm') || lower.includes('wake me')) {
    const parsed = parseTimeFromSpeech(lower) ?? {
      timeLabel: '7:00 AM',
      hour24: 7,
      minute: 0,
    };
    return {
      kind: 'set_alarm',
      timeLabel: parsed.timeLabel,
      hour24: parsed.hour24,
      minute: parsed.minute,
    };
  }

  // 8. Apps & Quick Settings
  if (lower.includes('whatsapp')) {
    return { kind: 'open_app', appName: 'WhatsApp', packageName: 'com.whatsapp' };
  }
  if (lower.includes('youtube')) {
    return { kind: 'open_app', appName: 'YouTube', packageName: 'com.google.android.youtube' };
  }
  if (lower.includes('camera') || lower.includes('take a photo') || lower.includes('selfie')) {
    return { kind: 'open_app', appName: 'Camera', packageName: 'android.media.action.IMAGE_CAPTURE' };
  }
  if (lower.includes('message') || lower.includes('sms') || lower.includes('texts')) {
    return { kind: 'open_app', appName: 'Messages', packageName: 'android.intent.category.APP_MESSAGING' };
  }
  if (lower.includes('calculator')) {
    return { kind: 'open_app', appName: 'Calculator', packageName: 'android.intent.category.APP_CALCULATOR' };
  }
  if (lower.includes('wifi') || lower.includes('wi-fi')) {
    return { kind: 'open_app', appName: 'Wi-Fi Settings', packageName: 'android.settings.WIFI_SETTINGS' };
  }
  if (lower.includes('bluetooth')) {
    return { kind: 'open_app', appName: 'Bluetooth Settings', packageName: 'android.settings.BLUETOOTH_SETTINGS' };
  }
  if (lower.includes('settings')) {
    return { kind: 'open_app', appName: 'Settings', packageName: 'android.settings.SETTINGS' };
  }
  if (lower.includes('clock')) {
    return { kind: 'open_app', appName: 'Clock', packageName: 'android.intent.action.SHOW_ALARMS' };
  }
  if (lower.includes('music')) {
    return { kind: 'open_app', appName: 'Music', packageName: 'android.intent.category.APP_MUSIC' };
  }
  if (lower.includes('gallery') || lower.includes('photos')) {
    return { kind: 'open_app', appName: 'Gallery', packageName: 'android.intent.category.APP_GALLERY' };
  }

  // 9. Offline Quick Math
  const math = trySolveOfflineMath(lower);
  if (math) {
    return { kind: 'math', expression: math.expression, result: math.result };
  }

  // 10. Friendly conversational phrases
  if (/^(hi|hello|hey|good morning|good afternoon|good evening)\b/.test(lower)) {
    return { kind: 'greeting', reply: 'Hi! Try "Lights on", "Battery level", "Set timer for 5 minutes", or "Call Mom".' };
  }
  if (lower.includes('how are you')) {
    return { kind: 'greeting', reply: 'Running 100% offline and ready to help.' };
  }
  if (lower.includes('thank')) {
    return { kind: 'greeting', reply: "You're welcome!" };
  }
  if (lower.includes('who are you') || lower.includes('what can you do') || lower === 'help') {
    return {
      kind: 'greeting',
      reply: 'I am Alia, your offline assistant. Ask for lights on/off, time, date, battery, timers, alarms, volume, math, calls, or apps.',
    };
  }

  return { kind: 'unknown', rawText: cleaned || rawTranscript };
}
