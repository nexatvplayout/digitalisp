package br.com.digitalisp.telas.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Os pedidos da lanchonete (01/12, painel queue-pedidos): o estado, o evento `order`, a config e os cartões "pronto". */
class OrdersTest {
    private fun o(id: Long, code: String = "$id", at: Long = id * 1000) = QueueOrder(id, code, at)

    @Test fun estadoComPedidos() {
        val s = QueueParser.snapshot(
            """{"current":null,"last":[],"orders":{"preparing":[{"id":12,"code":"37","at":5},{"id":13,"code":"a1b","at":6},{"id":12,"code":"37"},
                {"id":14,"code":"1234567"},{"id":15,"code":"3-7"},{"id":16}],"ready":[{"id":11,"code":"36","at":4}]}}""",
        )!!
        // repetido, código longo demais, com hífen e sem código ficam de fora; minúsculas viram maiúsculas
        assertEquals(listOf(o(12, "37", 5), o(13, "A1B", 6)), s.orders.preparing)
        assertEquals(listOf(o(11, "36", 4)), s.orders.ready)
        val st = QueueReducer.onSnapshot(QueueState(), s)
        assertEquals(s.orders, st.orders)
    }

    @Test fun estadoSemPedidosEAte40() {
        assertEquals(QueueOrders(), QueueParser.snapshot("""{"current":null,"last":[]}""")!!.orders)
        assertEquals(QueueOrders(), QueueParser.snapshot("""{"orders":null}""")!!.orders)
        assertEquals(QueueOrders(), QueueParser.snapshot("""{"orders":{"preparing":"x"}}""")!!.orders)
        val many = (1..50).joinToString(",") { """{"id":$it,"code":"$it"}""" }
        assertEquals(40, QueueParser.snapshot("""{"orders":{"preparing":[$many],"ready":[$many]}}""")!!.orders.preparing.size)
        // os construtores antigos continuam valendo (pedidos vazios)
        assertEquals(QueueOrders(), QueueSnapshot(null, emptyList(), null).orders)
        assertEquals(QueueOrders(), QueueState().orders)
    }

    @Test fun eventoOrder() {
        val ev = QueueParser.orderEvent("""{"id":11,"code":"36","status":"ready","at":9}""")!!
        assertEquals(QueueOrderEvent(o(11, "36", 9), "ready"), ev)
        assertEquals("back", QueueParser.orderEvent("""{"id":11,"code":"36","status":"BACK"}""")!!.status)
        assertEquals("done", QueueParser.orderEvent("""{"id":11,"code":"36","status":"done"}""")!!.status)
        assertNull(QueueParser.orderEvent("""{"id":11,"code":"36","status":"cancelado"}"""))
        assertNull(QueueParser.orderEvent("""{"id":11,"status":"ready"}"""))
        assertNull(QueueParser.orderEvent("lixo"))
    }

    @Test fun reducerDoEventoOrder() {
        var s = QueueState(orders = QueueOrders(listOf(o(1), o(2), o(3)), listOf(o(9))))
        s = QueueReducer.onOrder(s, QueueOrderEvent(o(2), "ready"))
        assertEquals(listOf(1L, 3L), s.orders.preparing.map { it.id })
        assertEquals(listOf(2L, 9L), s.orders.ready.map { it.id })
        s = QueueReducer.onOrder(s, QueueOrderEvent(o(9), "back"))
        assertEquals(listOf(1L, 3L, 9L), s.orders.preparing.map { it.id })
        assertEquals(listOf(2L), s.orders.ready.map { it.id })
        s = QueueReducer.onOrder(s, QueueOrderEvent(o(2), "done"))
        assertTrue(s.orders.ready.isEmpty())
        // a chamada de senha não apaga os pedidos
        val after = QueueReducer.onCall(s, QueueCall(5, "A001", "Guichê 1", null, false, 1), 0L).state
        assertEquals(s.orders, after.orders)
    }

    @Test fun configPadraoEComTextos() {
        val off = ConfigParser.parse("""{"layout":"queue-pedidos","queue":{"enabled":true}}""")!!
        assertEquals(OrdersCfg(), off.queue.orders)
        assertEquals("Ficou pronto!", off.queue.orders.title)
        assertEquals(8, off.queue.orders.seconds)
        assertEquals("", off.queue.orders.message)
        val on = ConfigParser.parse(
            """{"layout":"queue-pedidos","queue":{"enabled":true,"orders":{"title":"Saiu!","hint":"Retire no balcão 2","message":"Promoção do dia","seconds":12}}}""",
        )!!
        assertEquals(OrdersCfg("Saiu!", "Retire no balcão 2", "Promoção do dia", 12), on.queue.orders)
    }

    @Test fun segundosDe3a30() {
        assertEquals(8, OrdersCfg.seconds(null))
        assertEquals(8, OrdersCfg.seconds(0))
        assertEquals(8, OrdersCfg.seconds(-5))
        assertEquals(3, OrdersCfg.seconds(1))
        assertEquals(30, OrdersCfg.seconds(99))
        assertEquals(15, OrdersCfg.seconds(15))
        fun secs(raw: String) = ConfigParser.parse("""{"queue":{"enabled":true,"orders":{"seconds":$raw}}}""")!!.queue.orders.seconds
        assertEquals(3, secs("2"))
        assertEquals(30, secs("31"))
        assertEquals(8, secs("null"))
    }

    @Test fun cartoesUmDeCadaVez() {
        val q = ReadyCards(seconds = 5)
        assertTrue(q.push(o(1), 0L))
        assertEquals(1L, q.shown!!.id)
        assertEquals(5_000L, q.until)
        assertFalse("o mesmo pedido não entra de novo", q.push(o(1), 100L))
        assertFalse("o segundo espera", q.push(o(2), 200L))
        assertFalse(q.push(o(3), 300L))
        assertFalse(q.push(o(2), 400L))
        assertEquals(2, q.pending)
        assertFalse(q.advance(4_999L))
        assertTrue(q.advance(5_000L))
        assertEquals(2L, q.shown!!.id)
        q.drop(3) // voltou para o preparo antes de aparecer
        assertTrue(q.advance(10_000L))
        assertNull(q.shown)
        assertFalse(q.advance(20_000L))
    }

    @Test fun cartaoRespeitaOLimiteDeSegundos() {
        val q = ReadyCards(seconds = 100)
        q.push(o(1), 0L)
        assertEquals(30_000L, q.until)
        q.clear()
        q.seconds = 1
        q.push(o(2), 0L)
        assertEquals(3_000L, q.until)
    }

    @Test fun vozDoPedido() {
        assertEquals("Pedido trinta e seis pronto", SpeechText.order("36"))
        assertEquals("Pedido sete pronto", SpeechText.order("7"))
        assertEquals("Pedido um dois três pronto", SpeechText.order("123"))
        assertEquals("Pedido á um pronto", SpeechText.order("a1"))
    }

    @Test fun cacheGuardaOsPedidos() {
        val s = QueueState(orders = QueueOrders(listOf(o(1, "10")), listOf(o(2, "11"))))
        val back = QueueCache.restore(QueueCache.toJson(s, false), false)!!
        assertEquals(s.orders, back.orders)
        assertFalse(QueueCache.same(QueueState(), s))
    }
}
