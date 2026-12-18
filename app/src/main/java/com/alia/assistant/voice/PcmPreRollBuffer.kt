package com.alia.assistant.voice

/**
 * Fixed-capacity circular PCM sample buffer (default 24,000 samples = 1.5s @ 16 kHz).
 * Audio stays strictly in RAM and wraps around safely without heap churn.
 */
class PcmPreRollBuffer(val capacitySamples: Int = 24_000) {

    init {
        require(capacitySamples > 0) { "capacitySamples must be positive" }
    }

    private val ring = ShortArray(capacitySamples)
    private var totalWritten: Long = 0L
    private var writePos: Int = 0

    @Synchronized
    fun currentCursor(): Long = totalWritten

    @Synchronized
    fun append(samples: ShortArray, count: Int = samples.size) {
        val n = count.coerceIn(0, samples.size)
        for (i in 0 until n) {
            ring[writePos] = samples[i]
            writePos++
            if (writePos == capacitySamples) {
                writePos = 0
            }
            totalWritten++
        }
    }

    /**
     * Extracts buffered PCM samples recorded from [startCursor] up to now in chronological order.
     */
    @Synchronized
    fun extractSince(startCursor: Long): ShortArray {
        val earliest = maxOf(0L, totalWritten - capacitySamples.toLong())
        val from = maxOf(startCursor, earliest)
        val available = (totalWritten - from).toInt()
        if (available <= 0) return ShortArray(0)

        val out = ShortArray(available)
        // Oldest valid sample sits at writePos when totalWritten >= capacitySamples, or 0 otherwise.
        val bufferOriginPos = if (totalWritten >= capacitySamples) writePos else 0
        val offsetFromEarliest = (from - earliest).toInt()
        var readIdx = (bufferOriginPos + offsetFromEarliest) % capacitySamples

        for (i in 0 until available) {
            out[i] = ring[readIdx]
            readIdx++
            if (readIdx == capacitySamples) {
                readIdx = 0
            }
        }
        return out
    }

    @Synchronized
    fun clear() {
        totalWritten = 0L
        writePos = 0
    }
}
