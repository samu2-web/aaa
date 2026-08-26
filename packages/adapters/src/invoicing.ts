/**
 * Facturacion: un puerto, muchos paises.
 *
 * El dominio no sabe que existen ARCA, la SUNAT o el SdI italiano. Emite un
 * documento y un adaptador se encarga del tramite local. Sumar un pais es
 * registrar un adaptador; ningun modulo del negocio se entera.
 */

export type InvoiceDoc = {
  reference: string;
  customerName?: string;
  customerTaxId?: string;
  totalMinor: number;
  currency: string;
  lines: { description: string; netMinor: number; taxMinor: number; ratePpm: number }[];
  issuedAt: number;
};

export type InvoiceResult = {
  status: 'issued' | 'pending' | 'unsupported';
  number: string;
  externalId?: string;
  meta?: Record<string, unknown>;
};

export type InvoicingAdapter = {
  id: string;
  name: string;
  requiresCredentials: boolean;
  requirement?: string;
  issue(doc: InvoiceDoc, config?: Record<string, unknown>): InvoiceResult;
};

const REGISTRY = new Map<string, InvoicingAdapter>();

export function registerAdapter(a: InvoicingAdapter): InvoicingAdapter {
  REGISTRY.set(a.id, a);
  return a;
}
export const adapterIds = (): string[] => [...REGISTRY.keys()].sort();
export const listAdapters = (): InvoicingAdapter[] => adapterIds().map((i) => REGISTRY.get(i)!);

/** Devuelve el adaptador del pais, o el secuencial generico si no hay uno. */
export const adapterFor = (id: string): InvoicingAdapter => REGISTRY.get(id) ?? REGISTRY.get('sequential')!;

/** Numeracion correlativa simple: suficiente donde no hay obligacion electronica. */
registerAdapter({
  id: 'sequential',
  name: 'Numeracion correlativa',
  requiresCredentials: false,
  issue(doc, config = {}) {
    const prefix = (config.prefix as string) ?? 'INV';
    const n = String((config.nextNumber as number) ?? 1).padStart(8, '0');
    return { status: 'issued', number: `${prefix}-${n}`, meta: { standard: 'internal' } };
  },
});

/**
 * Paises con factura electronica obligatoria.
 *
 * Cada uno queda declarado con lo que realmente pide el organismo. El tramite
 * necesita credenciales del cliente, asi que sin ellas el adaptador responde
 * 'pending' en lugar de inventar un numero fiscal: un borrador es honesto, un
 * numero falso es un problema legal.
 */
const ELECTRONIC: [string, string, string][] = [
  ['ar-arca', 'Argentina - ARCA/AFIP', 'CAE por web service WSFEv1'],
  ['es-verifactu', 'España - Verifactu', 'Registro de facturacion con huella encadenada'],
  ['mx-cfdi', 'Mexico - SAT CFDI 4.0', 'Timbrado por PAC autorizado'],
  ['br-nfse', 'Brasil - NFS-e', 'Emision municipal, layout ABRASF'],
  ['cl-sii', 'Chile - SII', 'Documento tributario electronico, folio CAF'],
  ['in-irn', 'India - GST e-invoice', 'IRN y codigo QR del portal IRP'],
  ['jp-qualified', 'Japon - factura cualificada', 'Numero de empresa registrada'],
  ['eu-en16931', 'Union Europea - EN 16931', 'Factura estructurada UBL o CII'],
];

for (const [id, name, requirement] of ELECTRONIC) {
  registerAdapter({
    id, name, requiresCredentials: true, requirement,
    issue(doc, config = {}) {
      if (!config.credentials) {
        return {
          status: 'pending',
          number: `BORRADOR-${doc.reference}`,
          meta: { adapter: id, requirement, missing: 'credenciales fiscales del cliente' },
        };
      }
      throw new Error(`El adaptador ${id} necesita implementacion del web service de ${name}`);
    },
  });
}
