/* Tic Tap Due sign-in helper (Nov 28). Talks only to this site's own Netlify Identity and functions.
   Keeps the sign-in in this browser (localStorage) and refreshes it when it runs out. No passwords are stored. */
(function(){
const ID='/.netlify/identity',K='ttd.auth.v1';
const get=()=>{try{return JSON.parse(localStorage.getItem(K)||'null')}catch(_){return null}};
const put=v=>{try{v?localStorage.setItem(K,JSON.stringify(v)):localStorage.removeItem(K)}catch(_){}};
const keep=t=>{put({at:t.access_token,rt:t.refresh_token,exp:Date.now()+(t.expires_in||3600)*1000-60e3});return true};
async function post(path,body,form){const r=await fetch(ID+path,{method:'POST',headers:{'Content-Type':form?'application/x-www-form-urlencoded':'application/json'},body:form?new URLSearchParams(body).toString():JSON.stringify(body)});
 let j={};try{j=await r.json()}catch(_){}if(!r.ok){const e=new Error(j.error_description||j.msg||j.error||('error '+r.status));e.status=r.status;throw e}return j}
async function token(){const s=get();if(!s)return null;if(Date.now()<s.exp)return s.at;
 try{return keep(await post('/token',{grant_type:'refresh_token',refresh_token:s.rt},true))&&get().at}catch(_){put(null);return null}}
window.TTDAuth={
 signedIn:()=>!!get(),
 signIn:async(email,pw)=>keep(await post('/token',{grant_type:'password',username:email,password:pw},true)),
 acceptInvite:async(tok,pw)=>keep(await post('/verify',{type:'signup',token:tok,password:pw})),
 recover:async(email)=>post('/recover',{email}),
 useRecovery:async(tok)=>keep(await post('/verify',{type:'recovery',token:tok})),
 setPassword:async(pw)=>{const t=await token();const r=await fetch(ID+'/user',{method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({password:pw})});if(!r.ok)throw new Error('Could not save the new password.');return true},
 signOut:async()=>{const t=await token();put(null);if(t)try{await fetch(ID+'/logout',{method:'POST',headers:{Authorization:'Bearer '+t}})}catch(_){}},
 fn:async(name,body)=>{const t=await token();if(!t){const e=new Error('signed out');e.status=401;throw e}
  const r=await fetch('/.netlify/functions/'+name,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify(body||{})});
  let j={};try{j=await r.json()}catch(_){}if(!r.ok){const e=new Error(j.error||('error '+r.status));e.status=r.status;throw e}return j}
};
})();
