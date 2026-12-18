import {amount, money, sum, checkout, dateKey, defaultExpiry, expiryInfo, activeCatalog, findCatalogCut, nextIntakeFolio, demoData, updateDemo, resetDemo, emptyStore, withFarmOrigin, farmFolios} from "./store.js";
import {dashboard, metrics, dispatchDetail, intakeDetail, pendingFarmInventory, lotTable, packageTable, catalogTable, salesSummary, salesTable, cartPanel, labelCard, receiptCard, esc, icon} from "./views.js";
import {readDispatch, alreadyImported} from "./dispatch.js";
import {orderInput, changeOrder, orderLineHTML, orderOptions, renderOrders} from "./orders.js";
import * as cloud from "./cloud.js";
import {auditView} from "./views.js";
import {codeKey, packageCode, registerCode, seriesKey, suggestCode} from "./store.js";

const $ = id => document.getElementById(id);
const titles = {Panel:"Panel del día",Inventario:"Inventario",Lotes:"Lotes",Pedidos:"Pedidos",Caja:"Caja",Ventas:"Ventas",Auditoría:"Auditoría mensual"};
const subtitles = {
  Panel:"Ventas, existencias y vencimientos del mostrador.",
  Inventario:"Consulta, edita y etiqueta los paquetes en existencia.",
  Lotes:"Trazabilidad, rendimiento y margen por folio de granja o proveedor.",
  Pedidos:"Registra encargos y aparta paquetes de los lotes disponibles.",
  Caja:"Escanea un código o toca un paquete para cobrar al instante.",
  Ventas:"Corte de caja del día e historial de comprobantes.",
  Auditoría:"Cierre del mes de la carnicería y rendimiento de los lotes de Porci Control."
};

let data = emptyStore(), view = "Panel", cart = [], method = "Efectivo", cashInput = "", exactLot = null;
let salesScope = "today", editingPack = null, editingCatalogId = null, confirmHandler = null, toastTimer = null;
let activeDispatch = null, activeIntake = null, pendingDispatch = null, fileVersion = 0;
let farmFeed=null, farmConnected=false;
let batchLabels = [], intakeCustomFolio = false;
let user = null, stopCloud = ()=>{}, sessionVersion = 0, ready = false, synced = false, busy = false, accessMessage = "";
let privateAudit = null, auditVersion = 0, voidTarget = null, auditLockTimer = null;

function lockAudit() {
  auditVersion++;
  clearTimeout(auditLockTimer);
  privateAudit = null;
  $("auditGate").reset();
  $("auditGate").hidden = false;
  $("auditControls").hidden = true;
  $("auditMonth").replaceChildren();
  $("auditBody").replaceChildren();
  $("auditMessage").textContent = "";
}

document.querySelectorAll("[data-icon]").forEach(el => el.outerHTML = icon(el.dataset.icon));

function notice(message, tone = "info") {
  const el = $("toast");
  clearTimeout(toastTimer);
  if (!message) { el.hidden = true; el.textContent = ""; return; }
  el.className = "toast toast-" + tone;
  el.textContent = message;
  el.hidden = false;
  toastTimer = setTimeout(() => { el.hidden = true; }, tone === "error" ? 6500 : 4200);
}

function errorText(error) {
  if(error.code==="permission-denied") return "Esta cuenta no tiene acceso a la tienda. Revisa que tu correo esté verificado y autorizado.";
  if(error.code?.startsWith("auth/")) return ({
    "auth/invalid-credential":"El correo o la contraseña son incorrectos.",
    "auth/invalid-action-code":"El enlace está incompleto, ya se usó o dejó de ser válido. Si ya verificaste, pulsa «Ya verifiqué mi correo». También puedes solicitar uno nuevo.",
    "auth/expired-action-code":"El enlace venció. Pulsa «Reenviar verificación» y usa el correo nuevo.",
    "auth/email-already-in-use":"Ya existe esa cuenta. Usa Entrar con tu contraseña.",
    "auth/weak-password":"Elige una contraseña de al menos seis caracteres.",
    "auth/too-many-requests":"Hubo varios intentos. Espera un momento para volver a intentar.",
    "auth/network-request-failed":"Revisa tu conexión para acceder."
  })[error.code] || "No se completó la acción de acceso. Intenta de nuevo.";
  return error.code ? "No se pudo confirmar la operación con Firestore. Revisa tu conexión." : error.message;
}

function navigate(next) {
  lockAudit();
  view = next;
  activeDispatch = null;
  activeIntake = null;
  exactLot = null;
  $("search").value = "";
  $("species").value = "";
  $("expiryFilter").value = "";
  $("list").scrollLeft = 0;
  render();
  if (next === "Caja") requestAnimationFrame(() => $("search").focus());
}

function getCatalog() {
  return activeCatalog(data.catalog).map(c => ({...c, abbr:suggestCode(c.cut,data.codes)}));
}

function suggestCatalogCode() {
  const {cut,abbr} = $("catalogForm").elements;
  const valid = /[a-z0-9]/i.test(cut.value.normalize("NFD"));
  abbr.value = valid ? suggestCode(cut.value,data.codes) : "";
  abbr.readOnly = valid && Boolean(data.codes?.[codeKey(cut.value)]?.locked);
  $("abbrHint").textContent = abbr.readOnly
    ? "La abreviatura ya identifica paquetes y queda fija para conservar su historial."
    : "Puedes cambiar la abreviatura sugerida hasta registrar el primer paquete del corte.";
}
$("catalogForm").elements.cut.oninput = suggestCatalogCode;

function populateCuts(animal, selectedCut = "") {
  const cat = getCatalog().filter(c => c.animal === animal);
  const existing = data.packs.filter(p => p.animal === animal).map(p => p.cut);
  const allNames = [...new Set([...cat.map(c => c.cut), ...existing])];
  $("cutOptions").innerHTML = allNames.map(c => '<option value="'+esc(c)+'">').join('');
  const norm = selectedCut.trim().toLowerCase();
  $("cutQuickPicks").innerHTML = cat.map(c =>
    '<button type="button" class="cut-pill'+(c.cut.toLowerCase()===norm?' active':'')+'" data-pick-cut="'+esc(c.cut)+'">'+esc(c.cut)+'<span>'+money(c.price)+'</span></button>'
  ).join('');
}

function applyCutSuggestion(animal, cutName, forceFields = false) {
  const match = findCatalogCut(data.catalog, animal, cutName);
  const fields = $("form").elements;
  if (match) {
    $("cutHint").textContent = `Catálogo: ${money(match.price)}/lb · vida útil ${match.shelfDays} ${match.shelfDays === 1 ? "día" : "días"}`;
    if (forceFields || !fields.price.value) fields.price.value = match.price;
    if (forceFields) fields.expiry.value = defaultExpiry(match.shelfDays);
    updateEntryPreview();
  } else {
    $("cutHint").textContent = "";
  }
  $("cutQuickPicks").querySelectorAll(".cut-pill").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.pickCut.toLowerCase() === cutName.trim().toLowerCase());
  });
}

function updateBatchBar() {
  $("batchBar").hidden = batchLabels.length === 0 || Boolean(editingPack);
  $("batchCount").textContent = batchLabels.length + (batchLabels.length === 1 ? " etiqueta en esta tanda" : " etiquetas en esta tanda");
}

function updateEntryPreview() {
  const f = $("form").elements;
  const w = Number(f.weight.value), p = Number(f.price.value);
  $("entryTotal").textContent = (w > 0 && p > 0) ? money(Math.round(w * p * 100) / 100) : money(0);
}

function openEntryModal(pack = null, shippedCut = "") {
  editingPack = pack;
  if (!pack) batchLabels = [];
  const form = $("form"), fields = form.elements;
  form.reset();
  $("entryError").textContent = "";
  $("cutHint").textContent = "";
  const linkedSource = activeDispatch || activeIntake;
  const linked = Boolean(pack ? (pack.idSalida || pack.idIntake) : linkedSource);
  $("entryTitle").textContent = pack ? "Editar paquete " + (packageCode(pack) || "#"+pack.id) : "Recibir paquete";
  $("saveAnother").hidden = Boolean(pack || shippedCut);
  $("savePrimary").textContent = pack ? "Guardar cambios" : "Guardar y etiquetar";
  fields.animal.disabled = linked;
  fields.lot.readOnly = linked;
  if (pack) {
    fields.animal.value = pack.animal;
    fields.cut.value = pack.cut;
    fields.lot.value = pack.lot;
    fields.weight.value = pack.weight;
    fields.price.value = pack.price;
    fields.expiry.value = pack.expiry;
  } else {
    const species = activeDispatch ? "Cerdo" : activeIntake ? activeIntake.animal : "Cerdo";
    fields.animal.value = species;
    fields.lot.value = activeDispatch ? activeDispatch.folio : activeIntake ? activeIntake.folio : (exactLot || "");
    fields.expiry.value = defaultExpiry(species === "Res" ? 6 : 4);
    if (shippedCut) fields.cut.value = findCatalogCut(data.catalog,species,shippedCut)?.cut || shippedCut;
  }
  populateCuts(fields.animal.value, fields.cut.value);
  if (pack) applyCutSuggestion(pack.animal, pack.cut, false);
  if (shippedCut) applyCutSuggestion(fields.animal.value, fields.cut.value, true);
  updateEntryPreview();
  updateBatchBar();
  $("entry").showModal();
  requestAnimationFrame(() => (pack || shippedCut ? fields.weight : fields.cut).focus());
}

function openIntakeModal() {
  intakeCustomFolio = false;
  const form = $("intakeForm"), fields = form.elements;
  form.reset();
  $("intakeError").textContent = "";
  fields.animal.value = "Res";
  fields.folio.value = nextIntakeFolio("Res", data.intakes);
  fields.receivedDate.value = dateKey();
  $("intakeDialog").showModal();
  requestAnimationFrame(() => fields.supplier.focus());
}

function openCatalogModal() {
  editingCatalogId = null;
  $("catalogForm").reset();
  suggestCatalogCode();
  $("catalogForm").elements.shelfDays.value = "4";
  $("catalogError").textContent = "";
  renderCatalogList();
  $("catalogDialog").showModal();
}

function renderCatalogList() {
  const catalog = getCatalog();
  const listed = new Set(catalog.map(c=>c.abbr));
  const other = new Map();
  for (const p of data.packs) {
    if (p.tag && !listed.has(p.tag.abbr)) other.set(p.tag.abbr,p.tag.key);
  }
  $("catalogList").innerHTML = catalogTable(catalog) + (other.size
    ? '<p class="dialog-sub">Otros cortes registrados sin precio de catálogo</p><div class="cut-pills">'+
      [...other].sort().map(([abbr,key])=>'<span class="badge badge-neutral">'+esc(abbr)+' · '+esc(key.toLowerCase())+'</span>').join("")+'</div>'
    : "");
}

function showBatchLabels(packs, title = "Etiquetas para imprimir") {
  if (!packs.length) { notice("No hay etiquetas disponibles para imprimir.", "warn"); return; }
  $("batchLabelTitle").textContent = title;
  $("batchLabelMeta").textContent = packs.length + (packs.length === 1 ? " etiqueta" : " etiquetas");
  $("batchLabels").innerHTML = packs.map(p => '<article class="batch-label-item">'+labelCard(p)+'</article>').join('');
  $("batchLabelDialog").showModal();
}

function askConfirm(title, body, label, onConfirm) {
  $("confirmTitle").textContent = title;
  $("confirmBody").textContent = body;
  $("confirmProceed").textContent = label;
  confirmHandler = onConfirm;
  $("confirmDialog").showModal();
}

function showLabel(p) {
  $("label").innerHTML = labelCard(p);
  $("labelDialog").showModal();
}

function showReceipt(sale, cashInfo = null) {
  $("receipt").innerHTML = receiptCard(sale, data.packs, cashInfo);
  $("receiptDialog").showModal();
}

function printSurface(surface) {
  document.body.dataset.printing = surface;
  window.print();
}
window.addEventListener("afterprint", () => { delete document.body.dataset.printing; });

function syncActiveReferences() {
  if (activeDispatch) {
    activeDispatch = data.dispatches.find(d => d.idSalida === activeDispatch.idSalida) || activeDispatch;
  }
  if (activeIntake) {
    activeIntake = data.intakes.find(i => i.id === activeIntake.id) || activeIntake;
  }
}

function inventoryPacks() {
  const origins = farmFolios(data.dispatches, data.intakes);
  return data.packs.map(p => withFarmOrigin(p, origins));
}

async function renderAudit() {
  if (!privateAudit) {
    $("auditMessage").textContent ||= user ? "" : "Entra a la tienda para consultar la auditoría.";
    return;
  }
  let module;
  try {
    module = await import("./monthly.js");
  } catch {
    if (view === "Auditoría" && ready) {
      $("auditMonth").disabled = true;
      $("auditBody").textContent = "No se pudo cargar la auditoría. Recarga la página cuando el servidor esté actualizado.";
    }
    return;
  }
  if (view !== "Auditoría" || !ready || !privateAudit) return;
  const {monthlyReport, shiftMonth} = module;
  $("auditMonth").disabled = false;
  const current = dateKey().slice(0,7);
  const picker = $("auditMonth");
  const archive = new Map(privateAudit.audits.map(a => [a.id,a]));
  const months = [current];
  for (let m=shiftMonth(current,-1); m>="2026-12"; m=shiftMonth(m,-1)) months.push(m);
  const month = months.includes(picker.value) ? picker.value : current;
  picker.innerHTML = months.map(m => {
    const label = new Intl.DateTimeFormat("es-GT",{year:"numeric",month:"long",timeZone:"UTC"}).format(new Date(m+"-01T12:00:00Z"));
    return '<option value="'+m+'">'+esc(label)+'</option>';
  }).join("");
  picker.value = month;
  const saved = archive.get(month);
  const detail = [];
  const report = saved ? JSON.parse(saved.report) : monthlyReport(privateAudit,month,dateKey(),detail);
  const status = saved ? (saved.reconstructed ? "Cierre archivado · reconstruido posteriormente" : "Cierre archivado") :
    month === current ? "Mes en curso" : (user ? "Vista provisional · pendiente de archivo" : "Resumen de demostración");
  $("auditBody").innerHTML = auditView(report,status,detail);
}

$("auditMonth").addEventListener("change",renderAudit);
$("auditGate").onsubmit = async event => {
  event.preventDefault();
  if (!user || !ready || !synced) { $("auditMessage").textContent="Entra a la tienda con conexión a Firebase."; return; }
  const version = ++auditVersion;
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  $("auditMessage").textContent = "Verificando acceso…";
  try {
    const result = await cloud.readAudit(form.elements.password.value);
    if (version !== auditVersion || view !== "Auditoría") return;
    privateAudit = {...data,...result};
    auditLockTimer = setTimeout(lockAudit, 5 * 60000);
    form.reset(); form.hidden = true; $("auditControls").hidden = false;
    await renderAudit();
  } catch (err) {
    if (version === auditVersion) { lockAudit(); $("auditMessage").textContent = err.code === "auth/invalid-credential" ? "Contraseña de auditoría incorrecta." : "No se pudo abrir la auditoría. Comprueba la contraseña y la conexión."; }
  } finally { button.disabled = false; }
};
document.addEventListener("visibilitychange",()=>{if (document.hidden) lockAudit()});
window.addEventListener("pagehide",lockAudit);

function render() {
  syncActiveReferences();
  const packs = inventoryPacks();
  const available = packs.filter(p => !p.sold && !p.reservedOrderId);
  const panel = view === "Panel", isCaja = view === "Caja", isVentas = view === "Ventas", isInv = view === "Inventario", isLotes = view === "Lotes";
  const blocked = busy || (user && !synced);
  const activeReception = activeDispatch || activeIntake;
  const receptionClosed = Boolean(activeReception?.closed || activeDispatch?.farmStatus==="anulada");

  $("shop").hidden = !ready;
  $("access").hidden = ready;
  if(!ready) {
    $("access").innerHTML = '<h2>Acceso a la tienda</h2><p>'+esc(accessMessage||"Cargando sesión…")+'</p>'+
      (user&&!user.emailVerified?'<div class="access-actions"><button id="verify" class="gold">Ya verifiqué mi correo</button><button id="pasteVerification">Verificar con mi enlace</button><button id="resend">Reenviar verificación</button></div>':user?'<button id="verify" class="gold">Volver a consultar</button>':'');
  }

  $("mode").textContent = user ? user.email : "Datos de prueba";
  $("accountAction").textContent = user ? "Cerrar sesión" : "Entrar a la tienda";
  $("resetDemo").hidden = Boolean(user);
  const connEl = $("connection");
  connEl.textContent = user ? (ready ? (synced ? "Firestore conectado" : "Sin confirmar conexión") : "Acceso a Firestore") : "Demo local";
  connEl.dataset.state = user ? (synced ? "online" : "pending") : "demo";

  $("crumb").textContent = activeReception ? "Lotes · " + activeReception.folio : titles[view];
  document.querySelector("h1").textContent = titles[view];
  $("intro").textContent = subtitles[view];
  $("hero").classList.toggle("cover", panel);
  $("eyebrow").textContent = panel ? new Intl.DateTimeFormat("es-GT",{dateStyle:"full",timeZone:"America/Guatemala"}).format(new Date()) : "Don Guerra Meat House";
  document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-current", b.dataset.view === view ? "page" : "false"));

  const badge = $("cartBadge");
  badge.textContent = String(cart.length);
  badge.hidden = cart.length === 0;

  const activeSales = data.sales.filter(s => !s.voidedAt);
  $("metrics").innerHTML = metrics(available, data.sales);
  $("overview").innerHTML = panel ? dashboard(available, activeSales, data.packs) : "";

  const audit = view === "Auditoría", isOrders = view === "Pedidos";
  $("ordersPanel").hidden = !isOrders;
  $("newOrder").hidden = !isOrders;
  $("newOrder").disabled = blocked || (user && !data.ordersReady);
  $("monthlyAudit").hidden = !audit;
  $("metrics").hidden = audit || isOrders;
  $("records").hidden = panel || audit || isOrders;
  $("ticket").hidden = !isCaja;
  $("stage").classList.toggle("pos-layout", isCaja);
  $("salesSummary").hidden = !isVentas;

  $("openCatalog").hidden = !isInv || Boolean(activeReception);
  $("openCatalog").disabled = blocked;
  $("startIntake").hidden = !isLotes;
  $("startIntake").disabled = blocked;
  $("farmConnection").hidden=!isLotes || !user || !ready;
  $("startImport").hidden = !isLotes;
  $("startImport").disabled = blocked;
  $("receive").hidden = isCaja || isVentas || audit || isOrders;
  $("receive").disabled = blocked || receptionClosed;
  $("receive").title = receptionClosed ? "La recepción está cerrada. Reábrela si deseas agregar más paquetes." : "";

  $("heading").textContent = ({
    Inventario: exactLot ? "Paquetes del lote " + exactLot : "Paquetes en existencia",
    Lotes: "Trazabilidad por lote",
    Caja: "Paquetes para cobrar",
    Ventas: salesScope === "today" ? "Cobros de hoy" : "Historial completo"
  })[view] || "";

  $("search").placeholder = isCaja
    ? "Escanea o escribe el código del paquete…"
    : isVentas
      ? "Buscar por corte, código o medio de pago…"
      : "Buscar corte, lote, proveedor o código…";

  $("filters").hidden = false;
  $("species").hidden = isVentas || Boolean(activeReception);
  $("expiryFilter").hidden = !(isInv && !activeReception && !exactLot);
  $("salesScope").hidden = !isVentas;
  $("salesScope").querySelectorAll("button").forEach(btn => btn.setAttribute("aria-pressed", String(btn.dataset.scope === salesScope)));

  $("dispatchDetail").hidden = !activeReception;
  if (isOrders) {
    $("pendingFarm").hidden = true;
    drawOrders();
    return;
  }
  if (audit) {
    $("pendingFarm").hidden = true;
    if (ready) renderAudit();
    return;
  }
  if (activeReception) {
    const recPacks = activeDispatch
      ? packs.filter(p => p.idSalida === activeDispatch.idSalida)
      : data.packs.filter(p => p.idIntake === activeIntake.id);
    const availInLot = recPacks.filter(p => !p.sold);
    const detailHtml = activeDispatch ? dispatchDetail(activeDispatch, recPacks, blocked) : intakeDetail(activeIntake, recPacks);
    $("dispatchDetail").innerHTML = detailHtml +
      '<div class="dispatch-actions">'+
        '<button class="text-btn" data-go="Lotes">← Volver a lotes</button>'+
        '<div class="dispatch-actions-right">'+
          (activeDispatch && !activeDispatch.arrivedAt && !receptionClosed ? '<button type="button" class="gold" id="markArrived" '+(blocked?'disabled':'')+'>Marcar como recibido</button>' : '')+
          (availInLot.length ? '<button type="button" class="btn-sm" id="printLotLabels">Imprimir etiquetas ('+availInLot.length+')</button>' : '')+
          '<button type="button" class="btn-sm '+(receptionClosed?'':'btn-outline')+'" id="toggleReceptionClosed" '+(blocked||activeDispatch?.farmStatus==="anulada"?'disabled':'')+'>'+(receptionClosed?'Reabrir recepción':'Cerrar recepción')+'</button>'+
        '</div>'+
      '</div>';
    $("heading").textContent = "Paquetes de esta recepción";
    $("filters").hidden = true;
  }

  const search = $("search").value.trim().toLowerCase();
  const expFilter = $("expiryFilter").value;
  const pendingHtml = isInv && !activeReception && !exactLot && !expFilter && $("species").value !== "Res"
    ? pendingFarmInventory(data.dispatches, packs, search, blocked) : "";
  $("pendingFarm").innerHTML = pendingHtml;
  $("pendingFarm").hidden = !pendingHtml;

  if (isVentas) {
    $("salesSummary").innerHTML = salesSummary(data.sales, salesScope);
    const todayKey = dateKey();
    const scoped = salesScope === "today"
      ? activeSales.filter(s => dateKey(new Date(s.date)) === todayKey)
      : activeSales;
    const byId = new Map(data.packs.map(p => [p.id, p]));
    const filteredSales = scoped.filter(s => {
      if (!search) return true;
      const cuts = s.ids.map(id => byId.get(id)?.cut || "").join(" ");
      return [s.method, ...s.ids, cuts, ...s.ids.map(id=>packageCode(byId.get(id)))].some(v => String(v).toLowerCase().includes(search));
    });
    $("count").textContent = filteredSales.length + (filteredSales.length === 1 ? " cobro" : " cobros");
    $("list").innerHTML = salesTable([...filteredSales].reverse(), data.packs, !blocked);
    return;
  }

  const source = isLotes || exactLot || activeReception ? packs : isInv ? packs.filter(p=>!p.sold) : available;
  const items = source.filter(p => {
    if (activeDispatch && p.idSalida !== activeDispatch.idSalida) return false;
    if (activeIntake && p.idIntake !== activeIntake.id) return false;
    if (exactLot && (p.idSalida || p.idIntake || p.lot !== exactLot)) return false;
    if ($("species").value && p.animal !== $("species").value) return false;
    if (expFilter && !p.sold) {
      const state = expiryInfo(p.expiry).state;
      const isUrgent = state === "expired" || state === "today" || state === "soon";
      if (expFilter === "urgent" && !isUrgent) return false;
      if (expFilter === "ok" && isUrgent) return false;
    }
    return [p.id, p.cut, p.lot, packageCode(p)].some(v => v.toLowerCase().includes(search));
  });

  const visibleDispatches = isLotes ? data.dispatches.filter(d =>
    $("species").value !== "Res" && (
      d.folio.toLowerCase().includes(search) ||
      d.origenes.some(o => o.nombre.toLowerCase().includes(search)) ||
      items.some(p => p.idSalida === d.idSalida)
    )
  ).sort((a,b) => b.folio.localeCompare(a.folio)) : [];

  const visibleIntakes = isLotes ? (data.intakes || []).filter(i =>
    (!$("species").value || i.animal === $("species").value) && (
      i.folio.toLowerCase().includes(search) ||
      i.supplier.toLowerCase().includes(search) ||
      (i.documentRef || "").toLowerCase().includes(search) ||
      items.some(p => p.idIntake === i.id)
    )
  ).sort((a,b) => (b.receivedDate || "").localeCompare(a.receivedDate || "") || b.folio.localeCompare(a.folio)) : [];

  const manualLotCount = new Set(items.filter(p => !p.idSalida && !p.idIntake).map(p => p.animal + "|" + p.lot)).size;
  $("count").textContent = isLotes
    ? (visibleDispatches.length + visibleIntakes.length + manualLotCount) + " lotes"
    : items.length + (items.length === 1 ? " paquete" : " paquetes");

  $("list").innerHTML = panel ? ""
    : isLotes ? lotTable(items, visibleDispatches, packs, visibleIntakes)
    : packageTable(items, isCaja, cart, !blocked);

  if (!isCaja) return;

  const selected = cart.map(id => data.packs.find(p => p.id === id));
  $("ticket").innerHTML = cartPanel(selected, cart, method, cashInput, busy, blocked);
}

function openReception(dispatch) {
  navigate("Inventario");
  activeDispatch = dispatch;
  render();
}

function openIntakeReception(intake) {
  navigate("Inventario");
  activeIntake = intake;
  render();
}

function addPackToCart(p) {
  if (!p || p.sold || p.reservedOrderId) { notice("Código sin existencias.", "warn"); return; }
  if (cart.includes(p.id)) { notice("El paquete #" + p.id + " ya está en la venta.", "warn"); return; }
  cart.push(p.id);
  const exp = expiryInfo(p.expiry).state;
  if (exp === "expired") notice("Atención: el paquete #" + p.id + " (" + p.cut + ") está vencido.", "warn");
  else notice("Agregado: " + p.cut + " (#" + p.id + ")", "success");
  render();
}

$("dispatchFile").onchange = async e => {
  const version = ++fileVersion;
  pendingDispatch = null; $("dispatchPreview").innerHTML = ""; $("dispatchError").textContent = ""; $("confirmImport").disabled = true;
  const file = e.target.files[0];
  if(!file) return;
  try {
    const text = await file.text();
    if(version !== fileVersion) return;
    const d = readDispatch(JSON.parse(text.replace(/^\uFEFF/,"")));
    const existing = data.dispatches.find(item => item.idSalida === d.idSalida);
    const owner = data.dispatches.find(item => item.folio === d.folio);
    const duplicate = alreadyImported(d, existing, owner?.idSalida);
    pendingDispatch = d;
    $("dispatchPreview").innerHTML = dispatchDetail(d) + (duplicate ? "<p class='text-ok'>Esta salida ya está importada. Puedes continuar la recepción.</p>" : "");
    $("confirmImport").disabled = false;
  } catch(error) {
    if(version === fileVersion) $("dispatchError").textContent = error instanceof SyntaxError ? "El archivo no contiene un JSON válido." : errorText(error);
  }
};

$("dispatchForm").onsubmit = async e => {
  e.preventDefault();
  if(!pendingDispatch || busy || !ready || (user && !synced)) return;
  const d = pendingDispatch, version = sessionVersion;
  busy = true; $("confirmImport").disabled = true; $("dispatchFile").disabled = true;
  try {
    let duplicate;
    if(user) duplicate = await cloud.importDispatch(d);
    else {
      data = await updateDemo(latest => {
        duplicate = alreadyImported(d, latest.dispatches.find(item => item.idSalida === d.idSalida),
          latest.dispatches.find(item => item.folio === d.folio)?.idSalida);
        if(!duplicate) latest.dispatches.push(d);
      });
    }
    if(version !== sessionVersion) return;
    $("dispatchDialog").close(); openReception(d);
    notice(duplicate ? "Recepción existente. Puedes seguir registrando paquetes." : "Salida importada. Ya puedes recibir los paquetes del folio " + d.folio + ".", "success");
  } catch(error){ $("dispatchError").textContent = errorText(error); }
  finally { busy = false; $("dispatchFile").disabled = false; $("confirmImport").disabled = false; render(); }
};

$("intakeForm").elements.animal.addEventListener("change", e => {
  if (!intakeCustomFolio) $("intakeForm").elements.folio.value = nextIntakeFolio(e.target.value, data.intakes);
});
$("intakeForm").elements.folio.addEventListener("input", () => { intakeCustomFolio = true; });

$("intakeForm").onsubmit = async e => {
  e.preventDefault();
  if (busy || !ready || (user && !synced)) return;
  const f = new FormData(e.target);
  const weightRaw = String(f.get("weightLb") || "").trim();
  const costRaw = String(f.get("costGTQ") || "").trim();
  const intake = {
    folio: String(f.get("folio") || "").trim().toUpperCase(),
    animal: f.get("animal"),
    supplier: String(f.get("supplier") || "").trim(),
    presentation: f.get("presentation"),
    documentRef: String(f.get("documentRef") || "").trim(),
    receivedDate: f.get("receivedDate"),
    weightLb: weightRaw === "" ? null : Math.round(Number(weightRaw) * 100) / 100,
    costGTQ: costRaw === "" ? null : Math.round(Number(costRaw) * 100) / 100,
    notes: String(f.get("notes") || "").trim(),
    closed: false
  };
  if (!intake.folio || !intake.supplier) { $("intakeError").textContent = "Completa el folio y el nombre del proveedor."; return; }
  if ((data.intakes || []).some(i => i.folio.toLowerCase() === intake.folio.toLowerCase())) {
    $("intakeError").textContent = "Ya existe un ingreso con ese folio. Usa otro folio.";
    return;
  }
  busy = true; $("saveIntake").disabled = true;
  try {
    let saved;
    if (user) saved = await cloud.createIntake(intake);
    else {
      saved = {...intake, id: "intake-" + Date.now().toString(36)};
      data = await updateDemo(latest => {
        latest.intakes = latest.intakes || [];
        latest.intakes.unshift(saved);
      });
    }
    $("intakeDialog").close();
    openIntakeReception(saved);
    notice("Ingreso " + saved.folio + " creado. Ya puedes empacar los cortes.", "success");
  } catch(err) { $("intakeError").textContent = errorText(err); }
  finally { busy = false; $("saveIntake").disabled = false; render(); }
};

$("catalogForm").onsubmit = async e => {
  e.preventDefault();
  if (busy || !ready || (user && !synced)) return;
  const f = new FormData(e.target);
  const item = {
    id: editingCatalogId || undefined,
    abbr: String(f.get("abbr") || "").trim().toUpperCase(),
    animal: f.get("animal"),
    cut: String(f.get("cut") || "").trim(),
    price: Math.round(Number(f.get("price")) * 100) / 100,
    shelfDays: Math.max(1, Math.round(Number(f.get("shelfDays"))))
  };
  if (!item.cut || !(item.price > 0)) { $("catalogError").textContent = "Escribe el corte y un precio mayor a cero."; return; }
  busy = true;
  try {
    if (user) {
      await cloud.saveCatalogCut(item,data.codes);
    } else {
      data = await updateDemo(latest => {
        registerCode(latest.codes,item.cut,item.abbr);
        const list = latest.catalog && latest.catalog.length ? [...latest.catalog] : getCatalog().map(c => ({...c}));
        const existingIdx = list.findIndex(c => (item.id && c.id === item.id) || (c.animal === item.animal && c.cut.toLowerCase() === item.cut.toLowerCase()));
        if (existingIdx >= 0) list[existingIdx] = {...list[existingIdx], ...item, id: list[existingIdx].id};
        else list.push({...item, id: item.animal.toLowerCase() + "-" + Date.now().toString(36)});
        latest.catalog = list;
      });
    }
    editingCatalogId = null;
    e.target.reset();
    e.target.elements.shelfDays.value = "4";
    suggestCatalogCode();
    $("catalogError").textContent = "";
    renderCatalogList();
    if ($("entry").open) populateCuts($("form").elements.animal.value, $("form").elements.cut.value);
    notice("Corte guardado en el catálogo.", "success");
  } catch(err) { $("catalogError").textContent = errorText(err); }
  finally { busy = false; }
};

function setSession(next) {
  lockAudit();
  voidTarget = null;
  farmFeed?.stop(); farmFeed=null; farmConnected=false;
  const version = ++sessionVersion;
  stopCloud(); stopCloud = ()=>{}; user = next; activeDispatch = null; activeIntake = null; pendingDispatch = null; fileVersion++;
  cart = []; cashInput = ""; exactLot = null; editingPack = null; batchLabels = []; ready = false; synced = false; data = emptyStore();
  document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close()); notice("");
  if(!user) {
    data = demoData(); ready = true;
  } else if(!user.emailVerified) {
    accessMessage = "Abre el enlace de verificación que recibiste por correo y vuelve aquí.";
  } else {
    accessMessage = "Consultando los registros de la tienda…";
    stopCloud = cloud.watchShop((state, online) => {
      if(version !== sessionVersion) return;
      data = state; synced = online; ready = ready || online;
      if(online && !farmFeed)farmFeed=cloud.connectFarmFeed(user,(message,connected)=>{
        if(version!==sessionVersion)return;
        farmConnected=connected;
        $("farmStatus").textContent=message;
        $("farmConnect").textContent=connected?"Desconectar granja":"Conectar granja";
      });
      render();
    }, error => {
      if(version !== sessionVersion) return;
      farmFeed?.stop(); farmFeed=null; stopCloud(); data = emptyStore(); ready = false; synced = false; accessMessage = errorText(error); render();
    });
  }
  render();
}

async function charge() {
  if(busy || !ready || !cart.length || (user && !synced)) return;
  const cashVal = method === "Efectivo" && cashInput !== "" ? Number(cashInput) : null;
  busy = true; render();
  try {
    let sale;
    const ids = [...cart];
    if(user) {
      sale = await cloud.sell(ids, method);
      sale = {...sale, date: new Date().toISOString()};
    } else {
      data = await updateDemo(latest => {
        const saleId = "V-" + String(latest.sales.length + 1).padStart(4, "0");
        sale = {id: saleId, ...checkout(latest.packs, ids, method), date: new Date().toISOString()};
        const sold = new Set(ids);
        latest.packs = latest.packs.map(p => sold.has(p.id) ? {...p, sold:true, saleId} : p);
        latest.sales.push(sale);
      });
    }
    const cashInfo = cashVal !== null && Number.isFinite(cashVal)
      ? {received: cashVal, change: Math.max(0, Math.round((cashVal - sale.total) * 100) / 100)}
      : null;
    cart = []; cashInput = "";
    notice("Venta registrada por " + money(sale.total) + ".", "success");
    render();
    showReceipt(sale, cashInfo);
  } catch(error) { notice(errorText(error), "error"); }
  finally { busy = false; render(); }
}

document.addEventListener("click", async event => {
  const b = event.target.closest("button");
  if (!b) {
    const row = view === "Caja" && event.target.closest("tr[data-row-pack]");
    if (row && !busy) {
      const id = row.dataset.rowPack;
      if (cart.includes(id)) { cart = cart.filter(x => x !== id); render(); }
      else addPackToCart(data.packs.find(p => p.id === id));
    }
    return;
  }
  if (busy) return;
  try {
    if (b.dataset.view || b.dataset.go) navigate(b.dataset.view || b.dataset.go);
    else if (b.dataset.close) $(b.dataset.close).close();
    else if (b.dataset.scope) { salesScope = b.dataset.scope; render(); }
    else if (b.dataset.method) { method = b.dataset.method; cashInput = ""; render(); }
    else if (b.dataset.cash) {
      const selected = cart.map(id => data.packs.find(p => p.id === id)).filter(Boolean);
      const total = Math.round(sum(selected, amount) * 100) / 100;
      cashInput = b.dataset.cash === "exact" ? total.toFixed(2) : b.dataset.cash;
      render();
    }
    else if (b.dataset.pickCut) {
      const fields = $("form").elements;
      fields.cut.value = b.dataset.pickCut;
      applyCutSuggestion(fields.animal.value, b.dataset.pickCut, true);
      fields.weight.focus();
    }
    else if (b.dataset.catEdit) {
      const item = getCatalog().find(c => c.id === b.dataset.catEdit);
      if (item) {
        editingCatalogId = item.id;
        const f = $("catalogForm").elements;
        f.animal.value = item.animal;
        f.cut.value = item.cut;
        suggestCatalogCode();
        f.price.value = item.price;
        f.shelfDays.value = item.shelfDays;
        f.price.focus();
      }
    }
    else if (b.dataset.catDelete) {
      const targetId = b.dataset.catDelete;
      busy = true;
      try {
        if (user) await cloud.deleteCatalogCut(targetId);
        else data = await updateDemo(latest => {
          const list = latest.catalog && latest.catalog.length ? [...latest.catalog] : getCatalog().map(c => ({...c}));
          latest.catalog = list.filter(c => c.id !== targetId);
        });
        renderCatalogList();
        if ($("entry").open) populateCuts($("form").elements.animal.value, $("form").elements.cut.value);
        notice("Corte eliminado del catálogo.", "info");
      } finally { busy = false; }
    }
    else if (b.id === "openCatalog" || b.id === "entryManageCatalog") openCatalogModal();
    else if (b.id === "startIntake") openIntakeModal();
    else if (b.id === "printBatchFromEntry") {
      showBatchLabels(batchLabels, "Tanda de etiquetas recién empacadas");
    }
    else if (b.id === "printLotLabels") {
      const recPacks = activeDispatch
        ? inventoryPacks().filter(p => p.idSalida === activeDispatch.idSalida && !p.sold)
        : activeIntake
          ? data.packs.filter(p => p.idIntake === activeIntake.id && !p.sold)
          : [];
      const folio = (activeDispatch || activeIntake)?.folio || "Lote";
      showBatchLabels(recPacks, "Etiquetas disponibles · " + folio);
    }
    else if (b.id === "markArrived" && activeDispatch) {
      const id=activeDispatch.idSalida;
      busy=true; render();
      try {
        if(user) await cloud.confirmDispatchArrival(id);
        else data=await updateDemo(latest=>{
          const d=latest.dispatches.find(row=>row.idSalida===id);
          if(!d || d.closed || d.farmStatus==="anulada")throw Error("Recepción no disponible.");
          if(!d.arrivedAt)Object.assign(d,{arrivedAt:new Date().toISOString(),arrivedBy:"demo"});
        });
        notice("Lote recibido. Ya puedes registrar o continuar pesando los paquetes.","success");
      } catch(err){notice(errorText(err),"error")} finally {busy=false;render()}
    }
    else if (b.id === "toggleReceptionClosed") {
      const target = activeDispatch || activeIntake;
      if (!target) return;
      const nextClosed = !target.closed;
      busy = true; render();
      try {
        if (activeDispatch) {
          if (user) await cloud.setDispatchClosed(activeDispatch.idSalida, nextClosed);
          else data = await updateDemo(latest => {
            latest.dispatches = latest.dispatches.map(d => d.idSalida === activeDispatch.idSalida ? {...d, closed: nextClosed} : d);
          });
        } else if (activeIntake) {
          if (user) await cloud.setIntakeClosed(activeIntake.id, nextClosed);
          else data = await updateDemo(latest => {
            latest.intakes = (latest.intakes || []).map(i => i.id === activeIntake.id ? {...i, closed: nextClosed} : i);
          });
        }
        notice(nextClosed ? "Recepción cerrada. Rendimiento y merma registrados." : "Recepción reabierta para recibir más paquetes.", "success");
      } catch(err) { notice(errorText(err), "error"); }
      finally { busy = false; render(); }
    }
    else if (b.id === "clearCart") { cart = []; cashInput = ""; render(); notice("Ticket vaciado.", "info"); }
    else if (b.id === "startImport") {
      pendingDispatch = null; fileVersion++; $("dispatchForm").reset(); $("dispatchError").textContent = "";
      $("dispatchPreview").innerHTML = ""; $("confirmImport").disabled = true; $("dispatchDialog").showModal();
    }
    else if (b.dataset.weigh) {
      const dispatch = data.dispatches.find(d => d.idSalida === b.dataset.weigh);
      if (!dispatch?.arrivedAt || dispatch.closed || dispatch.farmStatus === "anulada") return;
      openReception(dispatch);
      openEntryModal(null, b.dataset.cut);
    }
    else if (b.dataset.dispatch) openReception(data.dispatches.find(d => d.idSalida === b.dataset.dispatch));
    else if (b.dataset.intake) openIntakeReception((data.intakes || []).find(i => i.id === b.dataset.intake));
    else if (b.dataset.lot) {
      navigate("Inventario"); exactLot = b.dataset.lot; $("species").value = b.dataset.animal; render();
    }
    else if (b.dataset.quickSell) {
      const p = data.packs.find(x => x.id === b.dataset.quickSell);
      navigate("Caja");
      if (p) addPackToCart(p);
    }
    else if (b.dataset.pack) {
      const p = data.packs.find(p => p.id === b.dataset.pack);
      if (view === "Caja") {
        if (cart.includes(p.id)) { cart = cart.filter(id => id !== p.id); render(); }
        else addPackToCart(p);
      } else if (p) showLabel(p);
    }
    else if (b.dataset.edit) {
      const p = inventoryPacks().find(x => x.id === b.dataset.edit);
      if (p && !p.sold && !p.reservedOrderId) openEntryModal(p);
    }
    else if (b.dataset.delete) {
      const p = data.packs.find(x => x.id === b.dataset.delete);
      if (!p || p.sold || p.reservedOrderId) return;
      askConfirm(
        "Eliminar paquete #" + p.id,
        `¿Seguro que deseas eliminar "${p.cut}" (${p.weight.toFixed(2)} lb · Lote ${p.lot})? Esta acción no se puede deshacer.`,
        "Eliminar paquete",
        async () => {
          busy = true; render();
          try {
            if (user) await cloud.deletePack(p.id);
            else data = await updateDemo(latest => { if(latest.packs.find(x=>x.id===p.id)?.reservedOrderId) throw Error("El paquete está apartado."); latest.packs = latest.packs.filter(x => x.id !== p.id); });
            cart = cart.filter(id => id !== p.id);
            notice("Paquete #" + p.id + " eliminado.", "success");
          } catch(err) { notice(errorText(err), "error"); }
          finally { busy = false; render(); }
        }
      );
    }
    else if (b.id === "resetAuditKey") {
      if (!user || !ready) { $("auditMessage").textContent="Entra a la tienda primero."; return; }
      b.disabled = true;
      try { await cloud.resetAuditPassword(); $("auditMessage").textContent="Revisa la bandeja de Estuardo para elegir la contraseña de auditoría."; }
      catch { $("auditMessage").textContent="No se pudo enviar el enlace. Intenta nuevamente más tarde."; }
      finally { b.disabled=false; }
    }
    else if (b.id === "lockAudit") lockAudit();
    else if (b.dataset.void) {
      const sale=data.sales.find(s=>(s.id || s.date)===b.dataset.void && !s.voidedAt);
      if (!sale) return;
      voidTarget=b.dataset.void;
      $("voidForm").reset(); $("voidError").textContent="";
      $("voidDescription").textContent="Venta "+voidTarget+" · "+money(sale.total)+" · Paquetes "+sale.ids.join(", ");
      $("voidDialog").showModal();
    }
    else if (b.dataset.receipt) {
      const target = b.dataset.receipt;
      const sale = data.sales.find(s => (s.id || s.date) === target);
      if (sale) showReceipt(sale);
    }
    else if (b.dataset.remove) { cart = cart.filter(id => id !== b.dataset.remove); render(); }
    else if (b.id === "receive") openEntryModal(null);
    else if (b.id === "printLabel") printSurface("label");
    else if (b.id === "printBatch") printSurface("batch");
    else if (b.id === "printReceipt") printSurface("receipt");
    else if (b.id === "charge") await charge();
    else if (b.id === "confirmProceed") {
      const fn = confirmHandler; confirmHandler = null;
      $("confirmDialog").close();
      if (fn) await fn();
    }
    else if (b.id === "resetDemo") {
      askConfirm(
        "Reiniciar datos de prueba",
        "Se restaurarán los paquetes, el ingreso de res y el catálogo inicial de demo.",
        "Reiniciar demo",
        async () => {
          data = await resetDemo();
          cart = []; cashInput = ""; activeDispatch = null; activeIntake = null; exactLot = null;
          render();
          notice("Datos de prueba restaurados.", "success");
        }
      );
    }
    else if (b.id === "farmConnect" && farmFeed) {
      if(farmConnected) await farmFeed.disconnect();
      else { $("farmError").textContent=""; $("farmDialog").showModal() }
    }
    else if (b.id === "accountAction") {
      if (user) {await farmFeed?.disconnect(); await cloud.logout();}
      else { $("loginError").textContent = ""; $("loginDialog").showModal(); }
    }
    else if (b.id === "pasteVerification") $("verifyDialog").showModal();
    else if (b.id === "verify") {
      const current = await cloud.refreshUser();
      setSession(current);
      if (!current.emailVerified) notice("Firebase aún no confirma tu correo. Puedes usar «Verificar con mi enlace».", "warn");
    }
    else if (b.id === "resend") { await cloud.sendVerification(); notice("Verificación enviada. Revisa tu correo.", "success"); }
  } catch(error) { notice(errorText(error), "error"); }
});

document.querySelectorAll("dialog").forEach(dialog => {
  dialog.addEventListener("click", e => {
    if (e.target === dialog && !busy) dialog.close();
  });
});

$("receiptDialog").addEventListener("close", () => {
  if (view === "Caja") requestAnimationFrame(() => $("search").focus());
});

$("search").oninput = render;
$("species").onchange = () => { exactLot = null; render(); };
$("expiryFilter").onchange = render;

$("search").onkeydown = e => {
  if (e.key !== "Enter" || view !== "Caja" || busy) return;
  const q = e.target.value.trim();
  if (!q) return;
  const exact = data.packs.find(p => p.id === q || packageCode(p) === q.toUpperCase());
  if (exact?.sold) { notice("Ese paquete ya está vendido.", "warn"); return; }
  if (exact) {
    e.target.value = "";
    addPackToCart(exact);
    return;
  }
  const low = q.toLowerCase();
  const matches = data.packs.filter(p => !p.sold && !p.reservedOrderId && (!$("species").value || p.animal === $("species").value) && [p.id, p.cut, p.lot].some(v => v.toLowerCase().includes(low)));
  if (matches.length === 1) {
    e.target.value = "";
    addPackToCart(matches[0]);
    return;
  }
  notice("No se encontró un paquete único con ese código.", "warn");
};

$("ticket").addEventListener("input", e => {
  if (e.target.id === "cashReceived") {
    cashInput = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const input = $("cashReceived");
    if (input) { input.focus(); try { input.setSelectionRange(pos, pos); } catch {} }
  }
});

$("form").elements.animal.addEventListener("change", e => {
  populateCuts(e.target.value, $("form").elements.cut.value);
  applyCutSuggestion(e.target.value, $("form").elements.cut.value, false);
});
$("form").elements.cut.addEventListener("input", e => {
  applyCutSuggestion($("form").elements.animal.value, e.target.value, !editingPack);
});
$("form").elements.weight.addEventListener("input", updateEntryPreview);
$("form").elements.price.addEventListener("input", updateEntryPreview);

$("form").onsubmit = async e => {
  e.preventDefault();
  if (busy || !ready || (user && !synced)) return;
  const form = e.target, f = new FormData(form);
  const saveAnother = e.submitter?.value === "another";
  const pack = {
    animal: form.elements.animal.disabled ? (editingPack?.animal || activeIntake?.animal || "Cerdo") : f.get("animal"),
    cut: String(f.get("cut") || "").trim(),
    lot: String(f.get("lot") || "").trim(),
    weight: Math.round(Number(f.get("weight")) * 100) / 100,
    price: Math.round(Number(f.get("price")) * 100) / 100,
    expiry: f.get("expiry")
  };
  if (activeDispatch && !editingPack) Object.assign(pack, {animal:"Cerdo", lot:activeDispatch.folio, idSalida:activeDispatch.idSalida});
  else if (activeIntake && !editingPack) Object.assign(pack, {animal:activeIntake.animal, lot:activeIntake.folio, idIntake:activeIntake.id});
  if (!editingPack) {
    Object.assign(pack, withFarmOrigin(pack, farmFolios(data.dispatches, data.intakes)));
    const origin = pack.idSalida && data.dispatches.find(d => d.idSalida === pack.idSalida);
    if (origin?.closed || origin?.farmStatus === "anulada") {
      $("entryError").textContent = "Esta recepción está cerrada o anulada.";
      return;
    }
  }
  if (!pack.cut || !pack.lot) { $("entryError").textContent = "Completa el corte y el lote."; return; }
  if (!(pack.weight > 0) || !(pack.price > 0)) { $("entryError").textContent = "El peso y el precio deben ser mayores que cero."; return; }

  busy = true;
  const buttons = form.querySelectorAll('button[type="submit"]');
  buttons.forEach(btn => btn.disabled = true);
  try {
    if (editingPack) {
      const targetId = editingPack.id;
      if (user) await cloud.updatePack(targetId, pack, data.codes);
      else {
        data = await updateDemo(latest => {
          const p = latest.packs.find(p=>p.id===targetId);
          if (!p || p.sold || p.reservedOrderId) throw Error("Este paquete ya no está disponible.");
          if (p.tag && (p.tag.key !== codeKey(pack.cut) || p.tag.series !== seriesKey(pack.lot,p.tag.abbr))) delete p.tag;
          Object.assign(p,pack);
        });
      }
      editingPack = null;
      $("entry").close();
      notice("Paquete #" + targetId + " actualizado.", "success");
    } else {
      let saved;
      if (user) saved = await cloud.receivePack(pack,data.codes);
      else {
        data = await updateDemo(latest => {
          latest.lastId = latest.packs.reduce((max, p) => Math.max(max, Number(p.id)), latest.lastId || 1000) + 1;
          const id = String(latest.lastId);
          saved = {...pack, id, sold:false, receivedAt:new Date().toISOString()};
          latest.packs.unshift(saved);
        });
      }
      if (saveAnother) {
        batchLabels.push(saved);
        updateBatchBar();
        form.elements.weight.value = "";
        updateEntryPreview();
        notice(packageCode(saved) + " guardado (" + saved.cut + "). Listo para el siguiente.", "success");
        requestAnimationFrame(() => form.elements.weight.focus());
      } else {
        $("entry").close();
        form.reset();
        notice("Paquete #" + saved.id + " recibido.", "success");
        showLabel(saved);
      }
    }
  } catch(error) { $("entryError").textContent = errorText(error); }
  finally {
    busy = false;
    buttons.forEach(btn => btn.disabled = false);
    render();
  }
};

$("verifyDialog").onclose = () => { $("verifyForm").reset(); $("linkError").textContent = ""; };
$("verifyForm").onsubmit = async e => {
  e.preventDefault();
  if (busy) return;
  busy = true;
  const submit = e.currentTarget.querySelector('[type="submit"]');
  submit.disabled = true;
  $("linkError").textContent = "";
  try {
    const verified = await cloud.verifyEmailLink($("emailLink").value);
    setSession(verified);
    notice("Correo verificado.", "success");
  } catch(error) { $("linkError").textContent = errorText(error); }
  finally { busy = false; submit.disabled = false; }
};

$("loginForm").onsubmit = async e => {
  e.preventDefault(); if (busy) return;
  const form = e.target, f = new FormData(form); busy = true;
  try {
    if (e.submitter?.name === "signup") await cloud.register(f.get("email").trim(), f.get("password"));
    else await cloud.login(f.get("email").trim(), f.get("password"));
    form.reset();
  } catch(error) { $("loginError").textContent = errorText(error); if (!$("loginDialog").open) notice(errorText(error), "error"); }
  finally { busy = false; render(); }
};

$("voidForm").onsubmit = async e => {
  e.preventDefault();
  const id=voidTarget, reason=e.currentTarget.elements.reason.value.trim();
  if (!id || busy || !ready || (user && !synced)) return;
  if (!reason) { $("voidError").textContent="Escribe el motivo."; return; }
  busy=true;
  const submit=e.currentTarget.querySelector('[type="submit"]');
  submit.disabled=true;
  try {
    if (user) await cloud.voidSale(id,reason);
    else data=await updateDemo(latest=>{
      const sale=latest.sales.find(s=>(s.id || s.date)===id);
      if (!sale || sale.voidedAt) throw Error("Esta venta ya fue anulada.");
      const items=sale.ids.map(key=>latest.packs.find(p=>p.id===key));
      if (items.some(p=>!p?.sold || (p.saleId && p.saleId!==id))) throw Error("Revisa los paquetes de esta venta.");
      sale.voidedAt=new Date().toISOString();
      (latest.voids ||= []).push({id,at:sale.voidedAt,by:"demo",email:"Demo local",reason,items:items.map(p=>({...p}))});
      for (const p of items) {p.sold=false;delete p.saleId;}
    });
    $("voidDialog").close();
    notice("Venta anulada. Los paquetes volvieron al inventario.","success");
  } catch(err) { $("voidError").textContent=errorText(err); }
  finally {busy=false;submit.disabled=false;render();}
};

window.addEventListener("storage", () => { if (!user && ready) { data = demoData(); render(); } });
$("farmForm").onsubmit=async e=>{
  e.preventDefault();const form=e.currentTarget,submit=form.querySelector('button.gold');
  if(!farmFeed || submit.disabled)return;
  submit.disabled=true;
  try{await farmFeed.login(form.elements.email.value.trim(),form.elements.password.value);$("farmDialog").close()}
  catch(err){$("farmError").textContent=errorText(err)}
  finally{submit.disabled=false}
};
$("farmDialog").onclose=()=>$("farmForm").reset();
cloud.watchUser(setSession);
render();


function drawOrders() {
  const root=$("orderList");
  const picks=new Map([...root.querySelectorAll("select[data-order-picker],select[data-order-payment]")].map(s=>[JSON.stringify(s.dataset),s.value]));
  root.innerHTML=user&&!data.ordersReady?'<p class="empty">Pedidos aún no disponibles en la nube. Verifica las reglas y la conexión de Firestore.</p>':renderOrders(data,busy||Boolean(user&&!synced),$("orderSearch").value);
  for(const s of root.querySelectorAll("select[data-order-picker],select[data-order-payment]")) {
    const old=picks.get(JSON.stringify(s.dataset));
    if(old&&[...s.options].some(o=>o.value===old))s.value=old;
  }
}
function addOrderLine() {
  if($("orderLines").children.length<20)$("orderLines").insertAdjacentHTML("beforeend",orderLineHTML());
}
const orderForm=$("orderForm");
function orderDelivery() {
  const delivery=orderForm.elements.deliveryType.value==="delivery";
  $("orderAddress").hidden=!delivery;
  orderForm.elements.address.required=delivery;
}
orderForm.elements.deliveryType.onchange=orderDelivery;
$("newOrder").onclick=()=>{
  if(busy||user&&(!synced||!data.ordersReady))return;
  orderForm.reset(); $("orderError").textContent="";
  orderForm.elements.dueDate.value=dateKey(); $("orderLines").replaceChildren();
  $("orderCuts").innerHTML=orderOptions(data); addOrderLine(); orderDelivery(); $("orderDialog").showModal();
};
$("addOrderLine").onclick=addOrderLine;
$("orderLines").onclick=e=>{
  const b=e.target.closest("[data-order-remove]");
  if(b&&$("orderLines").children.length>1)b.closest(".order-line").remove();
};
$("orderSearch").oninput=drawOrders;
orderForm.onsubmit=async e=>{
  e.preventDefault();
  if(busy||user&&(!synced||!data.ordersReady))return;
  busy=true; orderForm.querySelector('button[type=submit]').disabled=true;
  try {
    const raw={...Object.fromEntries(new FormData(orderForm)),lines:[...$("orderLines").children].map(row=>({
      animal:row.querySelector('[name=animal]').value,cut:row.querySelector('[name=cut]').value,
      weight:row.querySelector('[name=weight]').value,notes:row.querySelector('[name=lineNotes]').value
    }))};
    if(user)await cloud.createOrder(raw);
    else data=await updateDemo(latest=>{(latest.orders||=[]).push({...orderInput(raw),id:crypto.randomUUID(),createdAt:new Date().toISOString()});});
    $("orderDialog").close(); notice("Pedido registrado. Ya puedes apartar paquetes.","success");
  } catch(err){$("orderError").textContent=errorText(err);}
  finally{busy=false; orderForm.querySelector('button[type=submit]').disabled=false; render();}
};
$("orderList").onclick=async e=>{
  const b=e.target.closest("[data-order-action]");
  if(!b||busy||user&&(!synced||!data.ordersReady))return;
  const id=b.dataset.orderId,type=b.dataset.orderAction,index=Number(b.dataset.line);
  const action={type,index,packageId:b.dataset.packageId};
  if(type==="reserve"){
    action.packageId=[...$("orderList").querySelectorAll("[data-order-picker]")].find(s=>s.dataset.orderPicker===id&&Number(s.dataset.line)===index)?.value;
    if(!action.packageId){notice("Selecciona un paquete.","warn");return;}
  }
  if(type==="complete")action.method=[...$("orderList").querySelectorAll("[data-order-payment]")].find(s=>s.dataset.orderPayment===id)?.value;
  if(type==="cancel"&&!window.confirm("¿Cancelar el pedido y liberar todos los paquetes?"))return;
  if(type==="complete"&&!window.confirm("¿Registrar el cobro por el peso real de los paquetes apartados?"))return;
  busy=true;render();
  try{
    let sale;
    if(user)sale=await cloud.applyOrder(id,action);
    else data=await updateDemo(latest=>{
      const order=latest.orders.find(o=>o.id===id),saleId=crypto.randomUUID();
      const result=changeOrder(order,latest.packs,{...action,saleId});
      Object.assign(order,result.next);
      for(const p of result.updates)Object.assign(latest.packs.find(x=>x.id===p.id),p);
      if(result.sale){sale={...result.sale,id:saleId,date:new Date().toISOString()};latest.sales.push(sale);}
    });
    if(type==="reserve")cart=cart.filter(x=>x!==action.packageId);
    notice(type==="complete"?"Pedido cobrado.":type==="cancel"?"Pedido cancelado.":"Reserva actualizada.","success");
    if(sale)showReceipt({...sale,date:sale.date||new Date().toISOString()});
  }catch(err){notice(errorText(err),"error");}
  finally{busy=false;render();}
};
