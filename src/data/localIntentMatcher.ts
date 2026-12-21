import {
  AppAlias,
  ClarificationOption,
  ContactAlias,
  ContactRecord,
  InstalledAppEntry,
  MusicTrack,
  PhoneNumberEntry,
} from '../types/alia';

export type ContactResolutionResult =
  | {
      kind: 'direct';
      contact: ContactRecord;
      phone: PhoneNumberEntry;
      score: number;
      reason: string;
    }
  | {
      kind: 'clarify';
      prompt: string;
      options: ClarificationOption[];
    }
  | { kind: 'none' };

export type AppResolutionResult =
  | {
      kind: 'direct';
      app: InstalledAppEntry;
      score: number;
      reason: string;
    }
  | {
      kind: 'clarify';
      prompt: string;
      options: ClarificationOption[];
    }
  | { kind: 'none' };

export type MusicResolutionResult =
  | { kind: 'direct'; track: MusicTrack; queue: MusicTrack[]; startIndex: number; score: number; reason: string }
  | { kind: 'clarify'; prompt: string; options: ClarificationOption[] }
  | { kind: 'none'; query: string };

export type MusicControlAction = 'pause' | 'resume' | 'next' | 'previous' | 'stop';

export type BrightnessMode = 'up' | 'down' | 'max' | 'min' | 'set';

export type MatchedIntent =
  | { kind: 'flashlight'; enabled: boolean | 'toggle'; intentLabel: string }
  | { kind: 'brightness'; mode: BrightnessMode; percent?: number; intentLabel: string }
  | { kind: 'music_control'; action: MusicControlAction; intentLabel: string }
  | {
      kind: 'play_music';
      query: string;
      targetApp?: string;
      resolution: MusicResolutionResult;
      intentLabel: string;
    }
  | { kind: 'time'; intentLabel: string }
  | { kind: 'date'; intentLabel: string }
  | { kind: 'battery'; intentLabel: string }
  | { kind: 'volume'; action: 'up' | 'down' | 'mute' | 'unmute'; intentLabel: string }
  | { kind: 'timer'; seconds: number; label: string; intentLabel: string }
  | { kind: 'math'; expression: string; result: string; intentLabel: string }
  | { kind: 'teach_alias'; spokenAlias: string; targetName: string; intentLabel: string }
  | { kind: 'teach_app_alias'; spokenAlias: string; targetAppName: string; intentLabel: string }
  | { kind: 'close_app'; intentLabel: string }
  | { kind: 'greeting'; reply: string; intentLabel: string }
  | {
      kind: 'call';
      contactQuery: string;
      resolution: ContactResolutionResult;
      intentLabel: string;
    }
  | {
      kind: 'open_app';
      appName: string;
      packageName: string;
      intentLabel: string;
      resolution?: AppResolutionResult;
      query?: string;
    }
  | { kind: 'set_alarm'; timeLabel: string; hour24: number; minute: number; intentLabel: string }
  | { kind: 'unknown'; rawText: string; intentLabel: string };

export const SIMULATED_MUSIC_LIBRARY: MusicTrack[] = [
  {
    id: 'm1',
    title: 'Kampala Rain',
    artist: 'Eddy Kenzo',
    album: 'Roots',
    uri: 'content://media/external/audio/media/1',
    durationSec: 210,
  },
  {
    id: 'm2',
    title: 'Morning Star',
    artist: 'Sheebah',
    album: 'Queen',
    uri: 'content://media/external/audio/media/2',
    durationSec: 198,
  },
  {
    id: 'm3',
    title: 'City Lights',
    artist: 'Azawi',
    album: 'African Music',
    uri: 'content://media/external/audio/media/3',
    durationSec: 205,
  },
  {
    id: 'm4',
    title: 'City Nights',
    artist: 'Azawi',
    album: 'African Music',
    uri: 'content://media/external/audio/media/4',
    durationSec: 202,
  },
  {
    id: 'm5',
    title: 'Sitya Loss',
    artist: 'Eddy Kenzo',
    album: 'Sitya',
    uri: 'content://media/external/audio/media/5',
    durationSec: 224,
  },
];

export const OFFLINE_CONTACTS: ContactRecord[] = [
  {
    id: 'c1',
    name: 'Mom',
    phones: [{ number: '+256 772 418 902', label: 'Mobile' }],
  },
  {
    id: 'c2',
    name: 'Joseph Kizza',
    phones: [
      { number: '+256 701 222 333', label: 'Mobile' },
      { number: '+256 782 444 555', label: 'Work' },
    ],
  },
  {
    id: 'c3',
    name: 'Joseph Mukasa',
    phones: [{ number: '+256 752 666 777', label: 'Mobile' }],
  },
  {
    id: 'c4',
    name: 'Christopher Wasswa',
    phones: [{ number: '+256 774 888 999', label: 'Mobile' }],
  },
  {
    id: 'c5',
    name: 'Sarah Namukasa',
    phones: [{ number: '+256 704 119 384', label: 'Mobile' }],
  },
  {
    id: 'c6',
    name: 'David Okello',
    phones: [{ number: '+256 782 650 211', label: 'Work' }],
  },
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
    phrase: 'Alia, could you switch on my flashlight?',
    description: 'Also understands "lights on", "I need some light", or "torch on".',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'lights_off',
    phrase: 'Lights off',
    description: 'Also understands "light off", "kill the light", or "torch off".',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'play_local_song',
    phrase: 'Play Kampala',
    description: 'Searches songs saved on your phone offline with built-in Pause / Next / Stop controls.',
    permissionNote: 'Asks READ_MEDIA_AUDIO on first music search',
  },
  {
    id: 'play_music_app',
    phrase: 'Play Eddy Kenzo on Spotify',
    description: 'Hands off search to Spotify, YouTube Music, VLC, Boomplay, or Samsung Music.',
    permissionNote: 'Uses MEDIA_PLAY_FROM_SEARCH (no internet in Alia)',
  },
  {
    id: 'music_controls',
    phrase: 'Pause music',
    description: 'Also understands "resume", "next song", "previous song", and "stop music".',
    permissionNote: 'Built-in offline queue controller',
  },
  {
    id: 'brightness',
    phrase: 'Set brightness to 50 percent',
    description: 'Also understands "increase brightness", "dim screen", "max brightness", or "minimum brightness".',
    permissionNote: 'Asks WRITE_SETTINGS on first brightness command',
  },
  {
    id: 'battery',
    phrase: 'How much battery do I have left?',
    description: 'Reads your battery percentage and charging state offline.',
    permissionNote: 'No extra permission needed',
  },
  {
    id: 'call_joseph',
    phrase: 'Please call Joseph',
    description: 'Asks which Joseph or phone number before dialing when uncertain.',
    permissionNote: 'Asks READ_CONTACTS + CALL_PHONE on first call',
  },
  {
    id: 'teach_alias',
    phrase: 'When I say Chris, I mean Christopher',
    description: 'Saves a persistent local nickname so "Call Chris" dials Christopher.',
    permissionNote: 'Stored strictly on device',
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
    id: 'open_apps',
    phrase: 'Can you open WhatsApp for me?',
    description: 'Scans installed apps with fuzzy/phonetic matching (even "open what\'s up").',
    permissionNote: 'Uses <queries> LAUNCHER (no QUERY_ALL_PACKAGES)',
  },
  {
    id: 'teach_app_alias',
    phrase: 'When I say chats, open WhatsApp',
    description: 'Saves a custom local nickname for any installed app.',
    permissionNote: 'Stored strictly on device',
  },
  {
    id: 'close_app',
    phrase: 'Close app',
    description: 'Also understands "go home", "exit", "minimize", or "close WhatsApp".',
    permissionNote: 'No extra permission needed (ACTION_MAIN + CATEGORY_HOME)',
  },
  {
    id: 'mobile_data_panel',
    phrase: 'Turn on mobile data',
    description: 'Opens the Internet & Data control panel so you can tap the toggle ("turn off data", "control panel").',
    permissionNote: 'No extra permission needed (Settings.Panel)',
  },
  {
    id: 'set_alarm',
    phrase: 'Set alarm for 6:30 AM',
    description: 'Also understands "wake me up at 7" or spoken times.',
    permissionNote: 'Asks SCHEDULE_EXACT_ALARM when setting alarm',
  },
];

export const SIMULATED_INSTALLED_APPS: InstalledAppEntry[] = [
  { packageName: 'com.whatsapp', displayName: 'WhatsApp' },
  { packageName: 'com.whatsapp.w4b', displayName: 'WhatsApp Business' },
  { packageName: 'com.google.android.youtube', displayName: 'YouTube' },
  { packageName: 'org.telegram.messenger', displayName: 'Telegram' },
  { packageName: 'com.zhiliaoapp.musically', displayName: 'TikTok' },
  { packageName: 'com.facebook.katana', displayName: 'Facebook' },
  { packageName: 'com.instagram.android', displayName: 'Instagram' },
  { packageName: 'com.android.chrome', displayName: 'Chrome' },
  { packageName: 'com.mtn.momo', displayName: 'MTN MoMo' },
  { packageName: 'com.mtn.uganda', displayName: 'MTN Uganda' },
  { packageName: 'com.android.camera', displayName: 'Camera' },
  { packageName: 'com.google.android.apps.messaging', displayName: 'Messages' },
  { packageName: 'com.google.android.calculator', displayName: 'Calculator' },
  { packageName: 'com.google.android.apps.photos', displayName: 'Gallery' },
  { packageName: 'com.google.android.apps.youtube.music', displayName: 'Music' },
  { packageName: 'com.android.settings', displayName: 'Settings' },
  { packageName: 'com.android.deskclock', displayName: 'Clock' },
  { packageName: 'com.android.dialer', displayName: 'Phone' },
];

const BUILTIN_APP_ALIASES: Record<string, string> = {
  'what s up': 'whatsapp',
  'whats up': 'whatsapp',
  'what app': 'whatsapp',
  'whats app': 'whatsapp',
  'what stop': 'whatsapp',
  'watts app': 'whatsapp',
  'was up': 'whatsapp',
  'what sap': 'whatsapp',
  watsapp: 'whatsapp',
  'what s app': 'whatsapp',
  'what s up business': 'whatsapp business',
  'whats up business': 'whatsapp business',
  'business whatsapp': 'whatsapp business',
  'whatsapp biz': 'whatsapp business',
  'what app business': 'whatsapp business',
  'you tube': 'youtube',
  'u tube': 'youtube',
  'yu tube': 'youtube',
  'tele gram': 'telegram',
  'tell a gram': 'telegram',
  'tele glam': 'telegram',
  'tick tock': 'tiktok',
  'tik tok': 'tiktok',
  'tick talk': 'tiktok',
  'face book': 'facebook',
  fb: 'facebook',
  'insta gram': 'instagram',
  insta: 'instagram',
  'google chrome': 'chrome',
  'web browser': 'chrome',
  browser: 'chrome',
  setting: 'settings',
  'phone settings': 'settings',
  'system settings': 'settings',
  sms: 'messages',
  'text messages': 'messages',
  texts: 'messages',
  messaging: 'messages',
  calc: 'calculator',
  'math app': 'calculator',
  photos: 'gallery',
  pictures: 'gallery',
  'music player': 'music',
  songs: 'music',
  dialer: 'phone',
  cam: 'camera',
};

const KNOWN_BARE_APP_WORDS = new Set([
  'whatsapp',
  "what's up",
  'whats up',
  'what app',
  'whats app',
  'what stop',
  'watts app',
  'whatsapp business',
  "what's up business",
  'youtube',
  'you tube',
  'telegram',
  'tele gram',
  'tiktok',
  'tick tock',
  'tik tok',
  'facebook',
  'face book',
  'instagram',
  'insta gram',
  'chrome',
  'browser',
  'camera',
  'messages',
  'sms',
  'texts',
  'calculator',
  'gallery',
  'photos',
  'music',
  'wifi',
  'wi-fi',
  'bluetooth',
  'settings',
  'clock',
  'dialer',
  'phone',
]);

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

function normalizeName(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  return 1 - levenshtein(a, b) / maxLen;
}

function phoneticKey(raw: string): string {
  const s = raw
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f')
    .replace(/gh/g, 'g')
    .replace(/ck/g, 'k')
    .replace(/ch/g, 'k')
    .replace(/sh/g, 's')
    .replace(/th/g, 't')
    .replace(/c(?=[ei])/g, 's')
    .replace(/c/g, 'k')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/z/g, 's')
    .replace(/y/g, 'i');

  let out = '';
  let prev = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === prev) continue;
    if (i > 0 && 'aeiouh'.includes(ch)) {
      prev = ch;
      continue;
    }
    out += ch;
    prev = ch;
  }
  return out;
}

export function maskPhoneNumber(number: string): string {
  const clean = number.trim();
  if (clean.length <= 4) return clean;
  const suffix = clean.slice(-3);
  const prefix = clean.startsWith('+') && clean.length >= 7 ? `${clean.slice(0, 4)} ` : '';
  return `${prefix}••• ${suffix}`;
}

export function resolveLocalContact(
  rawQuery: string,
  contacts: ContactRecord[],
  aliases: ContactAlias[],
): ContactResolutionResult {
  const query = normalizeName(rawQuery);
  if (!query || contacts.length === 0) return { kind: 'none' };

  const aliasTargets = aliases
    .map((a) => {
      const aNorm = normalizeName(a.spokenAlias);
      const sim = similarity(query, aNorm);
      if (!aNorm) return null;
      if (aNorm === query || sim >= 0.84) {
        return {
          targetNorm: normalizeName(a.targetName),
          weight: aNorm === query ? 0.99 : 0.9 * sim,
        };
      }
      return null;
    })
    .filter((x): x is { targetNorm: string; weight: number } => x !== null);

  const ranked = contacts
    .map((contact) => {
      const nameNorm = normalizeName(contact.name);
      let score = 0;
      let reason = 'fuzzy';
      const consider = (val: number, why: string) => {
        if (val > score) {
          score = val;
          reason = why;
        }
      };

      for (const alias of aliasTargets) {
        if (nameNorm === alias.targetNorm) {
          consider(alias.weight, 'saved alias');
        } else if (nameNorm.split(' ').includes(alias.targetNorm) || nameNorm.startsWith(alias.targetNorm)) {
          consider(Math.max(0, alias.weight - 0.05), 'saved alias');
        }
      }

      if (query === nameNorm) consider(1.0, 'exact');

      const qTokens = query.split(' ').filter(Boolean);
      const nTokens = nameNorm.split(' ').filter(Boolean);

      if (qTokens.length === 1 && nTokens.includes(qTokens[0])) {
        consider(nTokens[0] === qTokens[0] ? 0.88 : 0.83, 'token match');
      } else if (qTokens.length > 0 && nTokens.length > 0) {
        const hits = qTokens.filter((qt) =>
          nTokens.some((nt) => nt === qt || (qt.length >= 3 && similarity(qt, nt) >= 0.84)),
        ).length;
        if (hits > 0) {
          consider(
            0.68 + (hits / Math.max(qTokens.length, nTokens.length)) * 0.16 + (hits / qTokens.length) * 0.08,
            'token overlap',
          );
        }
      }

      if (nameNorm.startsWith(query) && query.length >= 3) {
        consider(0.84, 'prefix');
      } else if (nameNorm.includes(query) && query.length >= 3) {
        consider(0.75, 'partial');
      }

      const fullSim = similarity(query, nameNorm);
      if (fullSim >= 0.65) consider(fullSim * 0.92, 'fuzzy similarity');
      if (qTokens.length === 1) {
        const tokBest = Math.max(...nTokens.map((nt) => similarity(qTokens[0], nt)));
        if (tokBest >= 0.72) consider(tokBest * 0.86, 'fuzzy token');
      }

      const qPh = phoneticKey(query);
      const nPh = phoneticKey(nameNorm);
      if (qPh && nPh) {
        if (qPh === nPh) {
          consider(0.8, 'phonetic exact');
        } else if (qTokens.length === 1) {
          const qTokPh = phoneticKey(qTokens[0]);
          if (nTokens.some((nt) => levenshtein(qTokPh, phoneticKey(nt)) <= 1)) {
            consider(0.74, 'phonetic token');
          }
        }
      }

      return { contact, score: Math.min(1, score), reason };
    })
    .filter((c) => c.score >= 0.5)
    .sort((a, b) => b.score - a.score);

  if (ranked.length === 0) return { kind: 'none' };

  const top = ranked[0];
  const second = ranked[1];
  const marginOk = !second || top.score - second.score >= 0.14;

  if (top.score >= 0.78 && marginOk) {
    if (top.contact.phones.length <= 1) {
      return {
        kind: 'direct',
        contact: top.contact,
        phone: top.contact.phones[0],
        score: top.score,
        reason: top.reason,
      };
    }
    return {
      kind: 'clarify',
      prompt: `${top.contact.name} has ${top.contact.phones.length} numbers. Which one?`,
      options: top.contact.phones.map((p, idx) => ({
        id: `${top.contact.id}_${idx}`,
        displayName: top.contact.name,
        phoneLabel: p.label,
        maskedNumber: maskPhoneNumber(p.number),
        rawNumber: p.number,
      })),
    };
  }

  const close = ranked.filter((c) => top.score - c.score <= 0.18).slice(0, 3);
  const prompt =
    close.length >= 2
      ? `Did you mean ${close.slice(0, 2).map((c) => c.contact.name).join(' or ')}?`
      : `Did you mean ${top.contact.name}? Say yes or no.`;

  return {
    kind: 'clarify',
    prompt,
    options: close.map((c) => ({
      id: c.contact.id,
      displayName: c.contact.name,
      phoneLabel: c.contact.phones[0].label,
      maskedNumber: maskPhoneNumber(c.contact.phones[0].number),
      rawNumber: c.contact.phones[0].number,
    })),
  };
}

export function resolveLocalApp(
  rawQuery: string,
  apps: InstalledAppEntry[] = SIMULATED_INSTALLED_APPS,
  appAliases: AppAlias[] = [],
): AppResolutionResult {
  const query = normalizeName(rawQuery);
  if (!query || apps.length === 0) return { kind: 'none' };

  const customTargets = appAliases
    .map((a) => {
      const aNorm = normalizeName(a.spokenAlias);
      if (!aNorm) return null;
      const sim = similarity(query, aNorm);
      if (aNorm === query || sim >= 0.84) {
        return {
          targetNorm: normalizeName(a.targetAppName),
          packageName: a.packageName?.trim() ?? '',
          weight: aNorm === query ? 0.99 : 0.92 * sim,
        };
      }
      return null;
    })
    .filter((x): x is { targetNorm: string; packageName: string; weight: number } => x !== null);

  const builtinTargets: Array<{ targetNorm: string; weight: number }> = [];
  if (BUILTIN_APP_ALIASES[query]) {
    builtinTargets.push({ targetNorm: BUILTIN_APP_ALIASES[query], weight: 0.97 });
  } else {
    for (const [spoken, target] of Object.entries(BUILTIN_APP_ALIASES)) {
      if (spoken.length >= 4) {
        const sim = similarity(query, spoken);
        if (sim >= 0.86) builtinTargets.push({ targetNorm: target, weight: 0.91 * sim });
      }
    }
  }

  const ranked = apps
    .map((app) => {
      const appNorm = normalizeName(app.displayName);
      let score = 0;
      let reason = 'fuzzy';
      const consider = (val: number, why: string) => {
        if (val > score) {
          score = val;
          reason = why;
        }
      };

      for (const ct of customTargets) {
        if (ct.packageName && ct.packageName.toLowerCase() === app.packageName.toLowerCase()) {
          consider(ct.weight, 'saved app alias');
        } else if (ct.targetNorm === appNorm) {
          consider(ct.weight, 'saved app alias');
        } else if (ct.targetNorm && appNorm.startsWith(ct.targetNorm)) {
          consider(Math.max(0, ct.weight - 0.16), 'saved app alias');
        }
      }

      for (const bt of builtinTargets) {
        if (appNorm === bt.targetNorm) {
          consider(bt.weight, 'phonetic alias');
        } else if (appNorm.startsWith(bt.targetNorm) || appNorm.includes(bt.targetNorm)) {
          consider(Math.max(0, bt.weight - 0.23), 'phonetic alias partial');
        }
      }

      if (query === appNorm) consider(1.0, 'exact');

      const qTokens = query.split(' ').filter(Boolean);
      const aTokens = appNorm.split(' ').filter(Boolean);

      if (qTokens.length === 1 && aTokens.includes(qTokens[0])) {
        consider(aTokens[0] === qTokens[0] ? 0.8 : 0.75, 'token match');
      } else if (qTokens.length > 0 && aTokens.length > 0) {
        const hits = qTokens.filter((qt) =>
          aTokens.some((at) => at === qt || (qt.length >= 3 && similarity(qt, at) >= 0.84)),
        ).length;
        if (hits > 0) {
          consider(
            0.62 +
              (hits / Math.max(qTokens.length, aTokens.length)) * 0.18 +
              (hits / qTokens.length) * 0.1,
            'token overlap',
          );
        }
      }

      if (appNorm.startsWith(query) && query.length >= 3) consider(0.76, 'prefix');
      else if (appNorm.includes(query) && query.length >= 3) consider(0.68, 'partial');

      const fullSim = similarity(query, appNorm);
      if (fullSim >= 0.68) consider(fullSim * 0.9, 'fuzzy similarity');

      const compactQ = query.replace(/\s+/g, '');
      const compactA = appNorm.replace(/\s+/g, '');
      if (compactQ.length >= 4 && compactA.length >= 4) {
        const cSim = similarity(compactQ, compactA);
        if (cSim >= 0.74) consider(cSim * 0.92, 'compact fuzzy');
      }

      const qPh = phoneticKey(query);
      const aPh = phoneticKey(appNorm);
      if (qPh && aPh) {
        if (qPh === aPh) consider(0.82, 'phonetic exact');
        else if (qPh.length >= 3 && aPh.length >= 3 && levenshtein(qPh, aPh) <= 1) {
          consider(0.74, 'phonetic near');
        }
      }

      return { app, score: Math.min(1, score), reason };
    })
    .filter((c) => c.score >= 0.56)
    .sort((a, b) => b.score - a.score);

  if (ranked.length === 0) return { kind: 'none' };

  const top = ranked[0];
  const second = ranked[1];
  const marginOk = !second || top.score - second.score >= 0.14;

  if (top.score >= 0.78 && marginOk) {
    return {
      kind: 'direct',
      app: top.app,
      score: top.score,
      reason: top.reason,
    };
  }

  const close = ranked.filter((c) => top.score - c.score <= 0.16).slice(0, 3);
  const prompt =
    close.length >= 2
      ? `Did you mean ${close.slice(0, 2).map((c) => c.app.displayName).join(' or ')}?`
      : `Did you mean ${top.app.displayName}?`;

  return {
    kind: 'clarify',
    prompt,
    options: close.map((c) => ({
      id: `app_${c.app.packageName}`,
      displayName: c.app.displayName,
      phoneLabel: 'Installed app',
      maskedNumber: c.app.packageName,
      rawNumber: '',
      packageName: c.app.packageName,
    })),
  };
}

export function resolveLocalMusic(
  rawQuery: string,
  tracks: MusicTrack[] = SIMULATED_MUSIC_LIBRARY,
): MusicResolutionResult {
  const query = normalizeName(rawQuery);
  if (!query || tracks.length === 0) return { kind: 'none', query: rawQuery.trim() };

  const ranked = tracks
    .map((track) => {
      const titleNorm = normalizeName(track.title);
      const artistNorm = normalizeName(track.artist);
      const combinedNorm = `${titleNorm} ${artistNorm}`.trim();
      let score = 0;
      let reason = 'fuzzy';
      const consider = (val: number, why: string) => {
        if (val > score) {
          score = val;
          reason = why;
        }
      };

      if (query === titleNorm) consider(1.0, 'exact title');
      if (query === artistNorm && artistNorm !== 'unknown artist') consider(0.88, 'exact artist');
      if (query === combinedNorm) consider(0.98, 'exact title and artist');
      if (titleNorm.startsWith(query) && query.length >= 3) consider(0.84, 'title prefix');
      else if (titleNorm.includes(query) && query.length >= 3) consider(0.76, 'title match');
      if (artistNorm !== 'unknown artist' && artistNorm.includes(query) && query.length >= 3) {
        consider(0.78, 'artist match');
      }

      const qTokens = query.split(' ').filter(Boolean);
      const tTokens = titleNorm.split(' ').filter(Boolean);
      const cTokens = combinedNorm.split(' ').filter(Boolean);

      if (qTokens.length > 0 && tTokens.length > 0) {
        const titleHits = qTokens.filter((qt) =>
          tTokens.some((tt) => tt === qt || (qt.length >= 3 && similarity(qt, tt) >= 0.84)),
        ).length;
        if (titleHits > 0) {
          consider(
            0.6 + (titleHits / Math.max(qTokens.length, tTokens.length)) * 0.2 + (titleHits / qTokens.length) * 0.14,
            'title tokens',
          );
        }
      }
      if (qTokens.length >= 2 && cTokens.length > 0) {
        const cHits = qTokens.filter((qt) =>
          cTokens.some((ct) => ct === qt || (qt.length >= 3 && similarity(qt, ct) >= 0.84)),
        ).length;
        if (cHits === qTokens.length) consider(0.86, 'title+artist tokens');
      }

      const tSim = similarity(query, titleNorm);
      if (tSim >= 0.68) consider(tSim * 0.92, 'fuzzy title');

      const qPh = phoneticKey(query);
      const tPh = phoneticKey(titleNorm);
      if (qPh && tPh && qPh === tPh) consider(0.8, 'phonetic title');

      return { track, score: Math.min(1, score), reason };
    })
    .filter((item) => item.score >= 0.62)
    .sort((a, b) => b.score - a.score);

  if (ranked.length === 0) return { kind: 'none', query: rawQuery.trim() };

  const top = ranked[0];
  const second = ranked[1];
  const marginOk = !second || top.score - second.score >= 0.14;

  if (top.score >= 0.8 && marginOk) {
    const startIndex = tracks.findIndex((t) => t.id === top.track.id);
    return {
      kind: 'direct',
      track: top.track,
      queue: tracks,
      startIndex: startIndex >= 0 ? startIndex : 0,
      score: top.score,
      reason: top.reason,
    };
  }

  const close = ranked.filter((item) => top.score - item.score <= 0.16).slice(0, 3);
  const prompt =
    close.length >= 2
      ? `Which song did you mean: ${close.slice(0, 2).map((c) => c.track.title).join(' or ')}?`
      : `Did you mean ${top.track.title} by ${top.track.artist}?`;

  return {
    kind: 'clarify',
    prompt,
    options: close.map((c) => ({
      id: `track_${c.track.id}`,
      displayName: c.track.title,
      phoneLabel: `${c.track.artist}${c.track.album ? ` · ${c.track.album}` : ''}`,
      maskedNumber: c.track.album,
      rawNumber: '',
      trackUri: c.track.uri,
    })),
  };
}

export function resolveClarificationText(
  reply: string,
  options: ClarificationOption[],
): { action: 'selected'; option: ClarificationOption } | { action: 'cancelled' } | { action: 'unknown' } {
  const lower = reply.trim().toLowerCase();
  if (!lower) return { action: 'unknown' };
  if (/\b(no|cancel|stop|never mind|abort|wrong)\b/.test(lower)) {
    return { action: 'cancelled' };
  }
  if (options.length === 1 && /\b(yes|yeah|yep|correct|confirm|dial|open|launch|play)\b/.test(lower)) {
    return { action: 'selected', option: options[0] };
  }
  if (/\b(third|3rd|option 3|option three)\b/.test(lower) && options[2]) {
    return { action: 'selected', option: options[2] };
  }
  if (/\b(second|2nd|option 2|option two)\b/.test(lower) && options[1]) {
    return { action: 'selected', option: options[1] };
  }
  if ((/\b(first|1st|option 1|option one)\b/.test(lower) || lower === 'one') && options[0]) {
    return { action: 'selected', option: options[0] };
  }

  const scored = options
    .map((opt) => {
      const labelHit = lower.includes(opt.phoneLabel.toLowerCase()) ? 2 : 0;
      const tokenHits = opt.displayName
        .toLowerCase()
        .split(/\s+/)
        .filter((tok) => tok.length >= 2 && lower.includes(tok)).length;
      return { opt, score: labelHit + tokenHits };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0 && (scored.length === 1 || scored[0].score > scored[1].score)) {
    return { action: 'selected', option: scored[0].opt };
  }
  return { action: 'unknown' };
}

function parseTimeFromSpeech(normalized: string): { timeLabel: string; hour24: number; minute: number } | null {
  const withDigits = normalizeSpokenNumbers(normalized);
  const match =
    withDigits.match(/\b(\d{1,2}):(\d{2})\s*(am|pm|a\.m\.|p\.m\.)?\b/i) ??
    withDigits.match(/\b(\d{1,2})\s+(\d{2})\s*(am|pm|a\.m\.|p\.m\.)?\b/i) ??
    withDigits.match(/\b(\d{1,2})\s*(am|pm|a\.m\.|p\.m\.)?\b/i);

  if (!match) return null;

  const hour = parseInt(match[1], 10);
  const hasMinuteGroup = match.length >= 4 && /^\d{2}$/.test(match[2] ?? '');
  const minute = hasMinuteGroup ? parseInt(match[2], 10) : 0;
  const meridiemRaw = hasMinuteGroup ? match[3] : match[2];
  const meridiem = meridiemRaw?.toLowerCase().replace(/\./g, '') ?? '';

  if (minute < 0 || minute > 59 || hour < 0 || hour > 23) return null;

  let hour24 = hour;
  if (meridiem === 'pm' && hour < 12) hour24 = hour + 12;
  else if (meridiem === 'am' && hour === 12) hour24 = 0;

  const displayPeriod = hour24 >= 12 ? 'PM' : 'AM';
  const displayHour = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const displayMinute = minute.toString().padStart(2, '0');

  return { timeLabel: `${displayHour}:${displayMinute} ${displayPeriod}`, hour24, minute };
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

export function matchLocalIntent(
  rawTranscript: string,
  contacts: ContactRecord[] = OFFLINE_CONTACTS,
  aliases: ContactAlias[] = [],
  appAliases: AppAlias[] = [],
  installedApps: InstalledAppEntry[] = SIMULATED_INSTALLED_APPS,
  musicLibrary: MusicTrack[] = SIMULATED_MUSIC_LIBRARY,
): MatchedIntent {
  const cleanedWake = rawTranscript
    .trim()
    .replace(/^(hey\s+alia|hi\s+alia|ok\s+alia|alia)[,\s]*/i, '')
    .trim();

  if (!cleanedWake) {
    return { kind: 'greeting', reply: 'Yes, I am listening.', intentLabel: 'greeting' };
  }

  const strippedPunct = cleanedWake.replace(/[?!.,;:\s]+$/, '').trim() || cleanedWake;
  const cleaned = strippedPunct
    .replace(/^(could you|can you|would you|will you|please|kindly)\s+/i, '')
    .replace(/\s+(please|for me|right now|now)$/i, '')
    .trim() || strippedPunct;

  const lower = cleaned.toLowerCase();

  // 0a. Teach app alias ("When I say chats, open WhatsApp")
  const appAliasMatch = cleaned.match(
    /^(?:when(?:ever)?\s+i\s+say|if\s+i\s+say)\s+(.+?)\s*,?\s*(?:open|launch|start)\s+(.+)$/i,
  );
  if (appAliasMatch) {
    const spokenAlias = appAliasMatch[1].trim().replace(/^["']|["']$/g, '');
    const targetAppName = appAliasMatch[2].trim().replace(/^["']|["']$/g, '');
    if (spokenAlias && targetAppName) {
      return {
        kind: 'teach_app_alias',
        spokenAlias,
        targetAppName,
        intentLabel: 'teach_app_alias',
      };
    }
  }

  // 0b. Teach contact alias ("When I say Chris, I mean Christopher")
  const aliasMatch = cleaned.match(
    /^(?:when(?:ever)?\s+i\s+say|if\s+i\s+say)\s+(.+?)\s*,?\s*(?:i\s+mean|call|that\s+means|use)\s+(.+)$/i,
  );
  if (aliasMatch) {
    const spokenAlias = aliasMatch[1].trim().replace(/^["']|["']$/g, '');
    const targetName = aliasMatch[2].trim().replace(/^["']|["']$/g, '');
    if (spokenAlias && targetName) {
      return { kind: 'teach_alias', spokenAlias, targetName, intentLabel: 'teach_contact_alias' };
    }
  }

  // 0c. Close app / Go Home (checked BEFORE flashlight "close" rules)
  const mentionsStrictLight = /\b(light|lights|flashlight|flashlights|torch|lamp)\b/.test(lower) || lower.includes('flash light');
  const mentionsDataControl = /\b(mobile\s+data|cellular\s+data|data\s+connection|data\s+settings|internet\s+panel|control\s+panel|internet\s+settings|network\s+settings|data)\b/.test(lower);
  const isCloseAppPhrase =
    !mentionsStrictLight &&
    !mentionsDataControl &&
    (/^(?:go\s+home|go\s+to\s+home|go\s+to\s+(?:the\s+)?home\s+screen|home\s+screen|back\s+to\s+home|take\s+me\s+home|home)$/.test(lower) ||
      /^(?:close|exit|minimize|minimise|leave|quit|dismiss|shut\s+down)\s+(?:this\s+|the\s+|current\s+|my\s+)?(?:app|application|screen|window|.+)$/.test(lower) ||
      lower === 'exit' ||
      lower === 'minimize' ||
      lower === 'minimise' ||
      lower === 'close');
  if (isCloseAppPhrase) {
    return { kind: 'close_app', intentLabel: 'close_app' };
  }

  // 0d. Screen brightness (checked before flashlight/volume)
  if (
    lower.includes('brightness') ||
    lower.includes('dim screen') ||
    lower.includes('dim the screen') ||
    lower.includes('brighter') ||
    lower.includes('darker screen')
  ) {
    if (lower.includes('max brightness') || lower.includes('full brightness') || lower.includes('brightness max')) {
      return { kind: 'brightness', mode: 'max', percent: 100, intentLabel: 'brightness_max' };
    }
    if (lower.includes('min brightness') || lower.includes('minimum brightness') || lower.includes('lowest brightness')) {
      return { kind: 'brightness', mode: 'min', percent: 5, intentLabel: 'brightness_min' };
    }
    const pctMatch = normalizeSpokenNumbers(lower).match(/(\d{1,3})\s*(?:%|percent)?/);
    if (pctMatch && (lower.includes('set') || lower.includes('to ') || lower.includes('%') || lower.includes('percent'))) {
      const clamped = Math.max(5, Math.min(100, parseInt(pctMatch[1], 10)));
      return { kind: 'brightness', mode: 'set', percent: clamped, intentLabel: 'brightness_set' };
    }
    if (
      lower.includes('down') ||
      lower.includes('lower') ||
      lower.includes('decrease') ||
      lower.includes('dim') ||
      lower.includes('reduce') ||
      lower.includes('darker')
    ) {
      return { kind: 'brightness', mode: 'down', intentLabel: 'brightness_down' };
    }
    return { kind: 'brightness', mode: 'up', intentLabel: 'brightness_up' };
  }

  // 0e. Music playback controls & song search
  if (/^(?:pause|pause\s+(?:the\s+)?(?:music|song|track|playback))$/.test(lower)) {
    return { kind: 'music_control', action: 'pause', intentLabel: 'music_pause' };
  }
  if (/^(?:resume|continue|unpause)(?:\s+(?:the\s+)?(?:music|song|track|playback))?$/.test(lower)) {
    return { kind: 'music_control', action: 'resume', intentLabel: 'music_resume' };
  }
  if (/^(?:stop\s+(?:the\s+)?(?:music|song|track|playing|playback)|stop\s+playing)$/.test(lower)) {
    return { kind: 'music_control', action: 'stop', intentLabel: 'music_stop' };
  }
  if (/^(?:next|skip)(?:\s+(?:the\s+)?(?:song|track|music))?$/.test(lower)) {
    return { kind: 'music_control', action: 'next', intentLabel: 'music_next' };
  }
  if (/^(?:previous|prev|last\s+song|previous\s+song|previous\s+track|back\s+song)$/.test(lower)) {
    return { kind: 'music_control', action: 'previous', intentLabel: 'music_previous' };
  }

  const playAppMatch = cleaned.match(
    /^play\s+(.+?)\s+(?:on|in|with|using)\s+(spotify|youtube\s+music|vlc|boomplay|samsung\s+music)$/i,
  );
  if (playAppMatch) {
    const query = playAppMatch[1].replace(/^(?:the\s+song\s+|song\s+|track\s+)/i, '').trim();
    const targetApp = playAppMatch[2].toLowerCase().trim();
    if (query) {
      return {
        kind: 'play_music',
        query,
        targetApp,
        resolution: { kind: 'none', query },
        intentLabel: 'play_music_app',
      };
    }
  }
  const playMatch = cleaned.match(/^play\s+(?:the\s+song\s+|song\s+|track\s+|music\s+)?(.+)$/i);
  if (playMatch) {
    const query = playMatch[1].trim();
    if (query) {
      const resolution = resolveLocalMusic(query, musicLibrary);
      return {
        kind: 'play_music',
        query,
        resolution,
        intentLabel: resolution.kind === 'clarify' ? 'music_clarification' : 'play_music',
      };
    }
  }

  // 1. Lights / Flashlight
  const mentionsLight = mentionsStrictLight || /\bit\b/.test(lower);
  const wantsOn = /\b(turn on|switch on|put on|on|zone|enable|open|need|want|give|shine)\b/.test(lower);
  const wantsOff = /\b(turn off|turn of|switch off|switch of|put off|shut off|off|of|disable|kill|close|stop)\b/.test(lower);

  if (
    (mentionsLight && wantsOff) ||
    lower.includes('lights off') ||
    lower.includes('light off') ||
    lower.includes('lights of') ||
    lower.includes('light of') ||
    lower.includes('torch off')
  ) {
    return { kind: 'flashlight', enabled: false, intentLabel: 'flashlight_off' };
  }
  if (
    (mentionsLight && wantsOn) ||
    lower.includes('lights on') ||
    lower.includes('light on') ||
    lower.includes('light zone') ||
    lower.includes('torch on') ||
    lower.includes('i need some light') ||
    lower.includes('dark here') ||
    lower.includes("can't see")
  ) {
    return { kind: 'flashlight', enabled: true, intentLabel: 'flashlight_on' };
  }
  if (lower === 'flashlight' || lower === 'torch' || lower === 'light' || lower === 'lights') {
    return { kind: 'flashlight', enabled: 'toggle', intentLabel: 'flashlight_toggle' };
  }

  // 2. Time & Date
  if (
    lower.includes('what time') ||
    lower === 'time' ||
    lower.includes('current time') ||
    lower.includes('tell me the time') ||
    lower.includes("what's the time")
  ) {
    return { kind: 'time', intentLabel: 'get_time' };
  }
  if (
    lower.includes('what day') ||
    lower.includes("today's date") ||
    lower.includes('what is the date') ||
    lower.includes('what date') ||
    lower === 'date' ||
    lower === 'today'
  ) {
    return { kind: 'date', intentLabel: 'get_date' };
  }

  // 3. Battery
  if (
    lower.includes('battery') ||
    lower.includes('charge left') ||
    lower.includes('power left') ||
    lower.includes('charging')
  ) {
    return { kind: 'battery', intentLabel: 'get_battery' };
  }

  // 4. Volume & Mute
  if (lower.includes('unmute') || lower.includes('sound on')) {
    return { kind: 'volume', action: 'unmute', intentLabel: 'volume_unmute' };
  }
  if (lower.includes('mute') || lower.includes('silent') || lower.includes('quiet mode')) {
    return { kind: 'volume', action: 'mute', intentLabel: 'volume_mute' };
  }
  if (
    lower.includes('volume up') ||
    lower.includes('louder') ||
    lower.includes('increase volume') ||
    lower.includes('turn up') ||
    lower.includes('raise volume')
  ) {
    return { kind: 'volume', action: 'up', intentLabel: 'volume_up' };
  }
  if (
    lower.includes('volume down') ||
    lower.includes('quieter') ||
    lower.includes('softer') ||
    lower.includes('decrease volume') ||
    lower.includes('lower volume') ||
    lower.includes('turn down')
  ) {
    return { kind: 'volume', action: 'down', intentLabel: 'volume_down' };
  }

  // 5. Timers
  if (lower.includes('timer') || lower.includes('countdown') || lower.includes('remind me in')) {
    const timer = parseTimerSeconds(lower) ?? { seconds: 60, label: '1 minute' };
    return { kind: 'timer', seconds: timer.seconds, label: timer.label, intentLabel: 'set_timer' };
  }

  // 6. Phone calls
  const callMatch = cleaned.match(/^(?:call|dial|phone|ring)\s+(?:my\s+|the\s+)?(.+)$/i);
  if (callMatch) {
    const query = callMatch[1].replace(/\s+(?:please|for me|now)$/i, '').trim();
    if (query) {
      const resolution = resolveLocalContact(query, contacts, aliases);
      return {
        kind: 'call',
        contactQuery: query,
        resolution,
        intentLabel: resolution.kind === 'clarify' ? 'call_clarification' : 'call_contact',
      };
    }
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
      intentLabel: 'set_alarm',
    };
  }

  // 8. System Shortcuts & Dynamic Installed Apps
  if (lower.includes('take a photo') || lower.includes('selfie')) {
    return { kind: 'open_app', appName: 'Camera', packageName: 'android.media.action.IMAGE_CAPTURE', intentLabel: 'open_camera' };
  }
  if (lower === 'wifi' || lower === 'wi-fi' || lower.includes('wifi settings') || lower.includes('wi-fi settings') || lower.includes('open wifi') || lower.includes('open wi-fi')) {
    return { kind: 'open_app', appName: 'Wi-Fi Settings', packageName: 'android.settings.WIFI_SETTINGS', intentLabel: 'open_wifi' };
  }
  if (mentionsDataControl || lower === 'internet' || lower === 'mobile network' || lower === 'cellular') {
    return {
      kind: 'open_app',
      appName: 'Internet & Data Panel',
      packageName: 'android.settings.panel.action.INTERNET_CONNECTIVITY',
      intentLabel: 'open_mobile_data_panel',
    };
  }
  if (lower === 'bluetooth' || lower.includes('bluetooth settings') || lower.includes('open bluetooth')) {
    return { kind: 'open_app', appName: 'Bluetooth Settings', packageName: 'android.settings.BLUETOOTH_SETTINGS', intentLabel: 'open_bluetooth' };
  }
  if (lower === 'settings' || lower === 'open settings' || lower === 'phone settings' || lower === 'system settings') {
    return { kind: 'open_app', appName: 'Settings', packageName: 'android.settings.SETTINGS', intentLabel: 'open_settings' };
  }

  const buildOpenAppIntent = (query: string): MatchedIntent => {
    const qLower = query.toLowerCase();
    if (qLower === 'wifi' || qLower === 'wi-fi') {
      return { kind: 'open_app', appName: 'Wi-Fi Settings', packageName: 'android.settings.WIFI_SETTINGS', intentLabel: 'open_wifi' };
    }
    if (qLower === 'bluetooth') {
      return { kind: 'open_app', appName: 'Bluetooth Settings', packageName: 'android.settings.BLUETOOTH_SETTINGS', intentLabel: 'open_bluetooth' };
    }
    if (qLower === 'settings') {
      return { kind: 'open_app', appName: 'Settings', packageName: 'android.settings.SETTINGS', intentLabel: 'open_settings' };
    }
    const resolution = resolveLocalApp(query, installedApps, appAliases);
    if (resolution.kind === 'direct') {
      const slug = resolution.app.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      return {
        kind: 'open_app',
        appName: resolution.app.displayName,
        packageName: resolution.app.packageName,
        intentLabel: `open_${slug}`,
        resolution,
        query,
      };
    }
    return {
      kind: 'open_app',
      appName: query,
      packageName: '',
      intentLabel: resolution.kind === 'clarify' ? 'app_clarification' : 'open_app',
      resolution,
      query,
    };
  };

  const openAppMatch = cleaned.match(/^(?:open|launch|start)\s+(?:the\s+|my\s+)?(.+)$/i);
  if (openAppMatch) {
    const rawAppQuery = openAppMatch[1].replace(/\s+(?:please|for me|now)$/i, '').trim();
    const rawLower = rawAppQuery.toLowerCase();
    const appQuery =
      KNOWN_BARE_APP_WORDS.has(rawLower) || BUILTIN_APP_ALIASES[rawLower]
        ? rawAppQuery
        : rawAppQuery.replace(/\s+app$/i, '').trim();
    if (appQuery) {
      return buildOpenAppIntent(appQuery);
    }
  }

  if (KNOWN_BARE_APP_WORDS.has(lower)) {
    return buildOpenAppIntent(cleaned);
  }

  // 9. Offline Quick Math
  const math = trySolveOfflineMath(lower);
  if (math) {
    return { kind: 'math', expression: math.expression, result: math.result, intentLabel: 'offline_math' };
  }

  // 10. Conversational
  if (/^(hi|hello|hey|good morning|good afternoon|good evening)\b/.test(lower)) {
    return {
      kind: 'greeting',
      reply: 'Hi! Try "Lights on", "Battery level", "Set timer for 5 minutes", or "Call Mom".',
      intentLabel: 'greeting',
    };
  }
  if (lower.includes('how are you')) {
    return { kind: 'greeting', reply: 'Running 100% offline and ready to help.', intentLabel: 'greeting' };
  }
  if (lower.includes('thank')) {
    return { kind: 'greeting', reply: "You're welcome!", intentLabel: 'greeting' };
  }
  if (lower.includes('who are you') || lower.includes('what can you do') || lower === 'help') {
    return {
      kind: 'greeting',
      reply: 'I am Alia, your offline assistant. Ask for lights on/off, time, date, battery, timers, alarms, volume, math, calls, or apps.',
      intentLabel: 'greeting',
    };
  }

  return { kind: 'unknown', rawText: cleaned || rawTranscript, intentLabel: 'unknown' };
}
