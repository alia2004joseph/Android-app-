package com.alia.assistant.voice

import ai.picovoice.porcupine.PorcupineException
import ai.picovoice.porcupine.PorcupineManager
import ai.picovoice.porcupine.PorcupineManagerCallback
import android.content.Context
import android.util.Log
import com.alia.assistant.BuildConfig

/**
 * Low-CPU wake-word engine for "Hey Alia" backed by Picovoice Porcupine.
 *
 * SETUP TO ACTIVATE ON DEVICE:
 * 1. Train/download "Hey Alia" keyword from Picovoice Console -> hey_alia_android.ppn
 * 2. Place it at: app/src/main/assets/hey_alia_android.ppn
 * 3. Add PICOVOICE_ACCESS_KEY=your_key to local.properties
 *
 * NOTE ON ZERO-INTERNET MANIFEST:
 * Because AndroidManifest.xml removes android.permission.INTERNET, standard free-tier
 * Picovoice AccessKeys that require periodic online license validation will throw
 * PorcupineActivationException if offline-only licensing is not enabled. In that case
 * WakeWordEngine catches the exception safely so the app continues working via "Test Alia".
 */
class WakeWordEngine(
    private val context: Context,
    private val onWakeWordTriggered: () -> Unit
) {
    private var porcupineManager: PorcupineManager? = null

    fun start() {
        val accessKey = BuildConfig.PICOVOICE_ACCESS_KEY
        if (accessKey.isBlank() || accessKey == "MISSING_KEY") {
            Log.i(TAG, "Porcupine AccessKey not set in local.properties; tap 'Test Alia' to test.")
            return
        }

        try {
            if (porcupineManager == null) {
                val callback = PorcupineManagerCallback { keywordIndex ->
                    if (keywordIndex == 0) {
                        onWakeWordTriggered()
                    }
                }

                porcupineManager = PorcupineManager.Builder()
                    .setAccessKey(accessKey)
                    .setKeywordPath("hey_alia_android.ppn")
                    .setSensitivity(0.65f)
                    .build(context, callback)
            }
            porcupineManager?.start()
        } catch (e: PorcupineException) {
            // Fails gracefully without crashing service if .ppn asset or offline license is absent
            Log.w(TAG, "Porcupine standby unavailable (${e.message}). Manual Test Alia remains active.")
        }
    }

    fun stop() {
        try {
            porcupineManager?.stop()
        } catch (e: PorcupineException) {
            Log.w(TAG, "Failed stopping Porcupine cleanly: ${e.message}")
        }
    }

    fun release() {
        try {
            porcupineManager?.stop()
            porcupineManager?.delete()
        } catch (e: PorcupineException) {
            Log.w(TAG, "Failed deleting Porcupine: ${e.message}")
        } finally {
            porcupineManager = null
        }
    }

    companion object {
        private const val TAG = "WakeWordEngine"
    }
}
