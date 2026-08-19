import React, { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { AlertTriangle, Waves, Lightbulb, Factory, Trophy, RotateCcw, ShipWheel, Store, Utensils, Shirt, Candy, Laptop } from "lucide-react";

const initialCompanies = [
  {
    name: "Restaurante Sazón Viva",
    icon: Utensils,
    sector: "Restaurante tradicional",
    sectorKey: "restaurante",
    skill: "Base fiel: gana +1 estabilidad extra cuando explota.",
    dinero: 11,
    estabilidad: 12,
    innovacion: 7,
    alive: true,
    history: [],
    lastType: null,
    streak: 0,
    note: "Tiene clientela fiel, pero le cuesta cambiar rápido.",
    shield: 0,
    luckUsed: false,
  },
  {
    name: "Moda Nube",
    icon: Shirt,
    sector: "Tienda de ropa",
    sectorKey: "moda",
    skill: "Lectura de tendencias: gana +1 innovación extra cuando explora.",
    dinero: 9,
    estabilidad: 8,
    innovacion: 11,
    alive: true,
    history: [],
    lastType: null,
    streak: 0,
    note: "Se adapta bien a tendencias, pero su operación es frágil.",
    shield: 0,
    luckUsed: false,
  },
  {
    name: "Dulce Punto",
    icon: Candy,
    sector: "Negocio de dulces",
    sectorKey: "dulces",
    skill: "Caja rápida: gana +1 dinero extra en acciones de explotación.",
    dinero: 12,
    estabilidad: 9,
    innovacion: 8,
    alive: true,
    history: [],
    lastType: null,
    streak: 0,
    note: "Vende bien lo conocido y puede sostenerse al inicio.",
    shield: 0,
    luckUsed: false,
  },
  {
    name: "Tecno Nova",
    icon: Laptop,
    sector: "Empresa tecnológica",
    sectorKey: "tecnologia",
    skill: "Innovación agresiva: en exploración exitosa gana +2 innovación.",
    dinero: 8,
    estabilidad: 7,
    innovacion: 12,
    alive: true,
    history: [],
    lastType: null,
    streak: 0,
    note: "Muy creativa, pero vulnerable si se desordena.",
    shield: 0,
    luckUsed: false,
  },
  {
    name: "Mercado Raíz",
    icon: Store,
    sector: "Comercio local",
    sectorKey: "comercio",
    skill: "Resistencia barrial: en crisis pierde 1 punto menos de dinero.",
    dinero: 10,
    estabilidad: 10,
    innovacion: 9,
    alive: true,
    history: [],
    lastType: null,
    streak: 0,
    note: "Está equilibrada, aunque no destaca de entrada.",
    shield: 0,
    luckUsed: false,
  },
];

const sectorNames = {
  restaurante: "restaurantes",
  moda: "moda",
  dulces: "dulces",
  tecnologia: "tecnología",
  comercio: "comercio local",
};

const luckCards = [
  {
    title: "Escudo temporal",
    effect: "Te da inmunidad por 1 ronda frente a efectos negativos.",
    category: "beneficio",
    apply: (company, companies) => ({
      companies: companies.map((c) => c.name === company.name ? { ...company, shield: 1, luckUsed: true } : c),
      log: `${company.name} activó un escudo temporal.`,
    }),
  },
  {
    title: "Robo de caja",
    effect: "Le robas 2 puntos de dinero a un rival activo.",
    category: "ataque",
    apply: (company, companies) => {
      const rivals = companies.filter((c) => c.alive && c.name !== company.name);
      if (!rivals.length) {
        return {
          companies: companies.map((c) => c.name === company.name ? { ...c, luckUsed: true } : c),
          log: `${company.name} no encontró rival para robar.`,
        };
      }
      const target = rivals.sort((a, b) => b.dinero - a.dinero)[0];
      return {
        companies: companies.map((c) => {
          if (c.name === company.name) return { ...c, dinero: clamp(c.dinero + 2), luckUsed: true };
          if (c.name === target.name) return { ...c, dinero: clamp(c.dinero - 2), note: `${c.note} Sufrió robo de caja.` };
          return c;
        }),
        log: `${company.name} le robó 2 de dinero a ${target.name}.`,
      };
    },
  },
  {
    title: "Golpe operativo",
    effect: "Le quitas 2 puntos de estabilidad a un rival.",
    category: "ataque",
    apply: (company, companies) => {
      const rivals = companies.filter((c) => c.alive && c.name !== company.name);
      if (!rivals.length) {
        return {
          companies: companies.map((c) => c.name === company.name ? { ...c, luckUsed: true } : c),
          log: `${company.name} no encontró rival para afectar.`,
        };
      }
      const target = rivals.sort((a, b) => b.estabilidad - a.estabilidad)[0];
      return {
        companies: companies.map((c) => {
          if (c.name === company.name) return { ...c, luckUsed: true };
          if (c.name === target.name) return { ...c, estabilidad: clamp(c.estabilidad - 2), note: `${c.note} Recibió un golpe operativo.` };
          return c;
        }),
        log: `${company.name} le quitó 2 de estabilidad a ${target.name}.`,
      };
    },
  },
  {
    title: "Inyección de capital",
    effect: "Ganas 2 puntos de dinero inmediatamente.",
    category: "beneficio",
    apply: (company, companies) => ({
      companies: companies.map((c) => c.name === company.name ? { ...c, dinero: clamp(c.dinero + 2), luckUsed: true } : c),
      log: `${company.name} recibió una inyección de capital.`,
    }),
  },
  {
    title: "Refuerzo interno",
    effect: "Ganas 2 puntos de estabilidad.",
    category: "beneficio",
    apply: (company, companies) => ({
      companies: companies.map((c) => c.name === company.name ? { ...c, estabilidad: clamp(c.estabilidad + 2), luckUsed: true } : c),
      log: `${company.name} fortaleció su estabilidad.`,
    }),
  },
  {
    title: "Boom creativo",
    effect: "Ganas 2 puntos de innovación.",
    category: "beneficio",
    apply: (company, companies) => ({
      companies: companies.map((c) => c.name === company.name ? { ...c, innovacion: clamp(c.innovacion + 2), luckUsed: true } : c),
      log: `${company.name} vivió un boom creativo.`,
    }),
  },
  {
    title: "Crisis reputacional",
    effect: "Pierdes 3 puntos de estabilidad por una mala reacción del mercado.",
    category: "catastrofe",
    apply: (company, companies) => ({
      companies: companies.map((c) => c.name === company.name ? { ...c, estabilidad: clamp(c.estabilidad - 3), luckUsed: true, note: `${c.note} Entró en crisis reputacional.` } : c),
      log: `${company.name} sufrió una crisis reputacional y perdió 3 de estabilidad.`,
    }),
  },
  {
    title: "Caída de ventas",
    effect: "Pierdes 3 puntos de dinero por un desplome inesperado del mercado.",
    category: "catastrofe",
    apply: (company, companies) => ({
      companies: companies.map((c) => c.name === company.name ? { ...c, dinero: clamp(c.dinero - 3), luckUsed: true, note: `${c.note} Tuvo una caída fuerte de ventas.` } : c),
      log: `${company.name} sufrió una caída de ventas y perdió 3 de dinero.`,
    }),
  },
  {
    title: "Falla interna",
    effect: "Pierdes 2 de estabilidad y 1 de dinero por un error operativo grave.",
    category: "catastrofe",
    apply: (company, companies) => ({
      companies: companies.map((c) => c.name === company.name ? { ...c, estabilidad: clamp(c.estabilidad - 2), dinero: clamp(c.dinero - 1), luckUsed: true, note: `${c.note} Sufrió una falla interna.` } : c),
      log: `${company.name} sufrió una falla interna y perdió estabilidad y dinero.`,
    }),
  },
  {
    title: "Pánico del mercado",
    effect: "Todas las empresas pierden 1 punto de dinero. Tú también asumes el golpe.",
    category: "mercado",
    apply: (company, companies) => ({
      companies: companies.map((c) => ({ ...c, dinero: clamp(c.dinero - 1), luckUsed: c.name === company.name ? true : c.luckUsed })),
      log: `${company.name} activó un pánico del mercado: todas las empresas perdieron 1 de dinero.`,
    }),
  },
  {
    title: "Bloqueo digital",
    effect: "El rival más innovador pierde 3 puntos de innovación.",
    category: "ataque",
    apply: (company, companies) => {
      const rivals = companies.filter((c) => c.alive && c.name !== company.name);
      if (!rivals.length) {
        return {
          companies: companies.map((c) => c.name === company.name ? { ...c, luckUsed: true } : c),
          log: `${company.name} no encontró rival para bloquear.`,
        };
      }
      const target = rivals.sort((a, b) => b.innovacion - a.innovacion)[0];
      return {
        companies: companies.map((c) => {
          if (c.name === company.name) return { ...c, luckUsed: true };
          if (c.name === target.name) return { ...c, innovacion: clamp(c.innovacion - 3), note: `${c.note} Sufrió un bloqueo digital.` };
          return c;
        }),
        log: `${company.name} bloqueó a ${target.name} y le quitó 3 de innovación.`,
      };
    },
  },
];

const waves = [
  {
    title: "Oleada 1: Nueva competencia",
    description: "Entra una empresa agresiva con precios bajos y promociones fuertes.",
    bonus: { explotacion: { estabilidad: 2 }, exploracion: { innovacion: 1 } },
    penalty: { explotacion: { dinero: -1 }, exploracion: { dinero: -1 } },
    sectorImpact: {
      comercio: { dinero: -2 },
      restaurante: { estabilidad: -1 },
    },
    sectorText: "Afecta más a comercio local y restaurantes por presión de precio y servicio.",
  },
  {
    title: "Oleada 2: Cambio de gustos del cliente",
    description: "Los consumidores quieren experiencias nuevas y más valor agregado.",
    bonus: { exploracion: { innovacion: 2, dinero: 1 }, explotacion: { estabilidad: 1 } },
    penalty: { explotacion: { innovacion: -2 }, exploracion: { estabilidad: -1 } },
    sectorImpact: {
      moda: { innovacion: -2 },
      dulces: { dinero: -1 },
    },
    sectorText: "Golpea más a moda y dulces, donde las preferencias cambian muy rápido.",
  },
  {
    title: "Oleada 3: Suben los costos",
    description: "La operación se encarece y mantener márgenes es más difícil.",
    bonus: { explotacion: { dinero: 2, estabilidad: 1 }, exploracion: { innovacion: 1 } },
    penalty: { exploracion: { dinero: -2 }, explotacion: { innovacion: -1 } },
    sectorImpact: {
      restaurante: { dinero: -2 },
      dulces: { dinero: -2 },
    },
    sectorText: "Afecta con más fuerza a restaurantes y dulces por insumos y operación diaria.",
  },
  {
    title: "Oleada 4: Todo se vuelve digital",
    description: "Ahora el mercado premia presencia online, rapidez y visibilidad digital.",
    bonus: { exploracion: { innovacion: 2, dinero: 1 }, explotacion: { estabilidad: 1 } },
    penalty: { explotacion: { dinero: -2 }, exploracion: { estabilidad: -1 } },
    sectorImpact: {
      comercio: { dinero: -2 },
      restaurante: { dinero: -1 },
      tecnologia: { innovacion: 1 },
    },
    sectorText: "Perjudica más a comercio y restaurantes rezagados; tecnología incluso gana ventaja relativa.",
  },
  {
    title: "Oleada 5: Crisis del mercado",
    description: "La demanda cae y solo sobreviven empresas que lograron equilibrio real.",
    bonus: { explotacion: { estabilidad: 2 }, exploracion: { innovacion: 2 } },
    penalty: { explotacion: { dinero: -2 }, exploracion: { dinero: -2 } },
    sectorImpact: {
      moda: { dinero: -2 },
      tecnologia: { dinero: -1 },
      comercio: { estabilidad: -1 },
    },
    sectorText: "Moda y comercio sufren más la caída del consumo; tecnología siente freno en inversión.",
  },
  {
    title: "Oleada 6: Regulación sanitaria",
    description: "Nuevas exigencias obligan a cambiar procesos y elevar controles.",
    bonus: { explotacion: { estabilidad: 2 }, exploracion: { innovacion: 1 } },
    penalty: { exploracion: { dinero: -1 }, explotacion: { dinero: -1 } },
    sectorImpact: {
      restaurante: { estabilidad: -2, dinero: -1 },
      dulces: { estabilidad: -2 },
    },
    sectorText: "Pega más a restaurantes y alimentos por cumplimiento y adaptación operativa.",
  },
  {
    title: "Oleada 7: Viral en redes",
    description: "Una tendencia digital puede disparar o hundir marcas según su capacidad de respuesta.",
    bonus: { exploracion: { innovacion: 2, dinero: 1 }, explotacion: { estabilidad: 1 } },
    penalty: { explotacion: { innovacion: -1 }, exploracion: { estabilidad: -1 } },
    sectorImpact: {
      moda: { dinero: 1, innovacion: 1 },
      tecnologia: { innovacion: 1 },
      comercio: { dinero: -1 },
    },
    sectorText: "Moda y tecnología pueden aprovecharla mejor; comercio local puede quedar atrás.",
  },
  {
    title: "Oleada 8: Escasez de proveedores",
    description: "Hay retrasos de insumos y ruptura en la cadena de suministro.",
    bonus: { explotacion: { estabilidad: 1 }, exploracion: { innovacion: 1 } },
    penalty: { explotacion: { dinero: -1 }, exploracion: { dinero: -1 } },
    sectorImpact: {
      restaurante: { dinero: -2 },
      dulces: { dinero: -2 },
      tecnologia: { estabilidad: -1 },
    },
    sectorText: "Afecta sobre todo a negocios que dependen de abastecimiento constante o componentes externos.",
  },
];

const actions = {
  explotacion: [
    { label: "Mejorar proceso", base: { estabilidad: 2, dinero: 1, innovacion: -1 } },
    { label: "Fortalecer producto estrella", base: { dinero: 2, estabilidad: 1 } },
    { label: "Reducir costos", base: { dinero: 2, innovacion: -1 } },
  ],
  exploracion: [
    { label: "Lanzar producto nuevo", base: { innovacion: 2, dinero: 1, estabilidad: -1 } },
    { label: "Entrar a canal digital", base: { innovacion: 2, dinero: 1 } },
    { label: "Probar nueva estrategia", base: { innovacion: 3, dinero: -1 } },
  ],
};

function clamp(value) {
  return Math.max(0, Math.min(15, value));
}

function applyDelta(company, delta) {
  return {
    ...company,
    dinero: clamp(company.dinero + (delta.dinero || 0)),
    estabilidad: clamp(company.estabilidad + (delta.estabilidad || 0)),
    innovacion: clamp(company.innovacion + (delta.innovacion || 0)),
  };
}

function resultByChance(type) {
  const roll = Math.random();
  if (type === "exploracion") {
    if (roll < 0.3) return { label: "Falló", mult: 0.5, kind: "bad" };
    if (roll < 0.75) return { label: "Salió regular", mult: 1, kind: "mid" };
    return { label: "Fue un éxito", mult: 1.5, kind: "great" };
  }
  if (roll < 0.15) return { label: "No funcionó del todo", mult: 0.5, kind: "bad" };
  if (roll < 0.8) return { label: "Salió bien", mult: 1, kind: "mid" };
  return { label: "Fue muy eficiente", mult: 1.4, kind: "great" };
}

function multiplyDelta(delta, mult) {
  const out = {};
  Object.keys(delta).forEach((k) => {
    out[k] = Math.round(delta[k] * mult);
  });
  return out;
}

function mergeDelta(a = {}, b = {}) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out = {};
  keys.forEach((k) => {
    out[k] = (a[k] || 0) + (b[k] || 0);
  });
  return out;
}

function skillBonus(company, type, chance, waveIndex) {
  if (company.name === "Restaurante Sazón Viva" && type === "explotacion") {
    return { delta: { estabilidad: 1 }, text: " Su clientela fiel fortaleció la estabilidad." };
  }
  if (company.name === "Moda Nube" && type === "exploracion") {
    return { delta: { innovacion: 1 }, text: " Detectó la tendencia antes que las demás." };
  }
  if (company.name === "Dulce Punto" && type === "explotacion") {
    return { delta: { dinero: 1 }, text: " Su caja rápida sostuvo mejor las ventas." };
  }
  if (company.name === "Tecno Nova" && type === "exploracion" && chance.kind === "great") {
    return { delta: { innovacion: 2 }, text: " Su innovación agresiva despegó con fuerza." };
  }
  if (company.name === "Mercado Raíz" && waveIndex === 4) {
    return { delta: { dinero: 1 }, text: " Su resistencia barrial amortiguó la crisis." };
  }
  return { delta: {}, text: "" };
}

function deltaText(delta) {
  const labels = {
    dinero: "dinero",
    estabilidad: "estabilidad",
    innovacion: "innovación",
  };
  const text = Object.entries(delta)
    .filter(([, value]) => value !== 0)
    .map(([key, value]) => `${value > 0 ? "+" : ""}${value} ${labels[key]}`)
    .join(" · ");
  return text || "sin cambio";
}

function CompanyCard({ company, selectedType, selectedAction, onSelectType, onSelectAction, onRollLuck, disabled }) {
  const Icon = company.icon;
  return (
    <Card className={`rounded-2xl shadow-md transition-all ${!company.alive ? "opacity-50" : ""} ${selectedType ? "ring-2 ring-slate-300" : ""}`}>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-2xl bg-slate-100 p-2"><Icon className="h-5 w-5" /></div>
            <div>
              <CardTitle className="text-lg leading-tight">{company.name}</CardTitle>
              <p className="text-xs text-muted-foreground">{company.sector}</p>
            </div>
          </div>
          <Badge variant={company.alive ? "default" : "destructive"}>{company.alive ? "Activa" : "Hundida"}</Badge>
        </div>
        <p className="text-xs font-medium text-slate-700">Habilidad: {company.skill}</p>
        {company.shield > 0 && <p className="text-xs font-semibold text-emerald-700">Escudo activo: {company.shield} ronda</p>}
        {company.luckUsed && <p className="text-xs font-semibold text-amber-700">Dado usado en esta ronda</p>}
        <p className="text-sm text-muted-foreground">{company.note}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div>
            <div className="mb-1 flex justify-between text-sm"><span>Dinero</span><span>{company.dinero}/15</span></div>
            <Progress value={(company.dinero / 15) * 100} />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-sm"><span>Estabilidad</span><span>{company.estabilidad}/15</span></div>
            <Progress value={(company.estabilidad / 15) * 100} />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-sm"><span>Innovación</span><span>{company.innovacion}/15</span></div>
            <Progress value={(company.innovacion / 15) * 100} />
          </div>
        </div>

        {company.alive && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Button disabled={disabled} className="rounded-xl" variant={selectedType === "explotacion" ? "default" : "outline"} onClick={() => onSelectType(company.name, "explotacion")}>
                <Factory className="mr-2 h-4 w-4" /> Explotar
              </Button>
              <Button disabled={disabled} className="rounded-xl" variant={selectedType === "exploracion" ? "secondary" : "outline"} onClick={() => onSelectType(company.name, "exploracion")}>
                <Lightbulb className="mr-2 h-4 w-4" /> Explorar
              </Button>
            </div>

            {selectedType && (
              <div className="space-y-2 rounded-2xl bg-slate-50 p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Elige una decisión</div>
                {actions[selectedType].map((action) => (
                  <button
                    key={action.label}
                    disabled={disabled}
                    onClick={() => onSelectAction(company.name, selectedType, action.label)}
                    className={`w-full rounded-xl border p-3 text-left text-sm transition hover:bg-white ${selectedAction === action.label ? "border-slate-900 bg-white" : "border-slate-200"}`}
                  >
                    <div className="font-medium">{action.label}</div>
                    <div className="mt-1 text-xs text-muted-foreground">Base: {deltaText(action.base)}</div>
                  </button>
                ))}
              </div>
            )}

            <Button disabled={disabled || company.luckUsed} variant="outline" className="w-full rounded-xl" onClick={() => onRollLuck(company.name)}>
              🎲 Tirar dado de la suerte
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function RetoAmbidiestroJuego() {
  const [companies, setCompanies] = useState(initialCompanies);
  const [round, setRound] = useState(1);
  const [currentWaveIndex, setCurrentWaveIndex] = useState(0);
  const [choices, setChoices] = useState({});
  const [logs, setLogs] = useState(["Bienvenido al reto ambidiestro."]);
  const [started, setStarted] = useState(false);
  const [resolved, setResolved] = useState(false);
  const [luckMessage, setLuckMessage] = useState("Aún no se ha usado el dado de la suerte.");

  const currentWave = waves[currentWaveIndex];
  const aliveCompanies = useMemo(() => companies.filter((c) => c.alive), [companies]);
  const rankedCompanies = useMemo(
    () => [...companies].sort((a, b) => (b.dinero + b.estabilidad + b.innovacion) - (a.dinero + a.estabilidad + a.innovacion)),
    [companies]
  );

  const allChoicesMade = aliveCompanies.length > 0 && aliveCompanies.every((c) => choices[c.name]?.actionLabel);
  const gameOver = aliveCompanies.length <= 1 || round > waves.length;

  const handleSelectType = (companyName, type) => {
    if (resolved || !started) return;
    setChoices((prev) => ({
      ...prev,
      [companyName]: { type, actionLabel: prev[companyName]?.type === type ? prev[companyName]?.actionLabel || null : null },
    }));
  };

  const handleSelectAction = (companyName, type, actionLabel) => {
    if (resolved || !started) return;
    setChoices((prev) => ({ ...prev, [companyName]: { type, actionLabel } }));
  };

  const handleRollLuck = (companyName) => {
    if (!started || resolved) return;
    const company = companies.find((c) => c.name === companyName);
    if (!company || !company.alive || company.luckUsed) return;

    const gotCard = Math.random() < 0.75;
    if (!gotCard) {
      const updated = companies.map((c) => c.name === companyName ? { ...c, luckUsed: true } : c);
      setCompanies(updated);
      setLuckMessage(`${companyName} lanzó el dado de la suerte, pero no obtuvo carta.`);
      setLogs((prev) => [`${companyName} no recibió carta de suerte.`, ...prev].slice(0, 24));
      return;
    }

    const card = luckCards[Math.floor(Math.random() * luckCards.length)];
    const result = card.apply(company, companies);
    setCompanies(result.companies);
    setLuckMessage(`${companyName} obtuvo la carta: ${card.title}. ${card.effect}`);
    setLogs((prev) => [`${companyName} obtuvo "${card.title}". ${result.log}`, ...prev].slice(0, 24));
  };

  const resolveRound = () => {
    if (!allChoicesMade) return;
    const newLogs = [`Ronda ${round}: ${currentWave.title}. ${currentWave.sectorText}`];

    const updated = companies.map((company) => {
      if (!company.alive) return company;
      const chosen = choices[company.name];
      const type = chosen.type;
      const action = actions[type].find((item) => item.label === chosen.actionLabel);
      const chance = resultByChance(type);
      const baseDelta = multiplyDelta(action.base, chance.mult);
      const waveBonus = currentWave.bonus[type] || {};
      const wavePenalty = currentWave.penalty[type] || {};
      const sectorDelta = currentWave.sectorImpact?.[company.sectorKey] || {};
      const special = skillBonus(company, type, chance, currentWaveIndex);
      let totalDelta = mergeDelta(baseDelta, mergeDelta(waveBonus, mergeDelta(wavePenalty, mergeDelta(sectorDelta, special.delta))));

      if (company.shield > 0) {
        const protectedDelta = { ...totalDelta };
        Object.keys(protectedDelta).forEach((key) => {
          if (protectedDelta[key] < 0) protectedDelta[key] = 0;
        });
        totalDelta = protectedDelta;
      }

      const streak = company.lastType === type ? company.streak + 1 : 1;
      let note = `${type === "explotacion" ? "Explotó" : "Exploró"} con "${action.label}". ${chance.label}.${special.text}`;

      if (Object.keys(sectorDelta).length > 0) {
        note += ` Impacto sectorial (${sectorNames[company.sectorKey]}): ${deltaText(sectorDelta)}.`;
      }

      if (streak >= 3 && type === "explotacion") {
        totalDelta = mergeDelta(totalDelta, { innovacion: -2 });
        note += " Se volvió rígida por repetir explotación.";
      }
      if (streak >= 3 && type === "exploracion") {
        totalDelta = mergeDelta(totalDelta, { estabilidad: -2 });
        note += " Se desordenó por arriesgar demasiado.";
      }

      let next = applyDelta(company, totalDelta);
      next.lastType = type;
      next.streak = streak;
      next.history = [...company.history, chosen.actionLabel];
      next.shield = Math.max(0, (company.shield || 0) - 1);
      next.luckUsed = company.luckUsed;
      next.note = `${note} Resultado: ${deltaText(totalDelta)}.`;

      const totalCore = next.dinero + next.estabilidad + next.innovacion;
      if (next.dinero <= 0 || next.estabilidad <= 0 || totalCore <= 6) {
        next.alive = false;
        next.note = `${next.note} La empresa se hundió.`;
      }

      newLogs.push(`${company.name}: ${next.note}`);
      return next;
    });

    setCompanies(updated);
    setLogs((prev) => [...newLogs, ...prev].slice(0, 24));
    setResolved(true);
    setLuckMessage("El dado de la suerte se reiniciará en la siguiente ronda.");
  };

  const nextRound = () => {
    if (gameOver) return;
    setChoices({});
    setResolved(false);
    setRound((r) => r + 1);
    setCurrentWaveIndex((i) => Math.min(i + 1, waves.length - 1));
    setCompanies((prev) => prev.map((c) => ({ ...c, luckUsed: false })));
    setLuckMessage("Aún no se ha usado el dado de la suerte.");
  };

  const resetGame = () => {
    setCompanies(initialCompanies);
    setRound(1);
    setCurrentWaveIndex(0);
    setChoices({});
    setLogs(["Bienvenido al reto ambidiestro."]);
    setStarted(false);
    setResolved(false);
    setLuckMessage("Aún no se ha usado el dado de la suerte.");
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_#e2e8f0,_#f8fafc_55%)] p-4 md:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2 rounded-3xl border-0 shadow-xl">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                    <ShipWheel className="h-4 w-4" /> Simulación para exposición
                  </div>
                  <h1 className="text-3xl font-bold tracking-tight">No te hundas: reto ambidiestro</h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Las oleadas no afectan igual a todas: cada sector responde distinto y desde ahí debe tomar decisiones.
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button className="rounded-2xl" onClick={() => setStarted(true)} disabled={started}>
                    Iniciar juego
                  </Button>
                  <Button variant="outline" className="rounded-2xl" onClick={resetGame}>
                    <RotateCcw className="mr-2 h-4 w-4" /> Reiniciar
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 md:grid-cols-3">
                <Card className="rounded-2xl border-dashed bg-white/80">
                  <CardContent className="pt-6">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground"><Waves className="h-4 w-4" /> Ronda actual</div>
                    <div className="mt-2 text-3xl font-bold">{Math.min(round, waves.length)}</div>
                  </CardContent>
                </Card>
                <Card className="rounded-2xl border-dashed bg-white/80 md:col-span-2">
                  <CardContent className="pt-6">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground"><AlertTriangle className="h-4 w-4" /> Ola del entorno</div>
                    <div className="mt-2 text-xl font-semibold">{currentWave.title}</div>
                    <p className="mt-1 text-sm text-muted-foreground">{currentWave.description}</p>
                    <p className="mt-2 text-xs font-medium text-slate-700">{currentWave.sectorText}</p>
                  </CardContent>
                </Card>
              </div>

              <div className="rounded-2xl border bg-amber-50 p-4 text-sm text-slate-700">
                <strong>Dado de la suerte:</strong> {luckMessage}
              </div>

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-2">
                {companies.map((company) => (
                  <CompanyCard
                    key={company.name}
                    company={company}
                    selectedType={choices[company.name]?.type}
                    selectedAction={choices[company.name]?.actionLabel}
                    onSelectType={handleSelectType}
                    onSelectAction={handleSelectAction}
                    onRollLuck={handleRollLuck}
                    disabled={!started || resolved || !company.alive}
                  />
                ))}
              </div>

              <div className="flex flex-wrap gap-3">
                <Button onClick={resolveRound} disabled={!started || resolved || !allChoicesMade || gameOver} className="rounded-2xl">
                  Resolver ronda
                </Button>
                <Button variant="secondary" onClick={nextRound} disabled={!resolved || gameOver} className="rounded-2xl">
                  Siguiente ronda
                </Button>
              </div>

              {!started && (
                <div className="rounded-2xl border bg-white p-4 text-sm text-muted-foreground">
                  Presiona <strong>Iniciar juego</strong>. Observa primero la oleada y a qué sectores golpea más fuerte. Después cada empresa decide si explota o explora, elige una acción concreta y, si quiere, usa el dado una vez por ronda.
                </div>
              )}

              {gameOver && (
                <div className="rounded-2xl border bg-white p-5">
                  <div className="flex items-center gap-2 text-lg font-semibold"><Trophy className="h-5 w-5" /> Resultado final</div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {aliveCompanies[0]
                      ? `La ganadora es ${aliveCompanies[0].name}, porque fue la que mejor resistió las oleadas del entorno.`
                      : "Todas las empresas se hundieron. El entorno fue demasiado fuerte."}
                  </p>
                  <p className="mt-2 text-sm">
                    Mensaje para la exposición: la misma crisis no golpea igual a todos los sectores; por eso la ambidestreza también depende del contexto económico de cada empresa.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card className="rounded-3xl border-0 shadow-xl">
              <CardHeader>
                <CardTitle>Ranking</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {rankedCompanies.map((company, idx) => {
                  const total = company.dinero + company.estabilidad + company.innovacion;
                  return (
                    <div key={company.name} className="flex items-center justify-between rounded-2xl border p-3">
                      <div>
                        <div className="font-medium">#{idx + 1} {company.name}</div>
                        <div className="text-xs text-muted-foreground">Puntaje total: {total}</div>
                      </div>
                      <Badge variant={company.alive ? "secondary" : "destructive"}>{company.alive ? "Sigue" : "Fuera"}</Badge>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            <Card className="rounded-3xl border-0 shadow-xl">
              <CardHeader>
                <CardTitle>Bitácora de la partida</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 max-h-[340px] overflow-auto">
                {logs.map((log, i) => (
                  <div key={i} className="rounded-xl bg-slate-100 px-3 py-2 text-sm">
                    {log}
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="rounded-3xl border-0 shadow-xl">
              <CardHeader>
                <CardTitle>Cómo lo explicas</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <p><strong>Explotación:</strong> mejora lo que ya funciona, genera estabilidad y caja.</p>
                <p><strong>Exploración:</strong> busca nuevas ideas, canales o productos, pero implica más riesgo.</p>
                <p><strong>Ambidestreza:</strong> la empresa sobrevive cuando sabe alternar y equilibrar ambas.</p>
                <p><strong>Impacto sectorial:</strong> cada oleada golpea distinto según el sector económico de la empresa.</p>
                <p><strong>Dado de la suerte:</strong> introduce beneficios, ataques y eventos catastróficos que elevan la incertidumbre del mercado.</p>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
