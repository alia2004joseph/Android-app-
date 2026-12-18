package com.alia.assistant.ui

import android.animation.ObjectAnimator
import android.animation.PropertyValuesHolder
import android.animation.ValueAnimator
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import com.alia.assistant.MainActivity

/**
 * Displays a sleek, glowing violet listening pill over any app when "Hey Alia"
 * is detected (if the user enabled "Display over other apps" in Settings).
 */
class SiriListeningOverlay(private val context: Context) {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private var rootView: LinearLayout? = null
    private var orbView: View? = null
    private var titleView: TextView? = null
    private var subtitleView: TextView? = null
    private var pulseAnimator: ObjectAnimator? = null
    private val autoDismissRunnable = Runnable { dismissInternal() }

    fun showListening(secondsLeft: Int, partialText: String) {
        mainHandler.post {
            mainHandler.removeCallbacks(autoDismissRunnable)
            if (!Settings.canDrawOverlays(context)) return@post
            ensureViewAdded()
            titleView?.text = "Alia is listening · ${secondsLeft}s"
            subtitleView?.text = partialText
        }
    }

    fun updateListening(secondsLeft: Int, partialText: String) {
        mainHandler.post {
            if (rootView == null) return@post
            titleView?.text = "Alia is listening · ${secondsLeft}s"
            subtitleView?.text = partialText
        }
    }

    fun showResult(heard: String, reply: String) {
        mainHandler.post {
            mainHandler.removeCallbacks(autoDismissRunnable)
            if (rootView == null) return@post
            titleView?.text = heard
            subtitleView?.text = reply
            mainHandler.postDelayed(autoDismissRunnable, 2200L)
        }
    }

    fun dismiss() {
        mainHandler.post {
            mainHandler.removeCallbacks(autoDismissRunnable)
            dismissInternal()
        }
    }

    private fun ensureViewAdded() {
        if (rootView != null) return

        val container = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(18), dp(14), dp(18), dp(14))
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(28).toFloat()
                setColor(Color.parseColor("#F2171128"))
                setStroke(dp(2), Color.parseColor("#A78BFA"))
            }
            elevation = dp(16).toFloat()
            setOnClickListener {
                runCatching {
                    val intent = Intent(context, MainActivity::class.java).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    }
                    context.startActivity(intent)
                }
            }
        }

        val orb = View(context).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#A78BFA"))
            }
        }
        val orbParams = LinearLayout.LayoutParams(dp(20), dp(20)).apply {
            marginEnd = dp(14)
        }
        container.addView(orb, orbParams)

        val textStack = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
        }
        val title = TextView(context).apply {
            setTextColor(Color.parseColor("#F3F0FF"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }
        val subtitle = TextView(context).apply {
            setTextColor(Color.parseColor("#C4B5FD"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
        }
        textStack.addView(title)
        textStack.addView(subtitle)
        container.addView(
            textStack,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        )

        val pillWidth = (context.resources.displayMetrics.widthPixels - dp(32)).coerceAtLeast(dp(240))
        val params = WindowManager.LayoutParams(
            pillWidth,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            y = dp(48)
        }

        runCatching {
            windowManager.addView(container, params)
            rootView = container
            orbView = orb
            titleView = title
            subtitleView = subtitle
            pulseAnimator = ObjectAnimator.ofPropertyValuesHolder(
                orb,
                PropertyValuesHolder.ofFloat(View.SCALE_X, 1f, 1.35f),
                PropertyValuesHolder.ofFloat(View.SCALE_Y, 1f, 1.35f),
                PropertyValuesHolder.ofFloat(View.ALPHA, 1f, 0.55f)
            ).apply {
                duration = 550L
                repeatCount = ValueAnimator.INFINITE
                repeatMode = ValueAnimator.REVERSE
                start()
            }
        }
    }

    private fun dismissInternal() {
        pulseAnimator?.cancel()
        pulseAnimator = null
        val view = rootView
        rootView = null
        orbView = null
        titleView = null
        subtitleView = null
        if (view != null) {
            runCatching { windowManager.removeView(view) }
        }
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            context.resources.displayMetrics
        ).toInt()
}
