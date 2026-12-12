package br.com.digitalisp.telas.core

import org.json.JSONArray
import org.json.JSONObject

/**
 * Os SPOTS (DIGITAL ISP, 11/12): áudios que interrompem a programação (`signage.spots`, contrato em
 * public/shared/spots.js). Na hora do spot, a tela cala a rádio, a música de fundo, o vídeo e o YouTube, toca as faixas
 * em sequência e devolve o som. A conta de "toca neste minuto?" é a mesma do servidor e do app da Samsung/LG.
 */
data class SpotTrack(val url: String, val name: String)

data class SpotCfg(
    val id: String, val name: String, val tracks: List<SpotTrack>, val volume: Int,
    /** dias da semana (0 = domingo); vazio = todos */
    val days: List<Int>,
    /** a cada tantos minutos (0 = só os horários), dentro da faixa [from, to) em minutos do dia */
    val every: Int, val from: Int, val to: Int,
    /** horários fixos, em minutos do dia */
    val times: List<Int>,
    /** só nesses blocos da grade (os layouts escolhidos); null = em qualquer bloco */
    val blocks: Set<String>?,
)

object Spots {
    const val MAX_SPOTS = 30
    const val MAX_TRACKS = 20
    /** O spot que não começou até este tempo depois do minuto dele não toca mais (a tela estava ocupada ou desligada). */
    const val LATE_MS = 50_000L

    fun parse(arr: JSONArray?): List<SpotCfg> {
        if (arr == null) return emptyList()
        val out = ArrayList<SpotCfg>()
        val seen = HashSet<String>()
        for (i in 0 until arr.length()) {
            if (out.size >= MAX_SPOTS) break
            val s = spot(arr.optJSONObject(i)) ?: continue
            if (seen.add(s.id)) out.add(s)
        }
        return out
    }

    fun spot(o: JSONObject?): SpotCfg? {
        if (o == null) return null
        val id = ConfigParser.str(o, "id")?.take(64) ?: return null
        val tracks = ArrayList<SpotTrack>()
        o.optJSONArray("tracks")?.let { a ->
            for (i in 0 until a.length()) {
                if (tracks.size >= MAX_TRACKS) break
                val t = a.optJSONObject(i) ?: continue
                val url = Urls.clean(ConfigParser.str(t, "url")) ?: continue
                tracks.add(SpotTrack(url, (ConfigParser.str(t, "name") ?: "").take(80)))
            }
        }
        if (tracks.isEmpty()) return null
        val days = ints(o.optJSONArray("days")).filter { it in 0..6 }.distinct()
        val times = ints(o.optJSONArray("times")).filter { it in 0..1439 }.distinct().take(48)
        val every = o.optInt("every", 0).let { if (it in 5..720) it else 0 }
        if (every == 0 && times.isEmpty()) return null
        val from = o.optInt("from", 0).coerceIn(0, 1439)
        val to = o.optInt("to", 1440).coerceIn(1, 1440)
        val blocks = o.optJSONArray("blocks")?.let { a -> (0 until a.length()).mapNotNull { a.optString(it).takeIf { s -> s.isNotEmpty() }?.take(64) }.toSet() }
        return SpotCfg(id, (ConfigParser.str(o, "name") ?: "").take(80), tracks, o.optInt("volume", 100).coerceIn(10, 100), days, every, from, to, times, blocks)
    }

    private fun ints(a: JSONArray?): List<Int> {
        if (a == null) return emptyList()
        return (0 until a.length()).mapNotNull { i -> a.opt(i).let { v -> (v as? Number)?.toInt() } }
    }

    /** O spot toca neste minuto (dia da semana e minuto do dia no fuso da grade)? "A cada 15 das 08:00 às 22:00": 08:00, 08:15… 21:45. */
    fun dueAt(s: SpotCfg, dow: Int, minute: Int): Boolean {
        if (s.days.isNotEmpty() && dow !in s.days) return false
        if (minute in s.times) return true
        if (s.every <= 0) return false
        return minute >= s.from && minute < s.to && (minute - s.from) % s.every == 0
    }

    /**
     * O spot da vez: o primeiro que toca neste minuto, vale no bloco do ar e ainda não tocou (a chave do minuto).
     * blockId: o bloco da grade no ar (null = nenhum). played: as chaves já tocadas ("id|data|minuto").
     * Devolve o spot e a chave, ou null.
     */
    fun pick(spots: List<SpotCfg>, l: SignageLocal, secondOfMinuteMs: Long, blockId: String?, played: Set<String>): Pair<SpotCfg, String>? {
        if (secondOfMinuteMs > LATE_MS) return null
        for (s in spots) {
            if (s.blocks != null && (blockId == null || blockId !in s.blocks)) continue
            if (!dueAt(s, l.dow, l.minute)) continue
            val key = "${s.id}|${l.date}|${l.minute}"
            if (key in played) continue
            return s to key
        }
        return null
    }
}
