import {randomUUID} from "node:crypto";
import {initializeApp, deleteApp} from "firebase/app";
import {initializeAuth, inMemoryPersistence, signInWithEmailAndPassword} from "firebase/auth";
import {getFirestore} from "firebase/firestore";
import config from "../firebase-web.json" with {type:"json"};
import {recordDispatch} from "../dispatch-write.js";

// Run on the Porci Control server when its confirmed outbox entry is delivered.
export async function publishDispatch(input, password = process.env.DG_MEAT_PUBLISHER_PASSWORD) {
  if (!password) throw Error("Falta el secreto DG_MEAT_PUBLISHER_PASSWORD del emisor.");
  const app = initializeApp(config, "porci-delivery-" + randomUUID());
  try {
    const auth = initializeAuth(app, {persistence:inMemoryPersistence});
    const {user} = await signInWithEmailAndPassword(auth, "porci-dispatch@guerrameathouse.invalid", password);
    const duplicate = await recordDispatch(getFirestore(app), user.uid, input);
    return {idSalida:input.idSalida.toLowerCase(), folio:input.folio, duplicada:duplicate};
  } finally {
    await deleteApp(app);
  }
}
