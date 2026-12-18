import {createServer} from "node:http";
import {copyFile, mkdir, readFile} from "node:fs/promises";
import {dirname, extname, join} from "node:path";
import {fileURLToPath} from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const publicFiles = ["index.html","app.js","orders.js","store.js","views.js","barcode.js","cloud.js","dispatch.js","dispatch-write.js",
  "monthly.js","firebase-web.json","styles.css","assets/cortes.jpg","assets/don-guerra.png"];
const routes = new Map(publicFiles.map(name=>[name,name]));
for (const product of ["app","auth","firestore"]) {
  routes.set("vendor/firebase-"+product+".js","node_modules/firebase/firebase-"+product+".js");
}
const types = {".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",
  ".js":"text/javascript; charset=utf-8",".json":"application/json",".jpg":"image/jpeg",".png":"image/png"};
if (process.argv.includes("--build")) {
  for(const [name,source] of routes) {
    const dest = join(root,"dist",name);
    await mkdir(dirname(dest),{recursive:true});
    await copyFile(join(root,source),dest);
  }
  console.log("Aplicación lista en dist/");
} else {
  const server = createServer(async (req,res)=>{
    const path=req.url.split("?")[0];
    const source=routes.get(path==="/"?"index.html":path.slice(1));
    if(!source){res.writeHead(404).end();return}
    try {
      const body=await readFile(join(root,source));
      res.writeHead(200,{"Content-Type":types[extname(source)],"Cache-Control":"no-cache"}).end(body);
    } catch {res.writeHead(500).end("No se pudo leer el archivo. Revisa la instalación con npm install.")}
  });
  server.on("error",error=>{console.error(error.message);process.exitCode=1});
  server.listen(Number(process.env.PORT||3000),"127.0.0.1",()=>{
    console.log("Don Guerra Meat House · http://127.0.0.1:"+server.address().port);
  });
}


