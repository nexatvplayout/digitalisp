package br.com.digitalisp.telas

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.view.View
import android.widget.FrameLayout
import br.com.digitalisp.telas.core.Insets
import br.com.digitalisp.telas.core.ShapeCmd
import br.com.digitalisp.telas.core.Shapes
import br.com.digitalisp.telas.core.SignWeather
import br.com.digitalisp.telas.core.Wall
import br.com.digitalisp.telas.core.WeatherCfg
import br.com.digitalisp.telas.core.Signage
import br.com.digitalisp.telas.core.SignageBlock
import br.com.digitalisp.telas.core.SignageCfg
import br.com.digitalisp.telas.core.SignageItem
import br.com.digitalisp.telas.core.SignageZone

/** A composição montada de um bloco: a raiz, se tem a zona do vídeo e o tique de 1 s das zonas com hora. */
class SignageBuilt(val root: View, val block: SignageBlock, private val lists: List<SignPlaylistView>) {
    val hasVideo: Boolean get() = block.layout.hasVideo

    fun tick() {
        for (l in lists) l.tick()
    }
}

/**
 * Monta as zonas do bloco num FrameLayout, por porcentagem da tela (docs/TV-CORPORATIVA.md §4.1). A zona `video` recebe
 * a MESMA moldura do vídeo de sempre (o player não muda); sem zona de vídeo, a moldura fica embaixo de tudo, coberta.
 */
object SignageLayout {
    /** O que vem da tela principal: a faixa de avisos e o painel da senha já existentes. */
    interface Hooks {
        /** A faixa de avisos (texto rolante da configuração); null = sem avisos. */
        fun ticker(edge: Insets): View?
        /** A senha (o mesmo widget da coluna lateral); null = a unidade não tem a senha ligada. */
        fun queue(w: Int, h: Int, edge: Insets): View?
        /** O endereço do QR da coluna lateral (para a zona `qr` sem endereço próprio). */
        fun qrUrl(): String?
        /** O clima da tela (o da configuração, ou o último bom guardado), para a zona `weather`. */
        fun weather(): WeatherCfg? = null
    }

    /** O clima da configuração no formato do item (com a foto do tempo, se o servidor mandou). */
    fun weatherItem(w: WeatherCfg?): SignWeather? = w?.let {
        SignWeather(it.city, it.tempC, null, null, it.icon, it.condition, emptyList(), "", it.art, it.artPort, it.at)
    }

    /** Retângulo da zona em pixels; as bordas são arredondadas do mesmo jeito, então zonas vizinhas encostam. */
    fun rect(z: SignageZone, sw: Int, sh: Int): IntArray {
        val l = sw * z.x / 100
        val t = sh * z.y / 100
        val r = sw * (z.x + z.w) / 100
        val b = sh * (z.y + z.h) / 100
        return intArrayOf(l, t, r, b)
    }

    /** A margem do overscan só nos lados da zona que encostam na borda da tela. */
    fun edge(z: SignageZone, ins: Insets): Insets = Insets(
        if (z.x == 0) ins.left else 0,
        if (z.y == 0) ins.top else 0,
        if (z.x + z.w >= 100) ins.right else 0,
        if (z.y + z.h >= 100) ins.bottom else 0,
    )

    fun build(
        ctx: Context, s: SignageCfg, block: SignageBlock, sw: Int, sh: Int, ins: Insets,
        frame: VideoFrame, env: SignEnv, hooks: Hooks,
    ): SignageBuilt {
        val outer = FrameLayout(ctx)
        val lists = ArrayList<SignPlaylistView>()
        // o conteúdo fixo das zonas (relógio, logomarca…) não entra no relatório de exibição
        val quiet = SignEnv(env.look, env.tz, env.now, env.clockOk, env.weather, env.file, { }, { _, _ -> }, env.volume)
        // videowall: o layout no tamanho do conjunto inteiro; esta TV mostra só a janela dela (o resto fica cortado)
        val wall = s.wall
        val win = if (wall != null && wall.videowall) Wall.window(wall) else null
        // DIGITAL ISP (26/11/2026): a margem da tela (Ajustes → Tamanho da imagem) encolhe o layout INTEIRO dentro de uma moldura
        // preta. Antes ela recuava o conteúdo de cada zona da borda, e o fundo do slide aparecia na sobra como uma faixa colorida.
        val margin = win == null && (ins.left + ins.top + ins.right + ins.bottom) > 0
        val cw = if (win != null) Math.round(sw * win.scaleX / 100f) else if (margin) sw - ins.left - ins.right else sw
        val ch = if (win != null) Math.round(sh * win.scaleY / 100f) else if (margin) sh - ins.top - ins.bottom else sh
        val root = if (win != null) FrameLayout(ctx).also {
            outer.addView(it, FrameLayout.LayoutParams(cw, ch).apply {
                leftMargin = Math.round(sw * win.offsetX / 100f)
                topMargin = Math.round(sh * win.offsetY / 100f)
            })
        } else if (margin) FrameLayout(ctx).also {
            outer.setBackgroundColor(android.graphics.Color.BLACK)
            outer.addView(it, FrameLayout.LayoutParams(cw, ch).apply {
                leftMargin = ins.left
                topMargin = ins.top
            })
        } else outer
        val syncEpoch = wall?.takeIf { it.sync }?.epoch
        val ins0 = Insets(0, 0, 0, 0) // a margem já está na moldura (ou o videowall não usa margem)
        if (!block.layout.hasVideo) {
            // sem zona de vídeo: a moldura continua existindo (o player é o mesmo), embaixo de um fundo que a cobre
            root.addView(frame, FrameLayout.LayoutParams(cw, ch))
        }
        // o fundo da tela entre as zonas: o do layout (sem ele, o do tema); cada zona pinta o próprio cartão por cima
        root.addView(View(ctx).apply { setBackgroundColor(block.layout.background ?: env.look.bg) }, FrameLayout.LayoutParams(cw, ch))
        for (z in block.layout.zones) {
            val (l, t, r, b) = rect(z, cw, ch).let { listOf(it[0], it[1], it[2], it[3]) }
            val w = r - l
            val h = b - t
            if (w <= 0 || h <= 0) continue
            val lp = FrameLayout.LayoutParams(w, h).apply {
                leftMargin = l
                topMargin = t
            }
            val e = edge(z, ins0)
            // a zona por cima (gadget sobre a imagem ou o vídeo): fundo escuro translúcido e o texto claro
            // o fundo do quadro escolhido no layout (a arte e/ou a cor): o quadro fica transparente por cima, com o texto do tom
            val fundo = Fundos.of(z)
            val zEnv = if (fundo != null) Fundos.env(env, fundo.light) else if (z.overlay) overlayEnv(env, z.opacity) else env
            val zQuiet = if (fundo != null) Fundos.env(quiet, fundo.light) else if (z.overlay) overlayEnv(quiet, z.opacity) else quiet
            val items = block.zones[z.id].orEmpty().map { if (it.kind == "logo") it.copy(file = s.brand.logo) else it }
            val v: View? = when {
                z.kind == Signage.ZONE_VIDEO -> frame
                z.kind == Signage.ZONE_TICKER -> hooks.ticker(e)
                z.kind == Signage.ZONE_QUEUE -> hooks.queue(w, h, e)
                items.isNotEmpty() -> SignPlaylistView(ctx, items, zEnv, e, syncEpoch).also { lists.add(it) }
                else -> fixed(z, s, hooks)?.let { SignPlaylistView(ctx, listOf(it), zQuiet, e).also { p -> lists.add(p) } }
            }
            if (v == null) continue
            val vb: View = if (fundo != null && v !== frame) Fundos.wrap(ctx, v, fundo) else v
            if (v === frame) frame.cover = z.cover // proporcional por padrão; cortando as bordas só com `fit: 'cover'`
            if (z.shape.isEmpty()) {
                root.addView(vb, lp)
            } else {
                // recorte não retangular e o filete: a moldura recorta o que está dentro (o vídeo usa TextureView)
                if (v === frame) frame.forceTexture = true
                if (vb === v) (v.parent as? android.view.ViewGroup)?.removeView(v)
                val sf = ShapeFrame(ctx, z.shape, z.edgeColor, z.edgeWidth / 100f * sh)
                sf.addView(vb, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
                root.addView(sf, lp)
            }
        }
        return SignageBuilt(outer, block, lists)
    }

    private fun overlayEnv(env: SignEnv, opacity: Int): SignEnv {
        val a = (opacity.coerceIn(0, 100) * 255 / 100) shl 24
        val look = env.look.copy(bg = a or 0x020617, text = 0xFFF8FAFC.toInt(), dim = 0xFFE2E8F0.toInt(), panel = 0x33FFFFFF, line = 0x33FFFFFF, light = false)
        return SignEnv(look, env.tz, env.now, env.clockOk, env.weather, env.file, env.onShown, env.onTime, env.volume)
    }

    /** O conteúdo de uma zona sem playlist: relógio, clima, QR, logomarca ou o texto fixo. */
    private fun fixed(z: SignageZone, s: SignageCfg, hooks: Hooks): SignageItem? = when (z.kind) {
        "clock" -> SignageItem(z.id, "clock", 60)
        "weather" -> SignageItem(z.id, "weather", 60, weather = weatherItem(hooks.weather()))
        "qr" -> (z.qr ?: hooks.qrUrl())?.let { SignageItem(z.id, "qr", 60, qr = it, title = z.title) }
        "logo" -> s.brand.logo?.let { SignageItem(z.id, "logo", 60, file = it) }
        "text" -> if (z.text.isNotEmpty() || z.title.isNotEmpty()) SignageItem(z.id, "text", 60, title = z.title, text = z.text) else null
        else -> null
    }
}

/**
 * A zona com formato (`zone.shape`): recorta o que está dentro no caminho do formato (core/Shapes) e desenha o filete
 * (`zone.edge`) por cima. [edgePx] = 0: sem filete.
 */
class ShapeFrame(ctx: Context, private val shape: String, edgeColor: Int, private val edgePx: Float) : FrameLayout(ctx) {
    private val clip = Path()
    private val edge = Path()
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = edgeColor
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    init {
        setWillNotDraw(false)
        clipChildren = true
    }

    private fun build(path: Path, cmds: List<ShapeCmd>?) {
        path.reset()
        for (c in cmds ?: return) when (c) {
            is ShapeCmd.M -> path.moveTo(c.x, c.y)
            is ShapeCmd.L -> path.lineTo(c.x, c.y)
            is ShapeCmd.C -> path.cubicTo(c.x1, c.y1, c.x2, c.y2, c.x, c.y)
            ShapeCmd.Z -> path.close()
        }
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        build(clip, Shapes.commands(shape, w.toFloat(), h.toFloat()))
        build(edge, Shapes.edgeCommands(shape, w.toFloat(), h.toFloat()))
    }

    override fun dispatchDraw(canvas: Canvas) {
        if (clip.isEmpty) {
            super.dispatchDraw(canvas)
        } else {
            val n = canvas.save()
            canvas.clipPath(clip)
            super.dispatchDraw(canvas)
            canvas.restoreToCount(n)
        }
        if (edgePx > 0f && !edge.isEmpty) {
            paint.strokeWidth = edgePx
            canvas.drawPath(edge, paint)
        }
    }
}

/**
 * O fundo do quadro escolhido no layout (zone.bg / zone.bgColor, public/shared/tvcorp-fundos.js): as 20 artes do OpenArt vêm
 * dentro do APK (assets/fundos/fundo-NN.webp); f01 a f10 são escuras (texto claro), f11 a f20 claras (texto escuro). "cor":
 * só a cor, com o texto pela luminância dela.
 */
object Fundos {
    class Fundo(val asset: String?, val color: Int, val light: Boolean)

    fun of(z: SignageZone): Fundo? {
        if (z.bg.isEmpty()) return null
        if (z.bg == "cor") {
            if (z.bgColor == 0) return null
            return Fundo(null, z.bgColor, claro(z.bgColor))
        }
        val n = z.bg.drop(1).toIntOrNull()?.takeIf { it in 1..20 } ?: return null
        return Fundo("fundos/fundo-%02d.webp".format(n), z.bgColor, n > 10)
    }

    /** A cor é clara (o texto por cima fica escuro)? Pela luminância, como o corClara de tvcorp-fundos.js. */
    fun claro(c: Int): Boolean {
        val r = (c shr 16 and 0xFF) / 255.0
        val g = (c shr 8 and 0xFF) / 255.0
        val b = (c and 0xFF) / 255.0
        return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6
    }

    /** O quadro transparente (a arte aparece) com o texto escuro no fundo claro e claro no escuro. */
    fun env(env: SignEnv, light: Boolean): SignEnv {
        val look = if (light) env.look.copy(bg = 0, text = 0xFF0F172A.toInt(), dim = 0xFF334155.toInt(), panel = 0x66FFFFFF, line = 0x330F172A, light = true)
        else env.look.copy(bg = 0, text = 0xFFF8FAFC.toInt(), dim = 0xFFE2E8F0.toInt(), panel = 0x33000000, line = 0x33FFFFFF, light = false)
        return SignEnv(look, env.tz, env.now, env.clockOk, env.weather, env.file, env.onShown, env.onTime, env.volume)
    }

    private val cache = HashMap<String, android.graphics.Bitmap?>()

    private fun bitmap(ctx: Context, asset: String): android.graphics.Bitmap? = synchronized(cache) {
        cache.getOrPut(asset) {
            try {
                ctx.assets.open(asset).use {
                    android.graphics.BitmapFactory.decodeStream(it, null, android.graphics.BitmapFactory.Options().apply { inPreferredConfig = android.graphics.Bitmap.Config.RGB_565 })
                }
            } catch (_: Throwable) { null }
        }
    }

    /** A zona com o fundo por baixo: a cor, a arte cobrindo (centerCrop) com um véu leve, e o quadro por cima. */
    fun wrap(ctx: Context, v: View, f: Fundo): View {
        (v.parent as? android.view.ViewGroup)?.removeView(v)
        val box = FrameLayout(ctx)
        box.setBackgroundColor(if (f.color != 0) f.color or (0xFF shl 24) else 0xFF0B1220.toInt())
        val match = FrameLayout.LayoutParams.MATCH_PARENT
        f.asset?.let { bitmap(ctx, it) }?.let { bmp ->
            box.addView(android.widget.ImageView(ctx).apply { scaleType = android.widget.ImageView.ScaleType.CENTER_CROP; setImageBitmap(bmp) }, FrameLayout.LayoutParams(match, match))
            box.addView(View(ctx).apply { setBackgroundColor(if (f.light) 0x2EFFFFFF else 0x40020617) }, FrameLayout.LayoutParams(match, match))
        }
        box.addView(v, FrameLayout.LayoutParams(match, match))
        return box
    }
}
