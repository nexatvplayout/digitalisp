package br.com.digitalisp.telas.core

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Os spots e a lista de músicas (DIGITAL ISP, 11/12): a leitura do contrato e a conta de "toca neste minuto?". */
class SpotsTest {
    private val sha = "ab".repeat(32)
    private val img = """{"url":"https://a.exemplo/f.jpg","sha256":"$sha","bytes":1000}"""
    private fun sig(extra: String, audio: String = "") = Signage.parse(JSONObject("""{"tz":"America/Sao_Paulo","blocks":[{"id":"s1","layout":{"orientation":"land","zones":[{"id":"main","kind":"playlist","x":0,"y":0,"w":100,"h":100}]$audio},"days":[],"from":0,"to":1440,"zones":{"main":[{"id":"m1","kind":"image","seconds":10,"image":$img}]}}]$extra}"""))!!

    @Test fun leSpots() {
        val s = sig(""","spots":[
            {"id":"p1","name":"Ofertas","tracks":[{"url":"https://a.exemplo/o.mp3","name":"Oferta"}],"volume":90,"days":[1,2,3,4,5],"every":15,"from":480,"to":1320,"times":[]},
            {"id":"p2","name":"Fechamento","tracks":[{"url":"https://a.exemplo/f.mp3"},{"url":"nada"}],"every":0,"times":[1310],"blocks":["s1"]},
            {"id":"p3","name":"Sem faixa","tracks":[],"every":15},
            {"id":"p4","name":"Sem regra","tracks":[{"url":"https://a.exemplo/x.mp3"}],"every":0,"times":[]}
        ]""")
        assertEquals(listOf("p1", "p2"), s.spots.map { it.id })
        val p1 = s.spots[0]
        assertEquals(90, p1.volume); assertEquals(15, p1.every); assertEquals(480, p1.from); assertEquals(1320, p1.to); assertNull(p1.blocks)
        assertEquals(listOf("https://a.exemplo/f.mp3"), s.spots[1].tracks.map { it.url })
        assertEquals(setOf("s1"), s.spots[1].blocks)
        // sem a chave: nenhum spot (o servidor antigo)
        assertTrue(sig("").spots.isEmpty())
    }

    @Test fun naHora() {
        val p = Spots.spot(JSONObject("""{"id":"p1","tracks":[{"url":"https://a.exemplo/o.mp3"}],"days":[1,2,3,4,5],"every":15,"from":480,"to":1320}"""))!!
        assertTrue(Spots.dueAt(p, 1, 480)); assertTrue(Spots.dueAt(p, 1, 495)); assertFalse(Spots.dueAt(p, 1, 496))
        assertFalse(Spots.dueAt(p, 1, 1320)); assertFalse(Spots.dueAt(p, 0, 480)); assertFalse(Spots.dueAt(p, 1, 465))
        val h = Spots.spot(JSONObject("""{"id":"p2","tracks":[{"url":"https://a.exemplo/o.mp3"}],"times":[720,1110]}"""))!!
        assertTrue(Spots.dueAt(h, 0, 720)); assertTrue(Spots.dueAt(h, 6, 1110)); assertFalse(Spots.dueAt(h, 3, 721))
    }

    @Test fun escolheUmaVezPorMinuto() {
        val p = Spots.spot(JSONObject("""{"id":"p1","tracks":[{"url":"https://a.exemplo/o.mp3"}],"every":15}"""))!!
        val b = Spots.spot(JSONObject("""{"id":"p2","tracks":[{"url":"https://a.exemplo/o.mp3"}],"times":[600],"blocks":["s9"]}"""))!!
        val l = SignageLocal(1, 600, "2026-12-14", 0, "2026-12-13")
        val got = Spots.pick(listOf(b, p), l, 3_000L, "s1", emptySet())
        assertNotNull(got)
        assertEquals("p1", got!!.first.id) // o p2 é só do bloco s9
        assertEquals("p1|2026-12-14|600", got.second)
        assertNull(Spots.pick(listOf(b, p), l, 3_000L, "s1", setOf(got.second)), "já tocou neste minuto")
        assertNull(Spots.pick(listOf(p), l, 55_000L, "s1", emptySet()), "tarde demais no minuto")
        assertEquals("p2", Spots.pick(listOf(b), l, 0L, "s9", emptySet())!!.first.id)
        assertNull(Spots.pick(listOf(b), l, 0L, null, emptySet()))
    }

    @Test fun listaDeMusicas() {
        val a = ""","audio":{"kind":"radio","id":"lista:3","name":"Loja","url":"https://a.exemplo/1.mp3","volume":80,"loop":true,"shuffle":true,"tracks":[{"url":"https://a.exemplo/1.mp3","name":"Um"},{"url":"https://a.exemplo/2.mp3","name":"Dois"},{"url":"ftp://x"}]}"""
        val au = sig("", a).blocks[0].layout.audio!!
        assertEquals(listOf("https://a.exemplo/1.mp3", "https://a.exemplo/2.mp3"), au.playlist)
        assertTrue(au.shuffle)
        // a rádio de sempre: só o url
        val r = sig("", ""","audio":{"kind":"radio","id":"7","name":"R","url":"http://r.exemplo/s","volume":50}""").blocks[0].layout.audio!!
        assertEquals(listOf("http://r.exemplo/s"), r.playlist)
        assertFalse(r.shuffle)
    }

    private fun assertNull(v: Any?, msg: String) = org.junit.Assert.assertNull(msg, v)
}
