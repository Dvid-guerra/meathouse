import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {initializeApp, deleteApp} from "firebase/app";
import {getFirestore, connectFirestoreEmulator, doc, getDoc, collection, getDocs, setDoc, onSnapshot, serverTimestamp, deleteDoc} from "firebase/firestore";
import {recordDispatch} from "../dispatch-write.js";
import {lotTable} from "../views.js";

const host = process.env.FIRESTORE_EMULATOR_HOST;
test("un envío aparece en Lotes y comparte la recepción con la importación manual", {skip:!host,timeout:40000}, async t=>{
  const url = new URL("http://"+host);
  assert.ok(["localhost","127.0.0.1"].includes(url.hostname));
  const project = "demo-guerra-meat";
  const sender = "porci-dispatch-v1", staff = "test-operator";
  function client(uid, claims) {
    const app=initializeApp({projectId:project,apiKey:"test-only"},uid);
    const db=getFirestore(app);
    connectFirestoreEmulator(db,url.hostname,Number(url.port),{mockUserToken:{sub:uid,...claims}});
    t.after(()=>deleteApp(app));
    return db;
  }
  const writer=client(sender,{farmPublisher:true,email_verified:false});
  const operator=client(staff,{email:"operator@example.invalid",email_verified:true});
  const stranger=client("other-user",{farmPublisher:true});
  const member=await fetch(url.origin+"/v1/projects/"+project+"/databases/(default)/documents/operators/operator@example.invalid",
    {method:"PATCH",headers:{Authorization:"Bearer owner","Content-Type":"application/json"},body:JSON.stringify({fields:{active:{booleanValue:true}}})});
  assert.equal(member.ok,true);
  const input={...JSON.parse(readFileSync(new URL("../examples/DG-2026-0002.json",import.meta.url))),
    idSalida:crypto.randomUUID(),folio:"DG-2026-7891"};
  let stop;
  const seen=new Promise((resolve,reject)=>{
    stop=onSnapshot(collection(operator,"dispatches"),snap=>{
      const row=snap.docs.find(d=>d.id===input.idSalida);
      if(row)resolve(row.data());
    },reject);
  });
  t.after(()=>stop());
  const denied=error=>error.code==="permission-denied";
  await assert.rejects(recordDispatch(stranger,"other-user",input),denied);
  const results=await Promise.all([recordDispatch(writer,sender,input),recordDispatch(writer,sender,input)]);
  assert.deepEqual(results.sort(),[false,true]);
  const received=await seen;
  assert.match(lotTable([], [received], []),/Pendiente de recibir/);
  assert.equal(await recordDispatch(operator,staff,input),true);
  assert.equal(received.costoGranjaTotalGTQ,null);
  const ref=doc(operator,"dispatches",input.idSalida);
  await setDoc(ref,{arrivedAt:serverTimestamp(),arrivedBy:staff},{merge:true});
  await assert.rejects(setDoc(ref,{arrivedAt:serverTimestamp(),arrivedBy:staff},{merge:true}),denied);
  await recordDispatch(operator,staff,input,{farmStatus:"disponible",farmUpdatedAt:50,detalleEnvio:[{corte:"Chuleta",paquetes:3}]});
  assert.equal((await getDoc(ref)).data().detalleEnvio[0].paquetes,3);
  await assert.rejects(recordDispatch(writer,sender,{...input,observacion:"Conflicto"}),/distintos/);
  await assert.rejects(recordDispatch(writer,sender,{...input,idSalida:crypto.randomUUID()}),/otra salida/);
  for(const name of ["dispatches","packages","sales","operators"]) {
    await assert.rejects(getDocs(collection(writer,name)),denied);
  }
  await assert.rejects(deleteDoc(doc(writer,"dispatches",input.idSalida)),denied);
  const pack={animal:"Cerdo",lot:input.folio,idSalida:input.idSalida,cut:"Chuleta",weight:1.25,price:35,
    receivedAt:serverTimestamp(),expiry:"2027-01-01",sold:false};
  await assert.rejects(setDoc(doc(writer,"packages","12345678"),pack),denied);
  await setDoc(doc(operator,"packages","12345678"),pack);
  const saved=(await getDoc(doc(operator,"packages","12345678"))).data();
  assert.equal(saved.idSalida,input.idSalida);
  await recordDispatch(operator,staff,input,{farmStatus:"anulada",farmUpdatedAt:200});
  await recordDispatch(operator,staff,input,{farmStatus:"disponible",farmUpdatedAt:100});
  assert.equal((await getDoc(doc(operator,"dispatches",input.idSalida))).data().farmStatus,"anulada");
  await assert.rejects(setDoc(doc(operator,"packages","12345679"),pack),denied);
  await recordDispatch(operator,staff,input,{farmStatus:"disponible",farmUpdatedAt:300});
  await setDoc(doc(operator,"packages","12345679"),pack);
  assert.match(lotTable([saved],[received],[saved]),/1.25 lb/);
});
