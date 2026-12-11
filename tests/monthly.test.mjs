import test from "node:test";
import assert from "node:assert/strict";
import {lastDay, shiftMonth, monthlyReport} from "../monthly.js";

test("el período incluye el último día real de cada mes", () => {
  assert.equal(lastDay("2027-02"),"2027-02-28");
  assert.equal(lastDay("2028-02"),"2028-02-29");
  assert.equal(lastDay("2026-12"),"2026-12-31");
  assert.equal(lastDay("2026-11"),"2026-11-30");
  assert.equal(shiftMonth("2026-12",1),"2027-01");
});

test("la anulación se descuenta en su mes y un paquete revendido conserva las dos operaciones", () => {
  const original={id:"12345678",animal:"Cerdo",cut:"Costilla",weight:2,price:32,lot:"DG-2026-0004",idSalida:"farm"};
  const first={id:"primera",date:"2026-12-31T21:00:00Z",ids:[original.id],method:"Efectivo",total:64,voidedAt:"2027-01-02T20:00:00Z"};
  const data={intakes:[],dispatches:[{idSalida:"farm",folio:original.lot}],packs:[{...original,receivedAt:"2026-12-30",sold:true,price:35}],
    sales:[{id:"segunda",date:"2027-01-03T15:00:00Z",ids:first.ids,method:"Tarjeta",total:70},first],
    voids:[{id:"primera",email:"caja@example.invalid",by:"op1",reason:"Venta de prueba",items:[original]}]};
  const dec=monthlyReport(data,"2026-12","2027-01-10");
  assert.equal(dec.revenue,64);
  assert.equal(dec.stock,0);
  assert.equal(dec.farmSales,64);
  assert.equal(dec.voids.length,0);
  const jan=monthlyReport(data,"2027-01","2027-01-10");
  assert.equal(jan.revenue,6);
  assert.equal(jan.farmSales,6);
  assert.equal(jan.stock,0);
  assert.equal(jan.lots[0].cumulativeSold,70);
  assert.deepEqual(jan.voids[0].ids,first.ids);
  assert.equal(jan.voids[0].email,"caja@example.invalid");
  assert.equal(jan.voids[0].reason,"Venta de prueba");
  assert.equal(monthlyReport(data,"2027-01","2027-01-02").stock,1);
});

test("el corte en Guatemala conserva el stock vendido al mes siguiente y el saldo del lote", () => {
  const p = {animal:"Cerdo",lot:"DG-2026-0004",cut:"Costilla",price:32,weight:2,sold:true};
  const data = {intakes:[],dispatches:[{idSalida:"farm",folio:p.lot,arrivedAt:"2026-11-30",pesoTotalEnPieLb:100,costoGranjaTotalGTQ:100}],
    packs:[
      {...p,id:"1",receivedAt:"2026-11-30"},
      {...p,id:"2",receivedAt:"2026-12-10"},
      {...p,id:"3",receivedAt:"2026-12-31"},
      {...p,id:"4",animal:"Res",receivedAt:"2027-01-02",sold:false},
      {...p,id:"5",receivedAt:null,sold:false}
    ],sales:[
      {date:"2026-11-30T20:00:00Z",method:"Tarjeta",total:64,ids:["1"]},
      {date:"2027-01-01T05:59:59Z",method:"Efectivo",total:64,ids:["2"]},
      {date:"2027-01-01T06:00:00Z",method:"Tarjeta",total:64,ids:["3"]}
    ]};
  const r=monthlyReport(data,"2026-12","2027-01-08");
  assert.equal(r.revenue,64);
  assert.equal(r.tickets,1);
  assert.equal(r.soldCount,1);
  assert.equal(r.farmSales,64);
  assert.equal(r.stockLb,2);
  assert.equal(r.receivedLb,4);
  assert.equal(r.lots[0].packedLb,6);
  assert.equal(r.lots[0].cumulativeSold,128);
  assert.equal(r.missingDates,1);
  assert.deepEqual(r.payments,[{method:"Efectivo",total:64}]);
  const preview=monthlyReport(data,"2026-12","2026-12-10");
  assert.equal(preview.end,"2026-12-10");
  assert.equal(preview.revenue,0);
  assert.equal(preview.stock,1);
});
