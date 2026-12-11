import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {readDispatch, alreadyImported} from "../dispatch.js";

const fixture = n => JSON.parse(readFileSync(new URL("../examples/DG-2026-000"+n+".json",import.meta.url)));
test("conserva el costo congelado, los corrales y los campos pendientes",()=>{
  const first=readDispatch(fixture(1)), second=readDispatch(fixture(2));
  assert.equal(first.costoGranjaTotalGTQ,1535);
  assert.equal(first.pesoTotalEnPieLb,441.5);
  assert.equal(second.cantidadCerdos,4);
  assert.equal(second.origenes.length,2);
  assert.equal(second.costoGranjaTotalGTQ,null);
  assert.equal(second.pesoTotalEnPieLb,null);
  assert.equal(readDispatch({...first,costoGranjaTotalGTQ:0}).costoGranjaTotalGTQ,0);
});
test("validación del destino, fecha, origen y cantidades",()=>{
  const d=fixture(1);
  for(const change of [{version:2},{destino:"otro"},{tipo:"venta"},{sistemaOrigen:"otro"},
    {fechaSalida:"2026-02-31"},{folio:"DG-2025-0001"},{idSalida:"x"},{cantidadCerdos:1},
    {origenes:[]},{costoGranjaTotalGTQ:"0"},{pesoTotalEnPieLb:-1},{observacion:null}]) {
    assert.throws(()=>readDispatch({...d,...change}));
  }
});
test("reimportar es idempotente y los conflictos se rechazan",()=>{
  const d=readDispatch(fixture(1));
  assert.equal(alreadyImported(d,undefined,undefined),false);
  const cloudDoc=Object.fromEntries(Object.entries(d).reverse());
  assert.equal(alreadyImported(d,{...cloudDoc,operator:"demo"},d.idSalida),true);
  assert.throws(()=>alreadyImported({...d,costoGranjaTotalGTQ:100},d,d.idSalida),/distintos/);
  assert.throws(()=>alreadyImported(d,undefined,fixture(2).idSalida),/otra salida/);
});
