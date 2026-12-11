import {initializeApp, deleteApp} from "firebase/app";
import {getAuth, initializeAuth, inMemoryPersistence, sendPasswordResetEmail, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification, checkActionCode, applyActionCode, signOut} from "firebase/auth";
import {getFirestore, collection, doc, onSnapshot, getDocsFromServer, runTransaction, serverTimestamp, setDoc, addDoc, updateDoc, deleteDoc, deleteField, terminate} from "firebase/firestore";
import config from "./firebase-web.json" with {type:"json"};
import {checkout} from "./store.js";

import {recordDispatch} from "./dispatch-write.js";
import {readShipmentDetail} from "./dispatch.js";
const farmConfig = {"projectId":"agroporcina","apiKey":"AIzaSyCA5_C3pPeR4wmcBh_l9KoeYxkK1hYWqeY","authDomain":"agroporcina.firebaseapp.com","appId":"1:801753998722:web:9e16157c0a157662e81b9b"};
import {getApps} from "firebase/app";

const app = initializeApp(config);
const db = getFirestore(app);
const auth = getAuth(app);
auth.languageCode = "es";
export const watchUser = callback => onAuthStateChanged(auth,callback);
export const login = (email,password) => signInWithEmailAndPassword(auth,email,password);
export const logout = () => signOut(auth);
export const sendVerification = () => sendEmailVerification(auth.currentUser);
const auditEmail = "estuardogh4+auditoria@gmail.com";
export const resetAuditPassword = () => sendPasswordResetEmail(auth,auditEmail);
export async function readAudit(password) {
  const session = initializeApp(config,"auditoria-"+crypto.randomUUID());
  const account = initializeAuth(session,{persistence:inMemoryPersistence});
  const database = getFirestore(session);
  try {
    await signInWithEmailAndPassword(account,auditEmail,password);
    const [reports,events] = await Promise.all(["monthlyAudits","saleVoids"].map(name=>getDocsFromServer(collection(database,name))));
    return {audits:reports.docs.map(d=>({...d.data(),id:d.id})), voids:events.docs.map(d=>({...d.data(),id:d.id}))};
  } finally {
    try { await terminate(database); }
    finally { await deleteApp(session); }
  }
}
export function connectFarmFeed(operator, status) {
  const name="porci-reader-"+operator.uid;
  const farm=getApps().find(a=>a.name===name) || initializeApp(farmConfig,name);
  const farmAuth=getAuth(farm);
  let generation=0, stopFeed=()=>{}, pending=Promise.resolve();
  const stopAuth=onAuthStateChanged(farmAuth,reader=>{
    const current=++generation;
    stopFeed();
    if(!reader){status("Conecta tu cuenta de Porci Control para recibir las salidas.",false);return}
    status("Consultando salidas de granja…",true);
    const source=collection(getFirestore(farm),"artifacts","agrocontrol-local","public","data","granja_envios_destace");
    const failures=new Map();
    let firstServer=true;
    stopFeed=onSnapshot(source,{includeMetadataChanges:true},snap=>{
      if(snap.metadata.fromCache){status("Esperando conexión con la granja…",true);return}
      // On the first server snapshot include records that also appeared in cache.
      const records=firstServer ? snap.docs : snap.docChanges().filter(c=>c.type!=="removed").map(c=>c.doc);
      firstServer=false;
      pending=pending.then(async()=>{
        for(const row of records){
          if(generation!==current || auth.currentUser?.uid!==operator.uid)return;
          const d=row.data();
          try{
            if(row.id!==d.idSalida || d.payload?.idSalida!==row.id || d.folio!==d.payload.folio ||
               !["disponible","anulada"].includes(d.estado) || (d.estado==="anulada")!==d.anulada ||
               !Number.isSafeInteger(d.actualizadoEn))throw Error("Publicación inválida.");
            await recordDispatch(db,operator.uid,d.payload,{farmStatus:d.estado,farmUpdatedAt:d.actualizadoEn,...readShipmentDetail(d.detalleEnvio)});
            failures.delete(row.id);
          }catch(e){failures.set(row.id,(d.folio||row.id)+" · "+(e.code||e.message))}
        }
        if(generation===current)status(failures.size?"Pendiente de sincronizar: "+[...failures.values()].join("; "):"Salidas de granja sincronizadas.",true);
      });
    },err=>{if(generation===current)status("No se pudo leer Porci Control ("+err.code+"). Revisa el acceso de la cuenta.",true)});
  });
  return {login:(email,password)=>signInWithEmailAndPassword(farmAuth,email,password),
    disconnect:()=>signOut(farmAuth),stop:()=>{generation++;stopAuth();stopFeed()}};
}
export async function verifyEmailLink(text) {
  const account = auth.currentUser;
  if (!account?.email) throw Error("Inicia sesión con el correo que quieres verificar.");
  let link;
  try {
    link = new URL(text.trim().replaceAll("&amp;", "&"));
  } catch {
    throw Error("Copia la dirección completa del enlace del correo.");
  }
  if (link.origin !== "https://" + config.authDomain || link.pathname !== "/__/auth/action" ||
      link.searchParams.get("mode") !== "verifyEmail") {
    throw Error("Usa el enlace de verificación que recibiste de Don Guerra Meat House.");
  }
  const code = link.searchParams.get("oobCode");
  if (!code) throw Error("El enlace está incompleto. Copia el enlace del correo más reciente.");
  const action = await checkActionCode(auth, code);
  if (action.operation !== "VERIFY_EMAIL" || action.data.email?.toLowerCase() !== account.email.toLowerCase() ||
      auth.currentUser?.uid !== account.uid) {
    throw Error("El enlace debe corresponder al correo con el que iniciaste sesión.");
  }
  await applyActionCode(auth, code);
  return refreshUser();
}
export async function register(email,password) {
  await createUserWithEmailAndPassword(auth,email,password);
  await sendVerification();
}
export async function refreshUser() {
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}
export function watchShop(update, onError) {
  const results = {intakes: [], catalog: []};
  const fromCache = {};
  const emit = () => {
    if (results.packages && results.sales && results.dispatches) {
      update({
        dispatches: results.dispatches,
        intakes: results.intakes,
        catalog: results.catalog,
        packs: results.packages,
        sales: results.sales.sort((a,b)=>a.date.localeCompare(b.date))
      }, !fromCache.packages && !fromCache.sales && !fromCache.dispatches);
    }
  };
  const coreStops = ["packages","sales","dispatches"].map(name => onSnapshot(collection(db,name),
    {includeMetadataChanges:true}, snapshot => {
      fromCache[name] = snapshot.metadata.fromCache;
      results[name] = snapshot.docs.map(d => {
        const record = d.data({serverTimestamps:"estimate"});
        return {...record, id:d.id, date:record.date?.toDate().toISOString()};
      });
      emit();
    }, onError));
  const extraStops = ["intakes","catalog"].map(name => onSnapshot(collection(db,name),
    snapshot => {
      results[name] = snapshot.docs.map(d => ({...d.data({serverTimestamps:"estimate"}), id:d.id}));
      emit();
    }, error => {
      // Graceful fallback if Firestore rules for new collections are not yet deployed
      results[name] = [];
      emit();
    }));
  const stops = [...coreStops, ...extraStops];
  return () => stops.forEach(stop=>stop());
}
export async function receivePack(pack) {
  for (let i=0;i<5;i++) {
    const id = String(10000000+crypto.getRandomValues(new Uint32Array(1))[0]%90000000);
    const ref = doc(db,"packages",id);
    const saved = await runTransaction(db,async tx=>{
      if ((await tx.get(ref)).exists()) return false;
      if (pack.idSalida) {
        const receipt = (await tx.get(doc(db,"dispatches",pack.idSalida))).data();
        if (!receipt || receipt.folio !== pack.lot || receipt.closed || receipt.farmStatus === "anulada")
          throw Error("La recepción ya no admite paquetes.");
      }
      tx.set(ref,{...pack,receivedAt:serverTimestamp(),sold:false});
      return true;
    });
    if (saved) return {...pack,id};
  }
  throw Error("No se asignó código. Intenta de nuevo.");
}
export async function updatePack(id, changes) {
  const allowed = {};
  for (const field of ["animal","cut","lot","weight","price","expiry"]) {
    if (changes[field] !== undefined) allowed[field] = changes[field];
  }
  await updateDoc(doc(db,"packages",id), allowed);
}
export async function deletePack(id) {
  await deleteDoc(doc(db,"packages",id));
}
export async function createIntake(intake) {
  const payload = {
    folio: intake.folio,
    animal: intake.animal,
    supplier: intake.supplier,
    presentation: intake.presentation,
    documentRef: intake.documentRef || "",
    receivedDate: intake.receivedDate,
    weightLb: intake.weightLb ?? null,
    costGTQ: intake.costGTQ ?? null,
    notes: intake.notes || "",
    closed: false,
    createdAt: serverTimestamp(),
    operator: auth.currentUser.uid
  };
  const ref = await addDoc(collection(db,"intakes"), payload);
  return {...payload, id: ref.id};
}
export async function setIntakeClosed(id, closed) {
  await updateDoc(doc(db,"intakes",id), {closed: Boolean(closed), closedAt: closed ? serverTimestamp() : null});
}
export async function setDispatchClosed(idSalida, closed) {
  await updateDoc(doc(db,"dispatches",idSalida), {closed: Boolean(closed), closedAt: closed ? serverTimestamp() : null});
}
export async function confirmDispatchArrival(idSalida) {
  const ref=doc(db,"dispatches",idSalida), operator=auth.currentUser.uid;
  await runTransaction(db,async tx=>{
    const d=(await tx.get(ref)).data();
    if(!d || d.farmStatus==="anulada")throw Error("No se puede recibir una salida anulada o inexistente.");
    if(d.arrivedAt)return;
    if(d.closed)throw Error("La recepción ya está cerrada.");
    tx.update(ref,{arrivedAt:serverTimestamp(),arrivedBy:operator});
  });
}
export async function saveCatalogCut(item) {
  const id = item.id || (item.animal.toLowerCase() + "-" + item.cut.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"") + "-" + Date.now().toString(36));
  const payload = {animal: item.animal, cut: item.cut, price: Number(item.price), shelfDays: Math.round(Number(item.shelfDays))};
  await setDoc(doc(db,"catalog",id), payload);
  return {...payload, id};
}
export async function deleteCatalogCut(id) {
  await deleteDoc(doc(db,"catalog",id));
}
export async function sell(ids,method) {
  const receipt = doc(collection(db,"sales"));
  return runTransaction(db,async tx=>{
    const refs = ids.map(id=>doc(db,"packages",id));
    const snapshots = await Promise.all(refs.map(ref=>tx.get(ref)));
    const packs = snapshots.filter(s=>s.exists()).map(s=>({...s.data(),id:s.id}));
    const sale = checkout(packs,ids,method);
    tx.set(receipt,{...sale,date:serverTimestamp(),operator:auth.currentUser.uid});
    refs.forEach(ref=>tx.update(ref,{sold:true,saleId:receipt.id}));
    return sale;
  });
}

export async function voidSale(id, reason) {
  const saleRef = doc(db,"sales",id);
  await runTransaction(db,async tx=>{
    const sale = (await tx.get(saleRef)).data();
    if (!sale || sale.voidedAt) throw Error("La venta ya fue anulada o no existe.");
    const packages = await Promise.all(sale.ids.map(key=>tx.get(doc(db,"packages",key))));
    const items = packages.map(snap=>{
      const p = snap.data();
      if (!p?.sold || p.saleId !== id) throw Error("Un paquete ya no corresponde a esta venta.");
      return {id:snap.id,cut:p.cut,lot:p.lot,animal:p.animal,weight:p.weight,price:p.price,
        idSalida:p.idSalida || null,idIntake:p.idIntake || null};
    });
    const at = serverTimestamp();
    tx.set(doc(db,"saleVoids",id), {at,by:auth.currentUser.uid,email:auth.currentUser.email,reason,items});
    tx.update(saleRef,{voidedAt:at});
    packages.forEach(p=>tx.update(p.ref,{sold:false,saleId:deleteField()}));
  });
}

export function importDispatch(dispatch) {
  return recordDispatch(db, auth.currentUser.uid, dispatch);
}

