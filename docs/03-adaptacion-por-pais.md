# Adaptar CanchaOS a un pais nuevo

El objetivo de diseno es que abrir el software en un pais que no esta contemplado
sea **agregar datos, no escribir codigo**. Esta guia es la prueba: se hace en un
archivo, y como maximo dos.

---

## 1. Que cambia realmente al cruzar una frontera

Antes de tocar nada, conviene saber que es lo que de verdad varia. No es la
traduccion: eso es lo facil.

| Dimension | Ejemplos reales | Donde vive en CanchaOS |
|---|---|---|
| Decimales de la moneda | JPY y CLP no tienen centavos; KWD tiene tres milesimas | `src/core/money.js` (tabla ISO 4217) |
| Precio con o sin impuesto | La UE y Japon publican el precio final; EEUU lo suma en la caja | `tax.mode` de la region |
| Tasas y su cantidad | IVA 21 %, GST 18 % partido en CGST + SGST, sales tax 8,875 % | `tax.rates` |
| Exenciones | En varios paises el alquiler deportivo esta exento | `tax.mode: "none"` o categorias |
| Redondeo de efectivo | Suiza liquida al multiplo de 5 centimos; Australia a 5 centavos | `cashRoundingStep` |
| Modo de redondeo | Media vuelta arriba, media vuelta al par segun la norma local | `tax.rounding` |
| Inicio del ejercicio | Enero, abril (RU, India, Japon), julio (Australia), marzo (Sudafrica) | `fiscalYearStartMonth` |
| Primer dia de semana | Lunes, domingo (EEUU, Japon), sabado (Medio Oriente) | `weekStart` |
| Zona horaria y horario de verano | Hemisferio sur invertido; media Asia sin cambio de hora | `timezone` por sede |
| Plan de cuentas | 438 en Espana, 2.1.2 en Argentina, 2010 en EEUU | `coa` + `src/ledger/coa/*.json` |
| Factura electronica | ARCA, SII, CFDI, NFS-e, IRN, Verifactu | `invoicing` + adaptador |
| Direccion de lectura | Arabe, hebreo y persa se leen de derecha a izquierda | `src/core/i18n.js` |

---

## 2. Agregar el pais

Un archivo en `src/regions/`. Por ejemplo, Colombia:

```json
{
  "code": "CO",
  "name": "Colombia",
  "locales": ["es-CO", "en"],
  "currency": "COP",
  "timezone": "America/Bogota",
  "tax": {
    "mode": "inclusive",
    "rounding": "half-up",
    "rates": [{ "code": "IVA", "name": "IVA", "ppm": 190000, "categories": ["*"] }]
  },
  "fiscalYearStartMonth": 1,
  "weekStart": 1,
  "cashRoundingStep": 0,
  "coa": "generic",
  "invoicing": "co-dian",
  "phoneCode": "+57"
}
```

Con eso ya funciona todo: precios, impuestos, agenda, calendario, contabilidad y
estados financieros. El registro lee el directorio al arrancar; no hay que
importar el archivo en ningun lado.

> **Las tasas van en partes por millon.** 19 % es `190000`. Se usan enteros para
> que un 8,875 % no arrastre error de coma flotante hasta el balance.

---

## 3. Agregar el plan de cuentas local (opcional)

Mientras no exista uno propio, el pais usa `generic`, que es un plan de estilo
IFRS y funciona. Para tener los codigos locales, se agrega
`src/ledger/coa/co.json` y se apunta `"coa": "co"`:

```json
{
  "id": "co",
  "name": "Plan Unico de Cuentas de Colombia",
  "standard": "PUC",
  "accounts": {
    "CASH":              { "code": "110505", "name": "Caja general" },
    "BANK":              { "code": "111005", "name": "Bancos moneda nacional" },
    "CUSTOMER_ADVANCES": { "code": "280505", "name": "Anticipos de clientes" },
    "RENTAL_REVENUE":    { "code": "413550", "name": "Alquiler de escenarios deportivos" },
    "TAX_PAYABLE":       { "code": "240805", "name": "IVA generado" }
  }
}
```

**No hace falta definir los 51 conceptos.** Lo que falte se hereda de `generic`,
asi que un pais nuevo nunca queda a medias por una cuenta que todavia no se
mapeo. Los conceptos disponibles estan en `ACCOUNT_KEYS`, en
`src/ledger/accounts.js`; usar uno que no exista falla al cargar, a proposito.

---

## 4. Agregar la factura electronica (si el pais la exige)

En `src/adapters/invoicing/index.js`:

```js
registerAdapter('co-dian', {
  id: 'co-dian',
  name: 'Colombia - DIAN',
  requiresCredentials: true,
  issue(doc, config) {
    // llamada al proveedor tecnologico habilitado
    return { status: 'issued', number: doc.prefix + doc.number, externalId: cufe };
  },
});
```

El dominio nunca conoce la DIAN: emite un documento y el adaptador hace el
tramite. Sin credenciales el adaptador responde `pending` en vez de inventar un
numero fiscal, que es lo correcto: un borrador es honesto, un numero falso es un
problema legal.

---

## 5. Agregar el idioma

En `src/core/i18n.js`, un catalogo mas. Lo que falte cae al ingles y, en ultima
instancia, muestra la clave: nunca una pantalla en blanco. Para arabe, hebreo o
persa no hay nada extra que hacer — la direccion de lectura sale de la lista
`RTL` y la interfaz usa propiedades logicas de CSS (`margin-inline`,
`inset-inline-start`), asi que se da vuelta sola.

---

## 6. Verificar

```bash
npm test
```

Tres pruebas recorren **todos** los paises registrados automaticamente, asi que
un pais nuevo queda cubierto sin escribir un test:

- `neto + impuesto = bruto` para cada moneda y una bateria de importes
- ida y vuelta de zona horaria sin perder ni un milisegundo
- el balance cuadra en cero

Y para verlo funcionando:

```bash
npm run seed && npm start
```
