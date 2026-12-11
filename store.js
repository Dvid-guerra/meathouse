export const money = n => new Intl.NumberFormat("es-GT", {style:"currency", currency:"GTQ"}).format(n);
export const amount = p => Math.round(p.weight * p.price * 100) / 100;
export const pounds = n => Number(n).toFixed(2) + " lb";
export const sum = (items, value) => items.reduce((n,item) => n + value(item), 0);

export const DEFAULT_CATALOG = [
  {id:"cerdo-costilla", animal:"Cerdo", cut:"Costilla", price:32, shelfDays:4},
  {id:"cerdo-chuleta", animal:"Cerdo", cut:"Chuleta", price:28, shelfDays:4},
  {id:"cerdo-brazuelo", animal:"Cerdo", cut:"Brazuelo", price:25, shelfDays:4},
  {id:"cerdo-pierna", animal:"Cerdo", cut:"Pierna", price:27, shelfDays:5},
  {id:"cerdo-lomo", animal:"Cerdo", cut:"Lomo", price:34, shelfDays:5},
  {id:"cerdo-posta", animal:"Cerdo", cut:"Posta", price:29, shelfDays:4},
  {id:"cerdo-panza", animal:"Cerdo", cut:"Panza / Tocino", price:30, shelfDays:5},
  {id:"cerdo-chicharron", animal:"Cerdo", cut:"Chicharrón", price:38, shelfDays:3},
  {id:"cerdo-molida", animal:"Cerdo", cut:"Carne molida", price:26, shelfDays:2},
  {id:"res-lomito", animal:"Res", cut:"Lomito", price:68, shelfDays:7},
  {id:"res-ribeye", animal:"Res", cut:"Rib eye", price:80, shelfDays:7},
  {id:"res-puyazo", animal:"Res", cut:"Puyazo", price:64, shelfDays:7},
  {id:"res-churrasco", animal:"Res", cut:"Churrasco", price:46, shelfDays:5},
  {id:"res-aguja", animal:"Res", cut:"Lomo de aguja", price:44, shelfDays:5},
  {id:"res-costilla", animal:"Res", cut:"Costilla de res", price:34, shelfDays:4},
  {id:"res-bolovique", animal:"Res", cut:"Bolovique", price:42, shelfDays:5},
  {id:"res-molida", animal:"Res", cut:"Carne molida", price:36, shelfDays:2}
];

export const COMMON_CUTS = {
  Cerdo: DEFAULT_CATALOG.filter(c => c.animal === "Cerdo").map(c => c.cut),
  Res: DEFAULT_CATALOG.filter(c => c.animal === "Res").map(c => c.cut)
};

export const emptyStore = () => ({packs:[], sales:[], dispatches:[], intakes:[], catalog:[]});

const folioKey = value => String(value ?? "").trim().toUpperCase();

export function farmFolios(dispatches, intakes = []) {
  const byFolio = new Map();
  for (const dispatch of dispatches) {
    const key = folioKey(dispatch.folio);
    byFolio.set(key, byFolio.has(key) ? null : dispatch);
  }
  for (const intake of intakes) {
    if (intake.animal === "Cerdo") byFolio.delete(folioKey(intake.folio));
  }
  return byFolio;
}

export function withFarmOrigin(pack, byFolio) {
  if (pack.idSalida || pack.idIntake || pack.animal !== "Cerdo") return pack;
  const farm = byFolio.get(folioKey(pack.lot));
  return farm ? {...pack, lot:farm.folio, idSalida:farm.idSalida} : pack;
}

function cutKey(name) {
  return name.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ").replace(/([aeiou])s\b/g, "$1");
}

export function shipmentProgress(dispatch, packs) {
  const cuts = new Map();
  for (const {corte, paquetes} of dispatch.detalleEnvio || []) {
    const key = cutKey(corte);
    if (!cuts.has(key)) cuts.set(key, {corte, sent:0, registered:0});
    cuts.get(key).sent += paquetes;
  }
  for (const pack of packs) {
    const row = cuts.get(cutKey(pack.cut));
    if (row) row.registered++;
  }
  return Array.from(cuts.values(), row => ({...row, pending:Math.max(0, row.sent - row.registered)}));
}

export function activeCatalog(customCatalog = []) {
  return customCatalog && customCatalog.length ? customCatalog : DEFAULT_CATALOG;
}

export function findCatalogCut(catalog, animal, cutName) {
  const norm = String(cutName || "").trim().toLowerCase();
  if (!norm) return null;
  const cuts = activeCatalog(catalog).filter(c => c.animal === animal);
  return cuts.find(c => c.cut.toLowerCase() === norm) || cuts.find(c => cutKey(c.cut) === cutKey(norm)) || null;
}

export function dateKey(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Guatemala"}).format(date);
}

export function defaultExpiry(days = 5) {
  return dateKey(new Date(Date.now() + Number(days || 5) * 86400000));
}

export function nextIntakeFolio(animal, intakes = [], todayIso = dateKey()) {
  const prefix = (animal === "Res" ? "RES" : "PROV") + "-" + todayIso.slice(0, 4) + "-";
  let max = 0;
  for (const item of intakes) {
    if (typeof item.folio === "string" && item.folio.startsWith(prefix)) {
      const num = Number(item.folio.slice(prefix.length));
      if (Number.isSafeInteger(num) && num > max) max = num;
    }
  }
  return prefix + String(max + 1).padStart(4, "0");
}

export function daysUntil(isoDate, todayIso = dateKey()) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const target = Date.parse(isoDate + "T00:00:00Z");
  const today = Date.parse(todayIso + "T00:00:00Z");
  if (!Number.isFinite(target) || !Number.isFinite(today)) return null;
  return Math.round((target - today) / 86400000);
}

export function expiryInfo(isoDate, todayIso = dateKey()) {
  const days = daysUntil(isoDate, todayIso);
  if (days === null) return {state:"ok", days:null, label:isoDate || "—"};
  if (days < 0) return {state:"expired", days, label: days === -1 ? "Venció ayer" : `Vencido (${Math.abs(days)} d)`};
  if (days === 0) return {state:"today", days, label:"Vence hoy"};
  if (days === 1) return {state:"soon", days, label:"Mañana"};
  if (days === 2) return {state:"soon", days, label:"En 2 días"};
  const formatted = new Intl.DateTimeFormat("es-GT", {day:"numeric", month:"short", timeZone:"UTC"}).format(new Date(isoDate + "T00:00:00Z"));
  return {state:"ok", days, label:formatted};
}

export function lotMetrics(source, packs) {
  const receivedLb = sum(packs, p => p.weight);
  const availablePacks = packs.filter(p => !p.sold);
  const soldPacks = packs.filter(p => p.sold);
  const availableLb = sum(availablePacks, p => p.weight);
  const soldGTQ = Math.round(sum(soldPacks, amount) * 100) / 100;
  const availableGTQ = Math.round(sum(availablePacks, amount) * 100) / 100;
  const totalGTQ = Math.round((soldGTQ + availableGTQ) * 100) / 100;
  const baseWeight = source?.pesoTotalEnPieLb ?? source?.weightLb ?? null;
  const cost = source?.costoGranjaTotalGTQ ?? source?.costGTQ ?? null;
  const yieldPct = baseWeight > 0 ? Math.round((receivedLb / baseWeight) * 1000) / 10 : null;
  const shrinkageLb = baseWeight > 0 ? Math.max(0, Math.round((baseWeight - receivedLb) * 100) / 100) : null;
  const shrinkagePct = baseWeight > 0 ? Math.max(0, Math.round(((baseWeight - receivedLb) / baseWeight) * 1000) / 10) : null;
  const realizedMargin = cost !== null ? Math.round((soldGTQ - cost) * 100) / 100 : null;
  const projectedMargin = cost !== null ? Math.round((totalGTQ - cost) * 100) / 100 : null;
  const recoveryPct = cost > 0 ? Math.round((soldGTQ / cost) * 1000) / 10 : null;
  return {
    receivedLb, availableLb, soldGTQ, availableGTQ, totalGTQ,
    baseWeight, yieldPct, shrinkageLb, shrinkagePct,
    cost, realizedMargin, projectedMargin, recoveryPct
  };
}

export function checkout(packs, ids, method) {
  if (!ids.length || new Set(ids).size !== ids.length) throw Error("Revisa los paquetes de la venta.");
  const items = ids.map(id => packs.find(p => p.id === id));
  if (items.some(p => !p || p.sold)) throw Error("Un paquete ya se vendió. Revisa la venta antes de cobrar.");
  return {ids, method, total:Math.round(sum(items, amount)*100)/100};
}

const key = "don-guerra-mostrador-v1";
export function demoData() {
  const saved = localStorage.getItem(key);
  if (saved) return {...emptyStore(), ...JSON.parse(saved)};
  const seeds = [
    ["Costilla","Cerdo",1.45,32,1],["Chuleta","Cerdo",1.35,28,2],["Lomito","Res",2.10,68,7],
    ["Brazuelo","Cerdo",1.80,25,4],["Rib eye","Res",1.25,80,8],["Chuleta","Cerdo",1.20,28,3]
  ];
  const year = dateKey().slice(0, 4);
  const resFolio = `RES-${year}-0001`;
  const demoIntake = {
    id: "demo-res-1",
    folio: resFolio,
    animal: "Res",
    supplier: "Ganadera Santa Clara",
    presentation: "Media canal",
    documentRef: "FAC-4821",
    receivedDate: dateKey(new Date(Date.now() - 86400000)),
    weightLb: 145,
    costGTQ: 4350,
    notes: "Res de pastura, maduración 48 h.",
    closed: false
  };
  return {
    packs: seeds.map(([cut,animal,weight,price,days],i)=>({
      id:String(1001+i), cut, animal, weight, price, receivedAt:dateKey(),
      lot: animal==="Res" ? resFolio : "DG-018",
      ...(animal==="Res" ? {idIntake: demoIntake.id} : {}),
      expiry:dateKey(new Date(Date.now()+days*86400000)), sold:false
    })),
    sales: [],
    dispatches: [],
    intakes: [demoIntake],
    catalog: DEFAULT_CATALOG.map(c => ({...c}))
  };
}

export function resetDemo() {
  return navigator.locks.request("don-guerra-demo", () => {
    localStorage.removeItem(key);
    return demoData();
  });
}

export function updateDemo(change) {
  return navigator.locks.request("don-guerra-demo", () => {
    const latest = demoData();
    change(latest);
    localStorage.setItem(key, JSON.stringify(latest));
    return latest;
  });
}
