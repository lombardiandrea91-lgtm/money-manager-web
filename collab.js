import{check,canonical,uuid}from './model.js';
import{validateSnapshot}from './group-share.js';
import{bytes,b64,un64,random,derive,encrypt,decrypt}from './crypto.js';
const FORMAT='mm-collab-signed-v1',PACKAGE='mm-collab-package',RECOVERY='mm-collab-recovery';
const week=7*24*3600000;
const uuidOK=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const fingerprintOK=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const copy=x=>structuredClone(x);
const distinct=a=>new Set(a).size===a.length;
const validTime=n=>Number.isSafeInteger(n)&&n>=0;
const allowedRoles=['owner','member','read-only'];
function publicKey(k){check(k&&k.kty==='EC'&&k.crv==='P-256'&&/^[A-Za-z0-9_-]{43}$/.test(k.x)&&/^[A-Za-z0-9_-]{43}$/.test(k.y),'Chiave pubblica P-256 non valida');return{kty:'EC',crv:'P-256',x:k.x,y:k.y}}
export async function fingerprint(k){const h=await crypto.subtle.digest('SHA-256',bytes(canonical(publicKey(k))));return Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,'0')).join('')}
export function normalizeFingerprint(s){return String(s||'').trim().toLowerCase().replace(/[\s:-]/g,'')}
async function verifyingKey(k){return crypto.subtle.importKey('jwk',{...publicKey(k),ext:true,key_ops:['verify']},{name:'ECDSA',namedCurve:'P-256'},false,['verify'])}
async function signingKey(k){const pub=publicKey(k);check(/^[A-Za-z0-9_-]{43}$/.test(k.d),'Chiave privata non valida');return crypto.subtle.importKey('jwk',{...pub,d:k.d,ext:true,key_ops:['sign']},{name:'ECDSA',namedCurve:'P-256'},false,['sign'])}
function payload(doc){return{format:doc.format,kind:doc.kind,signer:doc.signer,body:doc.body}}
async function sign(kind,body,identity){check(identity&&identity.id===await fingerprint(identity.publicKey),'Identità non valida');const doc={format:FORMAT,kind,signer:identity.id,body};return{...doc,signature:b64(new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},await signingKey(identity.privateKey),bytes(canonical(doc)))))}}
async function verify(doc,key,kind){check(doc&&doc.format===FORMAT&&doc.kind===kind&&doc.body&&doc.signer===await fingerprint(key)&&typeof doc.signature==='string','Documento firmato non valido');const sig=un64(doc.signature);check(sig.length===64,'Firma non valida');check(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},await verifyingKey(key),sig,bytes(canonical(payload(doc)))),'Firma non valida');return doc}
export async function createIdentity(){const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);const pub=publicKey(await crypto.subtle.exportKey('jwk',pair.publicKey)),priv=await crypto.subtle.exportKey('jwk',pair.privateKey);return{id:await fingerprint(pub),publicKey:pub,privateKey:{...pub,d:priv.d}}}
export async function makeJoin(identity,name,now=Date.now()){check(typeof name==='string'&&name.trim()&&name.length<=120&&validTime(now),'Nome o data non validi');return sign('join',{requestId:uuid(),publicKey:identity.publicKey,name:name.trim(),createdAt:now,expiresAt:now+week},identity)}
export async function verifyJoin(doc,now=Date.now(),allowExpired=false){const b=doc?.body;check(b&&uuidOK(b.requestId)&&typeof b.name==='string'&&b.name.trim()&&b.name.length<=120&&validTime(b.createdAt)&&b.expiresAt===b.createdAt+week,'Richiesta invito non valida');await verify(doc,b.publicKey,'join');check(allowExpired||(b.createdAt<=now+300000&&now<=b.expiresAt),'Richiesta invito scaduta o futura');return doc}
function rowsOf(s,t){return s.rows.filter(r=>r.entity===t)}
function group(s){return rowsOf(s,'group')[0]}
function activeMember(s,id){return rowsOf(s,'member').some(r=>r.id===id&&!r.data.archived)}
export function roleOf(state,identity){return state.body.roster.find(r=>r.id===identity.id)?.role||'revoked'}
export function assignedMember(state,identity){return state.body.roster.find(r=>r.id===identity.id)?.member||''}
export async function verifyState(doc){const b=doc?.body;check(b&&uuidOK(b.workspaceId)&&Number.isSafeInteger(b.revision)&&b.revision>=0&&validTime(b.updatedAt)&&Array.isArray(b.roster)&&b.roster.length>=1&&b.roster.length<=1000&&Array.isArray(b.processed)&&b.processed.length<=50000&&distinct(b.processed)&&b.processed.every(uuidOK),'Stato collaborazione non valido');
 await verify(doc,b.ownerKey,'state');const s=validateSnapshot(b.snapshot);const members=new Set(rowsOf(s,'member').map(r=>r.id));check(distinct(b.roster.map(r=>r.id))&&distinct(b.roster.map(r=>r.member)),'Ruoli duplicati');for(const r of b.roster){check(fingerprintOK(r.id)&&r.id===await fingerprint(r.key)&&allowedRoles.includes(r.role)&&members.has(r.member),'Partecipante autorizzato non valido');await verifyingKey(r.key)}const owners=b.roster.filter(r=>r.role==='owner');check(owners.length===1&&owners[0].id===doc.signer,'Amministratore non valido');return doc}
async function ownerState(doc,identity){await verifyState(doc);check(doc.signer===identity.id&&roleOf(doc,identity)==='owner','Solo l’amministratore può autorizzare');return doc.body}
async function nextState(b,identity){check(b.revision<Number.MAX_SAFE_INTEGER,'Revisione esaurita');const doc=await sign('state',{...b,revision:b.revision+1,updatedAt:Date.now()},identity);return verifyState(doc)}
export async function createWorkspace(s,identity,member){s=validateSnapshot(s);check(!group(s).data.archived&&activeMember(s,member),'Seleziona un partecipante attivo del gruppo');const doc=await sign('state',{workspaceId:uuid(),revision:0,ownerKey:identity.publicKey,roster:[{id:identity.id,key:identity.publicKey,member,role:'owner'}],snapshot:s,processed:[],updatedAt:Date.now()},identity);return verifyState(doc)}
export async function authorizeJoin(state,identity,join,role,member,expectedFingerprint,now=Date.now()){
 const b=copy(await ownerState(state,identity));await verifyJoin(join,now);
 check(normalizeFingerprint(expectedFingerprint)===join.signer,'Impronta del destinatario non corrispondente');
 check(['member','read-only'].includes(role)&&!b.roster.some(r=>r.id===join.signer),'Ruolo non valido o identità già autorizzata');
 check(!group(b.snapshot).data.archived,'Gruppo archiviato');
 if(!member){member=uuid();b.snapshot.rows.push({entity:'member',id:member,data:{group:b.snapshot.groupId,name:join.body.name}})}
 check(activeMember(b.snapshot,member)&&!b.roster.some(r=>r.member===member),'Partecipante già associato o non attivo');
 b.roster.push({id:join.signer,key:publicKey(join.body.publicKey),member,role});
 const updated=await nextState(b,identity);
 const invite=await sign('invite',{workspaceId:updated.body.workspaceId,requestId:join.body.requestId,recipient:join.signer,expiresAt:join.body.expiresAt,state:updated},identity);
 return{state:updated,invite}
}
export async function acceptInvite(invite,identity,requests,expectedFingerprint,now=Date.now()){
 const b=invite?.body;check(b&&uuidOK(b.workspaceId)&&uuidOK(b.requestId)&&b.recipient===identity.id&&validTime(b.expiresAt)&&now<=b.expiresAt,'Invito scaduto o destinato a un’altra identità');
 await verifyState(b.state);await verify(invite,b.state.body.ownerKey,'invite');
 check(normalizeFingerprint(expectedFingerprint)===invite.signer,'Impronta amministratore non corrispondente');
 check(b.state.body.workspaceId===b.workspaceId&&['member','read-only'].includes(roleOf(b.state,identity)),'Invito incoerente');
 const request=requests.find(r=>r.body?.requestId===b.requestId&&r.signer===identity.id);check(request,'Richiesta originale mancante');await verifyJoin(request,now);check(request.body.expiresAt===b.expiresAt,'Scadenza incoerente');return b.state
}
export async function acceptState(current,next){await verifyState(current);await verifyState(next);const a=current.body,b=next.body;check(a.workspaceId===b.workspaceId&&current.signer===next.signer&&canonical(a.ownerKey)===canonical(b.ownerKey),'Aggiornamento di un altro gruppo o amministratore');check(b.revision>=a.revision,'Aggiornamento obsoleto (rollback)');if(b.revision===a.revision){check(canonical(a)===canonical(b),'Versioni divergenti alla stessa revisione');return current}return next}
export async function changeRole(state,identity,target,role){const b=copy(await ownerState(state,identity));check(target!==identity.id&&['member','read-only','revoked'].includes(role),'Ruolo non modificabile');const r=b.roster.find(r=>r.id===target);check(r,'Identità non autorizzata');if(role==='revoked')b.roster=b.roster.filter(r=>r.id!==target);else r.role=role;return nextState(b,identity)}
function proposalRow(b,body,roster){const {snapshot:s}=b,g=group(s);check(!g.data.archived&&activeMember(s,roster.member),'Gruppo o partecipante archiviato');const op=body.operation;check(op&&['shared','contribution','cashExpense','settlement'].includes(op.entity)&&op.data&&typeof op.data==='object','Operazione non consentita');const d=op.data;check(d.group===s.groupId&&d.currency===g.data.currency,'Ambito o valuta non validi');
 if(op.entity==='shared'){check(g.data.mode==='split'&&d.payer===roster.member&&Array.isArray(d.shares)&&d.shares.every(x=>activeMember(s,x.member)),'Spesa non autorizzata o partecipante inattivo')}
 if(['contribution','cashExpense'].includes(op.entity))check(g.data.mode==='cash'&&d.member===roster.member,'Operazione di cassa non autorizzata');
 if(op.entity==='settlement')check(g.data.mode==='split'&&d.from===roster.member&&activeMember(s,d.to),'Rimborso non autorizzato');
 const row={entity:op.entity,id:body.proposalId,data:copy(d)};
 validateSnapshot({...s,rows:[...s.rows,row]});return row
}
export async function makeProposal(state,identity,operation){await verifyState(state);const b=state.body,r=b.roster.find(x=>x.id===identity.id);check(r&&['owner','member'].includes(r.role),'Ruolo sola lettura o revocato');const body={workspaceId:b.workspaceId,proposalId:uuid(),baseRevision:b.revision,operation:copy(operation)};proposalRow(b,body,r);return sign('proposal',body,identity)}
export async function verifyProposal(state,proposal){await verifyState(state);const b=state.body,q=proposal?.body,r=b.roster.find(x=>x.id===proposal?.signer);check(r&&['owner','member'].includes(r.role),'Mittente non autorizzato o revocato');await verify(proposal,r.key,'proposal');check(q.workspaceId===b.workspaceId&&uuidOK(q.proposalId)&&Number.isSafeInteger(q.baseRevision)&&q.baseRevision>=0&&q.baseRevision<=b.revision,'Proposta per altro gruppo o revisione futura');check(!b.processed.includes(q.proposalId),'Proposta già approvata');return proposalRow(b,q,r)}
export async function approveProposal(state,identity,proposal){const b=copy(await ownerState(state,identity)),row=await verifyProposal(state,proposal);b.snapshot.rows.push(row);b.processed.push(proposal.body.proposalId);return nextState(b,identity)}
async function seal(value,secret,format){check(typeof secret==='string'&&secret.length>=16,'Passphrase separata di almeno 16 caratteri');const salt=random(16);return JSON.stringify({format,v:1,salt:b64(salt),...await encrypt(value,await derive(secret,salt),format+'-v1')})}
async function open(raw,secret,format){check(typeof raw==='string'&&raw.length<=50000000&&typeof secret==='string'&&secret.length>=16,'Pacchetto non valido');const x=JSON.parse(raw);check(x.format===format&&x.v===1&&un64(x.salt).length===16,'Formato pacchetto non valido');return decrypt(x,await derive(secret,un64(x.salt)),format+'-v1')}
export function sealPackage(doc,secret){check(['invite','state','proposal'].includes(doc?.kind),'Documento non condivisibile');return seal(doc,secret,PACKAGE)}
export function openPackage(raw,secret){return open(raw,secret,PACKAGE)}
export async function exportRecovery(local,secret){check(local?.identity&&Array.isArray(local.workspaces),'Identità mancante');return seal({identity:local.identity,workspaces:local.workspaces},secret,RECOVERY)}
export async function importRecovery(raw,secret){const v=await open(raw,secret,RECOVERY);check(v?.identity&&Array.isArray(v.workspaces)&&v.workspaces.length<=1000,'Backup identità non valido');const i=v.identity;check(i.id===await fingerprint(i.publicKey),'Impronta identità non valida');await verify(await sign('recovery-check',{nonce:uuid()},i),i.publicKey,'recovery-check');for(const w of v.workspaces)await verifyState(w);check(distinct(v.workspaces.map(w=>w.body.workspaceId)),'Gruppi duplicati');return{identity:i,workspaces:v.workspaces,pending:[]}}
