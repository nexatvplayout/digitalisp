package br.com.digitalisp.telas.core

import java.util.SimpleTimeZone
import java.util.TimeZone

/**
 * Os fusos do app. O Brasil não tem horário de verão desde 2019 (Decreto 9.772), mas a TV box com a tabela de fusos
 * antiga (Android 9 de 2018 e afins, que às vezes se diz "Android 16") ainda adianta 1 hora de novembro a fevereiro em
 * America/Sao_Paulo: em 11/12/2026 o relógio da tela mostrava 00:11 às 23:11. Para os fusos do Brasil com horário de
 * verão na tabela do aparelho, vale o deslocamento fixo (o rawOffset) e o mesmo id.
 */
object Fusos {
    private val BRASIL = setOf(
        "America/Sao_Paulo", "America/Bahia", "America/Fortaleza", "America/Recife", "America/Maceio", "America/Belem",
        "America/Araguaina", "America/Santarem", "America/Campo_Grande", "America/Cuiaba", "America/Manaus",
        "America/Porto_Velho", "America/Boa_Vista", "America/Rio_Branco", "America/Eirunepe", "America/Noronha",
        "Brazil/East", "Brazil/West", "Brazil/Acre", "Brazil/DeNoronha",
    )

    /** O fuso pelo id (IANA), sem o horário de verão antigo nos fusos do Brasil. */
    fun of(id: String?): TimeZone {
        val z = TimeZone.getTimeZone(id ?: "America/Sao_Paulo")
        return if (z.id in BRASIL && z.useDaylightTime()) SimpleTimeZone(z.rawOffset, z.id) else z
    }

    /** O fuso do aparelho, com a mesma correção. */
    fun aparelho(): TimeZone = of(TimeZone.getDefault().id)
}
