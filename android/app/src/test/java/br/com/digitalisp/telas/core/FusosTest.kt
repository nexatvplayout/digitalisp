package br.com.digitalisp.telas.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class FusosTest {
    private val h = 3_600_000

    @Test
    fun brasiliaSemHorarioDeVerao() {
        // 12/12/2026 02:11 UTC = 23:11 em Brasília (o horário de verão acabou em 2019)
        val ms = 1_797_041_460_000L
        val z = Fusos.of("America/Sao_Paulo")
        assertEquals(-3 * h, z.getOffset(ms))
        assertFalse(z.inDaylightTime(java.util.Date(ms)))
        assertEquals("America/Sao_Paulo", z.id)
    }

    @Test
    fun outrosFusosNaoMudam() {
        val ms = 1_797_041_460_000L
        // Nova York em dezembro: -5; Sydney em dezembro: horário de verão, +11
        assertEquals(-5 * h, Fusos.of("America/New_York").getOffset(ms))
        assertEquals(11 * h, Fusos.of("Australia/Sydney").getOffset(ms))
    }

    @Test
    fun idNuloVaiParaBrasilia() {
        assertEquals("America/Sao_Paulo", Fusos.of(null).id)
    }
}
