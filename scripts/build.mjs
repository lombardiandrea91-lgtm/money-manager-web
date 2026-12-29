import{mkdir,rm,copyFile,writeFile,readFile}from 'node:fs/promises';
import{createHash}from 'node:crypto';
const assets=['index.html','style.css','app.js','config.js','group-share.js','collab.js','collab-sync.js','native-peer.js','model.js','crypto.js','vault.js','android.js','sync.js','csv.js','bank.js','xlsx.js','sw.js','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png'];
const client=process.env.GOOGLE_OAUTH_CLIENT_ID||'';
if(client&&!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(client))throw Error('GOOGLE_OAUTH_CLIENT_ID non valido');
await rm('dist',{recursive:true,force:true});await mkdir('dist');
for(const file of assets)await copyFile(file,'dist/'+file);
if(client){const file='dist/config.js',s=await readFile(file,'utf8');await writeFile(file,s.replace("googleClientId:''",'googleClientId:'+JSON.stringify(client)))}
const revision=createHash('sha256');for(const file of assets){revision.update(file+'\0');revision.update(await readFile('dist/'+file))}const release=revision.digest('hex').slice(0,24),worker=await readFile('dist/sw.js','utf8');if(!worker.includes('source-v13'))throw Error('Marker versione service worker mancante');await writeFile('dist/sw.js',worker.replace('source-v13','release-'+release));
const hashes=[];for(const file of assets){const hash=createHash('sha256').update(await readFile('dist/'+file)).digest('hex');hashes.push(hash+'  '+file)}
await writeFile('dist/.nojekyll','');await writeFile('dist/SHA256SUMS',hashes.join('\n')+'\n');
console.log('Static release: '+assets.length+' assets, no user data');
