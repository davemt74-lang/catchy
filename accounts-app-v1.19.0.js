import {AccountClient} from './account-api-v1.19.0.js';
import {announceAccountChange} from './account-context-v1.19.0.js';
import {workspaceMenuMarkup,initWorkspaceMenu} from './workspace-menu-v1.19.0.js';

const $=id=>document.getElementById(id),api=new AccountClient(),version=document.documentElement.dataset.accountsVersion;
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const field=(label,name,type='text',extra='')=>`<label>${label}<input name="${name}" type="${type}" ${extra}></label>`;
const date=value=>new Date(Number(value)*1000).toLocaleString();
const roles=user=>user?.roles||[];
let session=null,section='profile',busy=false,pending=null,queuedLink=null,notice='',adminPage=1,adminQuery='';
function readIncomingLink(){
  const fragment=new URLSearchParams(location.hash.slice(1));let link=null;
  for(const kind of ['verify','reset','invite'])if(fragment.has(kind)){link={kind,token:fragment.get(kind)};break;}
  if(location.hash)history.replaceState(null,'',location.pathname+location.search);return link;
}
pending=readIncomingLink();
try{notice=sessionStorage.getItem('vision-lab-account-notice')||'';sessionStorage.removeItem('vision-lab-account-notice');}catch{}
$('account-navigation').innerHTML=workspaceMenuMarkup({version,workspace:'accounts'});
initWorkspaceMenu({element:$('account-navigation').firstElementChild});
function message(text='',type=''){const status=$('account-status');status.textContent=text;status.className=`account-message ${type}`;}
function updateIdentity(){
  const user=session?.user;$('account-identity').textContent=user?user.name:'Guest';
  document.querySelector('[data-section="admin"]').hidden=!roles(user).includes('admin');
  for(const button of document.querySelectorAll('[data-section]'))button.setAttribute('aria-current',button.dataset.section===section?'page':'false');
}
function bindForm(id,fn){$(id)?.addEventListener('submit',event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget));run(()=>fn(data,event.currentTarget));});}
function bind(id,fn){$(id)?.addEventListener('click',()=>run(fn));}
async function run(fn){
  if(busy)return;busy=true;message('Working…');const disabled=[...document.querySelectorAll('button[type=submit],button[data-write]')].filter(control=>!control.disabled);for(const control of disabled)control.disabled=true;
  try{await fn();if($('account-status').textContent==='Working…')message('Saved.','success');}
  catch(error){message(error.message,'error');if(error.status===401){session=await api.refresh().catch(()=>null);await render();message(error.message,'error');}}
  finally{busy=false;for(const control of disabled)if(control.isConnected)control.disabled=false;drainIncomingLink();}
}
function drainIncomingLink(){if(!busy&&session&&queuedLink){pending=queuedLink;queuedLink=null;run(async()=>{await render();message('');});}}
async function post(action,data={}){const result=await api.request(action,data);session=result.session;updateIdentity();return result;}
function reloadAccount(text){
  try{sessionStorage.setItem('vision-lab-account-notice',text);}catch{}
  announceAccountChange();history.replaceState(null,'',location.pathname+(pending?`#${pending.kind}=${encodeURIComponent(pending.token)}`:''));location.reload();
}
function accountForm(){
  const u=session.user;
  return `<article class="account-card"><p class="account-eyebrow">My account</p><h1>${escape(u.name)}</h1><p>${escape(u.email)} <span class="account-badge">${u.verified?'Email verified':'Verification pending'}</span></p><p>${roles(u).map(escape).join(' · ')}</p>
  ${!u.verified?'<p>Verify your email to join venues and connect with trainers.</p><button id="resend-verify" data-write>Send verification email</button>':''}
  <form id="profile-form">${field('Your name','name','text',`required maxlength="80" autocomplete="name" value="${escape(u.name)}"`)}<label><input name="trainer" type="checkbox" ${roles(u).includes('trainer')?'checked':''}>Enable trainer tools</label><small>Trainer tools let you connect with customers. Venue roles are assigned separately by each venue.</small><button type="submit">Save account</button></form><div class="account-actions"><button id="logout" class="secondary" data-write>Sign out</button></div></article>
  <article class="account-card"><h2>Change password</h2><form id="password-form">${field('Current password','current_password','password','required autocomplete="current-password" maxlength="72"')}${field('New password','password','password','required autocomplete="new-password" minlength="12" maxlength="72"')}${field('Confirm new password','confirm_password','password','required autocomplete="new-password" minlength="12" maxlength="72"')}<small>Changing your password signs out your other sessions.</small><button type="submit">Update password</button></form></article>
  <article class="account-card"><h2>Your training profiles</h2><p>Signed-in accounts use separate local teaching profiles in this browser. Venue membership and trainer connections grant access to account names and membership details.</p><p>Training examples, camera recordings and practice sessions stay in this browser. To move your own guest examples, export them in guest mode and import them while signed in.</p><div class="account-actions"><a class="account-button" href="./hand-training-v${version}.html">Hand training</a><a class="account-button secondary" href="./motion-v${version}.html">Motion capture</a></div></article>`;
}
function authForms(){
  if(session.needs_setup)return '<article class="account-card"><p class="account-eyebrow">First-time setup</p><h1>Create the site owner account</h1><p>The installer creates your administrator and private account storage.</p><a class="account-button" href="./install.php">Set up owner account</a></article>';
  return `<div class="account-grid"><article class="account-card"><h1>Sign in</h1><form id="login-form">${field('Email','email','email','required autocomplete="username" maxlength="254"')}${field('Password','password','password','required autocomplete="current-password" maxlength="72"')}<button type="submit">Sign in</button></form></article>
  <article class="account-card"><h2>Create account</h2><form id="register-form">${field('Your name','name','text','required autocomplete="name" maxlength="80"')}${field('Email','email','email','required autocomplete="email" maxlength="254"')}${field('Password','password','password','required autocomplete="new-password" minlength="12" maxlength="72"')}${field('Confirm password','confirm_password','password','required autocomplete="new-password" minlength="12" maxlength="72"')}<label><input type="checkbox" name="trainer">Enable trainer tools</label><button type="submit">Create account</button></form></article>
  <article class="account-card"><h2>Recover password</h2><form id="forgot-form">${field('Account email','email','email','required autocomplete="username" maxlength="254"')}<button type="submit">Send reset email</button></form></article></div>`;
}
async function pendingMarkup(){
  if(!pending)return '';
  if(pending.kind==='reset')return `<article class="account-card"><h1>Reset password</h1><form id="reset-form">${field('New password','password','password','required autocomplete="new-password" minlength="12" maxlength="72"')}${field('Confirm new password','confirm_password','password','required autocomplete="new-password" minlength="12" maxlength="72"')}<button type="submit">Set new password</button></form></article>`;
  if(pending.kind==='verify')return '<article class="account-card"><h1>Verify email</h1><p>Confirm your email address to connect with trainers and venues.</p><button id="verify-email" data-write>Verify email</button></article>';
  const {invitation:i}=await post('invitation_preview',{token:pending.token});
  pending.invitationKind=i.kind;
  return `<article class="account-card"><p class="account-eyebrow">Invitation</p><h1>${i.kind==='venue'?`Join ${escape(i.venue_name)}`:'Connect with a trainer'}</h1><p>For ${escape(i.email_hint)}${i.role?` · ${escape(i.role)}`:''}</p><p>Expires ${escape(date(i.expires_at))}</p>${session.user?.verified?'<button id="accept-invite" data-write>Accept invitation</button>':'<p>Sign in with the invited email address and verify it to accept.</p>'}</article>`;
}
async function render(){
  updateIdentity();let prefix='';
  try{prefix=await pendingMarkup();}catch(error){pending=null;message(error.message,'error');}
  if(!session?.user){$('account-content').innerHTML=prefix+authForms();bindAuth();bindPending();return;}
  if(section==='profile'){$('account-content').innerHTML=prefix+accountForm();bindProfile();}
  else if(section==='venues'){await renderVenues(prefix);}
  else if(section==='connections'){await renderConnections(prefix);}
  else if(section==='admin'){if(!roles(session.user).includes('admin')){section='profile';return render();}await renderAdmin(prefix);}
  bindPending();
}
function matchingPasswords(data){if(data.password!==data.confirm_password)throw Error('The passwords do not match.');}
function bindAuth(){
  bindForm('login-form',async data=>{await post('login',data);reloadAccount('Signed in.');});
  bindForm('register-form',async data=>{matchingPasswords(data);const result=await post('register',{name:data.name,email:data.email,password:data.password,trainer:data.trainer==='on'});reloadAccount(result.email_sent?'Account created. Check your email to verify it.':'Account created. Verification email could not be sent. Ask the site owner to check email delivery.');});
  bindForm('forgot-form',async(data,form)=>{const r=await post('forgot_password',data);form.reset();message(r.message,'success');});
}
function bindProfile(){
  bindForm('profile-form',async data=>{await post('profile',{name:data.name,trainer:data.trainer==='on'});reloadAccount('Account updated.');});
  bindForm('password-form',async data=>{matchingPasswords(data);await post('change_password',{current_password:data.current_password,password:data.password});reloadAccount('Password updated. Other sessions have been signed out.');});
  bind('logout',async()=>{await post('logout');reloadAccount('Signed out.');});
  bind('resend-verify',async()=>{const r=await post('resend_verification');message(r.email_sent?'Verification email requested. Check your inbox.':'Verification email could not be sent. Ask the site owner to check email delivery.',r.email_sent?'success':'error');});
}
function bindPending(){
  bind('verify-email',async()=>{await post('verify',{token:pending.token});pending=null;await render();message('Email verified.','success');});
  bindForm('reset-form',async data=>{matchingPasswords(data);await post('reset',{token:pending.token,password:data.password});pending=null;reloadAccount('Password updated. Sign in with your new password.');});
  bind('accept-invite',async()=>{const kind=pending.invitationKind;await post('accept_invitation',{token:pending.token});pending=null;section=kind==='trainer'?'connections':'venues';await render();message('Invitation accepted.','success');});
}
async function dashboard(){const r=await api.request('dashboard',{},'GET');session=r.session;return r;}
function requireVerifiedMarkup(){return session.user.verified?'':'<p class="account-message">Verify your email in My account to create venues or connect with people.</p>';}
async function renderVenues(prefix=''){
  const data=await dashboard();
  $('account-content').innerHTML=prefix+`<article class="account-card"><p class="account-eyebrow">Venue workspaces</p><h1>Your venues</h1><p>Each venue has its own owner, staff and members.</p>${data.venues.length?data.venues.map(v=>`<div class="account-row"><div><h2>${escape(v.name)}</h2><p>${escape(v.city)} · ${escape(v.role)}</p></div><button data-open-venue="${escape(v.id)}">Open workspace</button></div>`).join(''):'<p>You haven’t joined a venue yet.</p>'}</article>
  <div id="venue-detail"></div><article class="account-card"><h2>Create venue workspace</h2>${requireVerifiedMarkup()}<form id="venue-create">${field('Venue name','name','text','required maxlength="100"')}${field('City','city','text','required maxlength="100"')}${field('Time zone','timezone','text',`required value="${escape(Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC')}" maxlength="100"`)}<button type="submit" ${session.user.verified?'':'disabled'}>Create venue</button></form></article>`;
  for(const b of document.querySelectorAll('[data-open-venue]'))b.onclick=()=>run(()=>openVenue(b.dataset.openVenue));
  bindForm('venue-create',async data=>{const r=await post('create_venue',data);await renderVenues();await openVenue(r.venue_id);message('Venue workspace created.','success');});
}
async function openVenue(id){
  const {venue:v,members,invitations}=await api.request('venue',{venue_id:id},'GET'),manage=['owner','manager'].includes(v.role),owner=v.role==='owner';
  $('venue-detail').innerHTML=`<article class="account-card"><p class="account-eyebrow">${escape(v.role)} workspace</p><h2>${escape(v.name)}</h2><p>${escape(v.city)} · ${escape(v.timezone)}</p>
  ${manage?`<form id="venue-update">${field('Venue name','name','text',`required maxlength="100" value="${escape(v.name)}"`)}${field('City','city','text',`required maxlength="100" value="${escape(v.city)}"`)}${field('Time zone','timezone','text',`required maxlength="100" value="${escape(v.timezone)}"`)}<button type="submit">Save venue</button></form>`:''}
  <h3>Members</h3>${members.map(m=>`<div class="account-row"><div><strong>${escape(m.name)}</strong><p>${m.email?escape(m.email)+' · ':''}${escape(m.role)}${!m.active?' · Suspended':''}</p></div>${manage&&m.role!=='owner'&&(owner||m.role!=='manager')?`<div class="account-actions"><select aria-label="Role for ${escape(m.name)}" data-member-role="${escape(m.id)}">${['member','trainer',...(owner?['manager']:[])].map(role=>`<option value="${role}"${role===m.role?' selected':''}>${role}</option>`).join('')}</select><button data-save-member="${escape(m.id)}" data-write>Save role</button><button data-remove-member="${escape(m.id)}" data-write class="secondary">Remove</button>${owner&&m.active?`<button data-transfer="${escape(m.id)}" class="secondary">Make owner</button>`:''}</div>`:''}</div>`).join('')}
  ${manage?`<h3>Invite member</h3><form id="venue-invite">${field('Their email','email','email','required maxlength="254"')}<label>Venue role<select name="role"><option value="member">Member</option><option value="trainer">Trainer</option>${owner?'<option value="manager">Manager</option>':''}</select></label><button type="submit">Create invitation link</button></form><div id="invitation-link"></div><h3>Invitations</h3>${invitations.length?invitations.map(i=>`<div class="account-row"><div><strong>${escape(i.email)}</strong><p>${escape(i.role)} · ${i.used_at?'Accepted':i.revoked_at?'Revoked':Number(i.expires_at)<Date.now()/1000?'Expired':'Pending'}</p></div>${!i.used_at&&!i.revoked_at&&(owner||i.role!=='manager')?`<button data-revoke="${escape(i.id)}" class="secondary" data-write>Revoke</button>`:''}</div>`).join(''):'<p>No invitations yet.</p>'}`:''}
  ${!owner?'<div class="account-actions"><button id="leave-venue" class="secondary" data-write>Leave venue</button></div>':'<p class="account-muted">Transfer ownership to an active member before leaving this venue.</p>'}<div id="transfer-confirm"></div></article>`;
  bindForm('venue-update',async data=>{await post('update_venue',{venue_id:id,...data});await renderVenues();await openVenue(id);message('Venue updated.','success');});
  bindForm('venue-invite',async data=>{const r=await post('invite_venue',{venue_id:id,...data});await openVenue(id);showInvitation(r.invitation);});
  for(const b of document.querySelectorAll('[data-save-member]'))b.onclick=()=>run(async()=>{const uid=b.dataset.saveMember;const role=document.querySelector(`[data-member-role="${uid}"]`).value;await post('member_role',{venue_id:id,user_id:uid,role});await openVenue(id);});
  for(const b of document.querySelectorAll('[data-remove-member]'))b.onclick=()=>run(async()=>{await post('remove_member',{venue_id:id,user_id:b.dataset.removeMember});await renderVenues();if(b.dataset.removeMember!==session.user.id)await openVenue(id);});
  for(const b of document.querySelectorAll('[data-transfer]'))b.onclick=()=>{
    const member=members.find(m=>m.id===b.dataset.transfer);$('transfer-confirm').innerHTML=`<div class="account-confirm"><h3>Make ${escape(member.name)} the venue owner?</h3><p>Your venue role will become manager.</p><form id="transfer-form">${field('Your current password','current_password','password','required autocomplete="current-password" maxlength="72"')}<button type="submit">Transfer ownership</button><button type="button" id="cancel-transfer" class="secondary">Cancel</button></form></div>`;
    bindForm('transfer-form',async data=>{await post('transfer_venue',{venue_id:id,user_id:member.id,...data});await renderVenues();await openVenue(id);message('Venue ownership transferred.','success');});$('cancel-transfer').onclick=()=>{$('transfer-confirm').replaceChildren();};$('transfer-confirm').querySelector('input').focus();
  };
  for(const b of document.querySelectorAll('[data-revoke]'))b.onclick=()=>run(async()=>{await post('revoke_invitation',{invitation_id:b.dataset.revoke});await openVenue(id);});
  bind('leave-venue',async()=>{await post('leave_venue',{venue_id:id});await renderVenues();message('You left the venue.','success');});
}
function showInvitation(invitation){
  const root=$('invitation-link');root.innerHTML=`<div class="account-copy"><p>Share this link with ${escape(invitation.email)}. It expires in 7 days and requires that person’s verified account.</p><label>Invitation link<input class="account-invite-link" id="invite-url" readonly value="${escape(invitation.url)}"></label><button id="copy-invite" type="button" class="secondary">Copy link</button></div>`;
  $('copy-invite').onclick=async()=>{try{await navigator.clipboard.writeText(invitation.url);message('Invitation link copied.','success');}catch{$('invite-url').select();message('Select and copy the invitation link.');}};
  message('Invitation link created. Share it with the invited person.','success');
}
async function renderConnections(prefix=''){
  const data=await dashboard(),trainer=roles(session.user).includes('trainer');
  $('account-content').innerHTML=prefix+`<article class="account-card"><p class="account-eyebrow">Trainer connections</p><h1>Your connections</h1><p>A connection records an agreed trainer/customer relationship. Saved training sessions and shared progress will be added in the next phase.</p>${data.connections.length?data.connections.map(c=>`<div class="account-row"><div><strong>${escape(c.trainer_id===session.user.id?c.customer_name:c.trainer_name)}</strong><p>${c.trainer_id===session.user.id?'Customer':'Trainer'}</p></div><button data-disconnect="${escape(c.trainer_id)}:${escape(c.customer_id)}" class="secondary" data-write>Disconnect</button></div>`).join(''):'<p>No trainer connections yet.</p>'}</article>
  ${trainer?`<article class="account-card"><h2>Invite a customer</h2>${requireVerifiedMarkup()}<form id="customer-invite">${field('Customer email','email','email','required maxlength="254"')}<button type="submit" ${session.user.verified?'':'disabled'}>Create connection link</button></form><div id="invitation-link"></div><h3>Pending invitations</h3>${(data.invitations||[]).map(i=>`<div class="account-row"><div>${escape(i.email)}<p>Expires ${escape(date(i.expires_at))}</p></div><button class="secondary" data-revoke="${escape(i.id)}" data-write>Revoke</button></div>`).join('')||'<p>No pending invitations.</p>'}</article>`:'<article class="account-card"><h2>Working as a trainer?</h2><p>Enable trainer tools in My account to invite customers.</p></article>'}`;
  bindForm('customer-invite',async data=>{const r=await post('invite_customer',data);await renderConnections();showInvitation(r.invitation);});
  for(const b of document.querySelectorAll('[data-disconnect]'))b.onclick=()=>run(async()=>{const [trainer_id,customer_id]=b.dataset.disconnect.split(':');await post('disconnect',{trainer_id,customer_id});await renderConnections();});
  for(const b of document.querySelectorAll('[data-revoke]'))b.onclick=()=>run(async()=>{await post('revoke_invitation',{invitation_id:b.dataset.revoke});await renderConnections();});
}
async function renderAdmin(prefix=''){
  const data=await api.request('admin_users',{page:adminPage,q:adminQuery},'GET');
  $('account-content').innerHTML=prefix+`<article class="account-card"><p class="account-eyebrow">Administration</p><h1>Accounts and access</h1><form id="admin-search">${field('Search name or email','q','search',`maxlength="100" value="${escape(adminQuery)}"`)}<button type="submit">Search accounts</button></form><div id="admin-users">${data.users.map(u=>`<div class="account-row"><div><strong>${escape(u.name)}</strong><p>${escape(u.email)} · ${u.verified?'Verified':'Unverified'}</p><p>${u.roles.map(escape).join(' · ')} · ${u.active?'Active':'Suspended'}</p></div><button data-edit-user="${escape(u.id)}" class="secondary">Manage</button></div>`).join('')||'<p>No accounts match this search.</p>'}</div><div class="account-pagination"><button id="admin-previous" class="secondary" ${adminPage<=1?'disabled':''}>Previous</button><span>Page ${adminPage}</span><button id="admin-next" class="secondary" ${data.has_more?'':'disabled'}>Next</button></div><div id="admin-edit"></div></article><article class="account-card"><h2>Access history</h2><button id="load-audit" class="secondary">Show recent account changes</button><div id="audit-results"></div></article>`;
  bindForm('admin-search',async data=>{adminQuery=data.q;adminPage=1;await renderAdmin();});
  $('admin-previous').onclick=()=>run(async()=>{adminPage--;await renderAdmin();});$('admin-next').onclick=()=>run(async()=>{adminPage++;await renderAdmin();});
  for(const b of document.querySelectorAll('[data-edit-user]'))b.onclick=()=>{
    const user=data.users.find(u=>u.id===b.dataset.editUser);$('admin-edit').innerHTML=`<div class="account-confirm"><h2>Manage ${escape(user.name)}</h2><form id="admin-user-form"><p>Customer access is included for every account.</p><label><input type="checkbox" name="trainer" ${user.roles.includes('trainer')?'checked':''}>Trainer tools</label><label><input type="checkbox" name="admin" ${user.roles.includes('admin')?'checked':''} ${user.verified?'':'disabled'}>Administrator</label><label><input type="checkbox" name="active" ${user.active?'checked':''}>Account active</label>${field('Your admin password','current_password','password','required autocomplete="current-password" maxlength="72"')}<small>Saving signs this account out so the updated access takes effect.</small><button type="submit">Save account access</button><button id="cancel-admin-edit" type="button" class="secondary">Cancel</button></form></div>`;
    bindForm('admin-user-form',async input=>{const selected=['customer',...(input.trainer==='on'?['trainer']:[]),...(input.admin==='on'?['admin']:[])];await post('admin_user',{user_id:user.id,roles:selected,active:input.active==='on',current_password:input.current_password});if(!session.user)reloadAccount('Access updated. Sign in again.');else{await renderAdmin();message('Account access updated.','success');}});$('cancel-admin-edit').onclick=()=>{$('admin-edit').replaceChildren();};
  };
  bind('load-audit',async()=>{const r=await api.request('admin_audit',{},'GET');$('audit-results').innerHTML=`<div class="account-table-wrap"><table><thead><tr><th>When</th><th>Change</th><th>Account</th><th>Reference</th></tr></thead><tbody>${r.audit.map(row=>`<tr><td>${escape(date(row.created_at))}</td><td>${escape(row.action)}</td><td>${escape(row.actor_id?.slice(0,8)||'—')}</td><td>${escape(row.target_id?.slice(0,8)||'—')}</td></tr>`).join('')}</tbody></table></div>`;});
}
for(const button of document.querySelectorAll('[data-section]'))button.onclick=()=>run(async()=>{section=button.dataset.section;await render();message('');});
window.addEventListener('hashchange',()=>{
  const incoming=readIncomingLink();if(!incoming)return;
  if(busy||!session){queuedLink=incoming;return;}
  pending=incoming;run(async()=>{await render();message('');});
});
busy=true;
try{session=await api.refresh();await render();if(notice)message(notice,'success');else if($('account-status').textContent==='Loading accounts…')message('');}
catch(error){message(error.message,'error');$('account-content').innerHTML='<article class="account-card"><h1>Set up accounts</h1><p>Run the first-time installer on your PHP hosting account.</p><div class="account-actions"><a class="account-button" href="./install.php">Open installer</a><button id="retry-accounts" class="secondary">Retry connection</button></div></article>';$('retry-accounts').onclick=()=>run(async()=>{session=await api.refresh();await render();message('');});}
finally{busy=false;drainIncomingLink();}
