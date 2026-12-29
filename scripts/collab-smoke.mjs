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
async function download(p,n,name){await submit(p,n);const link=p.getByRole('link',{name:/^Scarica file pronto:/});await link.waitFor();const [d]=await Promise.all([p.waitForEvent('download'),link.click()]);const path=join(dir,name);await d.saveAs(path);await link.waitFor({state:'hidden'});return path}
async function status(p,text){await p.locator('#status').filter({hasText:text}).waitFor()}
async function login(p){await p.goto(base);await p.locator('#unlock input').fill(password);await submit(p,'Sblocca / crea archivio');await p.getByRole('heading',{name:'Riepilogo'}).waitFor()}
async function identity(p){await submit(p,'Collaborazione');await submit(p,'Crea identità di collaborazione');await status(p,'Identità creata');const t=await p.getByText(/^Impronta SHA-256: /).textContent();return t.split(': ')[1]}
try{
 await login(a);await login(b);
 await submit(a,'Gruppi');await fill(a,'Crea gruppo','name','Vacanza');await submit(a,'Crea gruppo');await a.getByRole('heading',{name:'Vacanza · EUR'}).waitFor();
 for(const n of ['Admin','Amico']){await fill(a,'Aggiungi partecipante','name',n);await submit(a,'Aggiungi partecipante');await a.locator('li span').filter({hasText:new RegExp('^'+n+'$')}).waitFor()}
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

 const cloud=new Map(),cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET,PUT,PROPFIND,OPTIONS','access-control-allow-headers':'authorization,content-type,depth,if-none-match'};
 for(const ctx of [adminContext,memberContext])await ctx.route('https://group.example.test/**',async route=>{
  const req=route.request(),method=req.method(),name=decodeURIComponent(new URL(req.url()).pathname.split('/').pop());
  if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
  if(method==='PROPFIND')return route.fulfill({status:207,headers:{...cors,'content-type':'application/xml'},body:'<d:multistatus xmlns:d="DAV:">'+[...cloud.keys()].map((n,i)=>'<d:response><d:href>/group/'+encodeURIComponent(n)+'</d:href><d:propstat><d:prop><d:getetag>v'+i+'</d:getetag></d:prop></d:propstat></d:response>').join('')+'</d:multistatus>'});
  if(method==='PUT'){assert.equal(req.headers()['if-none-match'],'*');if(cloud.has(name))return route.fulfill({status:412,headers:cors});cloud.set(name,req.postData());return route.fulfill({status:201,headers:cors})}
  if(method==='GET')return route.fulfill({status:cloud.has(name)?200:404,headers:cors,body:cloud.get(name)||''});throw Error(method)
 });
 async function until(pred){for(let i=0;i<200;i++){if(pred())return;await new Promise(r=>setTimeout(r,100))}throw Error('Cloud operation not observed')}
 for(const p of [a,b]){for(const [k,v] of Object.entries({url:'https://group.example.test/group/',user:'test',token:'test-password',secret}))await fill(p,'Connetti sync gruppo',k,v);p.once('dialog',d=>d.accept());await submit(p,'Connetti sync gruppo');await status(p,'Sync gruppo: revisione 2')}
 await fill(b,'Invia proposta al gruppo','amount','12');await fill(b,'Invia proposta al gruppo','note','Cena cloud automatica');await submit(b,'Invia proposta al gruppo');await until(()=>[...cloud.keys()].some(n=>n.includes('-p-')));
 await submit(a,'Sincronizza gruppo ora');await button(a,'Approva proposta cloud').waitFor();a.once('dialog',d=>d.accept());await submit(a,'Approva proposta cloud');await until(()=>[...cloud.keys()].some(n=>n.endsWith('-s-3.mm-event')));
 await submit(b,'Sincronizza gruppo ora');await b.getByRole('heading',{name:'Vacanza · Membro · rev. 3'}).waitFor();await b.getByText('Cena cloud automatica',{exact:false}).waitFor();for(const payload of cloud.values())assert.ok(!payload.includes('Cena cloud automatica'));
 console.log('Automatic group UI: shared WebDAV simulation, outbox, approval, encrypted revision convergence OK');
 await submit(a,'Gruppi');await a.getByRole('heading',{name:'Vacanza · EUR'}).waitFor();assert.equal(await a.getByText('Cena collaborazione',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);console.log('Signed group UI: separate browser profiles, invitation, proposal approval, update and local persistence OK');
}catch(e){await mkdir('test-results',{recursive:true});await a.screenshot({path:'test-results/collab-admin.png',fullPage:true}).catch(()=>{});await b.screenshot({path:'test-results/collab-member.png',fullPage:true}).catch(()=>{});console.error('Page errors:',errors,'Admin status:',await a.locator('#status').textContent().catch(()=>''),'Member status:',await b.locator('#status').textContent().catch(()=>''));throw e}finally{await browser.close();await rm(dir,{recursive:true,force:true})}
