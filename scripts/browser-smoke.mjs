import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import{mkdir,readFile}from 'node:fs/promises';
import{createServer}from 'node:http';
const engine=process.env.BROWSER==='webkit'?webkit:chromium,engineName=engine.name();
let base=process.env.BASE_URL||'http://localhost:8080/',server=null;
if(engineName==='webkit'){
 const mime={html:'text/html;charset=utf-8',js:'application/javascript',css:'text/css',webmanifest:'application/manifest+json',svg:'image/svg+xml',png:'image/png'};
 server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=u.pathname;if(!path.startsWith('/dist/')){res.writeHead(404).end();return}const file=path.slice(6)||'index.html';if(!/^[A-Za-z0-9._-]+$/.test(file)||file==='.'||file==='..'){res.writeHead(404).end();return}const ext=file.split('.').pop(),data=await readFile('dist/'+file);res.writeHead(200,{'content-type':mime[ext]||'application/octet-stream','cache-control':'no-store'});res.end(data)}catch{res.writeHead(404).end()}});
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));base='http://127.0.0.1:'+server.address().port+'/dist/';
}
async function stopServer(){if(!server)return;const s=server;server=null;await new Promise(ok=>{s.close(ok);s.closeAllConnections()})}
const browser=await engine.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
const password='browser test password 2026';
try{
 await page.goto(base);
 await page.locator('#unlock input').fill(password);
 await page.getByRole('button',{name:'Sblocca / crea archivio'}).click();
 await page.getByRole('heading',{name:'Riepilogo'}).waitFor();
 await page.getByRole('button',{name:'Conti',exact:true}).click();
 await page.locator('input[name=name]').first().fill('Conto test');
 await page.getByRole('button',{name:'Crea conto'}).click();
 await page.getByText('Conto test ·', {exact:false}).first().waitFor();
 await page.getByRole('button',{name:'Movimenti',exact:true}).click();
 await page.locator('select[name=kind]').selectOption('income');
 await page.locator('input[name=amount]').fill('12,50');
 await page.locator('input[name=category]').fill('Test');
 await page.locator('input[name=note]').fill('Movimento offline');
 await page.getByRole('button',{name:'Aggiungi movimento'}).click();
 await page.getByText('Movimento offline',{exact:false}).waitFor();
 await page.getByRole('button',{name:'Importa',exact:true}).click();
 await page.getByRole('heading',{name:'Importazione bancaria'}).waitFor();
 await page.locator('input[type=file]').setInputFiles('test/fixtures/bank.xlsx');
 await page.getByRole('button',{name:'Analizza file'}).click();
 await page.getByText('bank.xlsx · 2 righe',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Valida e visualizza riepilogo'}).click();
 await page.getByText('1 importabili · 0 duplicati · 1 errori',{exact:true}).waitFor();
 page.once('dialog',d=>d.accept());
 await page.getByRole('button',{name:'Conferma importazione'}).click();
 await page.getByText('Importati 1 movimenti.',{exact:true}).waitFor();
 await page.evaluate(()=>navigator.serviceWorker.ready);
 await page.reload();await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
 if(engineName==='webkit'){await page.goto('about:blank');await stopServer();await page.goto(base,{waitUntil:'domcontentloaded'})}else{await context.setOffline(true);await page.reload()}
 await page.locator('#unlock input').fill(password);
 await page.getByRole('button',{name:'Sblocca / crea archivio'}).click();
 await page.getByRole('heading',{name:'Riepilogo'}).waitFor();
 await page.getByRole('button',{name:'Movimenti',exact:true}).click();
 await page.getByText('Movimento offline',{exact:false}).waitFor();
 const plaintext=await page.evaluate(async()=>{const db=await new Promise((ok,no)=>{const r=indexedDB.open('money-manager',2);r.onsuccess=()=>ok(r.result);r.onerror=no});const box=await new Promise(ok=>{const r=db.transaction('vault').objectStore('vault').get('main');r.onsuccess=()=>ok(r.result)});db.close();return JSON.stringify(box).includes('Movimento offline')});
 assert.equal(plaintext,false);
 await page.getByRole('button',{name:'Archivio',exact:true}).click();
 await page.locator('input[name=current]').fill(password);
 await page.locator('input[name=next]').fill('new browser password 2026');
 await page.locator('input[name=repeat]').fill('new browser password 2026');
 await page.getByRole('button',{name:'Cambia passphrase locale'}).click();
 await page.getByText('Passphrase locale aggiornata',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Blocca',exact:true}).click();
 await page.locator('#unlock input').fill(password);
 await page.getByRole('button',{name:'Sblocca / crea archivio'}).click();
 await page.getByText('Impossibile sbloccare:',{exact:false}).waitFor();
 await page.locator('#unlock input').fill('new browser password 2026');
 await page.getByRole('button',{name:'Sblocca / crea archivio'}).click();
 await page.getByRole('heading',{name:'Riepilogo'}).waitFor();
 assert.deepEqual(errors,[]);
 console.log(engineName+': Mobile viewport, encrypted IndexedDB, persistence, offline reload, password rotation OK');
}catch(e){await mkdir('test-results',{recursive:true});await page.screenshot({path:'test-results/browser-'+engineName+'-failure.png',fullPage:true}).catch(()=>{});console.error('Page errors:',errors);throw e}finally{await browser.close();await stopServer()}
