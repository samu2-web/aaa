// @ts-check
/**
 * Idiomas de la interfaz. Los catalogos son datos, no codigo: sumar un idioma
 * es agregar un archivo, no tocar la aplicacion. El arabe ademas invierte la
 * direccion de lectura, cosa que la grilla de la agenda tiene que respetar.
 */

const CATALOGS = {
  es: {
    'app.name': 'CanchaOS', 'nav.calendar': 'Agenda', 'nav.finance': 'Finanzas',
    'nav.capacity': 'Capacidad', 'booking.new': 'Nueva reserva', 'booking.free': 'Libre',
    'booking.deposit': 'Sena', 'booking.confirmed': 'Confirmada', 'booking.played': 'Jugada',
    'booking.paid': 'Pagada', 'booking.pending': 'Pendiente',
    'booking.noshow': 'No se presento', 'booking.cancelled': 'Cancelada',
    'money.net': 'Neto', 'money.tax': 'Impuesto', 'money.gross': 'Total',
    'report.balance': 'Balance', 'report.income': 'Estado de resultados',
    'report.assets': 'Activo', 'report.liabilities': 'Pasivo', 'report.equity': 'Patrimonio neto',
    'report.revenue': 'Ingresos', 'report.expenses': 'Gastos', 'report.result': 'Resultado',
    'kpi.occupancy': 'Ocupacion', 'kpi.revpach': 'Ingreso por hora-cancha',
    'kpi.available': 'Horas disponibles', 'kpi.sold': 'Horas vendidas',
    'action.pay': 'Cobrar', 'action.play': 'Marcar jugada', 'action.cancel': 'Cancelar',
    'label.customer': 'Cliente', 'label.court': 'Cancha', 'label.venue': 'Sede',
    'label.date': 'Fecha', 'label.price': 'Precio', 'label.language': 'Idioma',
    'msg.balanced': 'El balance cuadra', 'msg.unbalanced': 'El balance NO cuadra',
    'msg.taxIncluded': 'Impuesto incluido', 'msg.taxAdded': 'Mas impuestos',
  },
  en: {
    'app.name': 'CanchaOS', 'nav.calendar': 'Schedule', 'nav.finance': 'Finance',
    'nav.capacity': 'Capacity', 'booking.new': 'New booking', 'booking.free': 'Free',
    'booking.deposit': 'Deposit', 'booking.confirmed': 'Confirmed', 'booking.played': 'Played',
    'booking.paid': 'Paid', 'booking.pending': 'Pending',
    'booking.noshow': 'No-show', 'booking.cancelled': 'Cancelled',
    'money.net': 'Net', 'money.tax': 'Tax', 'money.gross': 'Total',
    'report.balance': 'Balance sheet', 'report.income': 'Income statement',
    'report.assets': 'Assets', 'report.liabilities': 'Liabilities', 'report.equity': 'Equity',
    'report.revenue': 'Revenue', 'report.expenses': 'Expenses', 'report.result': 'Result',
    'kpi.occupancy': 'Occupancy', 'kpi.revpach': 'Revenue per available court hour',
    'kpi.available': 'Available hours', 'kpi.sold': 'Sold hours',
    'action.pay': 'Take payment', 'action.play': 'Mark played', 'action.cancel': 'Cancel',
    'label.customer': 'Customer', 'label.court': 'Court', 'label.venue': 'Venue',
    'label.date': 'Date', 'label.price': 'Price', 'label.language': 'Language',
    'msg.balanced': 'Balance sheet balances', 'msg.unbalanced': 'Balance sheet does NOT balance',
    'msg.taxIncluded': 'Tax included', 'msg.taxAdded': 'Plus tax',
  },
  pt: {
    'app.name': 'CanchaOS', 'nav.calendar': 'Agenda', 'nav.finance': 'Financeiro',
    'nav.capacity': 'Capacidade', 'booking.new': 'Nova reserva', 'booking.free': 'Livre',
    'booking.deposit': 'Sinal', 'booking.confirmed': 'Confirmada', 'booking.played': 'Realizada',
    'booking.paid': 'Paga', 'booking.pending': 'Pendente',
    'booking.noshow': 'Nao compareceu', 'booking.cancelled': 'Cancelada',
    'money.net': 'Liquido', 'money.tax': 'Imposto', 'money.gross': 'Total',
    'report.balance': 'Balanco', 'report.income': 'Demonstracao de resultados',
    'report.assets': 'Ativo', 'report.liabilities': 'Passivo', 'report.equity': 'Patrimonio liquido',
    'report.revenue': 'Receitas', 'report.expenses': 'Despesas', 'report.result': 'Resultado',
    'kpi.occupancy': 'Ocupacao', 'kpi.revpach': 'Receita por hora-quadra',
    'kpi.available': 'Horas disponiveis', 'kpi.sold': 'Horas vendidas',
    'action.pay': 'Receber', 'action.play': 'Marcar realizada', 'action.cancel': 'Cancelar',
    'label.customer': 'Cliente', 'label.court': 'Quadra', 'label.venue': 'Unidade',
    'label.date': 'Data', 'label.price': 'Preco', 'label.language': 'Idioma',
    'msg.balanced': 'O balanco fecha', 'msg.unbalanced': 'O balanco NAO fecha',
    'msg.taxIncluded': 'Imposto incluido', 'msg.taxAdded': 'Mais impostos',
  },
  ar: {
    'app.name': 'CanchaOS', 'nav.calendar': 'الجدول', 'nav.finance': 'المالية',
    'nav.capacity': 'الطاقة الاستيعابية', 'booking.new': 'حجز جديد', 'booking.free': 'متاح',
    'booking.deposit': 'عربون', 'booking.confirmed': 'مؤكد', 'booking.played': 'تم اللعب',
    'booking.paid': 'مدفوع', 'booking.pending': 'قيد الانتظار',
    'booking.noshow': 'لم يحضر', 'booking.cancelled': 'ملغى',
    'money.net': 'الصافي', 'money.tax': 'الضريبة', 'money.gross': 'الإجمالي',
    'report.balance': 'الميزانية العمومية', 'report.income': 'قائمة الدخل',
    'report.assets': 'الأصول', 'report.liabilities': 'الخصوم', 'report.equity': 'حقوق الملكية',
    'report.revenue': 'الإيرادات', 'report.expenses': 'المصروفات', 'report.result': 'النتيجة',
    'kpi.occupancy': 'نسبة الإشغال', 'kpi.revpach': 'الإيراد لكل ساعة ملعب متاحة',
    'kpi.available': 'الساعات المتاحة', 'kpi.sold': 'الساعات المباعة',
    'action.pay': 'تحصيل', 'action.play': 'تسجيل اللعب', 'action.cancel': 'إلغاء',
    'label.customer': 'العميل', 'label.court': 'الملعب', 'label.venue': 'الفرع',
    'label.date': 'التاريخ', 'label.price': 'السعر', 'label.language': 'اللغة',
    'msg.balanced': 'الميزانية متوازنة', 'msg.unbalanced': 'الميزانية غير متوازنة',
    'msg.taxIncluded': 'شامل الضريبة', 'msg.taxAdded': 'زائد الضريبة',
  },
};

const RTL = new Set(['ar', 'he', 'fa', 'ur', 'dv']);

export const availableLanguages = () => Object.keys(CATALOGS);
export const isRTL = (lang) => RTL.has(String(lang).split('-')[0]);
export const direction = (lang) => (isRTL(lang) ? 'rtl' : 'ltr');

/** Traductor con reserva al ingles y, en ultima instancia, a la propia clave. */
export function translator(lang) {
  const base = String(lang).split('-')[0];
  const cat = CATALOGS[base] ?? CATALOGS.en;
  return (key, vars) => {
    let s = cat[key] ?? CATALOGS.en[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
}

export function catalog(lang) {
  const base = String(lang).split('-')[0];
  return { ...CATALOGS.en, ...(CATALOGS[base] ?? {}) };
}
