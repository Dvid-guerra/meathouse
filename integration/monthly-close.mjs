import {createRequire} from "node:module";
import {join} from "node:path";
import {dateKey} from "../store.js";
import {monthlyReport, shiftMonth} from "../monthly.js";

// Use the same Firebase CLI login as deployments on the shop's Windows machine.
const cli = createRequire(join(process.env.APPDATA,"npm","node_modules","firebase-tools","package.json"));
const auth = cli("./lib/auth");
const project = "guerrameathouse";
const options = {project};
auth.setActiveAccount(options, auth.selectAccount(undefined,process.cwd()));
await cli("./lib/requireAuth").requireAuth(options);
const {Client} = cli("./lib/apiv2");
const api = new Client({urlPrefix:"https://firestore.googleapis.com",apiVersion:"v1"});
const root = "/projects/"+project+"/databases/(default)/documents";
const now = new Date();
const current = dateKey(now).slice(0,7);
const preview = process.argv.includes("--preview");

function unpack(v) {
  if (v.mapValue) return fields(v.mapValue.fields);
  if (v.arrayValue) return (v.arrayValue.values || []).map(unpack);
  if ("integerValue" in v) return Number(v.integerValue);
  if ("nullValue" in v) return null;
  return Object.values(v)[0];
}
function fields(values = {}) {
  return Object.fromEntries(Object.entries(values).map(([k,v])=>[k,unpack(v)]));
}
async function rows(collectionId, readTime) {
  const res = await api.post(root+":runQuery",{structuredQuery:{from:[{collectionId}]},readTime});
  return res.body.filter(r=>r.document).map(({document})=>({...fields(document.fields), id:document.name.split("/").pop()}));
}
async function run(month) {
  if (!preview) {
    const check = await api.get(root+"/monthlyAudits/"+month,{resolveOnHTTPError:true});
    if (check.status === 200) return;
    if (check.status !== 404) throw Error("No se pudo consultar el cierre de "+month+" ("+check.status+").");
  }
  const boundary = new Date(shiftMonth(month,1)+"-01T00:00:00-06:00").valueOf() - 1;
  const exact = !preview && now.valueOf() - boundary < 55*60000;
  const readTime = new Date(exact ? boundary : now.valueOf()-2000).toISOString();
  const [packs,sales,dispatches,intakes,voids] = await Promise.all(["packages","sales","dispatches","intakes","saleVoids"].map(name=>rows(name,readTime)));
  const report = monthlyReport({packs,sales,dispatches,intakes,voids}, month, dateKey(now));
  console.log(month, "·",report.tickets,"cobros · Q",report.revenue.toFixed(2),"·",report.lots.length,"folios con actividad");
  if (preview) return;
  const payload = {fields:{report:{stringValue:JSON.stringify(report)}, readTime:{timestampValue:readTime},
    reconstructed:{booleanValue:!exact}, generatedAt:{timestampValue:now.toISOString()}}};
  const saved = await api.post(root+"/monthlyAudits?documentId="+month,payload,{resolveOnHTTPError:true});
  if (saved.status !== 200 && saved.status !== 409) throw Error("Error al archivar "+month+" ("+saved.status+").");
  const stored = (await api.get(root+"/monthlyAudits/"+month)).body;
  if (JSON.parse(stored.fields.report.stringValue).month !== month) throw Error("El período archivado no coincide.");
  console.log("Cierre disponible en Firestore:",month);
}
if (preview) await run(current);
else for (let month="2026-12"; month<current; month=shiftMonth(month,1)) await run(month);
