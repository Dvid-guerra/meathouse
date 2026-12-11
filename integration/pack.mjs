import {mkdtemp, mkdir, readFile, copyFile, writeFile, rm} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

const outputDir=fileURLToPath(new URL("./",import.meta.url));
const root=fileURLToPath(new URL("../",import.meta.url));
const staging=await mkdtemp(join(tmpdir(),"dg-recepciones-"));
try {
  const {dependencies}=JSON.parse(await readFile(join(root,"package.json"),"utf8"));
  await mkdir(join(staging,"integration"));
  for(const path of ["integration/publish-dispatch.mjs","dispatch-write.js","dispatch.js","firebase-web.json"]) {
    await copyFile(join(root,path),join(staging,path));
  }
  const pkg={name:"don-guerra-recepciones",version:"1.0.0",private:true,type:"module",
    exports:"./integration/publish-dispatch.mjs", engines:{node:">=22.12.0"},dependencies:{firebase:dependencies.firebase}};
  await writeFile(join(staging,"package.json"),JSON.stringify(pkg,null,2));
  const npm=spawnSync(process.execPath,[process.env.npm_execpath,"pack","--offline","--ignore-scripts",
    "--pack-destination",outputDir],{cwd:staging,stdio:"inherit"});
  if(npm.status!==0)throw Error("No se generó el paquete de recepción.");
} finally {
  await rm(staging,{recursive:true,force:true});
}
