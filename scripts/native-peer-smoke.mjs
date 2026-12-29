import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {mkdir} from 'node:fs/promises';
const server=spawn('python3',['native-bridge/tests/web_fixture_server.py'],{stdio:['ignore','pipe','inherit']});
const lines=createInterface({input:server.stdout});let browser,page;
try{
 const base=await Promise.race([once(lines,'line').then(([s])=>s),once(server,'exit').then(()=>{throw Error('Fixture stopped')}),new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('Fixture startup timeout')),15000);t.unref()})]);
 browser=await chromium.launch();page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const button=n=>page.getByRole('button',{name:n,exact:true}),click=n=>button(n).click(),status=t=>page.locator('#status').filter({hasText:t}).waitFor(),form=n=>page.locator('form').filter({has:button(n)});
 await page.goto(base);await page.locator('#unlock input').fill('native browser test password');await click('Sblocca / crea archivio');await page.getByRole('heading',{name:'Riepilogo'}).waitFor();
 await click('Movimenti');const f=form('Aggiungi movimento');await f.locator('[name=amount]').fill('8');await f.locator('[name=category]').fill('Test');await f.locator('[name=note]').fill('Nuovo dal web');await click('Aggiungi movimento');await page.getByText('Nuovo dal web',{exact:false}).waitFor();
 await click('Archivio');page.once('dialog',d=>d.accept());await click('Connetti Android in ricezione');await status('P2P Android: 1 eventi verificati dal bridge, 1 aggiunti');
 await click('Disconnetti Android');page.once('dialog',d=>d.accept());await click('Connetti Android bidirezionale');await status('P2P Android: 2 eventi verificati dal bridge, 1 aggiunti');
 await click('Sincronizza Android ora');await status('P2P Android: 2 eventi verificati dal bridge, 0 aggiunti');
 await click('Movimenti');assert.equal(await page.getByText('Nuovo dal web',{exact:false}).count(),1);assert.deepEqual(errors,[]);console.log('Native loopback UI: encrypted pull, push, repeat without duplicates OK');
}catch(e){console.error('Native status:',await page?.locator('#status').textContent().catch(()=>''));await mkdir('test-results',{recursive:true});await page?.screenshot({path:'test-results/native-peer.png',fullPage:true}).catch(()=>{});throw e}finally{await browser?.close();lines.close();server.kill()}
