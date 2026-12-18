import {activeCatalog, amount, checkout, codeKey, dateKey, money, packageCode, pounds} from "./store.js";
import {esc} from "./views.js";

const rounded = n => Math.round(n * 100) / 100;
export const MAX_ORDER_PACKS = 15;
export function orderInput(raw) {
  const text = v => String(v ?? "").trim();
  const order = {customer:text(raw.customer), phone:text(raw.phone), deliveryType:raw.deliveryType,
    address:raw.deliveryType === "delivery" ? text(raw.address) : "", dueDate:text(raw.dueDate),
    notes:text(raw.notes), lines:raw.lines.map(l=>({animal:l.animal, cut:text(l.cut), weight:rounded(Number(l.weight)), notes:text(l.notes)}))};
  if (!order.customer || order.customer.length > 100 || order.phone.length > 40 ||
      !["pickup","delivery"].includes(order.deliveryType) || (order.deliveryType === "delivery" && !order.address) ||
      order.address.length > 300 || order.notes.length > 300 || !/^\d{4}-\d{2}-\d{2}$/.test(order.dueDate) ||
      !order.lines.length || order.lines.length > 20 || order.lines.some(l=>!["Cerdo","Res"].includes(l.animal) ||
        !l.cut || l.cut.length > 60 || !/[a-z0-9]/i.test(l.cut.normalize("NFD")) || !Number.isFinite(l.weight) ||
        l.weight <= 0 || l.weight > 9999 || l.notes.length > 150)) throw Error("Completa correctamente los datos del pedido.");
  return {...order, allocations:{}, status:"open"};
}
export function orderSummary(order,packs) {
  const byId = new Map(packs.filter(Boolean).map(p=>[p.id,p]));
  return order.lines.map((line,index)=>{
    const selected = Object.entries(order.allocations || {}).filter(([,i])=>i===index).map(([id])=>byId.get(id)).filter(Boolean);
    const reserved = rounded(selected.reduce((n,p)=>n+p.weight,0));
    return {line, selected, reserved, missing:Math.max(0,rounded(line.weight-reserved)),
      extra:Math.max(0,rounded(reserved-line.weight))};
  });
}
export function eligiblePackage(order,index,p) {
  const l=order.lines[index];
  return Boolean(l && p && !p.sold && !p.reservedOrderId && p.animal===l.animal &&
    codeKey(p.cut)===codeKey(l.cut) && p.expiry >= order.dueDate && p.expiry >= dateKey());
}
export function changeOrder(order,packs,action) {
  if (!order || order.status!=="open") throw Error("Este pedido ya está cerrado.");
  const next={...order,allocations:{...order.allocations}};
  const byId=new Map(packs.filter(Boolean).map(p=>[p.id,p]));
  const updates=[];
  const existing=Object.keys(next.allocations).map(id=>{
    const p=byId.get(id);
    if (!p || p.sold || p.reservedOrderId!==order.id) throw Error("Hay un paquete que ya no corresponde al pedido. Revisa el inventario.");
    return p;
  });
  if(action.type==="reserve") {
    const p=byId.get(action.packageId), index=action.index;
    if(!eligiblePackage(order,index,p)) throw Error("El paquete no está disponible, no coincide con el corte o vence antes de la entrega.");
    if(existing.length>=MAX_ORDER_PACKS) throw Error("Máximo 15 paquetes por pedido. Divide el pedido si necesitas más.");
    if(orderSummary(order,packs)[index].missing<=0) throw Error("Esta pieza ya está cubierta.");
    next.allocations[p.id]=index;
    updates.push({...p,reservedOrderId:order.id});
  } else if(action.type==="release") {
    const p=existing.find(p=>p.id===action.packageId);
    if(!p) throw Error("El paquete no pertenece a este pedido.");
    delete next.allocations[p.id];
    updates.push({...p,reservedOrderId:null});
  } else if(action.type==="cancel") {
    next.status="cancelled"; next.allocations={};
    for(const p of existing) updates.push({...p,reservedOrderId:null});
  } else if(action.type==="complete") {
    if(orderSummary(order,packs).some(l=>l.missing>0)) throw Error("Aún hay peso pendiente de apartar.");
    if(existing.some(p=>p.expiry<dateKey())) throw Error("Hay paquetes vencidos. Libéralos y reemplázalos antes de cobrar.");
    if(!action.saleId || !["Efectivo","Tarjeta","Transferencia"].includes(action.method)) throw Error("Selecciona un medio de pago.");
    const sale=checkout(existing,existing.map(p=>p.id),action.method,order.id);
    next.status="completed"; next.saleId=action.saleId;
    for(const p of existing) updates.push({...p,reservedOrderId:null,sold:true,saleId:action.saleId});
    return {next,updates,sale};
  } else throw Error("Operación desconocida.");
  return {next,updates};
}

export function orderLineHTML() {
  return '<div class="order-line" style="margin:12px 0;padding:12px;border:1px solid #8884;border-radius:8px">'+
    '<div class="pair"><label>Especie<select name="animal"><option>Cerdo</option><option>Res</option></select></label>'+
    '<label>Peso solicitado (lb)<input name="weight" type="number" min=".01" max="9999" step=".01" required></label></div>'+
    '<label>Pieza o corte<input name="cut" list="orderCuts" maxlength="60" required placeholder="Ej. Lomo de pierna"></label>'+
    '<label>Preparación / notas<input name="lineNotes" maxlength="150" placeholder="Ej. Raleado, entero"></label>'+
    '<button type="button" data-order-remove class="btn-sm">Quitar pieza</button></div>';
}
export function orderOptions(data) {
  return [...new Set([...activeCatalog(data.catalog).map(c=>c.cut),...data.packs.map(p=>p.cut)])].sort()
    .map(c=>'<option value="'+esc(c)+'"></option>').join("");
}
export function renderOrders(data,blocked,filter="") {
  const orders=(data.orders||[]).filter(o=>[o.customer,o.phone,o.dueDate,...o.lines.map(l=>l.cut)].some(v=>String(v||"").toLowerCase().includes(filter.toLowerCase())));
  const sorted=orders.sort((a,b)=>(a.status==="open"?0:1)-(b.status==="open"?0:1)||a.dueDate.localeCompare(b.dueDate));
  const off=blocked?' disabled':'';
  return sorted.map(o=>{
    const rows=orderSummary(o,data.packs), pending=rows.some(r=>r.missing>0);
    const status=o.status==="cancelled"?"Cancelado":o.status==="completed"?"Cobrado":pending?"Pendiente de producto":"Listo para cobrar";
    const active=o.status==="open";
    const total=rows.reduce((n,r)=>n+r.selected.reduce((s,p)=>s+amount(p),0),0);
    const lines=rows.map((r,index)=>{
      const candidates=data.packs.filter(p=>eligiblePackage(o,index,p)).sort((a,b)=>a.expiry.localeCompare(b.expiry)||a.lot.localeCompare(b.lot));
      const selected=r.selected.map(p=>'<div class="row"><div><b>'+esc(packageCode(p)||p.id)+'</b><small>Lote '+esc(p.lot)+' · '+pounds(p.weight)+' · Vence '+esc(p.expiry)+'</small></div>'+
        (active?'<button type="button" class="btn-sm" data-order-action="release" data-order-id="'+esc(o.id)+'" data-package-id="'+esc(p.id)+'"'+off+'>Liberar</button>':'')+'</div>').join("");
      return '<div style="border-top:1px solid #8884;padding:12px 0"><b>'+esc(r.line.cut)+' · '+esc(r.line.animal)+'</b>'+
        '<p class="dialog-sub">Solicitado: '+pounds(r.line.weight)+' · Apartado: '+pounds(r.reserved)+' · '+(active?'Pendiente: '+pounds(r.missing):'')+(r.extra?' · Excedente: '+pounds(r.extra):'')+
        (r.line.notes?' · '+esc(r.line.notes):'')+'</p>'+selected+
        (active&&r.missing>0?'<div class="pair"><label>Paquete disponible<select data-order-picker="'+esc(o.id)+'" data-line="'+index+'"'+off+'><option value="">Seleccionar lote y paquete</option>'+
          candidates.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.lot)+' · '+esc(packageCode(p)||p.id)+' · '+pounds(p.weight)+' · vence '+esc(p.expiry)+'</option>').join("")+
          '</select></label><button type="button" class="btn-sm gold" data-order-action="reserve" data-order-id="'+esc(o.id)+'" data-line="'+index+'"'+(blocked||!candidates.length?' disabled':'')+'>Apartar paquete</button></div>'+
          (!candidates.length?'<small>Sin paquetes compatibles. El peso sigue pendiente hasta un nuevo ingreso.</small>':''):'')+'</div>';
    }).join("");
    return '<article class="panel" style="margin:12px 0"><div class="section-head"><div><h2>'+esc(o.customer)+'</h2><small>'+esc(o.dueDate)+' · '+(o.deliveryType==="delivery"?"A domicilio":"Recoge en tienda")+(o.phone?' · '+esc(o.phone):'')+'</small></div><span class="badge '+(active&&pending?'badge-warn':'badge-ok')+'">'+status+'</span></div>'+
      (o.address?'<p>Dirección: '+esc(o.address)+'</p>':'')+(o.notes?'<p>'+esc(o.notes)+'</p>':'')+lines+
      (active?'<div class="section-head"><div><b>Total apartado: '+money(total)+'</b><small>Importe según peso real de paquetes</small></div><button type="button" class="btn-sm" data-order-action="cancel" data-order-id="'+esc(o.id)+'"'+off+'>Cancelar pedido</button></div>'+
      (!pending?'<div class="pair"><label>Medio de pago<select data-order-payment="'+esc(o.id)+'"><option>Efectivo</option><option>Tarjeta</option><option>Transferencia</option></select></label><button type="button" class="gold" data-order-action="complete" data-order-id="'+esc(o.id)+'"'+off+'>Cobrar pedido</button></div>':''):'')+'</article>';
  }).join("")||'<p class="empty">No hay pedidos registrados para esta selección.</p>';
}
