import {amount, dateKey, farmFolios, withFarmOrigin, packageCode} from "./store.js";

export function shiftMonth(month, offset) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
}

export function lastDay(month) {
  return new Date(Date.parse(shiftMonth(month, 1) + "-01T00:00:00Z") - 86400000).toISOString().slice(0,10);
}

const calendar = new Intl.DateTimeFormat("sv-SE", {timeZone:"America/Guatemala"});
function day(value) {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value.toDate?.() ?? new Date(value);
  return Number.isFinite(date.valueOf()) ? calendar.format(date) : "";
}

export function monthlyReport(data, month, today = dateKey(), detail) {
  const end = lastDay(month) < today ? lastDay(month) : today;
  const start = month + "-01";
  const within = date => date >= start && date <= end;
  const byFolio = farmFolios(data.dispatches, data.intakes);
  const lots = new Map(data.dispatches.map(d => [d.idSalida, {
    folio:d.folio, arrival:day(d.arrivedAt), liveLb:d.pesoTotalEnPieLb ?? null,
    cost:d.costoGranjaTotalGTQ ?? null, packedLb:0, sold:0, cumulativeSold:0, active:within(day(d.arrivedAt))
  }]));
  const payments = new Map();
  const saleHistory = new Set(), soldAtClose = new Set();
  const events = new Map((data.voids || []).map(event=>[event.id,event]));
  const packages = new Map(data.packs.map(p=>[p.id,p]));
  const voids = [];
  const iso = v => (v?.toDate?.() || new Date(v)).toISOString();
  let soldLb = 0, farmSales = 0;
  let revenue = 0, tickets = 0, soldCount = 0;
  for (const sale of data.sales) {
    const date = day(sale.date);
    if (!date) continue;
    const event = events.get(sale.id || sale.date);
    const reversal = day(sale.voidedAt);
    const inPeriod = Number(within(date)) - Number(within(reversal));
    const effective = date <= end && (!reversal || reversal > end);
    const originalItems = new Map((event?.items || []).map(p=>[p.id,p]));
    const references = [];
    for (const id of sale.ids) {
      saleHistory.add(id);
      if (effective) soldAtClose.add(id);
      const raw = originalItems.get(id) || packages.get(id);
      const reference = [packageCode(raw),"#"+id].filter(Boolean).join(" · ");
      if (within(reversal)) references.push(reference);
      if (!raw) continue;
      if (detail && effective && within(date)) detail.push({date:iso(sale.date),reference,cut:raw.cut,amount:amount(raw)});
      const p = withFarmOrigin(raw,byFolio);
      soldLb += p.weight * inPeriod;
      const lot = lots.get(p.idSalida);
      if (!lot) continue;
      const cents = Math.round(amount(p)*100);
      if (effective) lot.cumulativeSold += cents;
      lot.sold += cents * inPeriod;
      farmSales += cents * inPeriod;
      if (within(date) || within(reversal)) lot.active = true;
    }
    if (within(reversal)) {
      voids.push({id:sale.id || sale.date,references,date:iso(sale.date),at:iso(sale.voidedAt),email:event?.email || "Sin identificar",
        by:event?.by || "",reason:event?.reason || "Sin detalle",total:sale.total,method:sale.method,ids:sale.ids});
    }
    if (!within(date) && !within(reversal)) continue;
    if (within(date)) tickets++;
    soldCount += sale.ids.length * inPeriod;
    const cents = Math.round(sale.total * 100) * inPeriod;
    revenue += cents;
    payments.set(sale.method,(payments.get(sale.method) || 0) + cents);
  }
  let stock = 0, stockLb = 0, received = 0, receivedLb = 0, missingDates = 0;
  for (const raw of data.packs) {
    const p = withFarmOrigin(raw,byFolio);
    const date = day(p.receivedAt), lot = lots.get(p.idSalida);
    if (!date) { missingDates++; continue; }
    if (date > end) continue;
    if (lot) {
      lot.packedLb += p.weight;
      if (within(date)) lot.active = true;
    }
    if (within(date)) { received++; receivedLb += p.weight; }
    if (saleHistory.has(p.id) ? !soldAtClose.has(p.id) : !p.sold) {
      stock++; stockLb += p.weight;
    }
  }
  return {
    month, end, revenue:revenue/100, tickets, soldCount, soldLb, received, receivedLb, stock, stockLb, voids,
    farmSales:farmSales/100, missingDates, payments:Array.from(payments, ([method,cents]) => ({method,total:cents/100})),
    lots:Array.from(lots.values()).filter(l=>l.active).map(l=>({...l,sold:l.sold/100,cumulativeSold:l.cumulativeSold/100})).sort((a,b)=>a.folio.localeCompare(b.folio))
  };
}
