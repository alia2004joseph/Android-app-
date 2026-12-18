import { AndroidProjectFile } from '../types/alia';
import { MANIFEST_AND_BUILD_FILES } from './android/manifestAndBuildFiles';
import { VOICE_ENGINE_FILES } from './android/voiceEngineFiles';
import { INTENT_AND_CONTACT_FILES } from './android/intentAndContactFiles';
import { UI_AND_TEST_FILES } from './android/uiAndTestFiles';

export const ANDROID_PROJECT_FILES: AndroidProjectFile[] = [
  ...MANIFEST_AND_BUILD_FILES.slice(0, 1), // AndroidManifest.xml first
  ...UI_AND_TEST_FILES,
  ...INTENT_AND_CONTACT_FILES,
  ...VOICE_ENGINE_FILES,
  ...MANIFEST_AND_BUILD_FILES.slice(1),
];
