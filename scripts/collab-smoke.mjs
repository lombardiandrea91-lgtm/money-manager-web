import{chromium}from 'playwright';import assert from 'node:assert/strict';import{mkdtemp,mkdir,readFile,rm}from 'node:fs/promises';import{tmpdir}from 'node:os';import{join}from 'node:path';
const base=process.env.BASE_URL||'http://localhost:8080/',dir=await mkdtemp(join(tmpdir(),'mm-collab-')),browser=await chromium.launch(),errors=[];
const adminContext=await browser.newContext({acceptDownloads:true}),memberContext=await browser.newContext({acceptDownloads:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true}),a=await adminContext.newPage(),b=await memberContext.newPage();
for(const p of [a,b])p.on('pageerror',e=>errors.push(e.message));
const password='browser collaboration local 2026',secret='browser group secret 2026';
const button=(p,n)=>p.getByRole('button',{name:n,exact:true});
const form=(p,n)=>p.locator('form').filter({has:button(p,n)});
async function submit(p,n){await button(p,n).click()}
async function fill(p,submitName,name,value){await form(p,submitName).locator('[name='+name+']').fill(value)}
async function file(p,submitName,path){await form(p,submitName).locator('input[type=file]').setInputFiles(path)}
async function download(p,n,name){const promise=p.waitForEvent('download');await submit(p,n);const d=await promise,path=join(dir,name);await d.saveAs(path);return path}
async function status(p,text){await p.locator('#status').filter({hasText:text}).waitFor()}
async function login(p){await p.goto(base);await p.locator('#unlock input').fill(password);await submit(p,'Sblocca / crea archivio');await p.getByRole('heading',{name:'Riepilogo'}).waitFor()}
async function identity(p){await submit(p,'Collaborazione');await submit(p,'Crea identità di collaborazione');await status(p,'Identità creata');const t=await p.getByText(/^Impronta SHA-256: /).textContent();return t.split(': ')[1]}
try{
 await login(a);await login(b);
 await submit(a,'Gruppi');await fill(a,'Crea gruppo','name','Vacanza');await submit(a,'Crea gruppo');await a.getByRole('heading',{name:'Vacanza · EUR'}).waitFor();
 for(const n of ['Admin','Amico']){await fill(a,'Aggiungi partecipante','name',n);await submit(a,'Aggiungi partecipante');await a.locator('li span').filter({hasText:new RegExp('^'+n+'}
 const adminFP=await identity(a),memberFP=await identity(b);
 await submit(a,'Crea spazio firmato');await a.getByRole('heading',{name:'Vacanza · Amministratore · rev. 0'}).waitFor();
 await fill(b,'Scarica richiesta firmata','name','Amico');const req=await download(b,'Scarica richiesta firmata','request.mmjoin');
 await file(a,'Autorizza e scarica invito',req);await fill(a,'Autorizza e scarica invito','fingerprint',memberFP);await form(a,'Autorizza e scarica invito').locator('[name=member]').selectOption({label:'Amico'});await fill(a,'Autorizza e scarica invito','secret',secret);
 const invite=await download(a,'Autorizza e scarica invito','invite.mmcollab');await a.getByRole('heading',{name:'Vacanza · Amministratore · rev. 1'}).waitFor();
 await file(b,'Accetta invito',invite);await fill(b,'Accetta invito','fingerprint',adminFP);await fill(b,'Accetta invito','secret',secret);await submit(b,'Accetta invito');await b.getByRole('heading',{name:'Vacanza · Membro · rev. 1'}).waitFor();
 await fill(b,'Scarica proposta firmata','amount','10');await fill(b,'Scarica proposta firmata','note','Cena collaborazione');await fill(b,'Scarica proposta firmata','secret',secret);
 const proposal=await download(b,'Scarica proposta firmata','proposal.mmcollab');assert.ok(!(await readFile(proposal,'utf8')).includes('Cena collaborazione'));
 await file(a,'Verifica proposta',proposal);await fill(a,'Verifica proposta','secret',secret);a.once('dialog',d=>d.accept());await submit(a,'Verifica proposta');await a.getByRole('heading',{name:'Vacanza · Amministratore · rev. 2'}).waitFor();
 await fill(a,'Esporta aggiornamento firmato','secret',secret);const state=await download(a,'Esporta aggiornamento firmato','state.mmcollab');
 await file(b,'Importa aggiornamento',state);await fill(b,'Importa aggiornamento','secret',secret);await submit(b,'Importa aggiornamento');await b.getByRole('heading',{name:'Vacanza · Membro · rev. 2'}).waitFor();await b.getByText('Cena collaborazione',{exact:false}).waitFor();
 await submit(b,'Blocca');await b.locator('#unlock input').fill(password);await submit(b,'Sblocca / crea archivio');await b.getByRole('heading',{name:'Riepilogo'}).waitFor();await submit(b,'Collaborazione');await b.getByRole('heading',{name:'Vacanza · Membro · rev. 2'}).waitFor();await b.getByText('Cena collaborazione',{exact:false}).waitFor();
 await submit(a,'Gruppi');await a.getByRole('heading',{name:'Vacanza · EUR'}).waitFor();assert.equal(await a.getByText('Cena collaborazione',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);console.log('Signed group UI: separate browser profiles, invitation, proposal approval, update and local persistence OK');
}catch(e){await mkdir('test-results',{recursive:true});await a.screenshot({path:'test-results/collab-admin.png',fullPage:true}).catch(()=>{});await b.screenshot({path:'test-results/collab-member.png',fullPage:true}).catch(()=>{});console.error('Page errors:',errors);throw e}finally{await browser.close();await rm(dir,{recursive:true,force:true})}
)}).waitFor()}
 const adminFP=await identity(a),memberFP=await identity(b);
 await submit(a,'Crea spazio firmato');await a.getByRole('heading',{name:'Vacanza · Amministratore · rev. 0'}).waitFor();
 await fill(b,'Scarica richiesta firmata','name','Amico');const req=await download(b,'Scarica richiesta firmata','request.mmjoin');
 await file(a,'Autorizza e scarica invito',req);await fill(a,'Autorizza e scarica invito','fingerprint',memberFP);await form(a,'Autorizza e scarica invito').locator('[name=member]').selectOption({label:'Amico'});await fill(a,'Autorizza e scarica invito','secret',secret);
 const invite=await download(a,'Autorizza e scarica invito','invite.mmcollab');await a.getByRole('heading',{name:'Vacanza · Amministratore · rev. 1'}).waitFor();
 await file(b,'Accetta invito',invite);await fill(b,'Accetta invito','fingerprint',adminFP);await fill(b,'Accetta invito','secret',secret);await submit(b,'Accetta invito');await b.getByRole('heading',{name:'Vacanza · Membro · rev. 1'}).waitFor();
 await fill(b,'Scarica proposta firmata','amount','10');await fill(b,'Scarica proposta firmata','note','Cena collaborazione');await fill(b,'Scarica proposta firmata','secret',secret);
 const proposal=await download(b,'Scarica proposta firmata','proposal.mmcollab');assert.ok(!(await readFile(proposal,'utf8')).includes('Cena collaborazione'));
 await file(a,'Verifica proposta',proposal);await fill(a,'Verifica proposta','secret',secret);a.once('dialog',d=>d.accept());await submit(a,'Verifica proposta');await a.getByRole('heading',{name:'Vacanza · Amministratore · rev. 2'}).waitFor();
 await fill(a,'Esporta aggiornamento firmato','secret',secret);const state=await download(a,'Esporta aggiornamento firmato','state.mmcollab');
 await file(b,'Importa aggiornamento',state);await fill(b,'Importa aggiornamento','secret',secret);await submit(b,'Importa aggiornamento');await b.getByRole('heading',{name:'Vacanza · Membro · rev. 2'}).waitFor();await b.getByText('Cena collaborazione',{exact:false}).waitFor();
 await submit(b,'Blocca');await b.locator('#unlock input').fill(password);await submit(b,'Sblocca / crea archivio');await b.getByRole('heading',{name:'Riepilogo'}).waitFor();await submit(b,'Collaborazione');await b.getByRole('heading',{name:'Vacanza · Membro · rev. 2'}).waitFor();await b.getByText('Cena collaborazione',{exact:false}).waitFor();
 await submit(a,'Gruppi');await a.getByRole('heading',{name:'Vacanza · EUR'}).waitFor();assert.equal(await a.getByText('Cena collaborazione',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);console.log('Signed group UI: separate browser profiles, invitation, proposal approval, update and local persistence OK');
}catch(e){await mkdir('test-results',{recursive:true});await a.screenshot({path:'test-results/collab-admin.png',fullPage:true}).catch(()=>{});await b.screenshot({path:'test-results/collab-member.png',fullPage:true}).catch(()=>{});console.error('Page errors:',errors);throw e}finally{await browser.close();await rm(dir,{recursive:true,force:true})}
