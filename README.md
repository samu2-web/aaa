# CanchaOS

Software de gestion para dueños y administradores de **distritos deportivos** —
complejos de canchas de futbol, padel, tenis y otras disciplinas — de pequeña,
mediana y gran escala, **adaptable a cualquier pais**.

```bash
cp .env.example .env      # ajusta las dos cadenas de conexion
npm install
npm run db:push           # esquema + politicas de RLS y exclusion
npm run seed              # demo con cuatro paises operando a la vez
npm run dev               # interfaz en http://localhost:3000
npm test                  # 62 pruebas
```

Requisitos: **Node 22.18+** y **PostgreSQL 14+**. TypeScript sin paso de
compilacion: Node ejecuta los `.ts` directamente.

---

## Los tres objetivos

**1. Optimizar la capacidad instalada.** Una cancha vacia es perdida
irrecuperable: esa hora no se almacena ni se vende mañana. El sistema mide el
hueco —ocupacion, **RevPACH**, horas ociosas, mapa de calor dia × hora— y da
palancas para llenarlo.

**2. Recontar el patrimonio con precision.** Activo, Pasivo y Patrimonio Neto
reales y actualizados, sin cargar un solo asiento a mano. Cada evento operativo
escribe su asiento de partida doble; la contabilidad es un subproducto de operar.

**3. Servir a cualquier pais.** El pais es un dato de configuracion, no una
decision de arquitectura. Abrir en uno nuevo es agregar un archivo JSON.

---

## Adaptable a cualquier parte del mundo

Lo que cambia al cruzar una frontera no es el idioma: eso es lo facil.

| | Como se resuelve |
|---|---|
| **Decimales de la moneda** | El yen y el peso chileno no tienen centavos; el dinar kuwaiti tiene tres. Tabla ISO 4217, importes siempre en enteros. |
| **Precio con o sin impuesto** | La UE, Japon y Australia publican el precio final; EEUU lo suma en la caja. Un motor, tres modos, mas exencion. |
| **Cuantos impuestos** | Uno (IVA), dos (CGST + SGST en India) o ninguno. Tasas en partes por millon: 8,875 % es exacto. |
| **Redondeo de efectivo** | Suiza liquida al multiplo de 5 centimos aunque la factura diga otra cosa. |
| **Zona horaria** | Por sede, con horario de verano real: el 29 de marzo en Madrid la agenda tiene dos turnos menos, porque las 02:00 no existen. |
| **Ejercicio fiscal** | Enero, abril (Reino Unido, India, Japon), julio (Australia), marzo (Sudafrica). |
| **Primer dia de semana** | Lunes, domingo (EEUU, Japon) o sabado (Medio Oriente). |
| **Plan de cuentas** | Las reglas contables nombran **conceptos**, no codigos. "La seña es un pasivo" escribe `2.1.2` en Argentina, `438` en España y `2010` en EEUU con el mismo codigo. |
| **Factura electronica** | ARCA, SII, CFDI, NFS-e, IRN, Verifactu: adaptadores por pais. |
| **Idioma y direccion** | Español, ingles, portugues y arabe. El arabe da vuelta la interfaz sola. |

**14 paises** vienen configurados. Agregar uno mas es
[un archivo JSON](docs/03-adaptacion-por-pais.md).

---

## Las reglas que el codigo garantiza

| | Donde vive la garantia |
|---|---|
| 1. `Σ Debe = Σ Haber` en cada asiento | `packages/ledger` — un asiento desbalanceado no se persiste |
| 2. `Activo = Pasivo + Patrimonio`, diferencia cero | Probado en cada cierre mensual de los cuatro paises |
| 3. El mayor es append-only | **Disparador de PostgreSQL**: editarlo o borrarlo lanza excepcion |
| 4. Idempotencia por evento | Indice unico `(org, event_key)` |
| 5. Doble reserva imposible | **Dos** guardianes: clave primaria de turno + `EXCLUDE USING gist` por rango |
| 6. Dinero en enteros | `BIGINT` en la base, conversion vigilada en la frontera |
| 7. Cobrado no es ganado | Señas, packs y membresias son pasivo hasta prestar el servicio |
| 8. Aislamiento multi-tenant | **Row Level Security** con rol sin superusuario y `FORCE` |

Las ocho estan cubiertas por pruebas. `npm test` corre 62.

---

## Estructura

```
packages/
  core/       money · time · tax · i18n · regions · pricing    puro, sin E/S
  ledger/     accounts · posting · depreciation + 4 planes     puro, sin E/S
  adapters/   facturacion por pais · medios de pago            puro, sin E/S
  db/         Prisma, esquema, politicas y frontera del dinero
  services/   casos de uso: reservas, asientos, reportes, capacidad
apps/
  web/        Next.js 16 — recepcion en tablet y dueño en el celular
scripts/      seed multipais
test/         62 pruebas
docs/         plan, modelo contable, prompt maestro, guia de adaptacion
```

**Por que esta partido asi:** `core` y `ledger` no conocen la base de datos. Por
eso el sistema paso de SQLite a PostgreSQL sin tocar una linea de ninguno de los
dos, y por eso la regla mas delicada —que el debe iguale al haber— se prueba sin
levantar un servidor.

---

## La demo

`npm run seed` levanta cuatro clubes reales operando en simultaneo, con 84 dias
de historia: reservas, cobros, no-shows, kiosco, sueldos, servicios, cuota de
prestamo y depreciacion de activos.

```
pais  plan      reservas    ocup.         RevPACH           resultado   cuadra
------------------------------------------------------------------------------
AR    ar            1164    46.2%      $ 5.247,28     $ 13.202.306,66       si
ES    es            1164    46.2%          6,81 €         15.058,53 €       si
US    us            1864    49.3%          $18.76          $42,728.34       si
JP    generic       1221    48.5%          ￥2,192          ￥2,816,485       si
```

Cuatro monedas, cuatro regimenes fiscales, cuatro planes de cuentas, dos
ejercicios distintos. Los cuatro balances cuadran en cero.

---

## Documentacion

| Documento | Contenido |
|---|---|
| [`docs/00-plan-producto.md`](docs/00-plan-producto.md) | Plan completo: modulos, arquitectura, roadmap, riesgos |
| [`docs/01-prompt-maestro.md`](docs/01-prompt-maestro.md) | Prompts ejecutables para seguir construyendo |
| [`docs/02-modelo-contable.md`](docs/02-modelo-contable.md) | Plan de cuentas y los asientos automaticos por evento |
| [`docs/03-adaptacion-por-pais.md`](docs/03-adaptacion-por-pais.md) | Como abrir el software en un pais nuevo |
| [`docs/04-plan-de-implementacion.md`](docs/04-plan-de-implementacion.md) | Decisiones de arquitectura, modelo de datos y fases |

---

## Estado

**Fase 0 (migracion) terminada.** El sistema corre sobre el stack pedido —
monorepo TypeScript, PostgreSQL, Prisma, Next.js — y los invariantes 5 y 8
pasaron de estar escritos a estar garantizados y probados.

Pendiente del roadmap: reserva online con Mercado Pago, packs y membresias en la
interfaz, precio dinamico, lista de espera, POS e inventario, mantenimiento
preventivo, torneos, consolidacion multi-sede, y las implementaciones reales de
factura electronica (hoy los adaptadores estan declarados y devuelven borrador
sin credenciales).

**Atajo consciente:** la aplicacion todavia no tiene autenticacion, asi que el
selector de sedes usa una conexion privilegiada, aislada en
`apps/web/lib/directory.ts`. Todo el resto pasa por `withOrg` y respeta RLS.
