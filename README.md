# CanchaOS

Software de gestion para dueños y administradores de **distritos deportivos** —
complejos de canchas de futbol, padel, tenis y otras disciplinas — de pequeña,
mediana y gran escala, **adaptable a cualquier pais**.

```bash
npm run seed     # genera una demo con cuatro paises operando a la vez
npm start        # interfaz en http://localhost:3000
npm test         # 45 pruebas
```

Sin `npm install`: cero dependencias, cero compilacion. Solo hace falta Node 22.5
o superior. Para un software que tiene que correr en cualquier parte del mundo,
el mejor instalador es ninguno.

---

## Los dos objetivos

**1. Optimizar la capacidad instalada.** Una cancha vacia es perdida
irrecuperable: esa hora no se almacena ni se vende mañana. El sistema mide el
hueco (ocupacion, **RevPACH**, horas ociosas, mapa de calor dia x hora) y da
palancas para llenarlo.

**2. Recontar el patrimonio con precision.** Activo, Pasivo y Patrimonio Neto
reales y actualizados, sin cargar un solo asiento a mano. Cada evento operativo
escribe su asiento de partida doble; la contabilidad es un subproducto de operar.

---

## Adaptable a cualquier parte del mundo

Lo que cambia al cruzar una frontera no es el idioma: eso es lo facil. Es todo
esto, y en CanchaOS cada cosa es **un dato de configuracion, no una decision de
arquitectura**:

| | Cómo se resuelve |
|---|---|
| **Decimales de la moneda** | El yen y el peso chileno no tienen centavos; el dinar kuwaiti tiene tres. Tabla ISO 4217, importes siempre en enteros. |
| **Precio con o sin impuesto** | La UE, Japon y Australia publican el precio final; EEUU lo suma en la caja. Un motor, dos modos, mas exencion. |
| **Cuantos impuestos** | Uno (IVA), dos (CGST + SGST en India) o ninguno. Tasas en partes por millon: 8,875 % es exacto. |
| **Redondeo de efectivo** | Suiza liquida al multiplo de 5 centimos aunque la factura diga otra cosa. |
| **Zona horaria** | Por sede, con horario de verano real: el 29 de marzo en Madrid la agenda tiene dos turnos menos, porque las 02:00 no existen. |
| **Ejercicio fiscal** | Enero, abril (Reino Unido, India, Japon), julio (Australia), marzo (Sudafrica). |
| **Primer dia de semana** | Lunes, domingo (EEUU, Japon) o sabado (Medio Oriente). |
| **Plan de cuentas** | Las reglas contables nombran **conceptos**, no codigos. "La seña es un pasivo" escribe `2.1.2` en Argentina, `438` en España y `2010` en EEUU con el mismo codigo. |
| **Factura electronica** | ARCA, SII, CFDI, NFS-e, IRN, Verifactu: adaptadores por pais. El dominio no conoce ninguna API fiscal. |
| **Idioma y direccion** | Español, ingles, portugues y arabe. El arabe da vuelta la interfaz sola. |

**14 paises** vienen configurados: AR, AU, AE, BR, CH, CL, DE, ES, GB, IN, JP,
MX, US, ZA. Agregar uno mas es [un archivo JSON](docs/03-adaptacion-por-pais.md).

---

## La demo

`npm run seed` levanta cuatro clubes reales operando en simultaneo sobre el mismo
codigo, con 84 dias de historia: reservas, cobros, no-shows, kiosco, sueldos,
servicios, cuota de prestamo y depreciacion de activos.

```
pais  plan      reservas    ocup.         RevPACH           resultado   cuadra
------------------------------------------------------------------------------
AR    ar            1164    46.2%      $ 5.247,28     $ 13.202.306,66       si
ES    es            1153    45.8%          6,75 €         14.903,19 €       si
US    us            1850    48.9%          $18.53          $41,598.86       si
JP    generic       1224    48.6%          ￥2,198          ￥2,836,138       si
```

Cuatro monedas, cuatro regimenes fiscales, cuatro planes de cuentas, cuatro
ejercicios distintos. Los cuatro balances cuadran en cero.

---

## Las reglas que el codigo garantiza

1. **`Σ Debe = Σ Haber`** en cada asiento. Uno desbalanceado no se persiste: la transaccion falla.
2. **`Activo = Pasivo + Patrimonio`** con diferencia exactamente cero, en cualquier fecha de corte.
3. **Ledger append-only.** Los asientos no se editan ni se borran: se corrigen por contra-asiento.
4. **Idempotencia.** Un mismo evento nunca genera dos asientos; un reintento de red no duplica la contabilidad.
5. **Doble reserva imposible en la base**, no por validacion de la aplicacion. La clave primaria de `booking_slots` sobre (cancha, turno) lo garantiza en SQLite, PostgreSQL o MySQL por igual.
6. **Dinero en enteros** con moneda explicita. Prohibido `float`.
7. **Cobrado no es ganado.** Señas, packs y membresias prepagas son **pasivo** hasta que el servicio se presta.

Las siete estan cubiertas por tests. `npm test` corre 45, y tres de ellos
recorren automaticamente todos los paises registrados.

---

## Estructura

```
src/
  core/       money · time · tax · i18n      el nucleo de adaptabilidad
  regions/    14 paises en JSON              moneda, fiscalidad, calendario
  domain/     pricing · booking · capacity   reservas y explotacion de capacidad
  ledger/     accounts · posting · reports   partida doble y estados financieros
              coa/       4 planes de cuentas  generic · ar · es · us
  adapters/   invoicing · payments           puertos por pais y por medio de pago
  db/         schema.sql · schema.postgres.sql
  app/        server.js + ui/                API y recepcion
test/         45 pruebas
docs/         plan, modelo contable, prompt maestro, guia de adaptacion
```

---

## Documentacion

| Documento | Contenido |
|---|---|
| [`docs/00-plan-producto.md`](docs/00-plan-producto.md) | Plan completo: modulos, arquitectura, roadmap, riesgos |
| [`docs/01-prompt-maestro.md`](docs/01-prompt-maestro.md) | Prompts ejecutables para seguir construyendo |
| [`docs/02-modelo-contable.md`](docs/02-modelo-contable.md) | Plan de cuentas y los asientos automaticos por evento |
| [`docs/03-adaptacion-por-pais.md`](docs/03-adaptacion-por-pais.md) | Como abrir el software en un pais nuevo |

---

## Estado

Fase 1 y nucleo de la Fase 3 implementados: agenda, reservas con seña, cobros,
capacidad, contabilidad por partida doble, activos con depreciacion y estados
financieros, todo multi-pais.

Pendiente del roadmap: reserva online con pago, packs y membresias en la
interfaz, POS e inventario, mantenimiento preventivo, torneos, consolidacion
multi-sede y las implementaciones reales de factura electronica (hoy los
adaptadores estan declarados y devuelven borrador sin credenciales).
