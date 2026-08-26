# Plan de implementación — CanchaOS

> Para aprobación del cliente antes de escribir código, según el punto 1 del encargo.
> Contexto: **Argentina hoy, España y México en 12 meses** · fútbol 5, fútbol 11 y pádel ·
> 1 sede con 6 canchas hoy, 3 sedes con 20 canchas como objetivo · Mercado Pago ·
> Next.js + PostgreSQL + Prisma · recepción con tablet y dueño desde el celular.

---

## 1. Punto de partida: esto no arranca de cero

Antes de proponer nada conviene decir qué ya está construido, probado y corriendo en este
repositorio. El encargo pide un plan; el plan sería deshonesto si ignorara lo que existe.

| Bloque del encargo | Estado | Evidencia |
|---|---|---|
| **Núcleo internacional** (moneda, tiempo, impuestos, idioma) | ~95 % | `src/core/`, 14 países en `src/regions/`, 19 pruebas |
| **Contabilidad patrimonial** | ~70 % | Partida doble, 27 reglas como datos, 4 planes de cuentas, activos con depreciación, Balance y Estado de Resultados |
| **Reservas** | ~35 % | Alta, estados, cobros, anti-solape garantizado en base; falta casi toda la operación fina |
| **Capacidad y analítica** | ~30 % | Ocupación, RevPACH, horas ociosas, mapa de calor; faltan los KPIs económicos |
| **Palancas anti-hueco** | 0 % | Ninguna implementada |
| **POS, operaciones, torneos** | 0 % | Sin modelo |
| **Arquitectura pedida** (Next.js, Prisma, Redis, offline) | 0 % | Hoy es JavaScript sin dependencias sobre SQLite |

**Invariantes:** 9 de 11 garantizados y probados. Los dos que faltan son precisamente los que
exigen PostgreSQL: el número 5 en su forma `EXCLUDE USING gist` (hoy la garantía es portable, por
unicidad de turno) y el número 8, Row Level Security, escrito en `schema.postgres.sql` pero nunca
ejercitado porque el sistema corre sobre SQLite.

**Conclusión:** lo construido es la mitad difícil y aburrida —dinero, tiempo, impuestos, partida
doble— y está probada. Lo que falta es volumen de producto y la arquitectura que el cliente pide.

---

## 2. Qué cambia con este contexto de cliente

Cinco cosas del contexto no estaban contempladas y modifican el plan:

**Argentina, España y México.** Argentina y España ya tienen su plan de cuentas local. **México
usa hoy el genérico**, lo cual funciona pero no le sirve a un contador mexicano: hay que escribir
el pack del Código Agrupador del SAT. Es un archivo, entra en Fase 1.

**Fútbol 11.** Rompe un supuesto: hoy toda cancha tiene un turno de duración fija. Una cancha de
fútbol 11 se alquila 60, 90 o 120 minutos, y además **se subdivide**: dos canchas de fútbol 5
dentro de una de 11. Reservar la grande tiene que bloquear las dos chicas. Eso es un modelo de
recursos padre-hijo, no una columna más.

**Mercado Pago.** Tres piezas, no una: el checkout, el webhook de confirmación —que debe ser
idempotente, porque Mercado Pago reintenta— y la conciliación de la liquidación, con su comisión
y su desfase de acreditación. El dinero de una reserva pagada online no está en el banco: está en
*cobros a acreditar*, que es una cuenta de activo distinta.

**Recepción en tablet y dueño en el celular.** Son dos productos con exigencias opuestas: la
recepción necesita densidad, velocidad y funcionar sin internet; el dueño necesita tres números
grandes y ninguna capacidad de romper nada. No es la misma pantalla en distinto ancho.

**Una sede hoy, tres mañana.** Multi-sede ya está en el modelo. Lo que no está es la
**consolidación**: tres sedes en Argentina son una sola sociedad, un solo balance; pero España y
México serán sociedades distintas, con moneda y plan de cuentas propios. El sistema ya separa
sociedad de sede, así que esto es reporte, no rediseño.

---

## 3. Decisiones de arquitectura

### D1 · Portar, no reescribir

El encargo pide Next.js + PostgreSQL + Prisma. Lo construido no está en ese stack. La pregunta no
es si migrar sino **cuánto se tira**, y la respuesta es: poco.

| Se porta tal cual, sin tocar una línea | Se reescribe |
|---|---|
| `core/money`, `core/time`, `core/tax`, `core/i18n` | Persistencia (SQLite → Prisma) |
| `regions/*.json` — los 14 países | Interfaz (vanilla → Next.js) |
| `ledger/coa/*.json` — los planes de cuentas | Servidor HTTP → rutas de Next.js |
| `ledger/posting-rules.json` — las 27 reglas | |
| La lógica de `posting`, `pricing`, `capacity`, `depreciation` | |

El núcleo se escribió sin entrada/salida a propósito: no sabe que existe una base de datos. Por eso
se muda intacto. Lo acoplado a SQLite es `domain/booking.js` y `ledger/reports.js`, que hacen
consultas directas: ahí el trabajo es mecánico, y **las 47 pruebas existentes son la red** que
comprueba que el comportamiento no cambió.

> Estimación: 5 a 7 días de migración sin ninguna función nueva. Es el costo de tener los
> invariantes 5 y 8 de verdad, y de no seguir apilando código sobre una base que hay que mover.

### D2 · PostgreSQL desde el primer día

No por escala —seis canchas caben en cualquier cosa— sino porque **dos invariantes del encargo son
funciones de PostgreSQL**: Row Level Security y la restricción de exclusión sobre rangos. Sin
PostgreSQL son comentarios en un archivo `.sql`, no garantías.

### D3 · Doble garantía contra la doble reserva

Se mantienen las dos, porque protegen de cosas distintas:

1. **Unicidad de (cancha, turno)** en `booking_slots`. Es la garantía portable y la que cubre el
   99 % de los casos: la grilla normal.
2. **`EXCLUDE USING gist (court_id WITH =, during WITH &&)`** sobre el rango temporal. Cubre lo que
   la grilla no puede: un evento privado de tres horas y cuarto, un torneo que arranca a las 19:45.

Cuesta un índice y elimina una clase entera de bugs.

### D4 · Prisma para el modelo, SQL crudo para el mayor

Prisma para todo lo transaccional del negocio. **Pero los reportes contables se escriben en SQL a
mano**: un balance es una agregación con reglas de signo por tipo de cuenta y particiones por
fecha de corte, y expresarlo en un ORM lo vuelve ilegible y lento. Prisma expone `$queryRaw` para
exactamente esto. La frontera queda explícita: `packages/ledger` lee con SQL, escribe con Prisma.

### D5 · El outbox tiene que procesarse de verdad

Hoy existe la tabla `domain_events` pero nadie la consume: la contabilidad se llama en línea, dentro
de la misma transacción que la reserva. Funciona y es correcto, pero acopla: si una regla de asiento
falla, se cae la reserva. Con Redis y BullMQ el asiento pasa a ser un trabajo en cola, con reintento.
La idempotencia por `event_key` ya está construida, que es lo que hace seguro el reintento.

### D6 · Offline acotado, no offline total

El encargo pide que la recepción siga cobrando sin internet. Offline-first completo —resolución de
conflictos, sincronización bidireccional— es de las cosas más caras que existen. La propuesta:

- **Lectura offline siempre**: la agenda del día se cachea; si se cae internet, se sigue viendo.
- **Cobro offline en cola**: se registra el cobro localmente y se sincroniza al volver.
- **Alta de reserva offline: no.** Es justo lo que no se puede hacer sin el servidor, porque la
  garantía anti-solape vive en la base. Dos recepcionistas offline venderían el mismo turno.

Es una limitación honesta y se la explicamos al cliente, en vez de prometer algo que produce dobles
reservas.

### D7 · Mercado Pago entra como adaptador

El puerto de pagos ya existe. Mercado Pago se registra como una implementación más, declarando a
qué cuenta contable entra el dinero (`PSP_CLEARING`, no `BANK`) y su comisión. El día que el cliente
quiera Stripe en España, es otro archivo.

### D8 · México necesita su plan de cuentas

Entra en Fase 1: `src/ledger/coa/mx.json` con el Código Agrupador del SAT. Lo que no se mapee se
hereda del genérico, así que el pack puede empezar por las 15 cuentas que se usan de verdad.

### D9 · Recursos padre-hijo para el fútbol 11

Una cancha pasa a poder tener hijas. Reservar la madre ocupa los turnos de las hijas y viceversa.
Se resuelve **sin lógica nueva de solape**: al insertar los turnos, se insertan también los de los
recursos relacionados. La misma clave primaria sigue siendo la garantía.

---

## 4. Modelo de datos

Multi-tenant por `organization_id`, con RLS en todas las tablas. Importes siempre en enteros de la
unidad mínima, con moneda explícita. Fechas en UTC, con la zona de la sede al lado.

### Núcleo y accesos
```
Organization      id · name · regionCode · coaPack · baseCurrency · fiscalStartMonth
Venue             orgId · name · regionCode · timezone · locale · currency · open/close · address
Court             venueId · parentCourtId? · name · sport · surface · slotMinutes ·
                  minDurationMin · maxDurationMin · hasLighting · active · costCenterId
CostCenter        orgId · venueId? · courtId?              (imputación de gastos y depreciación)
User              email · name · locale
OrgMember         userId · orgId · venueId? · role         (OWNER MANAGER FRONT_DESK
                                                            MAINTENANCE ACCOUNTANT)
AuditLog          orgId · actorId · action · entity · entityId · before · after · at
```

### Reservas y capacidad
```
Booking           orgId · venueId · courtId · customerId? · startUtc · endUtc ·
                  during (tstzrange generado) · localDate · slotCount · status ·
                  source (front_desk | online | recurring | tournament | block) ·
                  seriesId? · currency · netMinor · taxMinor · grossMinor · paidMinor ·
                  policyId · createdBy · createdAt
BookingSlot       courtId · slotStartUtc · bookingId          PK (courtId, slotStartUtc)
BookingSeries     courtId · weekday · startMin · durationMin · validFrom · validTo   (turno fijo)
BookingPlayer     bookingId · customerId · shareMinor · paidMinor        (pago dividido)
Block             courtId · from · to · reason                 (mantenimiento, evento)
WaitlistEntry     venueId · courtId? · customerId · windowFrom · windowTo ·
                  notifiedAt · expiresAt · status
OpenMatch         bookingId · level · playersNeeded · playersJoined · visibility
CancellationPolicy  orgId · hoursBefore · refundPercent · penaltyPercent
```

### Precios
```
PriceRule         courtId? · venueId? · weekday · startMin · endMin · seasonFrom? · seasonTo? ·
                  priceMinor · memberPriceMinor? · lightingSurchargeMinor? · priority · label
Coupon            orgId · code · kind (percent | amount) · value · validFrom · validTo ·
                  maxUses · usedCount
```

### Clientes, socios y prepagos
```
Customer          orgId · name · email · phoneE164 · locale · level · noShowCount · createdAt
MembershipPlan    orgId · name · priceMinor · periodMonths · benefits · taxCategory
CustomerMembership customerId · planId · status (active|paused|cancelled) · startedAt ·
                  nextChargeAt · unearnedMinor            ← el saldo no devengado es PASIVO
CreditPack        orgId · name · hours · priceMinor · validityDays
CustomerPack      customerId · packId · hoursRemaining · unearnedMinor · expiresAt
```

### Punto de venta e inventario
```
Product           orgId · sku · name · taxCategory · priceMinor · active
StockMove         productId · venueId · qty · unitCostMinor · kind (purchase|sale|adjust) · at
Sale / SaleLine   orgId · venueId · bookingId? · customerId? · lines · totals
CashSession       venueId · openedBy · openedAt · closedAt · expectedMinor · countedMinor ·
                  differenceMinor
```

### Activos y operaciones
```
Asset             orgId · venueId · costCenterId · accountKey · name · currency · costMinor ·
                  residualMinor · lifeMonths · method (straight_line | units_of_use |
                  declining_balance) · unitsTotal? · unitsUsed? · inServiceUtc ·
                  depreciatedMonths
MaintenancePlan   assetId · everyMonths? · everyHours? · lastRunAt
WorkOrder         orgId · assetId? · courtId? · kind (preventive|corrective) · dueAt · doneAt ·
                  costMinor · notes
Shift             userId · venueId · from · to · hours
```

### Contabilidad
```
Account           orgId · key · code · name · type            PK (orgId, key)
PostingRule       orgId? · eventType · legs (json) · active   ← reglas en tabla, no en código
JournalEntry      orgId · venueId? · occurredAt · fiscalYear · currency · eventType ·
                  eventKey · sourceType · sourceId · memo · reverses? · periodId
                  UNIQUE (orgId, eventKey)                    ← idempotencia
JournalLine       entryId · orgId · accountKey · accountCode · side · amountMinor ·
                  costCenterId? · occurredAt                  ← append-only por regla
Period            orgId · from · to · status (open|closed) · closedBy · closedAt
TaxLine           entryId · code · direction (sales|purchases) · baseMinor · ratePpm ·
                  amountMinor · documentId?                   ← libros de IVA
Document          orgId · kind (invoice|receipt|credit_note) · number · adapterId ·
                  externalId? · status · customerId? · totalMinor · issuedAt
BankStatementLine orgId · account · date · amountMinor · description · matchedEntryId?
```

### Integración
```
Payment           orgId · bookingId? · saleId? · customerId? · methodId · accountKey ·
                  amountMinor · currency · status · externalId? · feeMinor? · settledAt?
DomainEvent       orgId · type · payload · occurredAt · postedAt? · attempts   (outbox)
Notification      orgId · channel (whatsapp|email|push) · to · template · payload · status
```

---

## 5. Backlog por fases

### Fase 0 · Migración — **terminada**
Monorepo TypeScript sin paso de compilación. `packages/core`, `packages/ledger` y
`packages/adapters` se mudaron intactos; se reescribieron sólo la persistencia (Prisma sobre
PostgreSQL) y la interfaz (Next.js 16). Los invariantes 5 y 8 pasaron de escritos a garantizados:
`EXCLUDE USING gist` y Row Level Security con rol sin superusuario, ambos probados. Se añadió un
disparador que hace el mayor append-only en la base, no sólo por convención.

Las 47 pruebas se portaron y siguen en verde; se sumaron 15 más que antes eran imposibles —
aislamiento entre organizaciones, solape parcial fuera de grilla, canchas padre-hijo y contratos
de los adaptadores. Total: **62**.

Dos hallazgos de la migración, ambos del propio RLS actuando como red:
- `venueContext` buscaba la sede sin contexto de organización. Averiguar de quién es una sede es
  justo la consulta que RLS debe impedir; la organización ahora se recibe, no se deduce.
- El seed enumeraba canchas con el cliente crudo y no veía ninguna. Mismo motivo.

### Fase 1 · MVP operativo *(6–8 semanas)*
Roles y bitácora de auditoría. Agenda con arrastrar y soltar, turnos fijos recurrentes, bloqueos de
mantenimiento, buffers, duración mínima y anticipación máxima. Políticas de cancelación con
penalidad. Recursos padre-hijo para fútbol 11. Caja diaria con arqueo. Plan de cuentas de México.
Vista de dueño en celular. **Entregable: el club de seis canchas opera de verdad.**

### Fase 2 · Ingresos *(4–6 semanas)*
Portal público de reservas con Mercado Pago —checkout, webhook idempotente y conciliación de
liquidación—. Packs y membresías con su devengamiento. Precio por temporada, recargo por luz,
precio de socio y cupones. Lista de espera con auto-oferta, promo last-minute y pago dividido.
WhatsApp. Cola de cobros offline.

### Fase 3 · Contabilidad completa *(5–7 semanas)*
Flujo de Efectivo y Evolución del Patrimonio Neto. Libros de IVA de ventas y compras. Cierre de
período con bloqueo. Conciliación bancaria. Exportación para el contador externo. Adaptador de
ARCA para Argentina. Depreciación por unidades de uso para el césped, que ya tiene las horas
jugadas.

### Fase 4 · Escala *(5–6 semanas)*
Consolidación multi-sede. POS e inventario con costo promedio ponderado. Mantenimiento preventivo.
Torneos y fixtures. KPIs económicos: tarifa media efectiva, ticket medio, EBITDA por cancha,
churn y valor de vida del socio. Punto de equilibrio por cancha, proyección de caja a 90 días y
simulador de inversión.

---

## 6. Riesgos

| Riesgo | Mitigación |
|---|---|
| La migración se come el tiempo sin resultado visible | Acotada a 5–7 días y con las 47 pruebas como criterio objetivo de terminación |
| El plan de cuentas mexicano queda mal mapeado | Validar el pack con un contador local antes de facturar en México |
| El webhook de Mercado Pago duplica cobros | La idempotencia por `eventKey` ya está construida y probada |
| La recepción no adopta el sistema | Tres clics para una reserva es criterio de aceptación de la Fase 1, no un deseo |
| Prometer offline total | Se acota explícitamente: lectura y cobro sí, alta de reserva no |
| Sobre-alcance | Nada entra a Fase 1 que no cobre dinero o evite perderlo |

---

## 7. Lo que necesito del cliente

1. **Aprobación de este plan** y, en particular, de la secuencia de la Fase 0.
2. **Credenciales de Mercado Pago en modo prueba** antes de la Fase 2.
3. **Un contador mexicano** que valide el plan de cuentas antes de operar en México.
4. **El tarifario real** del club: franjas, precios de socio y recargo por luz.
5. **Confirmación del alcance offline** de la decisión D6.
