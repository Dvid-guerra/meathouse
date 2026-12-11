import {doc, runTransaction, serverTimestamp} from "firebase/firestore";
import {alreadyImported, readDispatch} from "./dispatch.js";

// The upload form and the farm publisher must reserve exactly the same two keys.
export function recordDispatch(db, operator, input, source = null) {
  const dispatch = readDispatch(input);
  const receipt = doc(db, "dispatches", dispatch.idSalida);
  const folio = doc(db, "dispatchFolios", dispatch.folio);
  return runTransaction(db, async tx => {
    const [stored, owner] = await Promise.all([tx.get(receipt), tx.get(folio)]);
    if (alreadyImported(dispatch, stored.data(), owner.data()?.idSalida)) {
      if (source && source.farmUpdatedAt > (stored.data().farmUpdatedAt ?? -1)) tx.update(receipt,source);
      return true;
    }
    tx.set(receipt, {...dispatch, ...source, importedAt:serverTimestamp(), operator});
    tx.set(folio, {idSalida:dispatch.idSalida});
    return false;
  });
}
