import { ContactRecord } from '../types/alia';

export type MatchedIntent =
  | { kind: 'flashlight'; enabled: boolean }
  | { kind: 'time' }
  | { kind: 'call'; contactQuery: string; contact?: ContactRecord }
  | { kind: 'open_app'; appName: 'WhatsApp' | 'YouTube' | 'Camera'; packageName: string }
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
    id: 'torch_on',
    phrase: 'Turn on flashlight',
    description: 'Turns on rear camera torch using CameraManager without CAMERA permission.',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'torch_off',
    phrase: 'Turn off flashlight',
    description: 'Turns off rear camera torch immediately offline.',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'time',
    phrase: 'What time is it',
    description: 'Reads local device clock and speaks the current time offline.',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'call_mom',
    phrase: 'Call Mom',
    description: 'Searches local ContactsContract and places call via ACTION_CALL.',
    permissionNote: 'Asks READ_CONTACTS + CALL_PHONE on first call',
  },
  {
    id: 'open_whatsapp',
    phrase: 'Open WhatsApp',
    description: 'Launches com.whatsapp via PackageManager (<queries> declared).',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'open_youtube',
    phrase: 'Open YouTube',
    description: 'Launches com.google.android.youtube via PackageManager.',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'open_camera',
    phrase: 'Open Camera',
    description: 'Opens device camera app using MediaStore.ACTION_IMAGE_CAPTURE.',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'set_alarm',
    phrase: 'Set alarm for 6:30 AM',
    description: 'Sets an offline alarm for the spoken hour and minute.',
    permissionNote: 'Asks SCHEDULE_EXACT_ALARM when setting alarm',
  },
];

function parseTimeFromSpeech(normalized: string): { timeLabel: string; hour24: number; minute: number } | null {
  const match = normalized.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/i);
  if (!match) {
    return null;
  }

  let hour = parseInt(match[1], 10);
  const minute = match[2] ? parseInt(match[2], 10) : 0;
  const meridiem = match[3]?.toLowerCase().replace(/\./g, '') ?? '';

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

/**
 * Deterministic 100% offline intent matcher mirroring Kotlin LocalIntentMatcher.kt.
 * No cloud NLP, no Gemini API, no external network calls.
 */
export function matchLocalIntent(
  rawTranscript: string,
  contacts: ContactRecord[] = OFFLINE_CONTACTS,
): MatchedIntent {
  const cleaned = rawTranscript
    .trim()
    .replace(/^(hey\s+alia|alia)[,\s]*/i, '')
    .trim();
  const lower = cleaned.toLowerCase();

  if (
    lower.includes('turn on') &&
    (lower.includes('flashlight') || lower.includes('torch') || lower.includes('light'))
  ) {
    return { kind: 'flashlight', enabled: true };
  }

  if (
    (lower.includes('turn off') || lower.includes('switch off')) &&
    (lower.includes('flashlight') || lower.includes('torch') || lower.includes('light'))
  ) {
    return { kind: 'flashlight', enabled: false };
  }

  if (
    lower.includes('what time') ||
    lower === 'time' ||
    lower.includes('current time') ||
    lower.includes('tell me the time')
  ) {
    return { kind: 'time' };
  }

  if (lower.startsWith('call ') || lower.startsWith('dial ') || lower.startsWith('phone ')) {
    const query = cleaned.replace(/^(call|dial|phone)\s+/i, '').trim();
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

  if (lower.includes('open whatsapp') || lower === 'whatsapp') {
    return { kind: 'open_app', appName: 'WhatsApp', packageName: 'com.whatsapp' };
  }

  if (lower.includes('open youtube') || lower === 'youtube') {
    return { kind: 'open_app', appName: 'YouTube', packageName: 'com.google.android.youtube' };
  }

  if (lower.includes('open camera') || lower === 'camera') {
    return { kind: 'open_app', appName: 'Camera', packageName: 'android.media.action.IMAGE_CAPTURE' };
  }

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

  return { kind: 'unknown', rawText: cleaned || rawTranscript };
}
