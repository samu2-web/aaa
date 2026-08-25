// @ts-check
/**
 * Facturacion: un puerto, muchos paises.
 *
 * El dominio no sabe que existen ARCA, la SUNAT o el SdI italiano. Emite un
 * documento y un adaptador se encarga del tramite local. Sumar un pais es
 * registrar un adaptador; ningun modulo del negocio se entera.
 *
 * Todos los adaptadores cumplen el mismo contrato:
 *   issue(doc, config) -> { number, status, externalId?, meta? }
 */

/** @typedef {{ status:'issued'|'pending'|'unsupported', number:string, externalId?:string, meta?:object }} InvoiceResult */

const REGISTRY = new Map();

export function registerAdapter(id, adapter) {
  REGISTRY.set(id, adapter);
  return adapter;
}
export const adapterIds = () => [...REGISTRY.keys()].sort();

/** Devuelve el adaptador del pais, o el secuencial generico si no hay uno. */
export function adapterFor(id) {
  return REGISTRY.get(id) ?? REGISTRY.get('sequential');
}

/** Numeracion correlativa simple: suficiente donde no hay obligacion electronica. */
registerAdapter('sequential', {
  id: 'sequential',
  name: 'Numeracion correlativa',
  requiresCredentials: false,
  issue(doc, config = {}) {
    const prefix = config.prefix ?? 'INV';
    const n = String(config.nextNumber ?? 1).padStart(8, '0');
    return { status: 'issued', number: `${prefix}-${n}`, meta: { standard: 'internal' } };
  },
});

/**
 * Paises con factura electronica obligatoria. Cada uno queda declarado con lo
 * que realmente pide el organismo; el tramite necesita credenciales del cliente,
 * asi que el adaptador responde 'pending' en lugar de inventar un numero fiscal.
 */
const ELECTRONIC = [
  ['ar-arca',      'Argentina - ARCA/AFIP',        'CAE por web service WSFEv1'],
  ['es-verifactu', 'Espana - Verifactu',           'Registro de facturacion con huella encadenada'],
  ['mx-cfdi',      'Mexico - SAT CFDI 4.0',        'Timbrado por PAC autorizado'],
  ['br-nfse',      'Brasil - NFS-e',               'Emision municipal, layout ABRASF'],
  ['cl-sii',       'Chile - SII',                  'Documento tributario electronico, folio CAF'],
  ['in-irn',       'India - GST e-invoice',        'IRN y codigo QR del portal IRP'],
  ['jp-qualified', 'Japon - factura cualificada',  'Numero de empresa registrada'],
  ['eu-en16931',   'Union Europea - EN 16931',     'Factura estructurada UBL o CII'],
];

for (const [id, name, requirement] of ELECTRONIC) {
  registerAdapter(id, {
    id, name, requiresCredentials: true, requirement,
    issue(doc, config = {}) {
      if (!config.credentials) {
        return {
          status: 'pending',
          number: `BORRADOR-${doc.reference ?? '0'}`,
          meta: { adapter: id, requirement, missing: 'credenciales fiscales del cliente' },
        };
      }
      throw new Error(`El adaptador ${id} necesita implementacion del web service de ${name}`);
    },
  });
}
