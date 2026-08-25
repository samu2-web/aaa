# CanchaOS — Plan de producto
### Software de gestión para distritos deportivos (fútbol, pádel, tenis, básquet, multiespacio)

> **Tesis del producto:** los sistemas de reservas existentes resuelven *la agenda*. Casi ninguno resuelve
> *el patrimonio*. CanchaOS une las dos cosas: un motor de reservas que exprime la capacidad instalada y un
> libro mayor de partida doble que se alimenta **automáticamente** de cada evento operativo, para que el dueño
> vea en tiempo real su Activo, Pasivo y Patrimonio Neto sin cargar un solo asiento a mano.

---

## 1. Problema

El dueño de un complejo deportivo hoy convive con:

| Dolor | Consecuencia económica |
|---|---|
| Agenda en cuaderno / WhatsApp / Excel | Dobles reservas, huecos que nadie llena, cero trazabilidad |
| Precio plano todo el día | Se regala el horario pico y se desperdicia el valle (9–17 h) |
| No-shows sin política ni seña | 8–15 % de las horas vendidas no se cobran |
| Caja ≠ contabilidad | Sabe cuánta plata entró, **no** sabe si ganó dinero |
| Activos sin registrar (césped, luminarias, estructura) | No hay depreciación → la utilidad está inflada, no se provisiona el recambio |
| Packs y abonos cobrados por adelantado | Se toman como ingreso cuando en realidad son **deuda con el cliente** |
| Multi-sede sin consolidación | Imposible comparar rentabilidad entre sedes o entre canchas |

**Las dos preguntas que el software debe contestar todos los días:**
1. ¿Cuánta capacidad instalada estoy dejando sin vender, y qué palanca la llena?
2. ¿Cuánto valen realmente mi Activo, mi Pasivo y mi Patrimonio, hoy?

---

## 2. Alcance por escala

El mismo producto, tres configuraciones (un solo código, feature flags por plan):

| | **Pequeña** (1 sede, 1–4 canchas) | **Mediana** (1–3 sedes, 5–15 canchas) | **Grande** (cadena, +15 canchas) |
|---|---|---|---|
| Núcleo | Agenda, cobros, caja diaria | + Online, packs, pricing dinámico, POS | + Consolidación multi-sede, API |
| Contabilidad | Libro simplificado + balance automático | Plan de cuentas completo, IVA, activos | + Centros de costo, presupuesto vs real, ajuste por inflación |
| Analítica | Ocupación y caja | RevPACH, break-even por cancha | Cohortes, forecast, simulador de inversión |
| Operación | 1–2 usuarios | Roles y turnos | SSO, auditoría, permisos finos |

---

## 3. Módulos

### M0 · Núcleo multi-tenant
Jerarquía **Organización → Sede (distrito) → Espacio (cancha/pista) → Recurso (luz, vestuario, equipamiento)**.
Roles: dueño, gerente de sede, recepción, mantenimiento, contador (solo lectura contable), cliente.
RBAC granular, bitácora de auditoría inmutable, aislamiento por `tenant_id` con RLS de PostgreSQL.

### M1 · Calendario y reservas — *optimizar capacidad*
- Grilla sede × día × cancha con drag & drop; vista semana, vista recurso.
- Tipos de bloque: reserva puntual, **turno fijo recurrente (abono)**, escuela/academia, torneo, bloqueo por mantenimiento, evento privado.
- Estados: pendiente → señada → confirmada → jugada / no-show / cancelada (con política y penalidad).
- Reglas: duración mínima y múltiplos, buffer entre turnos, anticipación mín./máx., cupo por cliente, horario por temporada.
- **Palancas anti-hueco** (el corazón del módulo):
  - Lista de espera con auto-oferta al liberarse un turno (push/WhatsApp, primero en aceptar).
  - Partidos abiertos / matchmaking por nivel: el cliente publica y otros completan → llena valle.
  - Promo last-minute automática (T–2 h) sobre horas no vendidas.
  - Overbooking controlado en franjas con no-show histórico alto.
  - Pago dividido entre jugadores (clave en pádel y fútbol 5: baja la fricción del organizador).
- **Garantía técnica:** imposibilidad de solape a nivel base de datos (rango temporal + constraint de exclusión), no por validación de aplicación.

### M2 · Pricing y yield management
Tarifario por cancha × franja horaria × día de semana × temporada, con recargo por luz artificial.
Reglas dinámicas: descuento valle, recargo pico, precio por anticipación, socio vs. no socio, cupones.
**Simulador de tarifa:** "si aplico −20 % de 9 a 16 h, ¿cuántas horas extra necesito para que el margen no caiga?".
Packs de horas prepagas y bonos → se registran como **pasivo diferido** y se devengan al consumirse.

### M3 · Clientes, socios y CRM
Ficha con historial, nivel de juego, ranking, tasa de no-show, saldo a favor.
Membresías y abonos con cobro recurrente (alta, pausa, baja, prorrateo).
Segmentación y campañas por WhatsApp/email: reactivación de inactivos, relleno de franjas flojas, cumpleaños.
Portal/PWA de autogestión: reservar, pagar, cancelar, invitar, ver su cuenta corriente.

### M4 · Punto de venta e inventario
Kiosco/bar, alquiler de paletas y pelotas, venta de indumentaria. Comanda asociada a la reserva y cuenta abierta.
Inventario con costeo promedio ponderado → **costo de mercadería vendida automático**.
Cierre de caja por turno con arqueo y diferencias justificadas.

### M5 · Operaciones, mantenimiento y personal
Checklists de apertura/cierre. Órdenes de trabajo y **plan preventivo por activo** (cepillado de césped, recambio de arena de sílice, recambio de luminarias, redes).
Todo costo de mantenimiento se imputa al activo y al centro de costo de la cancha.
Turnos y horas del personal → base para el gasto de nómina.

### M6 · Torneos, ligas y escuelas
Inscripciones cobradas, fixtures (grupos, eliminación, liga), resultados y ranking.
Los torneos **consumen capacidad**: bloquean canchas y se comparan contra el ingreso que esa franja habría generado en alquiler normal.

### M7 · Contabilidad, activos, pasivos y patrimonio — *el diferencial*
- Plan de cuentas parametrizable, con plantilla precargada para complejo deportivo.
- Libro diario de **partida doble**, mayor, balance de sumas y saldos.
- **Motor de asientos automáticos**: cada evento del negocio emite su asiento, con idempotencia (un evento nunca genera dos asientos). Ver `docs/02-modelo-contable.md`.
- **Activos fijos**: alta de césped sintético, iluminación LED, estructura, cerramientos, sistema de riego, mobiliario. Vida útil, valor residual, depreciación mensual automática imputada al centro de costo de la cancha.
- **Pasivos** reales y a menudo invisibles: anticipos de clientes, packs no consumidos, proveedores, préstamos (separando capital e interés en cada cuota), sueldos y cargas sociales, impuestos por pagar.
- **Patrimonio**: aportes del dueño, retiros, resultados acumulados, resultado del ejercicio.
- **Estados financieros de un clic**: Balance (Activo = Pasivo + PN), Estado de Resultados por sede y por cancha, Flujo de Efectivo, Evolución del Patrimonio Neto.
- Conciliación bancaria por importación de extracto (CSV/OFX) o API.
- Cierre de período con bloqueo de asientos; correcciones sólo por contra-asiento, nunca por edición.
- Multi-moneda, IVA/IGV/ITBIS configurable, libros de IVA ventas y compras, exportación para el contador.
- Facturación electrónica mediante **adaptadores por país** (ARCA/AFIP, SII, DIAN, SAT, SUNAT, Verifactu) — el núcleo no depende de ninguno.

### M8 · Analítica y decisión
- **KPIs de capacidad:** ocupación %, **RevPACH** (ingreso por hora-cancha disponible), tarifa media efectiva, no-show %, lead time de reserva, horas vendidas vs. horas disponibles.
- **KPIs económicos:** ticket medio, margen por cancha, EBITDA por sede, ingreso por socio, churn, LTV, CAC.
- Mapa de calor día × hora: dónde está el hueco y cuánto vale.
- **Punto de equilibrio por cancha**: cuántas horas/mes necesita para cubrir su costo directo + su parte del indirecto + su depreciación.
- Proyección de caja a 90 días con reservas confirmadas, cuotas de préstamo y gastos recurrentes.
- **Simulador de inversión**: ¿conviene una cancha más, techarla, pasar a LED? Payback, VAN y TIR calculados con los datos reales del propio sistema.
- Alertas: caída de ocupación interanual, socio en riesgo de baja, mantenimiento vencido, vencimiento de pago.

### M9 · Integraciones
Pagos (Mercado Pago, Stripe, transferencia, POS físico) · WhatsApp Business API · Google Calendar ·
marketplaces de reserva como canal externo · export a software contable local ·
IoT: molinetes, cerraduras y **encendido de luces atado a la reserva** (ahorro energético medible).

---

## 4. Arquitectura propuesta

```
apps/
  web        Next.js 15 (App Router) · panel admin + recepción (PWA, funciona en tablet)
  portal     Portal público de reservas (SSR, SEO por sede)
  api        Rutas de servidor / tRPC + jobs
packages/
  core       Dominio: reservas, pricing, disponibilidad (puro, sin I/O, 100% testeable)
  ledger     Contabilidad: asientos, mayor, estados financieros, depreciación
  db         Prisma/Drizzle + migraciones + RLS
  ui         Design system (Tailwind + shadcn/ui)
```

**Stack:** TypeScript · PostgreSQL · Prisma o Drizzle · Redis + BullMQ (devengos, depreciación mensual, recordatorios, promos last-minute) · Auth.js · Tailwind/shadcn · Playwright + Vitest.

**Decisiones técnicas no negociables**

1. **Anti-solape en la base de datos.** `EXCLUDE USING gist (court_id WITH =, during WITH &&)` sobre un `tstzrange`. Ninguna condición de carrera puede crear una doble reserva.
2. **Ledger append-only.** Los asientos no se editan ni se borran; se corrigen con contra-asiento. Invariante verificada: `Σ debe = Σ haber` por asiento y por período.
3. **Idempotencia contable.** Cada asiento lleva la clave del evento que lo originó (`source_type` + `source_id`), con índice único. Un reintento nunca duplica.
4. **Outbox de eventos de dominio.** `BookingPaid`, `BookingConsumed`, `SaleCompleted`, `PayrollPosted`… La operación publica; la contabilidad consume. Los módulos no se acoplan.
5. **Dinero en enteros** (centavos) + moneda explícita. Nunca `float`.
6. **Tiempo en UTC** + zona horaria de la sede; el horario de verano no debe mover una reserva.
7. **Multi-tenant con RLS**, no con filtros en el código de aplicación.
8. **Modo degradado offline** en recepción: si se cae internet, sigue cobrando y encola.

---

## 5. Modelo de datos (núcleo)

`tenants` · `venues` · `courts` · `resources` · `pricing_rules` · `bookings` · `booking_items` ·
`customers` · `memberships` · `credit_packs` · `payments` · `invoices` ·
`products` · `stock_moves` · `work_orders` ·
`assets` · `depreciation_schedules` ·
`accounts` · `journal_entries` · `journal_lines` · `periods` · `cost_centers` · `tax_rates` ·
`domain_events` · `audit_log`

---

## 6. Roadmap

| Fase | Duración | Entrega | Vendible a |
|---|---|---|---|
| **0 · Descubrimiento** | 1–2 sem | Plan de cuentas, tarifario real, KPIs, migración desde Excel | — |
| **1 · MVP operativo** | 6–8 sem | Multi-tenant, canchas, calendario, reservas, cobros, caja diaria, clientes, reportes básicos | Pequeña escala |
| **2 · Motor de ingresos** | 4–6 sem | Reservas online + pagos, packs y abonos, pricing dinámico, lista de espera, WhatsApp | Pequeña/mediana |
| **3 · Contabilidad completa** | 6–8 sem | Plan de cuentas, motor de asientos, activos y depreciación, Balance/ER/Flujo, IVA, export contador | Mediana |
| **4 · Escala** | 5–6 sem | Multi-sede consolidado, centros de costo, POS e inventario, mantenimiento preventivo, torneos, analítica y simuladores | Mediana/grande |
| **5 · Enterprise** | continuo | Facturación electrónica por país, channel manager, IoT, API pública, SSO, auditoría | Grande |

**Corte comercial:** al final de la Fase 1 ya se cobra. Cada fase posterior es un upgrade de plan.

---

## 7. Modelo de negocio

- **Starter** — 1 sede, hasta 4 canchas, agenda + caja + balance simplificado.
- **Pro** — multi-cancha, reservas online, pricing dinámico, contabilidad completa.
- **Enterprise** — multi-sede, consolidación, centros de costo, API, SSO.

Precio por cancha/mes + comisión opcional sobre reserva online. El módulo contable es el que sostiene el
upgrade: una vez que el balance vive ahí, el software deja de ser reemplazable.

---

## 8. Riesgos y mitigación

| Riesgo | Mitigación |
|---|---|
| Recepción no lo adopta | La reserva se carga en ≤ 3 clics; más rápido que el cuaderno o no sirve |
| Contabilidad mal modelada | Validar el plan de cuentas y 20 asientos tipo con un contador real **antes** de la Fase 3 |
| Doble reserva | Constraint de exclusión en BD + tests de concurrencia |
| Cumplimiento fiscal por país | Núcleo agnóstico + adaptadores; nunca lógica fiscal en el dominio |
| Migración desde Excel/WhatsApp | Importador guiado + saldos de apertura como asiento inicial |
| Sobre-alcance | Nada entra a Fase 1 que no cobre dinero o evite perderlo |

---

## 9. Definición de "hecho"

- Dominio de reservas y ledger con tests unitarios; concurrencia probada.
- Seed de demo: 3 sedes, 12 canchas, 6 meses de historia realista.
- **El balance cuadra**: `Activo = Pasivo + Patrimonio` con diferencia exacta de cero en el seed.
- Cada movimiento de dinero tiene su asiento, y cada asiento su evento de origen rastreable.
- Cierre de mes ejecutable y reversible con auditoría.
