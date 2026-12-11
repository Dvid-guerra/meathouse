import test from "node:test";
import assert from "node:assert/strict";
import {expiryInfo, lotMetrics, checkout, amount, nextIntakeFolio, findCatalogCut, DEFAULT_CATALOG, farmFolios, withFarmOrigin, shipmentProgress} from "../store.js";
import {dispatchDetail, intakeDetail, lotTable, catalogTable, salesSummary, salesTable, cartPanel, expiryBadge, pendingFarmInventory} from "../views.js";

test("un paquete manual ya vendido cuenta contra el envío y conserva su cobro", () => {
  const d = {folio:"DG-2026-0004", idSalida:"salida", arrivedAt:"2026-12-11", detalleEnvio:[
    {corte:"Chuleta",paquetes:2}, {corte:"costillas",paquetes:3}
  ]};
  const sold = {id:"59003875", cut:"Costilla", animal:"Cerdo", lot:"dg-2026-0004", weight:2, price:32, sold:true};
  const index = farmFolios([d]);
  const pack = withFarmOrigin(sold,index);
  assert.equal(pack.idSalida,d.idSalida);
  assert.equal(pack.lot,d.folio);
  assert.equal(lotMetrics(d,[pack]).soldGTQ,64);
  assert.deepEqual(shipmentProgress(d,[pack]).map(r=>r.pending),[2,2]);
  assert.deepEqual(shipmentProgress(d,[pack,{...pack,sold:false}]).map(r=>r.pending),[2,1]);
  assert.equal((lotTable([pack],[d],[pack]).match(/Abrir recepción/g)||[]).length,1);
  assert.doesNotMatch(lotTable([pack],[d],[pack]),/Registro manual/);
  assert.match(pendingFarmInventory([d],[pack],"costilla",false),/data-weigh="salida"/);
  for (const change of [{arrivedAt:null},{closed:true},{farmStatus:"anulada"}]) {
    assert.equal(pendingFarmInventory([{...d,...change}],[pack],"",false),"");
  }
  for (const unrelated of [{...sold,animal:"Res"},{...sold,idIntake:"otro"},{...sold,idSalida:"otra"}]) {
    assert.equal(withFarmOrigin(unrelated,index),unrelated);
  }
  assert.equal(withFarmOrigin(sold,farmFolios([d],[{folio:d.folio,animal:"Cerdo"}])),sold);
  assert.equal(findCatalogCut([], "Cerdo", "costillas").cut,"Costilla");
});

test("expiryInfo clasifica vencidos, hoy, por vencer y vigentes", () => {
  const today = "2026-12-11";
  assert.equal(expiryInfo("2026-12-09", today).state, "expired");
  assert.equal(expiryInfo("2026-12-10", today).label, "Venció ayer");
  assert.equal(expiryInfo("2026-12-11", today).state, "today");
  assert.equal(expiryInfo("2026-12-12", today).state, "soon");
  assert.equal(expiryInfo("2026-12-13", today).state, "soon");
  assert.equal(expiryInfo("2026-12-16", today).state, "ok");
  assert.match(expiryBadge("2026-12-11", true), /Vendido/);
});

test("lotMetrics calcula rendimiento, merma y margen para granja y proveedor de res", () => {
  const dispatch = {
    folio: "DG-2026-0001",
    fechaSalida: "2026-12-10",
    cantidadCerdos: 2,
    pesoTotalEnPieLb: 400,
    costoGranjaTotalGTQ: 1500,
    origenes: [{referencia: "C1", nombre: "Corral 1", cantidadCerdos: 2}],
    observacion: ""
  };
  const packs = [
    {id: "1001", animal: "Cerdo", cut: "Costilla", lot: "DG-2026-0001", weight: 100, price: 20, expiry: "2026-12-20", sold: true},
    {id: "1002", animal: "Cerdo", cut: "Chuleta", lot: "DG-2026-0001", weight: 200, price: 10, expiry: "2026-12-20", sold: false}
  ];
  const m = lotMetrics(dispatch, packs);
  assert.equal(m.receivedLb, 300);
  assert.equal(m.yieldPct, 75);
  assert.equal(m.shrinkageLb, 100);
  assert.equal(m.shrinkagePct, 25);
  assert.equal(m.soldGTQ, 2000);
  assert.equal(m.availableGTQ, 2000);
  assert.equal(m.realizedMargin, 500);
  assert.equal(m.projectedMargin, 2500);

  const detailHtml = dispatchDetail(dispatch, packs);
  assert.match(detailHtml, /75\.0%/);
  assert.doesNotMatch(detailHtml, /Merma/);
  assert.match(dispatchDetail({...dispatch,closed:true},packs), /Merma 100\.00 lb \(25\.0%\)/);
  const arrived=dispatchDetail({...dispatch,arrivedAt:"2026-12-11T16:00:00Z",detalleEnvio:[{corte:"Chuleta",paquetes:3}]},packs);
  assert.match(arrived,/Recibido en Meat House/);
  assert.match(arrived,/<td>Chuleta<\/td><td>3<\/td><td>1<\/td>/);

  const intake = {
    id: "in-1",
    folio: "RES-2026-0001",
    animal: "Res",
    supplier: "Ganadera Santa Clara",
    presentation: "Media canal",
    documentRef: "FAC-10",
    receivedDate: "2026-12-11",
    weightLb: 100,
    costGTQ: 3000,
    notes: "Madurada",
    closed: true
  };
  const resPacks = [{id: "2001", animal: "Res", cut: "Lomito", lot: "RES-2026-0001", idIntake: "in-1", weight: 60, price: 65, expiry: "2026-12-18", sold: true}];
  const intakeHtml = intakeDetail(intake, resPacks);
  assert.match(intakeHtml, /Ganadera Santa Clara/);
  assert.match(intakeHtml, /Recepción cerrada/);
  assert.match(intakeHtml, /60\.0%/);
  assert.match(intakeHtml, /Merma 40\.00 lb \(40\.0%\)/);

  const tableHtml = lotTable([], [{...dispatch, idSalida: "u1"}], [...packs.map(p => ({...p, idSalida: "u1"})), ...resPacks], [intake]);
  assert.match(tableHtml, /300\.00 lb/);
  assert.match(tableHtml, /75\.0% rend\./);
  assert.match(tableHtml, /RES-2026-0001/);
  assert.match(tableHtml, /Cerrada/);
});

test("nextIntakeFolio y findCatalogCut generan folios correlativos y precargan precios/vida útil", () => {
  assert.equal(nextIntakeFolio("Res", [], "2026-12-11"), "RES-2026-0001");
  assert.equal(nextIntakeFolio("Res", [{folio: "RES-2026-0001"}, {folio: "RES-2026-0004"}], "2026-12-11"), "RES-2026-0005");
  assert.equal(nextIntakeFolio("Cerdo", [], "2026-12-11"), "PROV-2026-0001");

  const lomito = findCatalogCut([], "Res", "lomito");
  assert.equal(lomito.price, 68);
  assert.equal(lomito.shelfDays, 7);
  assert.match(catalogTable(DEFAULT_CATALOG), /Lomito/);
  assert.match(catalogTable(DEFAULT_CATALOG), /Chuleta/);
});

test("salesSummary y salesTable desglosan corte por medio de pago y cortes vendidos", () => {
  const now = new Date().toISOString();
  const packs = [
    {id: "1001", cut: "Costilla", animal: "Cerdo", weight: 2, price: 30, expiry: "2026-12-20", sold: true},
    {id: "1002", cut: "Lomito", animal: "Res", weight: 1, price: 70, expiry: "2026-12-20", sold: true}
  ];
  const sales = [
    {id: "V-0001", date: now, method: "Efectivo", ids: ["1001"], total: 60},
    {id: "V-0002", date: now, method: "Tarjeta", ids: ["1002"], total: 70}
  ];
  const summaryHtml = salesSummary(sales, "today");
  assert.match(summaryHtml, /Efectivo/);
  assert.match(summaryHtml, /Tarjeta/);
  assert.match(summaryHtml, /Transferencia/);
  const rowsHtml = salesTable(sales, packs);
  assert.match(rowsHtml, /Costilla/);
  assert.match(rowsHtml, /Lomito/);
  assert.match(rowsHtml, /Recibo/);
});

test("cartPanel calcula vuelto y alerta sobre paquetes vencidos", () => {
  const packs = [
    {id: "1001", cut: "Costilla", animal: "Cerdo", weight: 2, price: 30, expiry: "2020-01-01", sold: false}
  ];
  const html = cartPanel(packs, ["1001"], "Efectivo", "100", false, false);
  assert.match(html, /paquete vencido/i);
  assert.match(html, /Vuelto a entregar/);
  assert.match(html, /40\.00/);
  assert.equal(amount(packs[0]), 60);
  assert.equal(checkout(packs, ["1001"], "Efectivo").total, 60);
});
