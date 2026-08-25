# Prompt maestro — CanchaOS

Tres prompts listos para pegar: el **completo** (proyecto entero por fases), el **corto** (MVP en una
sesión) y el **contable** (sólo el módulo de activos, pasivos y patrimonio sobre un sistema existente).
Al final, los prompts de continuación fase por fase.

---

## 0. Variables — completá esto antes de pegar

```
PAÍSES DONDE OPERA   : [Argentina hoy; España y México en 12 meses]
DEPORTES             : [fútbol 5, fútbol 11, pádel, tenis]
ESCALA HOY           : [1 sede, 6 canchas]
ESCALA OBJETIVO      : [3 sedes, 20 canchas]
PASARELA DE PAGO     : [Mercado Pago]
STACK PREFERIDO      : [Next.js + PostgreSQL + Prisma]  ← o "elegí vos y justificá"
QUIÉN OPERA          : [recepcionista con tablet + dueño desde el celular]
```

> **Sobre el país:** no lo pongas como un dato fijo del sistema. Aunque hoy operes en uno solo,
> pedí desde el principio que el país sea **configuración y no arquitectura** — el bloque de
> requisitos internacionales del prompt se encarga de eso. Corregirlo después obliga a tocar el
> plan de cuentas, los precios y el calendario a la vez.

---

## 1. PROMPT MAESTRO (proyecto completo)

> Copiá desde aquí ↓

---

Actuá como un equipo de producto e ingeniería senior: arquitecto de software, desarrollador full-stack y
contador especializado en pymes de servicios. Vamos a construir **CanchaOS**, un software de gestión para
dueños y administradores de distritos deportivos (complejos con canchas de fútbol, pádel, tenis y otras
disciplinas), que funcione igual de bien en una escala pequeña, mediana y grande.

**Contexto del cliente**
```
PAÍSES DONDE OPERA   : {{PAÍSES}}
DEPORTES             : {{DEPORTES}}
ESCALA HOY           : {{ESCALA HOY}}
ESCALA OBJETIVO      : {{ESCALA OBJETIVO}}
PASARELA DE PAGO     : {{PASARELA}}
STACK PREFERIDO      : {{STACK}}
QUIÉN OPERA          : {{QUIÉN OPERA}}
```

**Los dos objetivos del producto — todo se subordina a ellos**

1. **Optimizar la capacidad instalada.** La cancha vacía es pérdida irrecuperable: esa hora no se
   almacena ni se vende mañana. El sistema debe medir el hueco, mostrarlo y darme palancas para llenarlo.
2. **Recontar el patrimonio con precisión.** Que en cualquier momento yo pueda ver mi **Activo, Pasivo y
   Patrimonio Neto** reales, actualizados y correctos, **sin cargar un solo asiento a mano**. La
   contabilidad debe ser un subproducto automático de operar, no una tarea aparte.

3. **Servir a cualquier país.** El país tiene que ser un dato de configuración, no una decisión de
   arquitectura. Abrir en un país nuevo debe ser agregar un archivo de configuración, no reescribir
   el motor de precios ni el de asientos.

**Requisitos de adaptabilidad internacional — no negociables**

Lo que cambia al cruzar una frontera no es el idioma; eso es lo fácil. Es esto, y cada punto tiene que
ser configuración:

- **Decimales de la moneda.** El yen, el won y el peso chileno no tienen centavos; el dinar kuwaití
  tiene tres milésimas. Guardá los importes como enteros en la unidad mínima de cada moneda, con la
  tabla ISO 4217. Nunca `float`, nunca "multiplicá por 100".
- **Precio con impuesto incluido o sumado en la caja.** La Unión Europea, Reino Unido, Australia y
  Japón publican el precio final; Estados Unidos y Canadá lo suman en el mostrador. Un solo motor con
  los tres modos: incluido, sumado y exento.
- **Cantidad de impuestos.** Uno (IVA), dos sobre la misma base (CGST + SGST en India) o ninguno.
  Guardá las tasas en partes por millón, para que el 8,875 % de Nueva York sea exacto.
- **Redondeo de efectivo.** Suiza liquida al múltiplo de 5 céntimos y Australia a 5 centavos aunque la
  factura diga otra cosa.
- **Zona horaria por sede, con horario de verano real.** El hemisferio sur cambia al revés y media Asia
  no cambia. Una hora que no existe no puede aparecer en la grilla, y el cambio de hora no puede mover
  una reserva ya vendida.
- **Inicio del ejercicio fiscal.** Enero en la mayoría, abril en Reino Unido, India y Japón, julio en
  Australia, marzo en Sudáfrica.
- **Primer día de la semana.** Lunes, domingo (EE.UU., Japón, Brasil) o sábado (Medio Oriente). La
  agenda tiene que arrancar donde el operador la espera.
- **Plan de cuentas local.** Éste es el punto clave: las reglas de asiento **nunca** deben nombrar un
  código de cuenta. Deben nombrar un concepto — `CUSTOMER_ADVANCES`, `RENTAL_REVENUE` — y cada país lo
  traduce a su plan. La misma regla "la seña es un pasivo" tiene que escribir `2.1.2` en Argentina,
  `438` en España y `2010` en Estados Unidos sin una línea de código distinta.
- **Factura electrónica por adaptadores.** ARCA, SII, CFDI, NFS-e, IRN, Verifactu. El dominio no debe
  conocer ninguna API fiscal concreta; sin credenciales, el adaptador devuelve un borrador y nunca un
  número fiscal inventado.
- **Idioma y dirección de lectura.** Catálogos de mensajes como datos, con reserva al inglés, y soporte
  de derecha a izquierda para árabe, hebreo y persa usando propiedades lógicas de CSS.

**Alcance funcional**

- *Núcleo multi-tenant:* Organización → Sede → Cancha → Recurso. Roles: dueño, gerente, recepción,
  mantenimiento, contador (lectura contable), cliente. RBAC y bitácora de auditoría.
- *Calendario y reservas:* grilla por sede/día/cancha con drag & drop; reservas puntuales, turnos fijos
  recurrentes, escuela, torneos y bloqueos por mantenimiento; estados pendiente → señada → confirmada →
  jugada / no-show / cancelada; políticas de cancelación y penalidad; buffers, duración mínima,
  anticipación máxima.
- *Palancas anti-hueco:* lista de espera con auto-oferta al liberarse un turno; partidos abiertos con
  matchmaking por nivel; promo automática last-minute (T–2 h); overbooking controlado según no-show
  histórico; pago dividido entre jugadores.
- *Pricing y yield:* tarifario por cancha × franja × día × temporada, recargo por luz artificial,
  descuento valle, precio socio vs. no socio, cupones, packs de horas prepagas, simulador de tarifa.
- *Clientes y socios:* ficha con historial, nivel y tasa de no-show; membresías con cobro recurrente;
  cuenta corriente; segmentación y campañas por WhatsApp/email; portal de autogestión y reserva online 24/7.
- *POS e inventario:* kiosco, alquiler de equipamiento, comanda asociada a la reserva, costeo promedio
  ponderado y costo de mercadería vendida automático, cierre de caja con arqueo.
- *Operaciones:* checklists de apertura y cierre, órdenes de trabajo, mantenimiento preventivo por activo,
  turnos y horas del personal.
- *Torneos y ligas:* inscripciones cobradas, fixtures, resultados, y bloqueo/valorización de la capacidad
  que consumen.
- *Contabilidad completa* (detallada abajo).
- *Analítica:* ocupación %, **RevPACH** (ingreso por hora-cancha disponible), tarifa media efectiva,
  no-show %, lead time, ticket medio, margen y EBITDA por cancha y por sede, churn y LTV de socios;
  mapa de calor día × hora; punto de equilibrio por cancha; proyección de caja a 90 días; simulador de
  inversión (payback, VAN, TIR) alimentado con los datos reales del sistema.

**Requisitos contables — no negociables**

- Partida doble real: plan de cuentas parametrizable, libro diario, mayor, balance de sumas y saldos.
- **Motor de asientos automáticos**: cada evento operativo emite su asiento mediante reglas configurables
  en tabla (evento → cuentas debe/haber → criterio de imputación), nunca hardcodeadas. Como mínimo:
  seña cobrada, turno jugado, turno a cuenta corriente, cobranza, venta y consumo de packs, membresía
  cobrada y devengada, no-show con penalidad, cancelación con reintegro, venta de kiosco con su CMV,
  compra a proveedores, pago a proveedores, sueldos y cargas sociales, servicios, alta de activo fijo,
  depreciación mensual, baja de activo, toma y cuotas de préstamo (separando capital de interés),
  comisiones de pasarela, acreditación de cobros electrónicos, aportes y retiros del dueño, cierre de ejercicio.
- **Dinero cobrado y no prestado como servicio es PASIVO, jamás ingreso**: señas, packs de horas y
  membresías cobradas por adelantado van a cuentas de anticipo/ingreso diferido y se devengan al consumirse.
  Este punto es la diferencia entre un sistema de caja y un sistema patrimonial: tratalo como sagrado.
- **Activos fijos con depreciación automática**: césped sintético, superficie de pádel, estructura,
  iluminación, equipamiento, informática, obra civil. Vida útil y valor residual configurables, método
  lineal y por unidades de uso (para el césped, las horas jugadas ya están en el sistema). La depreciación
  se imputa al **centro de costo de la cancha**.
- **Pasivos completos**: proveedores, anticipos, packs no consumidos, sueldos y cargas, impuestos,
  préstamos con separación corriente / no corriente.
- **Patrimonio**: capital, aportes, retiros, resultados acumulados, resultado del ejercicio.
- **Estados financieros de un clic**: Balance (Activo = Pasivo + PN), Estado de Resultados por sede y por
  cancha, Flujo de Efectivo, Evolución del Patrimonio Neto — todos con comparativo de período.
- Centros de costo por cancha y por sede; conciliación bancaria por importación de extracto;
  impuesto a las ventas configurable con libros de compras y ventas; cierre de período con bloqueo;
  exportación para el contador externo.
- Facturación electrónica resuelta con **adaptadores por país**: el dominio no debe conocer ninguna
  API fiscal concreta.

**Invariantes que el código debe garantizar (y testear)**

1. `Σ Debe = Σ Haber` en cada asiento; un asiento desbalanceado no se persiste.
2. `Activo = Pasivo + Patrimonio` con diferencia exactamente cero, en cualquier fecha de corte.
3. Ledger **append-only**: los asientos no se editan ni se borran; se corrigen por contra-asiento.
4. Idempotencia: un mismo `event_id` nunca genera dos asientos (índice único).
5. Imposibilidad de doble reserva **a nivel base de datos**, no por validación de aplicación:
   `EXCLUDE USING gist (court_id WITH =, during WITH &&)` sobre un `tstzrange`.
6. Importes en enteros (centavos) con moneda explícita. Prohibido usar `float` para dinero.
7. Fechas en UTC + zona horaria de la sede: el horario de verano no puede mover una reserva.
8. Aislamiento multi-tenant por Row Level Security de PostgreSQL, no por filtros en la aplicación.
9. Todo movimiento de dinero tiene asiento, y todo asiento tiene evento de origen rastreable.
10. El dinero ya cobrado se descompone siempre como bruto, aun donde el país publica los precios sin
    impuesto: sumarle impuesto a plata que ya entró inventa un peso que nadie pagó.
11. Una pata de asiento con importe cero se descarta, de modo que la misma regla funcione tal cual en
    un país sin impuesto sobre las ventas.

**Arquitectura**

Monorepo TypeScript: `apps/web` (panel admin y recepción, PWA para tablet), `apps/portal` (reservas
públicas), `packages/core` (dominio puro de reservas, disponibilidad y pricing, sin I/O),
`packages/ledger` (contabilidad), `packages/db` (esquema y migraciones), `packages/ui`.
PostgreSQL, Redis + colas para trabajos programados (devengos, depreciación mensual, recordatorios,
promos last-minute), outbox de eventos de dominio para desacoplar operación de contabilidad.
La recepción debe seguir cobrando si se cae internet (cola local y sincronización posterior).

**Cómo quiero que trabajes**

1. **Primero un plan**, antes de escribir código: decisiones de arquitectura con su justificación,
   modelo de datos, y el backlog dividido en fases. Esperá mi aprobación.
2. Fases de entrega, cada una funcionando de punta a punta:
   - **Fase 1 — MVP operativo:** multi-tenant, sedes y canchas, calendario, reservas, cobros, caja diaria,
     clientes, reportes básicos.
   - **Fase 2 — Ingresos:** reservas online con pago, packs y membresías, pricing dinámico, lista de espera,
     notificaciones por WhatsApp.
   - **Fase 3 — Contabilidad:** plan de cuentas, motor de asientos, activos y depreciación, estados
     financieros, impuesto a las ventas, exportación para el contador.
   - **Fase 4 — Escala:** multi-sede consolidado, centros de costo, POS e inventario, mantenimiento
     preventivo, torneos, analítica avanzada y simuladores.
3. Tests desde el principio en lo que duele: solapamiento de reservas bajo concurrencia, cálculo de
   pricing, balance de asientos, devengamiento de packs y membresías, depreciación, cuadre del balance.
4. Un **seed de demostración** realista y **multipaís**: al menos cuatro clubes en países con moneda,
   régimen fiscal, plan de cuentas y ejercicio distintos, operando en paralelo sobre el mismo código,
   con meses de historia de reservas, ventas, sueldos, préstamo vigente y activos depreciándose. Al
   terminar, los balances de todos deben cuadrar en cero. Es la única forma de comprobar que la
   adaptabilidad es real y no una promesa del README.
5. Interfaz en español, pensada para que la recepción cargue una reserva en **3 clics o menos**: si es más
   lento que un cuaderno, el producto fracasa. Vista de agenda densa y legible en tablet.
6. Explicá cada decisión contable en lenguaje llano cuando la implementes, para que un dueño sin formación
   contable entienda por qué su seña no es una ganancia.
7. Preguntame sólo lo que cambie el diseño de manera material; para el resto, tomá la decisión razonable,
   dejala documentada y seguí.

Empezá por el plan y el modelo de datos.

> ↑ Copiá hasta aquí

---

## 2. PROMPT CORTO (MVP en una sesión)

> Construí el MVP de un software de gestión para un complejo deportivo de {{ESCALA HOY}} en {{PAÍS}}, con
> {{STACK}} y PostgreSQL. Alcance: sedes y canchas, calendario semanal con drag & drop, reservas puntuales y
> turnos fijos recurrentes, estados con seña / jugada / no-show / cancelada, tarifario por franja horaria y
> día, clientes con cuenta corriente, cobros y cierre de caja diario, y un panel con ocupación %, RevPACH e
> ingresos por cancha.
>
> Dos exigencias técnicas: (1) el solapamiento de reservas debe ser imposible **a nivel base de datos**, con
> `EXCLUDE USING gist` sobre un `tstzrange`, no con validaciones en el código; (2) todo importe se guarda en
> centavos como entero, nunca en `float`.
>
> Además, desde el día uno: cada cobro genera un asiento de partida doble en un ledger append-only. La seña
> cobrada va a **Anticipos de clientes (pasivo)** y recién se convierte en ingreso cuando el turno se juega.
> Quiero un Balance simple que muestre Activo = Pasivo + Patrimonio y que cuadre exactamente en cero.
>
> Incluí seed de demo con 2 meses de historia y tests de concurrencia de reservas. Interfaz en español,
> optimizada para tablet de recepción: cargar una reserva en 3 clics.

---

## 3. PROMPT SÓLO CONTABILIDAD (sobre un sistema que ya existe)

> Tengo un sistema de reservas para un complejo deportivo que ya funciona (canchas, turnos, cobros, caja).
> Necesito agregarle la capa patrimonial: quiero saber cuánto valen mi **Activo, Pasivo y Patrimonio Neto**
> sin cargar asientos a mano.
>
> Implementá un módulo de contabilidad por partida doble que se alimente de los eventos que ya emite la
> operación, con: plan de cuentas parametrizable con plantilla para complejo deportivo; libro diario, mayor
> y balance de sumas y saldos; motor de asientos automáticos con reglas configurables en tabla; activos
> fijos con depreciación mensual automática imputada al centro de costo de cada cancha (césped sintético,
> iluminación, estructura, equipamiento); pasivos completos incluyendo anticipos de clientes, packs de horas
> no consumidos, membresías cobradas por adelantado, proveedores, sueldos y préstamos separando capital de
> interés; patrimonio con aportes, retiros y resultados; y Balance, Estado de Resultados por cancha, Flujo
> de Efectivo y Evolución del Patrimonio Neto.
>
> Reglas innegociables: todo dinero cobrado y no prestado como servicio es **pasivo**, no ingreso; el ledger
> es append-only y se corrige por contra-asiento; cada asiento es idempotente respecto de su evento de
> origen; y `Activo = Pasivo + Patrimonio` debe cuadrar exactamente en cero en cualquier fecha de corte,
> verificado por un test.
>
> Antes de codear, mostrame el plan de cuentas propuesto y la tabla de mapeo evento → asiento para que la
> revise con mi contador.

---

## 4. Prompts de continuación

| Momento | Prompt |
|---|---|
| Tras aprobar el plan | *"Aprobado. Implementá la Fase 1 completa con tests y seed de demo. Al terminar, mostrame cómo levantar el proyecto y qué quedó fuera del alcance."* |
| Para exprimir capacidad | *"Analizá el seed y decime en qué franjas horarias pierdo más ingreso potencial. Implementá la lista de espera con auto-oferta y la promo last-minute, y estimá con los datos del seed cuánta ocupación adicional generarían."* |
| Antes de la contabilidad | *"Antes de implementar, mostrame el plan de cuentas y la tabla evento → asiento en formato revisable, para validarla con un contador."* |
| Verificación contable | *"Escribí un test que recorra 6 meses del seed y verifique que en cada cierre mensual Activo = Pasivo + Patrimonio con diferencia cero, y que ningún pack o seña sin consumir esté contabilizado como ingreso."* |
| Decisión de inversión | *"Con los datos reales del sistema, calculá el margen por cancha incluyendo depreciación y prorrateo de indirectos, y decime si conviene sumar una cancha de pádel: payback, VAN y TIR."* |
| Escala | *"Preparalo para 3 sedes y 20 canchas: consolidación multi-sede, centros de costo, particionado de la tabla de reservas y RLS verificada con tests de aislamiento entre tenants."* |

---

## 5. Cómo usar estos prompts

1. **Completá las variables.** Un prompt genérico da un producto genérico; el país y el impuesto cambian el
   plan de cuentas entero.
2. **No saltees el plan.** Pedí el plan primero y leelo: corregir el modelo de datos después de la Fase 2
   cuesta diez veces más.
3. **Validá la contabilidad con un contador antes de codearla.** Es el único punto del proyecto donde un
   error de diseño contamina todos los datos históricos hacia atrás.
4. **Exigí el seed de demo.** Un sistema contable sin datos de prueba realistas es un sistema sin verificar:
   el balance que cuadra en cero es la prueba de que el motor de asientos funciona.
5. **Fase por fase, cobrando desde la Fase 1.** El MVP operativo ya es vendible a un complejo pequeño; las
   fases siguientes son upgrades de plan.
