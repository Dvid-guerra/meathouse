import test from "node:test";
import assert from "node:assert/strict";
import {assignTags, checkout, codeKey, packageCode, registerCode, seriesKey, suggestCode} from "../store.js";
import {labelCard, receiptCard, salesTable, packageTable, auditView} from "../views.js";
import {monthlyReport} from "../monthly.js";

const lot = "DG-2026-0006";
const pack = (id,cut,receivedAt="2026-12-15")=>({id,lot,cut,receivedAt,animal:"Cerdo",weight:2,price:25,expiry:"2026-12-19",sold:false});

test("las siglas se reservan sin ambigüedad y no cambian después del primer uso",()=>{
  const codes = {};
  for (const [cut,abbr] of [["Chicharrón","CH"],["chuletas","CHU"],["Costillas","CO"],["Lomo de cabeza","LCA"],["Lomo de cinta","LC"],["Punta de anca","PA"]]) {
    assert.equal(registerCode(codes,cut).abbr,abbr);
  }
  assert.equal(suggestCode("chicharrones",codes),"CH");
  assert.equal(codeKey("Lomo de cabez"),codeKey("Lomo de cabeza"));
  assert.notEqual(suggestCode("Lomo de cerdo",codes),"LC");
  assert.throws(()=>registerCode(codes,"Lomito","LC"),/otro corte/);
  registerCode(codes,"Lomito","lt");
  const data=assignTags({codes,packs:[pack("12345678","Lomito")]});
  assert.equal(packageCode(data.packs[0]),lot+"-LT-01");
  assert.throws(()=>registerCode(codes,"lomito","LOM"),/reservada/);
});

test("el historial se numera por ingreso y no se reutilizan números al borrar o agregar",()=>{
  const sold={...pack("23456789","Lomo de cinta","2026-12-14T10:00:00Z"),sold:true,saleId:"A"};
  const data={packs:[pack("12345678","Lomo de cinta","2026-12-14T10:00:00.001Z"),sold,pack("34567890","Solomito")]};
  assignTags(data);
  assert.deepEqual(data.packs.map(packageCode),[lot+"-LC-02",lot+"-LC-01",lot+"-SO-01"]);
  const before=structuredClone(data);
  assert.deepEqual(assignTags(data),before);
  data.packs.shift();
  data.packs.push(pack("45678901","LOMO DE CINTA","2026-12-01"),{...pack("56789012","Lomo de cinta"),lot:"abc/1"});
  assignTags(data);
  assert.equal(packageCode(sold),lot+"-LC-01");
  assert.equal(sold.saleId,"A");
  assert.equal(packageCode(data.packs[2]),lot+"-LC-03");
  assert.equal(packageCode(data.packs[3]),"ABC/1-LC-01");
  assert.equal(seriesKey("abc/1","LC"),"ABC%2F1-LC");
});

test("etiquetas, cobros y auditoría conservan el número de barras y la referencia",()=>{
  const p=pack("76972616","Solomito");
  const data=assignTags({dispatches:[],packs:[p]});
  const sale={...checkout([p],[p.id],"Efectivo"),id:"ticket",date:"2026-12-15T18:00:00Z"};
  data.sales=[sale];
  p.sold=true;
  const detail=[];
  const report=monthlyReport(data,"2026-12","2026-12-15",detail);
  for (const html of [labelCard(p),packageTable([p]),receiptCard(sale,[p]),salesTable([sale],[p]),auditView(report,"",detail)]) {
    assert.match(html,/DG-2026-0006-SO-01/);
    assert.match(html,/76972616/);
  }
  assert.match(labelCard(p),/<svg/);
  assert.equal(report.revenue,50);
  data.voids=[{id:sale.id,items:[structuredClone(p)]}];
  sale.voidedAt="2026-12-15T19:00:00Z";
  data.packs=[];
  const reversed=monthlyReport(data,"2026-12","2026-12-15");
  assert.equal(reversed.revenue,0);
  assert.match(auditView(reversed,""),/DG-2026-0006-SO-01/);
});
