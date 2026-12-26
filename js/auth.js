import config from './config.js';
import {KEYS,readJSON,writeJSON,removeKey} from './storage.js';

/* Adapter boundary: local demo profiles or official Firebase Auth. No password is saved in plaintext. */
const auth = (() => {
  const KEY=KEYS.session, ACCOUNTS=KEYS.accounts;
  let firebase, current=null;

  function persist(user,remember){ removeKey(KEY);removeKey(KEY,'session');writeJSON(KEY,user,remember?'local':'session');current=user;return user; }
  async function sdk(){
    if(firebase)return firebase;
    const authConfig=config.auth;
    if(authConfig.provider!=='firebase'||!authConfig.firebase?.apiKey)throw Error('Firebase configuration is incomplete. Use Guest or configure Firebase.');
    const [app,auth]=await Promise.all([import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js')]);
    firebase={...auth,instance:auth.getAuth(app.initializeApp(authConfig.firebase))};return firebase;
  }
  const profile=u=>({id:u.uid,name:u.displayName||u.email?.split('@')[0]||'Student',email:u.email||'',provider:'firebase'});
  async function init(){
    const remembered=readJSON(KEY)||readJSON(KEY,'session');
    if(remembered?.provider==='guest'&&remembered.id==='guest'){current=remembered;return current;}
    if(config.auth.provider==='firebase'){
      const a=await sdk();await a.instance.authStateReady();current=a.instance.currentUser?profile(a.instance.currentUser):null;return current;
    }
    const candidate=readJSON(KEY)||readJSON(KEY,'session');
    // A Firebase session can only be restored by the Firebase SDK, never a stale demo record.
    if(candidate?.provider==='guest'&&candidate.id==='guest')current=candidate;
    else if(candidate?.provider==='demo'){
      const accounts=readJSON(ACCOUNTS)||[];const account=accounts.find(a=>a.id===candidate.id);
      if(account)current={id:account.id,name:account.name,email:account.identity,provider:'demo'};
    }
    return current;
  }
  async function verifier(password,salt){
    if(!crypto.subtle)throw Error('Local password profiles need HTTPS or localhost. You can continue as Guest.');
    const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
    const bytes=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode(salt),iterations:100000},key,256);
    return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function credentials({identity,password,name,signup,remember}){
    identity=identity.trim().toLowerCase();
    if(!identity||identity.length<3||identity.length>120)throw Error('Enter your student ID or a valid email address.');
    if(identity.includes('@')&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity))throw Error('Enter a valid email address.');
    if(password.length<8)throw Error('Use at least 8 characters for the password.');
    if(config.auth.provider==='firebase'){
      if(!identity.includes('@'))throw Error('Configured Firebase sign-in requires your email address.');
      const a=await sdk();await a.setPersistence(a.instance,remember?a.browserLocalPersistence:a.browserSessionPersistence);
      const result=await (signup?a.createUserWithEmailAndPassword:a.signInWithEmailAndPassword)(a.instance,identity,password);
      if(signup&&name)await a.updateProfile(result.user,{displayName:name.trim().slice(0,80)});
      current=profile(result.user);return current;
    }
    const accounts=readJSON(ACCOUNTS)||[];let account=accounts.find(a=>a.identity===identity);
    if(signup){
      if(account)throw Error('This browser profile exists. Switch to Log in.');
      const salt=crypto.randomUUID();account={id:crypto.randomUUID(),identity,name:(name.trim()||identity).slice(0,80),salt,verifier:await verifier(password,salt)};
      accounts.push(account);writeJSON(ACCOUNTS,accounts);
    }else if(!account||await verifier(password,account.salt)!==account.verifier)throw Error('ID/email or password does not match a profile on this browser.');
    return persist({id:account.id,name:account.name,email:identity,provider:'demo'},remember);
  }
  async function google(remember){
    if(config.auth.provider!=='firebase')return guest(remember);
    const a=await sdk();await a.setPersistence(a.instance,remember?a.browserLocalPersistence:a.browserSessionPersistence);
    const provider=new a.GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
    current=profile((await a.signInWithPopup(a.instance,provider)).user);return current;
  }
  function guest(remember=false){return persist({id:'guest',name:'Guest student',email:'',provider:'guest'},remember)}
  async function logout(){if(firebase)await firebase.signOut(firebase.instance);removeKey(KEY);removeKey(KEY,'session');current=null}
  return {init,credentials,google,guest,logout,get current(){return current}};
})();

export default auth;
