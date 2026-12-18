import {sum, pounds, money, amount, dateKey, expiryInfo, lotMetrics, shipmentProgress, packageCode} from "./store.js";
import {barcode} from "./barcode.js";

export const esc = value => String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const reference = (p,id) => [packageCode(p),"#"+id].filter(Boolean).join(" · ");

export function auditView(r, status, detail) {
  const when = iso => new Intl.DateTimeFormat("es-GT",{dateStyle:"short",timeStyle:"short",timeZone:"America/Guatemala"}).format(new Date(iso));
  const reversals = (r.voids || []).map(v => '<tr><td>'+esc(v.id)+'<small>'+esc((v.references || v.ids).join(", "))+'</small></td><td>'+esc(when(v.date))+'</td><td>'+esc(when(v.at))+'</td><td>'+esc(v.email)+'</td><td>'+esc(v.reason)+'</td><td>'+esc(v.method)+'</td><td>'+money(v.total)+'</td></tr>');
  const soldRows = (detail || []).map(p=>'<tr><td>'+esc(when(p.date))+'</td><td>'+esc(p.cut)+'</td><td>'+esc(p.reference)+'</td><td>'+money(p.amount)+'</td></tr>');
  const formatDate = iso => new Intl.DateTimeFormat("es-GT",{dateStyle:"long",timeZone:"UTC"}).format(new Date(iso+"T12:00:00Z"));
  const lotRows = r.lots.map(l => '<tr><td>'+esc(l.folio)+'</td><td>'+ (l.liveLb == null ? "Sin pesaje" : pounds(l.liveLb))+
    '</td><td>'+pounds(l.packedLb)+'</td><td>'+(l.liveLb > 0 ? (100*l.packedLb/l.liveLb).toFixed(1)+"%" : "—")+
    '</td><td>'+money(l.sold)+'</td><td>'+(l.cost == null ? "Pendiente" : money(l.cost))+'</td><td>'+
    (l.cost == null ? "—" : money(l.cumulativeSold-l.cost))+'</td></tr>');
  return '<p>'+esc(status)+' · Del 1 al '+formatDate(r.end)+'</p><div class="lot-perf">'+
    '<div><span>Ventas netas de la carnicería</span><strong>'+money(r.revenue)+'</strong><small>'+r.tickets+' cobros · '+reversals.length+' anulaciones · '+pounds(r.soldLb)+' netas</small></div>'+
    '<div><span>Ingresos a inventario</span><strong>'+pounds(r.receivedLb)+'</strong><small>'+r.received+' paquetes registrados</small></div>'+
    '<div><span>Existencia al corte</span><strong>'+pounds(r.stockLb)+'</strong><small>'+r.stock+' paquetes disponibles</small></div></div>'+
    '<h2>Ventas por medio de pago</h2><div class="scroll">'+table(["Medio de pago","Cobrado"],r.payments.map(p=>'<tr><td>'+esc(p.method)+'</td><td>'+money(p.total)+'</td></tr>'),"Sin cobros durante el período.")+'</div>'+
    (soldRows.length ? '<details><summary>Paquetes vendidos al cierre ('+soldRows.length+')</summary><div class="scroll">'+table(["Venta","Corte","Identificador y código","Importe"],soldRows)+'</div></details>' : '')+
    '<h2>Ventas anuladas en el mes</h2><div class="scroll">'+table(["Venta y paquetes","Fecha de venta","Anulada el","Cuenta que anuló","Motivo","Medio","Importe"],reversals,"Sin anulaciones en este período.")+'</div>'+
    '<h2>Rendimiento de la granja</h2><p>De las ventas del mes, '+money(r.farmSales)+' corresponden a folios de Porci Control. El rendimiento compara las libras empacadas hasta el corte con el peso en pie de cada lote.</p>'+
    '<div class="scroll">'+table(["Folio","Peso en pie","Empacado al corte","Rendimiento","Ventas del mes","Costo de granja","Saldo sobre costo"],lotRows,"Sin recepciones, pesajes ni ventas de la granja durante el período.")+'</div>'+
    (lotRows.length ? '<p class="muted">El saldo resta el costo de granja a todo lo cobrado por ese lote hasta el corte. Los gastos de destace, empaque y tienda quedan fuera de ese cálculo.</p>' : '')+
    (r.missingDates ? '<p>Hay '+r.missingDates+' paquetes sin fecha de ingreso. El inventario histórico solo incluye los paquetes fechados.</p>' : '');
}

const paths = {
  panel:"M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  box:"M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10",
  layers:"M2 8l10-5 10 5-10 5z M3 12l9 5 9-5 M3 16l9 5 9-5",
  scan:"M3 9V4h5 M16 4h5v5 M21 15v5h-5 M8 20H3v-5 M6 12h12",
  ticket:"M5 3l2 1 2-1 3 1 3-1 2 1 2-1v18l-2-1-2 1-3-1-3 1-2-1-2 1z M8 8h8 M8 12h8 M8 16h4",
  scale:"M4 5h16l2 15H2z M8 9a4 4 0 0 1 8 0 M12 10l2-3",
  edit:"M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  trash:"M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6 M10 11v6 M14 11v6",
  print:"M6 9V2h12v7 M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2 M6 14h12v8H6z",
  alert:"M12 9v4 M12 17h.01 M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  check:"M20 6L9 17l-5-5"
};

export const icon = name => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[name]+'"/></svg>';

export function expiryBadge(isoDate, sold = false) {
  if (sold) return '<span class="badge badge-muted">Vendido</span>';
  const info = expiryInfo(isoDate);
  const cls = info.state === "expired" || info.state === "today" ? "badge-danger" : info.state === "soon" ? "badge-warn" : "badge-neutral";
  return '<span class="badge '+cls+'" title="'+esc(isoDate)+'">'+esc(info.label)+'</span>';
}

export function table(headers, rows, empty="Sin registros para esta selección.") {
  if(!rows.length) return '<p class="empty">'+esc(empty)+'</p>';
  return '<table><thead><tr>'+headers.map(h=>{
    const isObj = typeof h === "object";
    const text = isObj ? h.label : h;
    const cls = isObj && h.num ? ' class="num"' : "";
    return '<th scope="col"'+cls+'>'+text+'</th>';
  }).join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>';
}

function cashPeriod(sales, scope) {
  const today = dateKey();
  const includes = value => value && (scope !== "today" || dateKey(value.toDate?.() ?? new Date(value)) === today);
  const charges = sales.filter(s=>includes(s.date));
  const voids = sales.filter(s=>includes(s.voidedAt));
  return {charges,voids,total:sum(charges,s=>s.total)-sum(voids,s=>s.total)};
}

export function metrics(available, sales) {
  const today = cashPeriod(sales,"today");
  const urgent = available.filter(p => {
    const state = expiryInfo(p.expiry).state;
    return state === "expired" || state === "today" || state === "soon";
  }).length;
  const inventoryValue = sum(available, amount);
  const stats = [
    ["ticket","Ventas de hoy",money(today.total),today.charges.length+" cobros"+(today.voids.length?" · "+today.voids.length+" anul.":"")],
    ["box","Paquetes disponibles",available.length,new Set(available.map(p=>p.cut)).size+" cortes · "+money(inventoryValue)],
    ["scale","Peso disponible",pounds(sum(available,p=>p.weight)),"Res y cerdo"],
    ["layers","Lotes en existencia",groupLots(available).length, urgent ? urgent+" paq. por revisar" : "Todos vigentes", urgent > 0]
  ];
  return stats.map(([mark,title,value,note,warn])=>
    '<article class="metric'+(warn?' metric-warn':'')+'"><header>'+icon(mark)+esc(title)+'</header><strong>'+esc(value)+'</strong><small>'+esc(note)+'</small></article>'
  ).join('');
}

export function groupLots(packs) {
  const groups = new Map();
  for(const p of packs) {
    const key = JSON.stringify([p.animal,p.lot,p.idSalida||p.idIntake||""]);
    if(!groups.has(key)) groups.set(key,{animal:p.animal,lot:p.lot,items:[]});
    groups.get(key).items.push(p);
  }
  return [...groups.values()];
}

export function dashboard(available, sales, allPacks = available) {
  const totalWeight = sum(available, p=>p.weight);
  const mix = ["Cerdo","Res"].map(animal=>{
    const items = available.filter(p=>p.animal===animal);
    const weight = sum(items,p=>p.weight);
    const value = sum(items,amount);
    const pct = totalWeight ? Math.round(weight*100/totalWeight) : 0;
    return '<div class="line"><b>'+animal+'</b><span>'+pounds(weight)+' · '+items.length+' paq. · <b>'+money(value)+'</b> ('+pct+'%)</span></div><div class="bar '+(animal==="Res"?"res":"")+'"><span style="width:'+(totalWeight?weight*100/totalWeight:0)+'%"></span></div>';
  }).join('');

  const soon = available.slice().sort((a,b)=>a.expiry.localeCompare(b.expiry)).slice(0,5);
  const urgentCount = available.filter(p=>["expired","today","soon"].includes(expiryInfo(p.expiry).state)).length;
  const dates = soon.map(p=>
    '<div class="row row-interactive"><div><b>'+esc(p.cut)+'</b><small>'+esc(p.animal)+' · '+esc(packageCode(p)||p.lot)+' · #'+esc(p.id)+' · '+pounds(p.weight)+'</small></div><div class="row-right">'+expiryBadge(p.expiry)+'<button class="btn-sm" data-quick-sell="'+esc(p.id)+'" title="Enviar a Caja">Cobrar</button></div></div>'
  ).join('');

  return '<div class="dashboard-grid">'+
    '<section class="panel"><div class="section-head"><h2>Existencias por especie</h2><span>'+money(sum(available,amount))+'</span></div>'+mix+
    '<button class="text-btn" data-go="Inventario">Ver inventario →</button></section>'+
    '<section class="panel"><div class="section-head"><h2>Próximos vencimientos</h2>'+(urgentCount?'<span class="badge badge-warn">'+urgentCount+' en alerta</span>':'<span>Al día</span>')+'</div>'+
    (dates||'<p class="empty">Sin paquetes en inventario.</p>')+'</section>'+
    '</div>'+
    '<section class="panel" style="margin-top:16px"><div class="section-head"><h2>Últimas ventas</h2><button class="text-btn" data-go="Ventas">Ver historial →</button></div><div class="scroll">'+salesTable(sales.slice(-5).reverse(), allPacks)+'</div></section>';
}

export function describeSaleItems(sale, allPacks = []) {
  const byId = new Map(allPacks.map(p => [p.id, p]));
  const cuts = sale.ids.map(id => byId.get(id)?.cut).filter(Boolean);
  if (!cuts.length) return {title: sale.ids.length + (sale.ids.length === 1 ? " paquete" : " paquetes"), sub: sale.ids.map(id => "#" + id).join(", ")};
  const counts = new Map();
  for (const c of cuts) counts.set(c, (counts.get(c) || 0) + 1);
  const summary = [...counts.entries()].map(([cut, n]) => n > 1 ? `${cut} ×${n}` : cut).join(", ");
  return {title: summary, sub: sale.ids.map(id => reference(byId.get(id),id)).join(", ")};
}

export function salesSummary(sales, scope = "today") {
  const {charges:list,voids,total} = cashPeriod(sales,scope);
  const methods = ["Efectivo", "Tarjeta", "Transferencia"].map(m => {
    const items = list.filter(s => s.method === m);
    return {method: m, total: sum(items,s=>s.total)-sum(voids.filter(s=>s.method===m),s=>s.total), count:items.length};
  });
  return '<div class="section-head"><h2>'+(scope==="today"?"Corte de caja de hoy":"Resumen histórico de ventas")+'</h2><span>'+list.length+' '+(list.length===1?"cobro":"cobros")+' · <b>'+money(total)+'</b></span></div>'+
    '<div class="cut-grid">'+methods.map(m =>
      '<div class="cut-card"><span>'+esc(m.method)+'</span><strong>'+money(m.total)+'</strong><small>'+m.count+' '+(m.count===1?"venta":"ventas")+'</small></div>'
    ).join('')+'</div>';
}

export function salesTable(sales, allPacks = [], allowVoid = false) {
  return table(
    ["Fecha y hora", "Detalle de venta", "Medio de pago", {label:"Total", num:true}, ""],
    sales.map(s => {
      const desc = describeSaleItems(s, allPacks);
      const saleKey = s.id || s.date;
      return '<tr><td>'+esc(new Date(s.date).toLocaleString("es-GT",{timeZone:"America/Guatemala",dateStyle:"short",timeStyle:"short"}))+'</td>'+
        '<td><b>'+esc(desc.title)+'</b><small>'+esc(desc.sub)+'</small></td>'+
        '<td><span class="badge badge-neutral">'+esc(s.method)+'</span></td>'+
        '<td class="num"><b>'+money(s.total)+'</b></td>'+
        '<td class="num"><button class="btn-sm" data-receipt="'+esc(saleKey)+'">Recibo</button>'+
        (allowVoid ? ' <button class="btn-sm" data-void="'+esc(saleKey)+'">Anular venta</button>' : '')+'</td></tr>';
    }),
    "Todavía no hay ventas registradas."
  );
}

function receptionPerfStrip(source, packs, costLabel) {
  const m = lotMetrics(source, packs);
  const yieldText = m.yieldPct !== null && (packs.length || source.closed) ? m.yieldPct.toFixed(1) + "%" : "—";
  const yieldNote = m.baseWeight && source.closed
    ? pounds(m.receivedLb) + " empacadas · Merma " + pounds(m.shrinkageLb) + " (" + m.shrinkagePct.toFixed(1) + "%)"
    : pounds(m.receivedLb) + (source.closed ? " empacadas" : " registradas hasta ahora");
  const marginVal = m.realizedMargin !== null ? (m.realizedMargin >= 0 ? "+" : "") + money(m.realizedMargin) : "—";
  const marginCls = m.realizedMargin === null ? "" : m.realizedMargin >= 0 ? "text-ok" : "text-warn";
  const marginNote = m.cost !== null
    ? (m.realizedMargin >= 0 ? "Costo recuperado ("+(m.recoveryPct ?? 100)+"%)" : "Proyectado c/ stock: "+(m.projectedMargin >= 0 ? "+" : "")+money(m.projectedMargin))
    : "Costo pendiente";
  return '<div class="lot-perf">'+
    '<div><span>Rendimiento en cortes</span><strong>'+esc(yieldText)+'</strong><small>'+esc(yieldNote)+'</small>'+
    (m.yieldPct !== null ? '<div class="bar"><span style="width:'+Math.min(100, m.yieldPct)+'%"></span></div>' : '')+'</div>'+
    '<div><span>Valor empacado</span><strong>'+money(m.totalGTQ)+'</strong><small>Vendido '+money(m.soldGTQ)+' · En stock '+money(m.availableGTQ)+'</small></div>'+
    '<div><span>Margen vs. '+esc(costLabel)+'</span><strong class="'+marginCls+'">'+esc(marginVal)+'</strong><small>'+esc(marginNote)+'</small></div>'+
  '</div>';
}

function weighButton(dispatch, row, blocked) {
  return '<button type="button" class="btn-sm" data-weigh="'+esc(dispatch.idSalida)+'" data-cut="'+esc(row.corte)+'" '+(blocked?'disabled':'')+'>Pesar paquete</button>';
}

export function pendingFarmInventory(dispatches, packs, search, blocked) {
  const rows = [];
  for (const d of dispatches) {
    if (!d.arrivedAt || d.closed || d.farmStatus === "anulada") continue;
    for (const row of shipmentProgress(d, packs.filter(p => p.idSalida === d.idSalida))) {
      if (!row.pending || ![d.folio, row.corte].some(v => v.toLowerCase().includes(search))) continue;
      rows.push('<tr><td>'+esc(d.folio)+'</td><td>'+esc(row.corte)+'</td><td>'+row.pending+'</td><td>'+weighButton(d,row,blocked)+'</td></tr>');
    }
  }
  return rows.length ? '<h2>Paquetes de granja pendientes de pesar</h2><p>Registra el peso de la etiqueta de cada bolsa para habilitar su venta.</p><div class="scroll">'+table(["Folio","Corte","Por pesar",""],rows)+'</div>' : '';
}

export function dispatchDetail(d, packs = null, blocked = false) {
  const fields = [
    ["Fecha de salida", d.fechaSalida],
    ["Cerdos", d.cantidadCerdos],
    ["Peso total en pie", d.pesoTotalEnPieLb === null ? "Sin pesaje" : pounds(d.pesoTotalEnPieLb)],
    ["Costo de granja", d.costoGranjaTotalGTQ === null ? "Costo pendiente" : money(d.costoGranjaTotalGTQ)]
  ];
  const origins = d.origenes.map(o=>esc(o.nombre)+" ("+esc(o.cantidadCerdos)+")").join(" · ");
  const statusPill = d.farmStatus==="anulada" ? '<span class="badge">Anulada en granja</span>' : d.closed
    ? '<span class="badge badge-ok">Recepción cerrada</span>'
    : d.arrivedAt ? '<span class="badge badge-ok">Recibido en Meat House</span>' : '<span class="badge badge-neutral">Por confirmar llegada</span>';
  if(d.arrivedAt) {
    const date=d.arrivedAt.toDate?.() ?? new Date(d.arrivedAt);
    fields.push(["Llegada confirmada",date.toLocaleString("es-GT",{timeZone:"America/Guatemala",dateStyle:"short",timeStyle:"short"})]);
  }
  const detail = shipmentProgress(d,packs || []);
  const expected=detail.length ? '<h3>Paquetes por corte</h3><div class="scroll">'+table(["Corte","Enviados","Registrados","Por registrar",""],detail.map(row=>
    '<tr><td>'+esc(row.corte)+'</td><td>'+row.sent+'</td><td>'+row.registered+'</td><td>'+row.pending+'</td><td>'+
    (packs && row.pending && d.arrivedAt && !d.closed && d.farmStatus !== "anulada" ? weighButton(d,row,blocked) : '')+'</td></tr>'))+'</div>' : '';
  const perf = Array.isArray(packs) ? receptionPerfStrip(d, packs, "granja") : "";
  return '<div class="section-head"><h2>'+esc(d.folio)+'</h2>'+statusPill+'</div>'+
    '<dl class="dispatch-summary">'+fields.map(([key,value])=>'<div><dt>'+key+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>'+
    expected+perf+
    '<p class="muted">Origen: '+origins+'</p>'+
    (d.observacion?'<p class="dispatch-note">'+esc(d.observacion)+'</p>':'');
}

export function intakeDetail(intake, packs = []) {
  const fields = [
    ["Fecha de ingreso", intake.receivedDate],
    ["Proveedor", intake.supplier],
    ["Presentación", intake.presentation + (intake.documentRef ? " · " + intake.documentRef : "")],
    ["Peso comprado", intake.weightLb === null || intake.weightLb === undefined ? "Sin pesaje" : pounds(intake.weightLb)],
    ["Costo de compra", intake.costGTQ === null || intake.costGTQ === undefined ? "Sin costo" : money(intake.costGTQ)]
  ];
  const statusPill = intake.closed
    ? '<span class="badge badge-ok">Recepción cerrada</span>'
    : '<span class="badge badge-neutral">'+esc(intake.animal)+' · En destace</span>';
  return '<div class="section-head"><h2>'+esc(intake.folio)+'</h2>'+statusPill+'</div>'+
    '<dl class="dispatch-summary">'+fields.map(([key,value])=>'<div><dt>'+key+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>'+
    receptionPerfStrip(intake, packs, "compra")+
    (intake.notes?'<p class="dispatch-note">'+esc(intake.notes)+'</p>':'');
}

export function lotTable(items, dispatches, allPacks, intakes = []) {
  const rows = [];
  function addRow(lot, animal, packs, {dispatch = null, intake = null} = {}) {
    const left = packs.filter(p=>!p.sold && !p.reservedOrderId);
    const source = dispatch || intake || null;
    const m = lotMetrics(source, packs);
    const action = dispatch
      ? 'data-dispatch="'+esc(dispatch.idSalida)+'"'
      : intake
        ? 'data-intake="'+esc(intake.id)+'"'
        : 'data-lot="'+esc(lot)+'" data-animal="'+esc(animal)+'"';
    const origin = dispatch
      ? "Cerdo · Porci Control"
      : intake
        ? intake.animal + " · " + intake.supplier + " (" + intake.presentation + ")"
        : animal + " · Registro manual";
    const closedBadge = source?.farmStatus==="anulada" ? ' <span class="badge">Anulada en granja</span>' : source?.closed ? ' <span class="badge badge-ok">Cerrada</span>' : source?.arrivedAt ? ' <span class="badge badge-ok">Recibido</span>' : '';
    const received = source && !source.arrivedAt && !source.closed && source.farmStatus!=="anulada" && packs.length === 0
      ? '<span class="badge badge-warn">Pendiente de recibir</span>'
      : '<b>'+pounds(m.receivedLb)+'</b><small>'+packs.length+' paq.'+(m.yieldPct !== null ? ' · '+m.yieldPct.toFixed(1)+'% rend.' : '')+'</small>';
    const soldSub = m.cost !== null
      ? '<small class="'+(m.realizedMargin >= 0 ? 'text-ok' : 'muted')+'">'+(m.realizedMargin >= 0 ? '+'+money(m.realizedMargin)+' margen' : 'Costo '+money(m.cost))+'</small>'
      : '';
    rows.push('<tr>'+
      '<td><b>'+esc(lot)+'</b>'+closedBadge+'<small>'+esc(origin)+'</small></td>'+
      '<td>'+received+'</td>'+
      '<td class="num">'+pounds(left.reduce((n,p)=>n+p.weight,0))+'<small>'+left.length+' paquetes</small></td>'+
      '<td class="num"><b>'+money(m.soldGTQ)+'</b>'+soldSub+'</td>'+
      '<td class="num"><button class="btn-sm" '+action+'>'+(source?"Abrir recepción":"Ver paquetes")+'</button></td>'+
    '</tr>');
  }
  for (const d of dispatches) addRow(d.folio, "Cerdo", allPacks.filter(p => p.idSalida === d.idSalida), {dispatch: d});
  for (const i of intakes) addRow(i.folio, i.animal, allPacks.filter(p => p.idIntake === i.id), {intake: i});
  for (const g of groupLots(items.filter(p => !p.idSalida && !p.idIntake))) addRow(g.lot, g.animal, g.items);
  return table(["Folio / origen","Recibido",{label:"Disponible",num:true},{label:"Vendido",num:true},""], rows);
}

export function packageTable(items, isCaja, cart, canEdit = true) {
  if (isCaja) {
    return table(
      ["Corte / código","Vence",{label:"Peso / precio",num:true},{label:"Importe",num:true},""],
      items.map(p => {
        const inCart = cart.includes(p.id);
        return '<tr class="'+(inCart?'in-cart':'')+'" data-row-pack="'+esc(p.id)+'">'+
          '<td><b>'+esc(p.cut)+'</b><small>'+esc(p.animal)+' · #'+esc(p.id)+' · '+esc(packageCode(p)||p.lot)+'</small></td>'+
          '<td>'+expiryBadge(p.expiry, p.sold)+'</td>'+
          '<td class="num">'+pounds(p.weight)+'<small>'+money(p.price)+'/lb</small></td>'+
          '<td class="num"><b>'+money(amount(p))+'</b></td>'+
          '<td class="num"><button class="btn-sm '+(inCart?'btn-selected':'gold')+'" data-pack="'+esc(p.id)+'">'+(inCart?"En ticket ✓":"Agregar")+'</button></td>'+
        '</tr>';
      })
    );
  }
  return table(
    ["Corte / especie","Código / lote","Vence",{label:"Peso / precio",num:true},{label:"Importe",num:true},""],
    items.map(p => {
      const rowCls = p.sold ? ' class="is-sold"' : '';
      const actions = p.reservedOrderId ? '<span class="badge badge-warn">Apartado</span> <button class="btn-sm" data-pack="'+esc(p.id)+'">Etiqueta</button>' : p.sold
        ? '<button class="btn-sm" data-pack="'+esc(p.id)+'">Reimprimir</button>'
        : '<div class="row-actions">'+
            '<button class="btn-sm" data-pack="'+esc(p.id)+'" title="Ver etiqueta">Etiqueta</button>'+
            (canEdit ? '<button class="icon-btn" data-edit="'+esc(p.id)+'" title="Editar paquete" aria-label="Editar '+esc(p.cut)+'">'+icon("edit")+'</button>'+
            '<button class="icon-btn icon-danger" data-delete="'+esc(p.id)+'" title="Eliminar paquete" aria-label="Eliminar '+esc(p.cut)+'">'+icon("trash")+'</button>' : '')+
          '</div>';
      return '<tr'+rowCls+'>'+
        '<td><b>'+esc(p.cut)+'</b><small>'+esc(p.animal)+'</small></td>'+
        '<td><b>'+esc(packageCode(p)||p.lot)+'</b><small>#'+esc(p.id)+'</small></td>'+
        '<td>'+expiryBadge(p.expiry, p.sold)+'</td>'+
        '<td class="num">'+pounds(p.weight)+'<small>'+money(p.price)+'/lb</small></td>'+
        '<td class="num"><b>'+money(amount(p))+'</b></td>'+
        '<td class="num">'+actions+'</td>'+
      '</tr>';
    })
  );
}

export function catalogTable(catalog) {
  const sorted = [...catalog].sort((a,b) => a.animal.localeCompare(b.animal) || a.cut.localeCompare(b.cut));
  return table(
    ["Especie","Corte","Siglas",{label:"Precio / lb",num:true},{label:"Vida útil",num:true},""],
    sorted.map(c =>
      '<tr>'+
        '<td><span class="badge badge-neutral">'+esc(c.animal)+'</span></td>'+
        '<td><b>'+esc(c.cut)+'</b></td>'+
        '<td>'+esc(c.abbr)+'</td>'+
        '<td class="num"><b>'+money(c.price)+'</b></td>'+
        '<td class="num">'+esc(c.shelfDays)+' '+(Number(c.shelfDays)===1?'día':'días')+'</td>'+
        '<td class="num"><div class="row-actions">'+
          '<button type="button" class="icon-btn" data-cat-edit="'+esc(c.id)+'" title="Cargar para editar">'+icon("edit")+'</button>'+
          '<button type="button" class="icon-btn icon-danger" data-cat-delete="'+esc(c.id)+'" title="Eliminar corte">'+icon("trash")+'</button>'+
        '</div></td>'+
      '</tr>'
    ),
    "Agrega cortes para precargar precios y días de vida útil."
  );
}

export function cartPanel(selected, cart, method, cashInput, busy, blocked) {
  const valid = selected.filter(Boolean);
  const total = Math.round(sum(valid, amount) * 100) / 100;
  const totalWeight = sum(valid, p => p.weight);
  const unavailable = selected.some(p => !p || p.sold || p.reservedOrderId);
  const expired = valid.filter(p => expiryInfo(p.expiry).state === "expired");
  const cashVal = cashInput === "" ? null : Number(cashInput);
  const change = cashVal !== null && Number.isFinite(cashVal) ? Math.round((cashVal - total) * 100) / 100 : null;
  const insufficientCash = method === "Efectivo" && cashVal !== null && Number.isFinite(cashVal) && cashVal < total;

  const lines = cart.map((id, i) => {
    const p = selected[i];
    const isExp = p && expiryInfo(p.expiry).state === "expired";
    return '<div class="ticket-row">'+
      '<div class="ticket-item"><b>'+esc(p?.cut||"Paquete")+'</b><small>'+esc(reference(p,id))+(p?' · '+pounds(p.weight)+' × '+money(p.price):'')+(p?.sold?' · <span class="text-danger">Ya vendido</span>':'')+(isExp?' · <span class="text-danger">Vencido</span>':'')+'</small></div>'+
      '<div class="ticket-right"><b>'+(p?money(amount(p)):"—")+'</b><button class="icon-btn" data-remove="'+esc(id)+'" title="Quitar" aria-label="Quitar paquete">×</button></div>'+
    '</div>';
  }).join('');

  const methods = ["Efectivo","Tarjeta","Transferencia"].map(m =>
    '<button type="button" data-method="'+m+'" aria-pressed="'+(method===m)+'">'+m+'</button>'
  ).join('');

  const cashBox = method === "Efectivo" && cart.length ? (
    '<div class="cash-box">'+
      '<label>Efectivo recibido (Q)<input id="cashReceived" type="number" min="0" step="0.01" inputmode="decimal" placeholder="'+total.toFixed(2)+'" value="'+esc(cashInput)+'"></label>'+
      '<div class="quick-cash">'+
        '<button type="button" data-cash="exact">Exacto</button>'+
        '<button type="button" data-cash="50">Q50</button>'+
        '<button type="button" data-cash="100">Q100</button>'+
        '<button type="button" data-cash="200">Q200</button>'+
      '</div>'+
      (change !== null ? '<div class="change-line '+(change<0?'text-danger':'text-ok')+'"><span>'+(change<0?'Falta por cubrir':'Vuelto a entregar')+'</span><strong>'+money(Math.abs(change))+'</strong></div>' : '')+
    '</div>'
  ) : "";

  return '<div class="section-head"><h2>Venta actual</h2><div class="ticket-head-right"><span>'+cart.length+' '+(cart.length===1?"paquete":"paquetes")+'</span>'+(cart.length?'<button type="button" class="text-btn btn-sm" id="clearCart">Vaciar</button>':'')+'</div></div>'+
    (expired.length ? '<div class="alert-strip">'+icon("alert")+'<span>Hay '+expired.length+' '+(expired.length===1?'paquete vencido':'paquetes vencidos')+' en el ticket. Verifica antes de cobrar.</span></div>' : '')+
    '<div class="ticket-list">'+(lines||'<p class="empty">Escanea un código o toca un paquete para iniciar el cobro.</p>')+'</div>'+
    '<div class="ticket-totals"><div><span>Peso total</span><b>'+pounds(totalWeight)+'</b></div><div class="grand-total"><span>Total a cobrar</span><strong>'+money(total)+'</strong></div></div>'+
    '<div class="method-group" role="group" aria-label="Medio de pago">'+methods+'</div>'+
    cashBox+
    '<button class="gold charge-btn" id="charge" '+(!cart.length||busy||unavailable||blocked||insufficientCash?"disabled":"")+'>Cobrar '+money(total)+'</button>';
}

export function labelCard(p) {
  return '<div class="label-brand">Don Guerra Meat House</div>'+
    '<div class="label-head"><h2>'+esc(p.cut)+'</h2><span class="label-species">'+esc(p.animal)+'</span></div>'+
    '<div class="label-grid"><div><small>Peso</small><b>'+pounds(p.weight)+'</b></div><div><small>Precio / lb</small><b>'+money(p.price)+'</b></div><div class="label-price"><small>Total</small><strong>'+money(amount(p))+'</strong></div></div>'+
    '<div class="label-meta"><span>Lote: <b>'+esc(p.lot)+'</b></span><span>Vence: <b>'+esc(p.expiry)+'</b></span></div>'+
    '<div class="label-code">'+(p.tag?'<div class="label-reference"><b>'+esc(packageCode(p))+'</b></div>':'')+barcode(p.id)+'<small>#'+esc(p.id)+'</small></div>';
}

export function receiptCard(sale, packs = [], cashInfo = null) {
  const byId = new Map(packs.map(p => [p.id, p]));
  const rows = sale.ids.map(id => {
    const p = byId.get(id);
    return '<div class="rcpt-row"><div><b>'+esc(p?.cut || "Paquete #"+id)+'</b><small>'+esc(reference(p,id))+(p ? ' · '+pounds(p.weight)+' × '+money(p.price)+'/lb' : '')+'</small></div><b>'+(p ? money(amount(p)) : '')+'</b></div>';
  }).join('');
  const when = new Date(sale.date).toLocaleString("es-GT", {timeZone:"America/Guatemala", dateStyle:"medium", timeStyle:"short"});
  return '<div class="rcpt-head"><b>Don Guerra Meat House</b><small>Comprobante de mostrador</small><small>'+esc(when)+'</small></div>'+
    '<div class="rcpt-body">'+rows+'</div>'+
    '<div class="rcpt-foot">'+
      '<div class="rcpt-total"><span>Total ('+esc(sale.method)+')</span><strong>'+money(sale.total)+'</strong></div>'+
      (cashInfo ? '<div class="rcpt-sub"><span>Efectivo recibido</span><span>'+money(cashInfo.received)+'</span></div><div class="rcpt-sub"><span>Vuelto</span><b>'+money(cashInfo.change)+'</b></div>' : '')+
    '</div>'+
    '<p class="rcpt-thanks">¡Gracias por su compra!</p>';
}

