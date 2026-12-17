// Preserve full editing regression coverage on a separate loopback-only fixture.
// The production build never copies this directory or these ungated HTML pages.
import {cp,copyFile,readFile,writeFile,rm} from "node:fs/promises";
const dir=".editor-fixture";
await rm(dir,{recursive:true,force:true});
await cp("dist",dir,{recursive:true});
for(const name of ["family-learning.html","academy-first-year.html","academy-independence.html"])await copyFile(name,dir+"/"+name);
await copyFile("scripts/workspace.template",dir+"/index.html");
import {workspace} from '../scripts/workspace-release.mjs';
const beta=await readFile("dist/beta.html","utf8");
if(!beta.includes('<html data-locked')||!beta.includes('src="beta-assets/access.js?')||beta.includes('id="metrics"'))throw Error("Expected gated release");
await writeFile(dir+"/beta.html",(await workspace('.')).html);
