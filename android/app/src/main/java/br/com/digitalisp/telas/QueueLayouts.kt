package br.com.digitalisp.telas

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import br.com.digitalisp.telas.core.Insets
import br.com.digitalisp.telas.core.QueueCall
import br.com.digitalisp.telas.core.QueueCallCard
import br.com.digitalisp.telas.core.QueueColors
import br.com.digitalisp.telas.core.QueueLayout
import br.com.digitalisp.telas.core.QueueOrder
import br.com.digitalisp.telas.core.QueueServiceRow
import br.com.digitalisp.telas.core.QueueState
import br.com.digitalisp.telas.core.RiskColors
import br.com.digitalisp.telas.core.TelaConfig
import br.com.digitalisp.telas.core.ThemeCfg

/**
 * Caixas de senha (15/11, pedido do dono): cada senha anterior dentro de uma caixa com borda e fundo, o código grande, o
 * guichê/consultório embaixo e a faixa da cor do risco (§13) à esquerda. Usadas no painel "queue", na coluna lateral e nos
 * painéis do §15. O tipo da triagem nunca aparece: só o nível do risco em palavras.
 */
object QueueBoxes {
    fun text(ctx: Context, px: Float, color: Int, bold: Boolean = false, gravity: Int = Gravity.START or Gravity.CENTER_VERTICAL, lines: Int = 1) = TextView(ctx).apply {
        setTextSize(TypedValue.COMPLEX_UNIT_PX, px)
        setTextColor(color)
        if (bold) typeface = Typeface.DEFAULT_BOLD
        this.gravity = gravity
        maxLines = lines
        ellipsize = TextUtils.TruncateAt.END
        includeFontPadding = false
    }

    fun rounded(fill: Int, radius: Float, stroke: Int = 0, strokePx: Int = 0) = GradientDrawable().apply {
        setColor(fill)
        cornerRadius = radius
        if (strokePx > 0) setStroke(strokePx, stroke)
    }

    /**
     * Uma senha numa caixa. unit: o tamanho do código (px); horizontal: código e local na mesma linha (listas estreitas);
     * withKind: o tipo (PREFERENCIAL, URGENTE…) acima; withTime: a hora da chamada.
     */
    fun box(
        ctx: Context, call: QueueCall, unit: Float, panel0: Int, fg0: Int, dim0: Int, line: Int,
        showName: Boolean = false, withKind: Boolean = false, withTime: Boolean = false, horizontal: Boolean = false, center: Boolean = false,
    ): View {
        // 19/11, do dono: a caixa inteira na cor da urgência (Manchester); sem risco, as cores do tema
        val rc = RiskColors.of(call.risk)
        val panel = rc ?: panel0
        val fg = if (rc == null) fg0 else RiskColors.textOn(rc)
        val dim = if (rc == null) dim0 else (fg and 0x00FFFFFF) or (0xD9 shl 24)
        val outer = LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            background = rounded(panel, unit * 0.22f, line, maxOf(1, (unit * 0.04f).toInt()))
            clipToOutline = true
        }
        // a faixa da cor do risco (sem risco, nada)
        // 19/11: a faixa mede 0 de altura até a LinearLayout repassar a altura da caixa (forceUniformHeight). Uma View comum
        // numa coluna sem altura fixa (a lateral) pega TODA a altura livre e a caixa esticava até o fim da coluna.
        // (a faixa lateral da cor saiu: a caixa toda já tem a cor)
        val pad = (unit * 0.22f).toInt()
        val g = if (center) Gravity.CENTER else Gravity.START or Gravity.CENTER_VERTICAL
        val body = LinearLayout(ctx).apply {
            orientation = if (horizontal) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
            gravity = g
            setPadding(pad, pad / 2, pad, pad / 2)
        }
        if (withKind) body.addView(text(ctx, unit * 0.36f, dim, true, g).apply { text = QueueLayout.kind(call); letterSpacing = 0.06f })
        body.addView(text(ctx, unit, fg, true, g).apply { text = QueueLayout.who(call, showName) })
        val desk = QueueCallCard.text(call, false).desk
        if (desk.isNotEmpty()) body.addView(text(ctx, unit * 0.5f, dim, false, g).apply { text = desk },
            if (horizontal) LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { leftMargin = pad } else LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        if (withTime) QueueLayout.hhmm(call.at).takeIf { it.isNotEmpty() }?.let { h -> body.addView(text(ctx, unit * 0.4f, dim, false, g).apply { this.text = h }) }
        outer.addView(body, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f))
        return outer
    }
}

/** Um painel de senha do §15 já montado: a vista, o relógio e a data (o MainActivity atualiza) e o refresh do estado. */
class QueueBoard(val root: View, val clock: TextView?, val date: TextView?, private val paint: (QueueState, TelaConfig) -> Unit) {
    private var sig = ""

    /** Só no queue-pedidos (01/12): mostra o cartão "pronto" deste pedido (null = tira). */
    var showReady: ((QueueOrder?, TelaConfig) -> Unit)? = null

    /** Redesenha só quando o que aparece mudou (o estado vem a cada evento e a cada repaint). */
    fun refresh(s: QueueState, c: TelaConfig) {
        val key = listOf(s.current, s.last, s.serving, s.byService, s.orders, c.queue).hashCode().toString()
        if (key == sig) return
        sig = key
        paint(s, c)
    }
}

/**
 * Monta os painéis de senha do §15 (QueueLayout). Cada um é desenhado dentro da margem de segurança (overscan), com o tema
 * da tela (cor principal e claro/escuro). Os sem vídeo (BIG, DUO) deixam a moldura do vídeo com 1 px, escondida: o canal
 * continua tocando (o som segue o volume da tela).
 */
object QueueBoards {
    fun build(
        ctx: Context, style: QueueLayout, c: TelaConfig, sw: Int, sh: Int, ins: Insets, frame: View,
        makeTicker: () -> View, logo: Bitmap? = null,
    ): QueueBoard {
        val t = c.theme
        val u = minOf(sh / 100f, sw / 178f) // 1 u = 1% da altura numa tela 16:9
        val gap = (u * 1.2f).toInt()
        val showName = c.queue.showName
        val office = c.device.office.ifEmpty { c.side.title ?: c.queue.title.ifEmpty { "Atendimento" } }
        val title = c.queue.title.ifEmpty { "Atendimento" }

        fun tv(px: Float, color: Int = t.text, bold: Boolean = false, g: Int = Gravity.START or Gravity.CENTER_VERTICAL, lines: Int = 1) = QueueBoxes.text(ctx, px, color, bold, g, lines)
        fun col() = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        fun row() = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL }
        fun lpW(weight: Float, top: Int = 0, left: Int = 0) = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, weight).apply { topMargin = top; leftMargin = left }
        fun lpH(weight: Float, top: Int = 0) = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, weight).apply { topMargin = top }
        fun lpWrap(top: Int = 0) = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = top }
        fun panelBg(fill: Int = t.panel) = QueueBoxes.rounded(fill, u * 1.2f, t.line, maxOf(1, (u * 0.15f).toInt()))
        fun colorBg(fill: Int) = QueueBoxes.rounded(fill, u * 1.2f)
        fun box(call: QueueCall, unit: Float, kind: Boolean = false, time: Boolean = false, horizontal: Boolean = false, center: Boolean = false) =
            QueueBoxes.box(ctx, call, unit, t.panel, t.text, t.dim, t.line, showName, kind, time, horizontal, center)
        fun label(text: String, px: Float = u * 2.6f, color: Int = t.dim) = tv(px, color, true).apply { this.text = text; letterSpacing = 0.08f }

        var clock: TextView? = null
        var date: TextView? = null
        /** O nome de quem foi chamado (só com showName). */
        fun txtName(call: QueueCall?): String? = call?.let { QueueCallCard.text(it, showName).name }
        /** Cabeçalho: o nome do local à esquerda; hora e data à direita (na cor principal). */
        fun header(): View {
            val h = row().apply {
                gravity = Gravity.CENTER_VERTICAL
                background = colorBg(t.color)
                setPadding((u * 2).toInt(), (u * 1).toInt(), (u * 2).toInt(), (u * 1).toInt())
            }
            h.addView(tv(u * 4.4f, t.onColor, true).apply { text = office }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            val right = col().apply { gravity = Gravity.END }
            clock = tv(u * 4.6f, t.onColor, true, Gravity.END).also { right.addView(it) }
            date = tv(u * 2.2f, t.onColor, false, Gravity.END).also { right.addView(it) }
            h.addView(right)
            return h
        }
        /** Relógio numa caixa da cor principal (rodapés com texto rolante). */
        fun clockChip(): View = tv(u * 4.2f, t.onColor, true, Gravity.CENTER).apply {
            background = colorBg(t.color)
            setPadding((u * 2).toInt(), 0, (u * 2).toInt(), 0)
            clock = this
        }
        /** A cor de fundo da senha atual: a do risco (§13) ou a principal; o texto que se lê sobre ela. */
        fun curColors(call: QueueCall?): Pair<Int, Int> {
            val bg = RiskColors.of(call?.risk) ?: t.color
            return bg to RiskColors.textOn(bg)
        }
        /** O cartão grande da senha atual (o tipo, a senha, o local, o nome só com showName e uma linha extra). */
        fun bigCard(host: FrameLayout, call: QueueCall?, widthPx: Int, ticketPx: Float, extra: String? = null, fallback: String = "SENHA") {
            host.removeAllViews()
            val (bg, fg) = curColors(call)
            val card = col().apply { gravity = Gravity.CENTER; background = colorBg(bg); setPadding((u * 2).toInt(), (u * 2).toInt(), (u * 2).toInt(), (u * 2).toInt()) }
            card.addView(tv(u * 3.2f, fg, true, Gravity.CENTER).apply { text = QueueLayout.kind(call, fallback); letterSpacing = 0.08f }, lpWrap())
            val ticket = call?.ticket ?: "—"
            val px = minOf(ticketPx, widthPx / (maxOf(ticket.length, 3) * 0.62f))
            card.addView(tv(px, fg, true, Gravity.CENTER).apply { text = ticket }, lpWrap((u * 1).toInt()))
            val txt = call?.let { QueueCallCard.text(it, showName) }
            card.addView(tv(u * 5.4f, fg, true, Gravity.CENTER, 2).apply { text = txt?.desk?.ifEmpty { null } ?: if (call == null) "Aguarde a chamada" else "" }, lpWrap((u * 1).toInt()))
            txt?.name?.let { n -> card.addView(tv(u * 4.4f, fg, true, Gravity.CENTER).apply { text = n }, lpWrap()) }
            if (extra != null && call != null) card.addView(tv(u * 2.4f, fg, false, Gravity.CENTER).apply { text = extra }, lpWrap((u * 1).toInt()))
            host.addView(card, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        }
        /** Tabela SENHA | GUICHÊ: o cabeçalho, a atual (opcional, na cor) e as anteriores com a faixa do risco. */
        fun tableRow(a: String, b: String, px: Float, bg: Int, fg: Int, risk: String? = null, bold: Boolean = true): View {
            val r = row().apply { gravity = Gravity.CENTER_VERTICAL; background = if (bg == t.panel) panelBg() else colorBg(bg) }
            RiskColors.of(risk)?.let { rc -> r.addView(View(ctx).apply { setBackgroundColor(rc) }, LinearLayout.LayoutParams((u * 0.8f).toInt(), ViewGroup.LayoutParams.MATCH_PARENT)) }
            val p = (u * 1.6f).toInt()
            r.addView(tv(px, fg, bold).apply { text = a; setPadding(p, 0, p / 2, 0) }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            r.addView(tv(px, fg, bold).apply { text = b; setPadding(p / 2, 0, p, 0) }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.3f))
            return r
        }
        fun table(host: LinearLayout, s: QueueState, withCurrent: Boolean, rows: Int) {
            host.removeAllViews()
            host.addView(tableRow("SENHA", "GUICHÊ", u * 2.6f, t.color, t.onColor), lpH(0.7f))
            if (withCurrent) {
                val cur = s.current
                val (bg, fg) = curColors(cur)
                host.addView(tableRow(cur?.let { QueueLayout.who(it, showName) } ?: "—", cur?.desk ?: "", u * 6f, bg, fg), lpH(1.6f, gap))
            }
            val prev = QueueLayout.previous(s, rows)
            for (i in 0 until rows) {
                val call = prev.getOrNull(i)
                host.addView(if (call == null) View(ctx) else tableRow(QueueLayout.who(call, showName), call.desk.ifEmpty { "—" }, u * 4f, t.panel, t.text, call.risk), lpH(1f, gap))
            }
        }
        fun boxes(host: LinearLayout, calls: List<QueueCall>, n: Int, unit: Float, kind: Boolean = false, time: Boolean = false, vertical: Boolean = false, horizontalBox: Boolean = false) {
            host.removeAllViews()
            for (i in 0 until n) {
                val call = calls.getOrNull(i)
                val v = call?.let { box(it, unit, kind, time, horizontalBox, center = !vertical) } ?: View(ctx)
                host.addView(v, if (vertical) LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { if (i > 0) topMargin = gap }
                    else LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f).apply { if (i > 0) leftMargin = gap })
            }
        }

        val content = col().apply {
            setBackgroundColor(t.bg)
            setPadding(ins.left + gap, ins.top + gap, ins.right + gap, ins.bottom + gap)
        }
        val innerW = sw - ins.left - ins.right - 2 * gap
        val innerH = sh - ins.top - ins.bottom - 2 * gap
        fun detach(v: View) = (v.parent as? ViewGroup)?.removeView(v)
        detach(frame)
        val paint: (QueueState, TelaConfig) -> Unit
        var overlay: View? = null
        var showReady: ((QueueOrder?, TelaConfig) -> Unit)? = null

        when (style) {
            QueueLayout.TABLE -> {
                val top = row()
                top.addView(frame, lpW(64f))
                val tab = col()
                top.addView(tab, lpW(36f, left = gap))
                content.addView(top, lpH(1f))
                val foot = row()
                foot.addView(makeTicker(), lpW(1f))
                foot.addView(clockChip(), LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT).apply { leftMargin = gap })
                content.addView(foot, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (u * 8).toInt()).apply { topMargin = gap })
                paint = { s, _ -> table(tab, s, true, 4) }
            }
            QueueLayout.BIG -> {
                val r = row()
                val left = col()
                val kind = tv(u * 5f, t.text, true, Gravity.CENTER).apply { background = panelBg() }
                left.addView(kind, lpH(0.6f))
                left.addView(label("SENHA"), lpWrap(gap))
                val ticket = FrameLayout(ctx)
                left.addView(ticket, lpH(1.9f, gap / 2))
                left.addView(label("GUICHÊ"), lpWrap(gap))
                val desk = tv(u * 9f, t.text, true, Gravity.CENTER, 2).apply { background = panelBg() }
                left.addView(desk, lpH(1f, gap / 2))
                r.addView(left, lpW(58f))
                val right = col()
                right.addView(header(), lpWrap())
                val tab = col()
                right.addView(tab, lpH(1f, gap))
                r.addView(right, lpW(42f, left = gap))
                content.addView(r, lpH(1f))
                val leftW = (innerW * 0.58f).toInt()
                paint = { s, _ ->
                    val cur = s.current
                    kind.text = QueueLayout.kind(cur, title.uppercase())
                    ticket.removeAllViews()
                    val (bg, fg) = curColors(cur)
                    val tk = cur?.let { QueueLayout.who(it, false) } ?: "—"
                    ticket.addView(tv(minOf(u * 26f, leftW / (maxOf(tk.length, 3) * 0.62f)), fg, true, Gravity.CENTER).apply { text = tk; background = colorBg(bg) }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                    val txt = cur?.let { QueueCallCard.text(it, showName) }
                    desk.text = listOfNotNull(txt?.desk?.ifEmpty { null } ?: "—", txt?.name).joinToString("\n")
                    table(tab, s, false, 6)
                }
            }
            QueueLayout.CARDS -> {
                content.addView(header(), lpWrap())
                val mid = row()
                mid.addView(frame, lpW(58f))
                val cur = FrameLayout(ctx)
                mid.addView(cur, lpW(42f, left = gap))
                content.addView(mid, lpH(1f, gap))
                content.addView(label("ÚLTIMAS SENHAS"), lpWrap(gap))
                val strip = row()
                content.addView(strip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (u * 15).toInt()).apply { topMargin = gap / 2 })
                val curW = (innerW * 0.42f).toInt()
                paint = { s, _ -> bigCard(cur, s.current, curW - (u * 4).toInt(), u * 18f); boxes(strip, QueueLayout.previous(s, 5), 5, u * 5f, time = true) }
            }
            QueueLayout.HEADER -> {
                content.addView(header(), lpWrap())
                val body = row()
                val cur = FrameLayout(ctx)
                body.addView(cur, lpW(58f))
                val right = col()
                right.addView(label("ÚLTIMAS CHAMADAS"), lpWrap())
                val list = col()
                right.addView(list, lpWrap(gap / 2))
                right.addView(frame, lpH(1f, gap))
                body.addView(right, lpW(42f, left = gap))
                content.addView(body, lpH(1f, gap))
                val curW = (innerW * 0.58f).toInt()
                paint = { s, _ -> bigCard(cur, s.current, curW - (u * 4).toInt(), u * 24f, "Dirija-se ao local indicado"); boxes(list, QueueLayout.previous(s, 3), 3, u * 4.6f, vertical = true, horizontalBox = true) }
            }
            QueueLayout.INFO -> {
                val r = row()
                val left = col().apply { background = panelBg(); setPadding((u * 2).toInt(), (u * 2).toInt(), (u * 2).toInt(), (u * 2).toInt()) }
                left.addView(tv(u * 4f, t.text, true, lines = 3).apply { text = office }, lpWrap())
                clock = tv(u * 7f, t.text, true).also { left.addView(it, lpWrap(gap)) }
                date = tv(u * 2.4f, t.dim, lines = 2).also { left.addView(it, lpWrap()) }
                left.addView(View(ctx), lpH(1f))
                val leftW = (innerW * 0.28f).toInt() - (u * 4).toInt()
                left.addView(frame, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, leftW * 9 / 16))
                r.addView(left, lpW(28f))
                val bands = col()
                fun band(name: String, weight: Float): Pair<LinearLayout, TextView> {
                    val b = row().apply { background = panelBg(); clipToOutline = true }
                    b.addView(label(name, u * 2.8f, t.onColor).apply { gravity = Gravity.CENTER_VERTICAL; setBackgroundColor(t.color); setPadding((u * 2).toInt(), 0, (u * 2).toInt(), 0) }, LinearLayout.LayoutParams((innerW * 0.17f).toInt(), ViewGroup.LayoutParams.MATCH_PARENT))
                    val v = tv(u * 7f, t.text, true, lines = 2).apply { setPadding((u * 2.4f).toInt(), 0, (u * 2).toInt(), 0) }
                    b.addView(v, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f))
                    bands.addView(b, lpH(weight, if (bands.childCount > 0) gap else 0))
                    return b to v
                }
                val (senhaBand, senha) = band("SENHA", 1.7f)
                val (_, atend) = band("ATENDIMENTO", 1f)
                val (_, local) = band("LOCAL", 1f)
                bands.addView(label("ANTERIORES", u * 2.2f), lpWrap(gap))
                val strip = row()
                bands.addView(strip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (u * 11).toInt()).apply { topMargin = gap / 2 })
                r.addView(bands, lpW(72f, left = gap))
                content.addView(r, lpH(1f))
                val valueW = (innerW * 0.72f - innerW * 0.17f).toInt()
                paint = { s, _ ->
                    val cur = s.current
                    val (bg, fg) = curColors(cur)
                    senhaBand.background = colorBg(bg)
                    senha.setTextColor(fg)
                    val tk = cur?.let { QueueLayout.who(it, showName) } ?: "—"
                    senha.text = tk
                    senha.setTextSize(TypedValue.COMPLEX_UNIT_PX, minOf(u * 16f, valueW / (maxOf(tk.length, 3) * 0.62f)))
                    atend.text = cur?.service ?: QueueLayout.kind(cur, title)
                    local.text = cur?.let { QueueCallCard.text(it, false).desk }?.ifEmpty { "—" } ?: "—"
                    boxes(strip, QueueLayout.previous(s, 4), 4, u * 4f, horizontalBox = true)
                }
            }
            QueueLayout.MOSAIC -> {
                val top = row()
                val cur = FrameLayout(ctx)
                top.addView(cur, lpW(60f))
                top.addView(frame, lpW(40f, left = gap))
                content.addView(top, lpH(1f))
                val strip = row()
                content.addView(strip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (u * 17).toInt()).apply { topMargin = gap })
                val foot = row().apply { gravity = Gravity.CENTER_VERTICAL; background = colorBg(t.color); setPadding((u * 2).toInt(), 0, (u * 2).toInt(), 0) }
                foot.addView(tv(u * 3.4f, t.onColor, true).apply { text = if (office == title) office else "$office · $title" }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                clock = tv(u * 4f, t.onColor, true, Gravity.END).also { foot.addView(it) }
                content.addView(foot, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (u * 7).toInt()).apply { topMargin = gap })
                val curW = (innerW * 0.6f).toInt()
                paint = { s, _ -> bigCard(cur, s.current, curW - (u * 4).toInt(), u * 22f); boxes(strip, QueueLayout.previous(s, 3), 3, u * 5.4f, kind = true) }
            }
            QueueLayout.DUO -> {
                content.addView(header(), lpWrap())
                val halves = row()
                content.addView(halves, lpH(1f, gap))
                content.addView(label("ÚLTIMAS CHAMADAS"), lpWrap(gap))
                val strip = row()
                content.addView(strip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (u * 13).toInt()).apply { topMargin = gap / 2 })
                val halfW = (innerW - gap) / 2
                paint = { s, cfg ->
                    halves.removeAllViews()
                    val two = QueueLayout.duo(s.byService, cfg.queue.pair)
                    // servidor sem byService: uma metade só, com a senha atual e o título da fila
                    val shown: List<QueueServiceRow> = two.ifEmpty { listOf(QueueServiceRow(0, title, t.color, s.current, 0)) }
                    shown.forEachIndexed { i, svc ->
                        val h = col().apply {
                            gravity = Gravity.CENTER
                            background = QueueBoxes.rounded(t.panel, u * 1.2f, svc.color, (u * 0.6f).toInt())
                            setPadding((u * 2).toInt(), (u * 2).toInt(), (u * 2).toInt(), (u * 2).toInt())
                        }
                        h.addView(tv(u * 3.6f, RiskColors.textOn(svc.color), true, Gravity.CENTER).apply {
                            text = svc.name.uppercase(); background = QueueBoxes.rounded(svc.color, u * 0.8f); setPadding((u * 2).toInt(), (u * 0.6f).toInt(), (u * 2).toInt(), (u * 0.6f).toInt())
                        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                        val call = svc.current
                        // ▶ na fila da chamada mais recente
                        val hot = call != null && s.current != null && call.id == s.current.id
                        val tk = (if (hot) "▶ " else "") + (call?.let { QueueLayout.who(it, false) } ?: "—")
                        h.addView(tv(minOf(u * 22f, (halfW - u * 4) / (maxOf(tk.length, 3) * 0.62f)), RiskColors.of(call?.risk) ?: t.text, true, Gravity.CENTER).apply { text = tk }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = gap })
                        call?.let { cl ->
                            val txt = QueueCallCard.text(cl, showName)
                            h.addView(tv(u * 5f, t.text, true, Gravity.CENTER).apply { text = txt.desk })
                            txt.name?.let { n -> h.addView(tv(u * 3.6f, t.dim, true, Gravity.CENTER).apply { text = n }) }
                            if (cl.risk != null) h.addView(tv(u * 2.6f, t.dim, true, Gravity.CENTER).apply { text = QueueLayout.kind(cl) })
                        }
                        halves.addView(h, lpW(1f, left = if (i > 0) gap else 0))
                    }
                    boxes(strip, QueueLayout.previous(s, 4), 4, u * 4.6f)
                }
            }
            QueueLayout.GRID -> {
                val top = row()
                top.addView(frame, lpW(45f))
                val grid = col()
                top.addView(grid, lpW(55f, left = gap))
                content.addView(top, lpH(1f))
                val foot = row().apply { gravity = Gravity.CENTER_VERTICAL; background = colorBg(t.color); setPadding((u * 2).toInt(), 0, (u * 2).toInt(), 0) }
                date = tv(u * 3f, t.onColor, true).also { foot.addView(it, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)) }
                clock = tv(u * 4.2f, t.onColor, true, Gravity.END).also { foot.addView(it) }
                content.addView(foot, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (u * 7).toInt()).apply { topMargin = gap })
                paint = { s, _ ->
                    grid.removeAllViews()
                    val list = QueueLayout.grid(s.byService)
                    val rows = maxOf(1, minOf(4, (list.size + 1) / 2))
                    if (list.isEmpty()) grid.addView(tv(u * 4f, t.dim, true, Gravity.CENTER).apply { text = "Nenhuma fila ativa" }, lpH(1f))
                    for (r in 0 until rows) {
                        val line = row()
                        for (k in 0 until 2) {
                            val svc = list.getOrNull(r * 2 + k)
                            val cell: View = svc?.let { sv ->
                                val fg = RiskColors.textOn(sv.color)
                                col().apply {
                                    background = colorBg(sv.color)
                                    setPadding((u * 1.4f).toInt(), (u * 0.8f).toInt(), (u * 1.4f).toInt(), (u * 0.8f).toInt())
                                    gravity = Gravity.CENTER_VERTICAL
                                    addView(tv(u * 2.4f, fg, true).apply { text = sv.name.uppercase() })
                                    val call = sv.current
                                    val l2 = row().apply { gravity = Gravity.CENTER_VERTICAL }
                                    l2.addView(tv(u * 6f, fg, true).apply { text = call?.ticket ?: "—"; if (call != null) RiskColors.of(call.risk)?.let { rc -> setCompoundDrawablesRelative(dot(rc, u * 2.2f), null, null, null); compoundDrawablePadding = (u * 0.8f).toInt() } })
                                    l2.addView(tv(u * 2.8f, fg, true, Gravity.END or Gravity.CENTER_VERTICAL).apply { text = call?.desk ?: "" }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                                    addView(l2)
                                }
                            } ?: View(ctx)
                            line.addView(cell, lpW(1f, left = if (k > 0) gap else 0))
                        }
                        grid.addView(line, lpH(1f, if (r > 0) gap else 0))
                    }
                }
            }
            QueueLayout.LIST -> {
                val r = row()
                val left = col().apply { background = panelBg(); setPadding((u * 1.6f).toInt(), (u * 1.6f).toInt(), (u * 1.6f).toInt(), (u * 1.6f).toInt()) }
                left.addView(tv(u * 3.8f, t.text, true, lines = 2).apply { text = office }, lpWrap())
                left.addView(label("ÚLTIMAS CHAMADAS", u * 2.4f), lpWrap(gap))
                val list = col()
                left.addView(list, lpWrap(gap / 2))
                r.addView(left, lpW(32f))
                val right = col()
                val bar = FrameLayout(ctx)
                right.addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (u * 17).toInt()))
                right.addView(frame, lpH(1f, gap))
                r.addView(right, lpW(68f, left = gap))
                content.addView(r, lpH(1f))
                val foot = row()
                foot.addView(makeTicker(), lpW(1f))
                foot.addView(clockChip(), LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT).apply { leftMargin = gap })
                content.addView(foot, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (u * 8).toInt()).apply { topMargin = gap })
                val barW = (innerW * 0.68f).toInt()
                paint = { s, _ ->
                    bar.removeAllViews()
                    val cur = s.current
                    val (bg, fg) = curColors(cur)
                    val b = row().apply { gravity = Gravity.CENTER_VERTICAL; background = colorBg(bg); setPadding((u * 2).toInt(), 0, (u * 2).toInt(), 0) }
                    b.addView(tv(u * 3f, fg, true).apply { text = QueueLayout.kind(cur, "SENHA"); letterSpacing = 0.06f }, LinearLayout.LayoutParams((barW * 0.24f).toInt(), ViewGroup.LayoutParams.WRAP_CONTENT))
                    val tk = cur?.let { QueueLayout.who(it, showName) } ?: "—"
                    b.addView(tv(minOf(u * 12f, barW * 0.42f / (maxOf(tk.length, 3) * 0.62f)), fg, true, Gravity.CENTER).apply { text = tk }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                    b.addView(tv(u * 4.4f, fg, true, Gravity.END or Gravity.CENTER_VERTICAL, 2).apply { text = cur?.let { QueueCallCard.text(it, false).desk } ?: "" }, LinearLayout.LayoutParams((barW * 0.3f).toInt(), ViewGroup.LayoutParams.WRAP_CONTENT))
                    bar.addView(b, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                    boxes(list, QueueLayout.previous(s, 4), 4, u * 5f, kind = true, vertical = true)
                }
            }
            QueueLayout.SIDE -> {
                // K: à esquerda a logo (ou o nome do local), SENHA e o número numa caixa da cor e o GUICHÊ; à direita o vídeo
                // grande; embaixo a faixa "SENHAS CHAMADAS" com as anteriores (senha e guichê) lado a lado
                val r = row()
                val left = col().apply { background = colorBg(t.color) }
                val logoBox = FrameLayout(ctx).apply { setPadding((u * 1.4f).toInt(), (u * 1.4f).toInt(), (u * 1.4f).toInt(), (u * 1.4f).toInt()) }
                if (logo != null) logoBox.addView(ImageView(ctx).apply { setImageBitmap(logo); scaleType = ImageView.ScaleType.FIT_CENTER }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                else logoBox.addView(tv(u * 4.4f, t.onColor, true, Gravity.CENTER, 2).apply { text = office }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                left.addView(logoBox, lpH(0.9f))
                val senha = FrameLayout(ctx)
                left.addView(senha, lpH(1.5f))
                val guiche = FrameLayout(ctx)
                left.addView(guiche, lpH(1.3f))
                r.addView(left, lpW(27f))
                r.addView(frame, lpW(73f))
                content.addView(r, lpH(1f))
                val strip = row().apply { gravity = Gravity.CENTER_VERTICAL; background = panelBg() }
                strip.addView(tv(u * 2.6f, t.onColor, true, Gravity.CENTER, 2).apply { text = "SENHAS\nCHAMADAS"; background = colorBg(t.color); setPadding((u * 1.6f).toInt(), 0, (u * 1.6f).toInt(), 0) },
                    LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT))
                val calls = row()
                strip.addView(calls, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f).apply { leftMargin = gap })
                content.addView(strip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (u * 11).toInt()).apply { topMargin = gap })
                val leftW = (innerW * 0.27f).toInt()
                paint = { s, _ ->
                    val cur = s.current
                    val (bg, fg) = curColors(cur)
                    senha.removeAllViews()
                    val sc = col().apply { gravity = Gravity.CENTER; background = colorBg(bg) }
                    sc.addView(tv(u * 4.2f, fg, true, Gravity.CENTER).apply { text = QueueLayout.kind(cur, "SENHA"); letterSpacing = 0.08f }, lpWrap())
                    val tk = cur?.let { QueueLayout.who(it, showName) } ?: "—"
                    sc.addView(tv(minOf(u * 11f, leftW / (maxOf(tk.length, 3) * 0.62f)), fg, true, Gravity.CENTER).apply { text = tk }, lpWrap())
                    senha.addView(sc, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                    guiche.removeAllViews()
                    val gc = col().apply { gravity = Gravity.CENTER }
                    val desk = cur?.let { QueueCallCard.text(it, false).desk }.orEmpty()
                    // "Guichê 3" vira GUICHÊ em cima e o 3 grande; sem número, o texto inteiro
                    val m = Regex("^(.*?)\\s*(\\d+[A-Za-z]?)$").find(desk)
                    gc.addView(tv(u * 3.6f, t.onColor, true, Gravity.CENTER).apply { text = (m?.groupValues?.get(1) ?: "Local").ifEmpty { "Local" } }, lpWrap())
                    gc.addView(tv(if (m != null) u * 10f else u * 5f, t.onColor, true, Gravity.CENTER, 2).apply { text = m?.groupValues?.get(2) ?: desk.ifEmpty { "—" } }, lpWrap())
                    txtName(cur)?.let { n -> gc.addView(tv(u * 2.8f, t.onColor, false, Gravity.CENTER).apply { text = n }, lpWrap()) }
                    guiche.addView(gc, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                    boxes(calls, QueueLayout.previous(s, 5), 5, u * 4.2f, horizontalBox = true)
                }
            }
            QueueLayout.PEDIDOS -> {
                // L (01/12): lanchonete. À esquerda PREPARANDO (lilás) em 2 colunas; à direita PRONTO (amarelo claro, borda
                // ondulada), o mais novo em cima e maior; embaixo a faixa amarela com a mensagem da loja (ou o texto rolante).
                // Sem vídeo. Pedido pronto (evento `order`): o cartão grande por cima de tudo (showReady).
                val lilac = 0xFFEDE7FB.toInt()
                val cream = 0xFFFFF6CC.toInt()
                val green = ORDER_GREEN
                val dark = 0xFF1F2937.toInt()
                val accent = QueueLayout.orderColor(t)
                val heavy = Typeface.create("sans-serif-black", Typeface.BOLD)
                content.setBackgroundColor(lilac)
                content.setPadding(0, 0, 0, 0)
                val r = row()
                val pad = gap * 2
                val left = col().apply { setPadding(ins.left + pad, ins.top + pad, pad, gap) }
                left.addView(tv(u * 7f, accent, true, Gravity.CENTER).apply { text = "PREPARANDO"; letterSpacing = 0.06f; typeface = heavy }, lpWrap())
                val prep = col()
                left.addView(prep, lpH(1f, gap))
                r.addView(left, lpW(55f))
                val wave = u * 2.2f
                val right = col().apply {
                    background = WavyEdge(cream, wave, u * 8f)
                    setPadding((wave * 2).toInt() + pad, ins.top + pad, ins.right + pad, gap)
                }
                right.addView(tv(u * 7f, green, true, Gravity.CENTER).apply { text = "PRONTO"; letterSpacing = 0.06f; typeface = heavy }, lpWrap())
                val ready = col().apply { gravity = Gravity.CENTER_HORIZONTAL }
                right.addView(ready, lpH(1f, gap))
                r.addView(right, lpW(45f))
                content.addView(r, lpH(1f))
                val bandH = (u * 9).toInt() + ins.bottom
                val foot = FrameLayout(ctx).apply { setBackgroundColor(ORDER_BAND); setPadding(ins.left + gap, 0, ins.right + gap, ins.bottom) }
                val msg = c.queue.orders.message
                if (msg.isNotEmpty()) foot.addView(tv(u * 4.2f, dark, true, Gravity.CENTER).apply {
                    text = msg
                    setSingleLine(true)
                    ellipsize = TextUtils.TruncateAt.MARQUEE
                    marqueeRepeatLimit = -1
                    isSelected = true
                }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                else foot.addView(makeTicker(), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                content.addView(foot, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, bandH))
                // medidas para o tamanho dos números (a área das listas, sem os títulos)
                val listH = (sh - bandH - ins.top - pad - gap * 2 - u * 9f).coerceAtLeast(u * 20f)
                val leftW = sw * 0.55f - ins.left - pad * 2
                val rightW = sw * 0.45f - ins.right - pad * 2 - wave * 2
                paint = { s, _ ->
                    prep.removeAllViews()
                    val all = s.orders.preparing
                    val (shown, more) = QueueLayout.prepShown(all)
                    val items = shown.map { it.code } + (if (more > 0) listOf("+$more") else emptyList())
                    if (items.isEmpty()) {
                        prep.addView(tv(u * 4f, accent, false, Gravity.CENTER).apply { text = "Nenhum pedido em preparo" }, lpH(1f))
                    } else {
                        val rows = QueueLayout.prepRows(all.size)
                        val px = minOf(listH / rows * 0.74f, leftW / 2f / (4f * 0.62f), u * 16f)
                        for (i in 0 until rows) {
                            val line = row()
                            for (k in 0 until 2) {
                                line.addView(tv(px, accent, true, Gravity.CENTER).apply { text = items.getOrNull(i * 2 + k).orEmpty(); typeface = heavy }, lpW(1f))
                            }
                            prep.addView(line, lpH(1f))
                        }
                    }
                    ready.removeAllViews()
                    val list = s.orders.ready
                    if (list.isEmpty()) {
                        ready.addView(tv(u * 4f, green, false, Gravity.CENTER).apply { text = "—" }, lpWrap(gap))
                    } else {
                        val first = list[0].code
                        val bigPx = minOf(u * 20f, rightW / (maxOf(first.length, 3) * 0.66f), listH * 0.4f)
                        ready.addView(tv(bigPx, green, true, Gravity.CENTER).apply { text = first; typeface = heavy }, lpWrap())
                        val smallPx = minOf(u * 9f, rightW / (6 * 0.66f))
                        val fit = ((listH - bigPx * 1.15f) / (smallPx * 1.3f)).toInt().coerceAtLeast(0)
                        list.drop(1).take(fit).forEach { o ->
                            ready.addView(tv(smallPx, green, true, Gravity.CENTER).apply { text = o.code; typeface = heavy }, lpWrap((smallPx * 0.3f).toInt()))
                        }
                    }
                }
                // o cartão "pronto": fundo amarelo cobrindo a tela e o cartão branco no meio
                val ov = FrameLayout(ctx).apply { setBackgroundColor(ORDER_BAND); visibility = View.GONE }
                val cardW = (sw * 0.62f).toInt()
                val card = col().apply {
                    gravity = Gravity.CENTER_HORIZONTAL
                    background = QueueBoxes.rounded(Color.WHITE, u * 3f)
                    setPadding((u * 4).toInt(), (u * 3).toInt(), (u * 4).toInt(), (u * 3).toInt())
                }
                val check = (u * 18).toInt()
                card.addView(tv(u * 12f, Color.WHITE, true, Gravity.CENTER).apply {
                    text = "✓"
                    background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(green) }
                }, LinearLayout.LayoutParams(check, check))
                card.addView(tv(u * 4.4f, dark, true, Gravity.CENTER).apply { text = "SENHA"; letterSpacing = 0.2f }, lpWrap(gap))
                val num = tv(u * 30f, green, true, Gravity.CENTER).apply { typeface = heavy }
                card.addView(num, lpWrap())
                val head = tv(u * 6f, dark, true, Gravity.CENTER, 2)
                card.addView(head, lpWrap(gap))
                val hint = tv(u * 3.6f, dark, false, Gravity.CENTER, 3)
                card.addView(hint, lpWrap(gap))
                ov.addView(card, FrameLayout.LayoutParams(cardW, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
                overlay = ov
                showReady = { o, cfg ->
                    if (o == null) ov.visibility = View.GONE
                    else {
                        num.text = o.code
                        num.setTextSize(TypedValue.COMPLEX_UNIT_PX, minOf(u * 30f, (cardW - u * 8) / (maxOf(o.code.length, 2) * 0.66f), sh * 0.3f))
                        head.text = cfg.queue.orders.title
                        hint.text = cfg.queue.orders.hint
                        head.visibility = if (cfg.queue.orders.title.isEmpty()) View.GONE else View.VISIBLE
                        hint.visibility = if (cfg.queue.orders.hint.isEmpty()) View.GONE else View.VISIBLE
                        ov.visibility = View.VISIBLE
                    }
                }
            }
            QueueLayout.CLINIC -> {
                // M (01/12): coluna da cor com a logo e as ÚLTIMAS CHAMADAS (pílulas do serviço e do local, senha e número);
                // à direita a faixa com as pílulas, a senha e o guichê ENORMES e, embaixo, o vídeo
                val mono = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
                val p = (u * 1.6f).toInt()
                val r = row()
                val left = col().apply { background = colorBg(t.color); setPadding(p, p, p, p) }
                val logoBox = FrameLayout(ctx)
                if (logo != null) logoBox.addView(ImageView(ctx).apply { setImageBitmap(logo); scaleType = ImageView.ScaleType.FIT_CENTER }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                else logoBox.addView(tv(u * 4.4f, t.onColor, true, Gravity.CENTER, 2).apply { text = office }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                left.addView(logoBox, lpH(1f))
                left.addView(tv(u * 2.8f, t.onColor, true, Gravity.CENTER).apply {
                    text = "ÚLTIMAS CHAMADAS"; letterSpacing = 0.06f
                    background = QueueBoxes.rounded(Color.TRANSPARENT, u * 0.8f, t.onColor, maxOf(1, (u * 0.25f).toInt()))
                    setPadding(0, (u * 1f).toInt(), 0, (u * 1f).toInt())
                }, lpWrap(gap))
                val list = col()
                left.addView(list, lpH(3.4f, gap))
                r.addView(left, lpW(33f))
                val right = col()
                val band = col().apply { background = panelBg(); gravity = Gravity.CENTER; setPadding(p * 2, p, p * 2, p) }
                right.addView(band, lpH(1f))
                right.addView(frame, lpH(1.5f, gap))
                r.addView(right, lpW(67f, left = gap))
                content.addView(r, lpH(1f))
                fun pill(text: String, px: Float, fill: Int, fg: Int) = tv(px, fg, true, Gravity.CENTER).apply {
                    this.text = text; letterSpacing = 0.04f
                    background = QueueBoxes.rounded(fill, px * 2f)
                    setPadding(px.toInt(), (px * 0.35f).toInt(), px.toInt(), (px * 0.35f).toInt())
                }
                /** As duas pílulas (serviço | local) com os mesmos pesos da linha da senha e do número embaixo. */
                fun pills(call: QueueCall?, px: Float, fill: Int, fg: Int, space: Int): LinearLayout {
                    val l = row()
                    val word = if (call == null) "GUICHÊ" else QueueLayout.deskSplit(call.desk).first
                    l.addView(pill(call?.service?.uppercase() ?: "SENHA", px, fill, fg), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.4f))
                    l.addView(pill(word, px, fill, fg), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { leftMargin = space })
                    return l
                }
                val bandW = innerW * 0.67f - gap - p * 4
                val leftW = innerW * 0.33f - p * 2
                paint = { s, _ ->
                    val cur = s.current
                    band.removeAllViews()
                    band.addView(pills(cur, u * 3f, t.color, t.onColor, gap * 2), lpWrap())
                    val big = row().apply { gravity = Gravity.CENTER_VERTICAL }
                    val tk = cur?.ticket ?: "—"
                    val num = cur?.let { QueueLayout.deskSplit(it.desk).second } ?: "—"
                    val rc = RiskColors.of(cur?.risk)
                    big.addView(tv(minOf(u * 22f, bandW * 0.56f / (maxOf(tk.length, 3) * 0.62f)), if (rc != null) RiskColors.textOn(rc) else t.text, true, Gravity.CENTER).apply {
                        text = tk; typeface = mono
                        if (rc != null) background = colorBg(rc)
                    }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.4f))
                    big.addView(tv(minOf(u * 22f, bandW * 0.4f / (maxOf(num.length, 2) * 0.62f)), t.text, true, Gravity.CENTER).apply { text = num; typeface = mono },
                        LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { leftMargin = gap * 2 })
                    band.addView(big, lpWrap(gap))
                    txtName(cur)?.let { n -> band.addView(tv(u * 3.4f, t.dim, true, Gravity.CENTER).apply { text = n }, lpWrap()) }
                    list.removeAllViews()
                    val prev = QueueLayout.previous(s, 4)
                    for (i in 0 until 4) {
                        val call = prev.getOrNull(i)
                        val e = col().apply { gravity = Gravity.CENTER_VERTICAL }
                        if (call != null) {
                            e.addView(pills(call, u * 1.8f, t.onColor, t.color, gap), lpWrap())
                            val l = row()
                            val n = QueueLayout.deskSplit(call.desk).second
                            l.addView(tv(minOf(u * 5.4f, leftW * 0.56f / (maxOf(call.ticket.length, 3) * 0.62f)), t.onColor, true, Gravity.CENTER).apply { text = call.ticket; typeface = mono },
                                LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.4f))
                            l.addView(tv(minOf(u * 5.4f, leftW * 0.4f / (maxOf(n.length, 2) * 0.62f)), t.onColor, true, Gravity.CENTER).apply { text = n; typeface = mono },
                                LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { leftMargin = gap })
                            e.addView(l, lpWrap(gap / 2))
                        }
                        list.addView(e, lpH(1f, if (i > 0) gap else 0))
                    }
                }
            }
            QueueLayout.CLASSIC_RED -> {
                // N (01/12): fundo da cor do tema (o painel sugere vermelho) com moldura amarela; à esquerda SENHA, o número
                // em amarelo-limão, o guichê e as ÚLTIMAS CHAMADAS; à direita o vídeo; embaixo o texto rolante e o relógio
                val white = t.onColor
                // o amarelo-limão só se ele se lê sobre a cor; senão o texto de sempre
                val lime = if (QueueColors.contrast(LIME, t.color) >= 3.0) LIME else t.onColor
                content.setBackgroundColor(t.color)
                content.setPadding(ins.left, ins.top, ins.right, ins.bottom)
                val border = maxOf(2, u.toInt())
                val ip = border + gap
                val inner = col().apply { background = QueueBoxes.rounded(t.color, u * 1.2f, ORDER_BAND, border); setPadding(ip, ip, ip, ip) }
                content.addView(inner, lpH(1f))
                val r = row()
                val left = col()
                left.addView(tv(u * 5f, white, true, Gravity.CENTER).apply { text = "SENHA"; letterSpacing = 0.12f }, lpWrap())
                val ticket = FrameLayout(ctx)
                left.addView(ticket, lpH(1.5f))
                val desk = tv(u * 6f, white, true, Gravity.CENTER, 2)
                left.addView(desk, lpWrap())
                left.addView(View(ctx).apply { setBackgroundColor(ORDER_BAND) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, maxOf(2, (u * 0.3f).toInt())).apply { topMargin = gap * 2 })
                left.addView(tv(u * 3f, white, true, Gravity.CENTER).apply { text = "ÚLTIMAS CHAMADAS"; letterSpacing = 0.06f }, lpWrap(gap))
                val list = col()
                left.addView(list, lpH(1.4f, gap / 2))
                r.addView(left, lpW(34f))
                r.addView(frame, lpW(66f, left = gap * 2))
                inner.addView(r, lpH(1f))
                val foot = row()
                foot.addView(makeTicker(), lpW(1f))
                foot.addView(clockChip(), LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT).apply { leftMargin = gap })
                inner.addView(foot, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (u * 8).toInt()).apply { topMargin = gap })
                val leftW = (sw - ins.left - ins.right - 2 * ip) * 0.34f
                paint = { s, _ ->
                    val cur = s.current
                    ticket.removeAllViews()
                    val rc = RiskColors.of(cur?.risk)
                    val tk = cur?.let { QueueLayout.who(it, showName) } ?: "—"
                    ticket.addView(tv(minOf(u * 20f, leftW / (maxOf(tk.length, 3) * 0.62f)), if (rc != null) RiskColors.textOn(rc) else lime, true, Gravity.CENTER).apply {
                        text = tk
                        if (rc != null) background = colorBg(rc)
                    }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                    desk.text = cur?.let { QueueCallCard.text(it, false).desk }?.ifEmpty { "—" } ?: "Aguarde a chamada"
                    list.removeAllViews()
                    val prev = QueueLayout.previous(s, 4)
                    for (i in 0 until 4) {
                        val call = prev.getOrNull(i)
                        val l = row().apply { gravity = Gravity.CENTER_VERTICAL }
                        if (call != null) {
                            l.addView(tv(u * 4.4f, lime, true).apply { text = call.ticket }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                            l.addView(tv(u * 3.4f, white, true, Gravity.END or Gravity.CENTER_VERTICAL).apply { text = call.desk.ifEmpty { "—" } }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.2f))
                        }
                        list.addView(l, lpH(1f, if (i > 0) gap / 2 else 0))
                    }
                }
            }
            QueueLayout.CLASSIC -> error("o painel queue é montado pelo MainActivity")
        }
        val root = FrameLayout(ctx)
        root.addView(content, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        // sem vídeo: a moldura fica com 1 px no canto (o tocador segue ligado; a tela mostra só a senha)
        if (!style.video) root.addView(frame, FrameLayout.LayoutParams(1, 1, Gravity.TOP or Gravity.START))
        // o cartão "pronto" do queue-pedidos por cima de tudo
        overlay?.let { root.addView(it, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)) }
        return QueueBoard(root, clock, date, paint).also { it.showReady = showReady }
    }

    /** Amarelo da faixa e do cartão "pronto" do queue-pedidos (e da moldura do queue-classica). */
    const val ORDER_BAND = 0xFFFACC15.toInt()
    const val ORDER_GREEN = 0xFF15803D.toInt()
    /** O amarelo-limão das senhas do queue-classica. */
    const val LIME = 0xFFE6FF3F.toInt()

    private fun dot(color: Int, size: Float) = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(color)
        setStroke(maxOf(1, (size / 10).toInt()), Color.WHITE)
        setBounds(0, 0, size.toInt(), size.toInt())
    }
}

/**
 * Fundo com a borda esquerda ondulada (o painel PRONTO do queue-pedidos, 01/12): uma onda senoidal de [amp] px de altura e
 * [len] px de comprimento descendo pela esquerda; o resto do retângulo na cor [fill]. O que fica à esquerda da onda é o
 * fundo de quem está atrás (o lilás do PREPARANDO).
 */
class WavyEdge(fill: Int, private val amp: Float, private val len: Float) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = fill; style = Paint.Style.FILL }
    private val path = Path()

    override fun draw(canvas: Canvas) {
        val b = bounds
        if (b.isEmpty) return
        val top = b.top.toFloat()
        val bottom = b.bottom.toFloat()
        val mid = b.left + amp
        fun x(y: Float) = mid + amp * Math.sin(2.0 * Math.PI * (y - top) / len).toFloat()
        path.reset()
        path.moveTo(b.right.toFloat(), top)
        path.lineTo(x(top), top)
        var y = top
        val step = maxOf(2f, len / 24f)
        while (y < bottom) {
            path.lineTo(x(y), y)
            y += step
        }
        path.lineTo(x(bottom), bottom)
        path.lineTo(b.right.toFloat(), bottom)
        path.close()
        canvas.drawPath(path, paint)
    }

    override fun setAlpha(alpha: Int) {
        paint.alpha = alpha
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        paint.colorFilter = colorFilter
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
