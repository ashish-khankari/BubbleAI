package com.bubbleai.overlay

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.view.View
import android.view.animation.LinearInterpolator
import kotlin.math.PI
import kotlin.math.sin

/** The same five-bar pulse and drawn tick used in the app's voice feedback. */
internal class VoiceMark(context: Context, private val paper: OverlayPaper, private val saved: Boolean) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
  }
  private val tick = PathMeasure(Path().apply {
    moveTo(10f,18f)
    lineTo(15.5f,23.5f)
    lineTo(26f,12f)
  }, false)
  private val trace = Path()
  private var phase = 1f
  private var animator: ValueAnimator? = null

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (!ValueAnimator.areAnimatorsEnabled()) return
    phase = 0f
    animator = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = if (saved) 340L else 920L
      repeatCount = if (saved) 0 else ValueAnimator.INFINITE
      interpolator = LinearInterpolator()
      addUpdateListener { phase = it.animatedValue as Float; invalidate() }
      start()
    }
  }

  override fun onDetachedFromWindow() {
    animator?.cancel()
    animator = null
    super.onDetachedFromWindow()
  }

  override fun onDraw(canvas: Canvas) {
    canvas.save()
    canvas.scale(width/36f, height/36f)
    paint.style = Paint.Style.FILL
    paint.color = if (saved) paper.successSoft else paper.raised
    canvas.drawCircle(18f, 18f, 18f, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 2.5f
    paint.color = if (saved) paper.success else paper.accent
    if (saved) {
      trace.rewind()
      tick.getSegment(0f, tick.length * phase, trace, true)
      canvas.drawPath(trace, paint)
    } else for (i in 0..4) {
      val half = 5f + 3f * sin(phase * 2 * PI - i * 1.1).toFloat()
      val x = 10f + i * 4f
      canvas.drawLine(x, 18f-half, x, 18f+half, paint)
    }
    canvas.restore()
  }
}
