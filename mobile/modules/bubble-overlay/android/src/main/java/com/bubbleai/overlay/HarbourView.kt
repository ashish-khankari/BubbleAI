package com.bubbleai.overlay

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.*
import android.os.SystemClock
import android.util.LruCache
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.*

/** The printed illustrations are shared across tabs. Only visible scenes tick. */
class HarbourView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  companion object {
    private val prints = LruCache<Int, Bitmap>(5)
  }
  private val ink = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  private val gull = Path()
  private val cols = 54
  private val rows = 32
  private val grid = FloatArray((cols+1)*(rows+1)*2)
  private var picture: Bitmap? = null
  private var start = SystemClock.uptimeMillis()
  private var visible = false
  var running = false
    set(value) { field = value; invalidate() }
  var scene = ""
    set(value) {
      if (field == value) return
      field = value
      val id = when(value) {
        "splash","voice" -> R.drawable.bubble_voice
        "night" -> R.drawable.bubble_night
        "dusk" -> R.drawable.bubble_dusk
        "plane" -> R.drawable.bubble_plane
        "chai" -> R.drawable.bubble_chai
        "boat" -> R.drawable.bubble_boat
        "flowers" -> R.drawable.bubble_flowers
        else -> R.drawable.bubble_day
      }
      picture = prints.get(id) ?: BitmapFactory.decodeResource(resources, id).also { prints.put(id,it) }
      invalidate()
    }

  init { setWillNotDraw(false) }

  override fun onVisibilityAggregated(isVisible: Boolean) {
    super.onVisibilityAggregated(isVisible)
    visible = isVisible
    if (isVisible) invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val bmp = picture ?: return
    val moving = running && visible && ValueAnimator.areAnimatorsEnabled()
    val t = if (moving) (SystemClock.uptimeMillis()-start)/1000f else 0f
    val w = bmp.width.toFloat()
    val h = bmp.height.toFloat()
    val portrait = w > 1500
    val vignette = w == h
    canvas.save()
    if (portrait) {
      // Anchor to the right so the scarf can flow off the edge.
      // Keep the phone, face and flowing scarf in view even on tall screens.
      // The launch ribbon uses this same framing to land on the shoulder.
      val scale = if (scene=="splash") min(width / 870f, height / 1400f)
                  else max(width / 1040f, height / h)
      val top = height - h*scale
      if (top>0) canvas.drawBitmap(bmp, Rect(0,0,880,310), RectF(0f,0f,width.toFloat(),top+2),ink)
      canvas.translate(width-w*scale,top)
      canvas.scale(scale,scale)
    } else {
      canvas.scale(width/w,height/h)
    }

    if (vignette) {
      when (scene) {
        "plane" -> {
          canvas.translate(10*sin(t*1.7f),-16*sin(t*1.7f))
          canvas.rotate(3*sin(t*1.7f),314f,314f)
        }
        "flowers" -> canvas.rotate(3*sin(t*1.65f),314f,520f)
        "boat" -> canvas.translate(0f,6*sin(t*2))
      }
    }
    // Anchor the shoreline, bridge and figure. Vary the speed and amplitude
    // of wave fronts with depth, keeping the print's outer edge pinned.
    var n = 0
    for (row in 0..rows) {
      val y = row*h/rows
      val depth = ((y/h-(if (portrait) .855f else if (scene=="day") .875f else .82f))*6f).coerceIn(0f,1f)
      for (col in 0..cols) {
        val x = col*w/cols
        var dx = 0f
        var dy = 0f
        if (vignette) {
          if (scene=="chai" && y<245) dx = 14f*(1-y/245f)*sin(t*2.9f+y*.031f)
        } else if (portrait && x>1490 && y>286 && y<855) {
          val wind = ((x-1490)/284).pow(1.8f)*min(1f,(y-286)/110)*min(1f,(855-y)/100)
          dy = wind*(22*sin(t*3.2f-x*.017f+y*.009f)+9*sin(t*4.8f-x*.026f))
          dx = wind*5*sin(t*2.7f+y*.037f)
        } else if (depth>0 && (!portrait || x<986)) {
          val phase = x*.021f+y*.081f
          dx = depth*(6*sin(phase+t*1.8f)+3*cos(t*2.4f-y*.13f))
          dy = depth*(3*sin(phase-t*2.5f)+1.4f*sin(x*.057f+t*3.7f))
        }
        grid[n++] = if (col==0 || col==cols) x else x+dx
        grid[n++] = if (row==0 || row==rows) y else y+dy
      }
    }
    canvas.drawBitmapMesh(bmp,cols,rows,grid,0,null,0,ink)
    if (!vignette && scene!="night") {
      ink.color = Color.rgb(25,44,70)
      for (i in 0..2) {
        val beat = t*4.5f+i*2.3f
        val x = if (portrait) 1640f+78*i else 858f+47*i
        val y = if (portrait) 119f-29*i else 214f-21*i
        canvas.save()
        canvas.translate(x+60*sin(t*.31f+i*.14f),y+11*sin(t*.96f+i))
        canvas.rotate(-21f+6*sin(t+i))
        val size = (if (portrait) 1.7f else 1f)*(1+i*.22f)
        canvas.scale(size,size)
        val lift = 5+4*sin(beat)
        gull.rewind()
        gull.moveTo(-20f,-lift)
        gull.quadTo(-10f,-lift-3,0f,-2f)
        gull.quadTo(10f,-lift-3,20f,-lift)
        gull.quadTo(10f,-lift+1,0f,3f)
        gull.quadTo(-10f,-lift+1,-20f,-lift)
        canvas.drawPath(gull,ink)
        canvas.restore()
      }
      ink.color = Color.WHITE
    }
    canvas.restore()
    if (moving) postInvalidateDelayed(33L)
  }
}
