# Modelo contable — Activo, Pasivo y Patrimonio automáticos

Este documento es la especificación del módulo que diferencia al producto: **todo evento operativo
genera su asiento de partida doble sin intervención humana**. El dueño nunca "carga contabilidad";
la contabilidad es un subproducto de operar.

---

## 1. Plan de cuentas base (plantilla complejo deportivo)

### 1 · ACTIVO
```
1.1   ACTIVO CORRIENTE
1.1.1   Caja
1.1.2   Bancos
1.1.3   Cobros electrónicos a acreditar   (Mercado Pago / Stripe en tránsito)
1.1.4   Deudores por servicios            (cuenta corriente de clientes y socios)
1.1.5   Mercaderías                       (kiosco, indumentaria)
1.1.6   Insumos                           (arena de sílice, redes, pelotas, químicos)
1.1.7   IVA crédito fiscal
1.1.8   Gastos pagados por adelantado     (seguros, alquiler del predio)

1.2   ACTIVO NO CORRIENTE
1.2.1   Terrenos
1.2.2   Edificios y obra civil
1.2.3   Canchas — césped sintético / superficie
1.2.4   Canchas — estructura y cerramiento
1.2.5   Iluminación
1.2.6   Equipamiento deportivo
1.2.7   Mobiliario, informática y POS
1.2.8   Rodados
1.2.9   (–) Depreciación acumulada        [regularizadora del activo]
```

### 2 · PASIVO
```
2.1   PASIVO CORRIENTE
2.1.1   Proveedores
2.1.2   Anticipos de clientes             ← señas y reservas cobradas no jugadas
2.1.3   Packs de horas no consumidos      ← ingreso diferido
2.1.4   Membresías cobradas por adelantado ← ingreso diferido
2.1.5   Sueldos a pagar
2.1.6   Cargas sociales a pagar
2.1.7   IVA débito fiscal
2.1.8   Impuestos a pagar
2.1.9   Préstamos — porción corriente
2.1.10  Tarjetas de crédito a pagar

2.2   PASIVO NO CORRIENTE
2.2.1   Préstamos bancarios — largo plazo
2.2.2   Provisión por recambio de superficie   (opcional, recomendada)
```

### 3 · PATRIMONIO NETO
```
3.1.1   Capital / Aportes de los socios
3.1.2   Aportes irrevocables
3.1.3   Resultados acumulados
3.1.4   Resultado del ejercicio
3.1.5   (–) Retiros de los socios
```

### 4 · INGRESOS
```
4.1.1   Alquiler de canchas
4.1.2   Membresías y abonos
4.1.3   Escuela / clases
4.1.4   Torneos e inscripciones
4.1.5   Kiosco y bar
4.1.6   Alquiler de equipamiento
4.1.7   Publicidad y sponsors
4.1.8   Penalidades por no-show
```

### 5 · COSTOS Y GASTOS
```
5.1.1   Costo de mercadería vendida
5.2.1   Sueldos y jornales
5.2.2   Cargas sociales
5.3.1   Energía eléctrica          ← imputable por cancha vía horas de luz
5.3.2   Agua y gas
5.3.3   Internet y telefonía
5.4.1   Mantenimiento de canchas
5.4.2   Reparaciones e insumos
5.5.1   Alquiler del predio
5.5.2   Seguros
5.5.3   Comisiones de medios de pago
5.5.4   Marketing y publicidad
5.5.5   Honorarios profesionales
5.6.1   Depreciación del ejercicio
5.7.1   Intereses y gastos bancarios
5.8.1   Impuestos y tasas
```

---

## 2. Asientos automáticos por evento

> Convención: **D** = Debe, **H** = Haber. Todo asiento lleva `source_type`, `source_id`, `venue_id`,
> `cost_center_id` (la cancha) y `event_id` único para idempotencia.

| # | Evento operativo | Asiento |
|---|---|---|
| 1 | **Seña / reserva cobrada por adelantado** | D `1.1.1 Caja` (o `1.1.3` si es online) · H `2.1.2 Anticipos de clientes` |
| 2 | **Turno jugado** (se devenga el ingreso) | D `2.1.2 Anticipos` · H `4.1.1 Alquiler de canchas` · H `2.1.7 IVA débito` |
| 3 | **Turno cobrado al momento de jugar** | D `1.1.1 Caja` · H `4.1.1` · H `2.1.7 IVA débito` |
| 4 | **Turno a cuenta corriente** | D `1.1.4 Deudores` · H `4.1.1` · H `2.1.7` |
| 5 | **Cobro de cuenta corriente** | D `1.1.1 Caja` · H `1.1.4 Deudores` |
| 6 | **Venta de pack de 10 horas** | D `1.1.1 Caja` · H `2.1.3 Packs no consumidos` |
| 7 | **Consumo de 1 hora del pack** | D `2.1.3` · H `4.1.1` · H `2.1.7` |
| 8 | **Pack vencido sin usar** | D `2.1.3` · H `4.1.1` (ingreso por caducidad, según política) |
| 9 | **Membresía mensual cobrada** | D `1.1.1/1.1.3` · H `2.1.4 Membresías por adelantado` |
| 10 | **Devengamiento mensual de membresía** | D `2.1.4` · H `4.1.2` · H `2.1.7` |
| 11 | **No-show con penalidad** | D `2.1.2 Anticipos` · H `4.1.8 Penalidades` (y devolución del resto si aplica) |
| 12 | **Cancelación con reintegro** | D `2.1.2 Anticipos` · H `1.1.1 Caja` |
| 13 | **Venta de kiosco** | D `1.1.1` · H `4.1.5` · H `2.1.7` — **y además** D `5.1.1 CMV` · H `1.1.5 Mercaderías` |
| 14 | **Compra de mercadería a crédito** | D `1.1.5 Mercaderías` · D `1.1.7 IVA crédito` · H `2.1.1 Proveedores` |
| 15 | **Pago a proveedor** | D `2.1.1` · H `1.1.2 Bancos` |
| 16 | **Liquidación de sueldos** | D `5.2.1 Sueldos` · D `5.2.2 Cargas sociales` · H `2.1.5 Sueldos a pagar` · H `2.1.6 Cargas a pagar` |
| 17 | **Pago de sueldos** | D `2.1.5` · H `1.1.2 Bancos` |
| 18 | **Factura de luz** | D `5.3.1 Energía` · D `1.1.7 IVA crédito` · H `2.1.1 Proveedores` — prorrateo por horas de iluminación entre centros de costo |
| 19 | **Alta de activo fijo** (LED nuevo) | D `1.2.5 Iluminación` · D `1.1.7 IVA crédito` · H `1.1.2 Bancos` o `2.1.1` |
| 20 | **Depreciación mensual** (job automático) | D `5.6.1 Depreciación` · H `1.2.9 Depreciación acumulada` — imputada al centro de costo de la cancha |
| 21 | **Baja o venta de activo** | D `1.2.9 Dep. acumulada` · D `1.1.1 Caja` · H `1.2.x Activo` · H/D `Resultado por venta de bienes de uso` |
| 22 | **Toma de préstamo** | D `1.1.2 Bancos` · H `2.2.1 Préstamos LP` |
| 23 | **Cuota de préstamo** | D `2.1.9 Préstamos corriente` (capital) · D `5.7.1 Intereses` · H `1.1.2 Bancos` |
| 24 | **Reclasificación anual de deuda** | D `2.2.1 LP` · H `2.1.9 Corriente` |
| 25 | **Comisión de pasarela de pago** | D `5.5.3 Comisiones` · D `1.1.7 IVA crédito` · H `1.1.3 Cobros a acreditar` |
| 26 | **Acreditación de cobro electrónico** | D `1.1.2 Bancos` · H `1.1.3 Cobros a acreditar` |
| 27 | **Aporte del dueño** | D `1.1.2 Bancos` · H `3.1.1 Capital` |
| 28 | **Retiro del dueño** | D `3.1.5 Retiros` · H `1.1.1/1.1.2` |
| 29 | **Inscripción a torneo** | D `1.1.1` · H `2.1.2 Anticipos` → al jugarse: H `4.1.4 Torneos` |
| 30 | **Premio de torneo pagado** | D `5.5.4 Marketing/Premios` · H `1.1.1 Caja` |
| 31 | **Diferencia de arqueo de caja** | D o H `Sobrantes/Faltantes de caja` contra `1.1.1` |
| 32 | **Cierre de ejercicio** | Cancelación de cuentas 4 y 5 contra `3.1.4 Resultado del ejercicio`, y luego a `3.1.3 Resultados acumulados` |

---

## 3. Invariantes que el sistema debe garantizar

1. `Σ Debe = Σ Haber` en **cada** asiento. Un asiento desbalanceado no se persiste: la transacción falla.
2. `Activo = Pasivo + Patrimonio Neto` en cualquier fecha de corte, con diferencia **exactamente** cero.
3. Todo movimiento de dinero tiene asiento; todo asiento tiene evento de origen rastreable (`source_type` + `source_id`).
4. Un mismo `event_id` **nunca** produce dos asientos (índice único → idempotencia ante reintentos).
5. Los asientos no se editan ni se borran: corrección sólo por contra-asiento con referencia al original.
6. Un período cerrado no admite asientos nuevos; reabrirlo queda auditado con usuario, fecha y motivo.
7. Los importes se guardan en **enteros (centavos)** con moneda explícita. Prohibido `float`.
8. Dinero cobrado y todavía no prestado como servicio es **pasivo**, jamás ingreso.

---

## 4. Activos fijos y depreciación

| Activo | Vida útil sugerida | Método | Observación |
|---|---|---|---|
| Césped sintético fútbol | 8 años (o por horas de uso) | Lineal o por unidades de uso | El desgaste es proporcional a las horas jugadas → el sistema ya las tiene |
| Superficie de pádel | 10 años | Lineal | Recambio de arena como gasto de mantenimiento |
| Estructura y cerramiento | 20 años | Lineal | |
| Iluminación LED | 10 años | Lineal | |
| Iluminación halógena | 5 años | Lineal | El simulador compara payback contra LED |
| Equipamiento deportivo | 3 años | Lineal | |
| Informática y POS | 3 años | Lineal | |
| Obra civil | 30–50 años | Lineal | |

Un job mensual genera la depreciación de cada activo, imputada al **centro de costo de la cancha**.
Esto habilita la única métrica que realmente importa a la hora de invertir:

> **Margen real por cancha** = ingresos de la cancha − costos directos − prorrateo de indirectos − **depreciación**

Sin la última resta, toda cancha parece rentable hasta el día en que hay que cambiar el césped.

---

## 5. Puente entre operación y contabilidad

```
  Evento de dominio            Outbox            Motor de asientos          Ledger
 ───────────────────       ─────────────      ────────────────────      ──────────────
  BookingPaid          →   domain_events  →   regla #1               →  journal_entry
  BookingConsumed      →   domain_events  →   regla #2               →  journal_entry
  SaleCompleted        →   domain_events  →   reglas #13             →  journal_entry
  MonthlyDepreciation  →   cron job       →   regla #20              →  journal_entry
```

Las reglas viven en una **tabla configurable** (evento → cuentas debe/haber → criterio de imputación),
no incrustadas en el código. Así se adapta el plan de cuentas por país o por cliente sin tocar el dominio.
