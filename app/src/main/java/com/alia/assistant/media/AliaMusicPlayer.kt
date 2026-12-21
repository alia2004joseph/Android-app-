package com.alia.assistant.media

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import com.alia.assistant.intent.MusicTrack
import com.alia.assistant.service.AliaServiceState

enum class PlaybackStatus {
    IDLE,
    PLAYING,
    PAUSED
}

data class MusicPlaybackSnapshot(
    val status: PlaybackStatus = PlaybackStatus.IDLE,
    val currentTitle: String = "",
    val currentArtist: String = "",
    val currentIndex: Int = 0,
    val queueSize: Int = 0
)

object AliaMusicPlayer {
    private var mediaPlayer: MediaPlayer? = null
    private var queue: List<MusicTrack> = emptyList()
    private var currentIndex: Int = 0
    private var audioManager: AudioManager? = null
    private var focusRequest: AudioFocusRequest? = null
    private var pausedForVoiceCommand: Boolean = false

    fun playQueue(context: Context, tracks: List<MusicTrack>, startIndex: Int = 0): String {
        if (tracks.isEmpty()) return "No songs available to play."
        queue = tracks
        currentIndex = startIndex.coerceIn(0, tracks.lastIndex)
        pausedForVoiceCommand = false
        return startCurrentTrack(context.applicationContext)
    }

    fun playSingleUri(context: Context, uriString: String, title: String, artist: String): String {
        val single = MusicTrack(
            id = uriString.hashCode().toLong(),
            title = title,
            artist = artist,
            album = "",
            contentUri = uriString,
            durationMs = 0L
        )
        return playQueue(context, listOf(single), 0)
    }

    private fun startCurrentTrack(appContext: Context): String {
        val track = queue.getOrNull(currentIndex) ?: return "Song not found."
        releasePlayerOnly()
        requestAudioFocus(appContext)

        return runCatching {
            val mp = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                setDataSource(appContext, Uri.parse(track.contentUri))
                setOnCompletionListener {
                    if (queue.size > 1 && currentIndex + 1 < queue.size) {
                        currentIndex++
                        startCurrentTrack(appContext)
                    } else {
                        publishSnapshot(PlaybackStatus.PAUSED)
                    }
                }
                setOnErrorListener { _, _, _ ->
                    publishSnapshot(PlaybackStatus.IDLE)
                    true
                }
                prepare()
                start()
            }
            mediaPlayer = mp
            publishSnapshot(PlaybackStatus.PLAYING)
            "Playing ${track.title} by ${track.artist}"
        }.getOrElse {
            publishSnapshot(PlaybackStatus.IDLE)
            "Could not play ${track.title} on this device."
        }
    }

    fun pause(manual: Boolean = true): String {
        if (manual) pausedForVoiceCommand = false
        val mp = mediaPlayer ?: return "Nothing is playing right now."
        return runCatching {
            if (mp.isPlaying) mp.pause()
            publishSnapshot(PlaybackStatus.PAUSED)
            "Music paused"
        }.getOrElse { "Unable to pause music." }
    }

    fun resume(): String {
        pausedForVoiceCommand = false
        val mp = mediaPlayer ?: return "Nothing is paused right now."
        return runCatching {
            mp.start()
            publishSnapshot(PlaybackStatus.PLAYING)
            val track = queue.getOrNull(currentIndex)
            if (track != null) "Resuming ${track.title}" else "Music resumed"
        }.getOrElse { "Unable to resume music." }
    }

    fun next(context: Context): String {
        if (queue.isEmpty()) return "No song queue is loaded."
        currentIndex = (currentIndex + 1) % queue.size
        pausedForVoiceCommand = false
        return startCurrentTrack(context.applicationContext)
    }

    fun previous(context: Context): String {
        if (queue.isEmpty()) return "No song queue is loaded."
        currentIndex = if (currentIndex - 1 < 0) queue.lastIndex else currentIndex - 1
        pausedForVoiceCommand = false
        return startCurrentTrack(context.applicationContext)
    }

    fun stop(): String {
        pausedForVoiceCommand = false
        releasePlayerOnly()
        abandonAudioFocus()
        queue = emptyList()
        currentIndex = 0
        publishSnapshot(PlaybackStatus.IDLE)
        return "Music stopped"
    }

    fun pauseForVoiceCommand() {
        val mp = mediaPlayer ?: return
        runCatching {
            if (mp.isPlaying) {
                mp.pause()
                pausedForVoiceCommand = true
                publishSnapshot(PlaybackStatus.PAUSED)
            }
        }
    }

    fun resumeAfterVoiceCommandIfPaused() {
        if (!pausedForVoiceCommand) return
        pausedForVoiceCommand = false
        val mp = mediaPlayer ?: return
        runCatching {
            mp.start()
            publishSnapshot(PlaybackStatus.PLAYING)
        }
    }

    fun clearVoicePauseFlag() {
        pausedForVoiceCommand = false
    }

    private fun requestAudioFocus(context: Context) {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        audioManager = am
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attrs)
                .setOnAudioFocusChangeListener { change ->
                    if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                        pause(manual = false)
                    }
                }
                .build()
            focusRequest = req
            am.requestAudioFocus(req)
        }
    }

    private fun abandonAudioFocus() {
        val am = audioManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest?.let { am.abandonAudioFocusRequest(it) }
        }
    }

    private fun releasePlayerOnly() {
        runCatching {
            mediaPlayer?.stop()
            mediaPlayer?.release()
        }
        mediaPlayer = null
    }

    private fun publishSnapshot(status: PlaybackStatus) {
        val track = queue.getOrNull(currentIndex)
        AliaServiceState.updateState {
            it.copy(
                musicSnapshot = MusicPlaybackSnapshot(
                    status = status,
                    currentTitle = track?.title.orEmpty(),
                    currentArtist = track?.artist.orEmpty(),
                    currentIndex = currentIndex,
                    queueSize = queue.size
                )
            )
        }
    }
}
