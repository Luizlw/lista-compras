'use strict';
const plans = window.shoppingPlans || [window.shoppingPlan];
const requested = new URLSearchParams(location.search).get('semana');
const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
const plan = plans.find(w=>w.id===requested) || plans.find(w=>today>=w.from && today<=w.to) || plans.at(-1);
const nextPlan = plans[plans.indexOf(plan)+1];
const previousPlan = plans[plans.indexOf(plan)-1];
const skipped = item => item.decision === 'skip' || item.decision === 'transfer';
const decisionText = item => item.decision === 'transfer' ? 'Transferido para a próxima semana' : 'Não necessário nesta semana';
const $ = id => document.getElementById(id);
const key = 'lista-compras:' + plan.id + ':v1';
const money = cents => (cents / 100).toLocaleString('pt-BR', {style:'currency', currency:'BRL'});
const qtyText = value => value.toLocaleString('pt-BR', {maximumFractionDigits:3});
const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const valid = value => /^\d*(?:[,.]\d*)?$/.test(value) && Number.isFinite(Number(value.replace(',','.')));
const num = value => valid(String(value ?? '')) ? Number(String(value ?? '').replace(',','.')) : 0;
const cents = value => Math.round((num(value) + Number.EPSILON) * 100);
const emptyLine = () => ({qty:'', price:'', discount:''});
const fresh = () => plan.items.map(item => ({...item, done:false, extra:false, removed:false, observation:'', lines:[emptyLine()]}));
function lineTotals(line) {
  const gross = Math.round(Math.round(num(line.qty) * 1000) * cents(line.price) / 1000);
  const discount = Math.min(gross, cents(line.discount));
  return {gross, discount, total:gross-discount};
}
const bought = item => item.removed ? 0 : item.lines.reduce((sum,line) => sum + num(line.qty),0);
const real = item => item.removed ? 0 : item.lines.reduce((sum,line) => sum + lineTotals(line).total,0);
const textFields = (item, fields) => fields.every(field => typeof item[field] === 'string');
function restore(payload) {
  if (payload?.listId !== plan.id || payload.version !== 1 || !Array.isArray(payload.items)) throw Error('Backup de outra lista ou versão.');
  const ids = new Set();
  const byId = new Map([...(previousPlan?.items || []),...plan.items].map(item => [item.id,item]));
  const items = payload.items.map(item => {
    if (!item || !textFields(item,['id','name','category','unit','brand','pack','observation']) || !item.name.trim() || !item.category.trim() ||
        !Array.isArray(item.lines) || !item.lines.length || !item.lines.every(line => line && textFields(line,['qty','price','discount']) && Object.values(line).every(value => typeof value === 'string')) ||
        ids.has(item.id) || (!item.extra && !byId.has(item.id)) || (item.extra && byId.has(item.id))) throw Error('Backup inválido.');
    ids.add(item.id);
    const source = item.transferred && !plan.items.some(p=>p.id===item.id) ? null : byId.get(item.id);
    return {...item, ...(source ? {planQty:source.planQty,planPrice:source.planPrice,planTotal:source.planTotal,note:source.note,
      optional:source.optional,estimate:source.estimate} : item.transferred ? {} : {planQty:0,planPrice:0,planTotal:0,note:'',optional:false}),
      done:item.done === true, extra:item.extra === true, removed:item.removed === true};
  });
  return [...items,...fresh().filter(item => !ids.has(item.id))];
}
let items = fresh(), filter = 'all', editing = null, storageUnreadable = false;
try {
  const previous = localStorage.getItem(key);
  if (previous) items = restore(JSON.parse(previous));
} catch {
  storageUnreadable = true;
  $('demo').textContent = 'Não foi possível ler o progresso. Restaure um backup para substituir os dados.';
}
let incoming = new Map();
function refreshIncoming(records) {
  const transfers = new Map();
  for (const item of records) {
    if (!item || item.decision !== 'transfer' || item.extra || !previousPlan?.items.some(p=>p.id===item.id)) continue;
    const planQty = Math.round(Math.max(0,item.planQty-bought(item))*1000)/1000;
    if (planQty) transfers.set(item.id,{...item,planQty,planTotal:Math.round(planQty*item.planPrice),done:false,
      optional:false,observation:'',lines:[emptyLine()]});
  }
  items = items.filter(item=>!item.transferred || transfers.has(item.id) || item.done || bought(item)>0);
  incoming = transfers;
  for (const item of incoming.values()) {
    const existing = items.find(entry=>entry.id===item.id);
    if (existing) {
      if (existing.transferred) Object.assign(existing,{planQty:item.planQty, planTotal:item.planTotal});
      continue;
    }
    const {decision,...transferred} = item;
    items.push({...transferred,transferred:true});
  }
}
if (previousPlan) try {
  const prior = JSON.parse(localStorage.getItem('lista-compras:'+previousPlan.id+':v1'));
  refreshIncoming(prior?.items || []);
} catch {}
const backup = () => ({listId:plan.id, week:plan.week, version:1, items});
let trackSharedChanges = () => {};
function save() {
  if (storageUnreadable) return;
  try { localStorage.setItem(key, JSON.stringify(backup())); trackSharedChanges(); }
  catch { $('demo').textContent = 'Salvamento indisponível. Baixe um backup antes de sair.'; }
}
function stats() {
  const active = items.filter(item => !item.removed);
  const total = active.reduce((sum,item) => sum + real(item),0);
  const extra = active.filter(item => item.extra).reduce((sum,item) => sum + real(item),0);
  const done = active.filter(item => item.done).length;
  const discount = active.reduce((sum,item) => sum + item.lines.reduce((s,line) => s+lineTotals(line).discount,0),0);
  return {total,extra,done,pending:active.filter(item=>!item.done&&!skipped(item)).length,discount,balance:plan.budget-total};
}
function totals() {
  const s = stats();
  $('total').textContent = money(s.total);
  $('budget').textContent = money(plan.budget);
  $('balance').textContent = money(Math.abs(s.balance));
  $('balance').classList.toggle('over',s.balance < 0);
  $('balanceLabel').textContent = s.balance < 0 ? 'Acima do orçamento' : 'Saldo disponível';
  $('count').textContent = s.done + ' concluídos · ' + s.pending + ' pendentes';
  $('extraTotal').textContent = 'Extras: ' + money(s.extra);
  const released = items.filter(i=>skipped(i)&&!i.optional).reduce((sum,i)=>sum+Math.round(Math.max(0,i.planQty-bought(i))*i.planPrice),0);
  const received = [...incoming.values()].filter(i=>!plan.items.some(p=>p.id===i.id)).reduce((sum,i)=>sum+i.planTotal,0);
  $('planningImpact').textContent = released || received ? 'Dispensado ou adiado: '+money(released)+' · Recebido: '+money(received)+' · Previsão ajustada: '+money(plan.budget-released+received) : '';
  $('progress').style.width = (s.done+s.pending ? s.done/(s.done+s.pending)*100 : 0)+'%';
}
function status(item) {
  if (skipped(item)) return decisionText(item);
  if (item.removed) return 'Retirado do carrinho';
  if (item.done) return 'Concluído';
  if (!bought(item)) return 'Pendente';
  const remaining = Math.max(0,item.planQty-bought(item));
  return remaining > 0 ? 'Parcial · faltam '+qtyText(remaining)+' '+item.unit : 'Quantidade registrada';
}
const expandedItems = new Set();
function visibleAccordionState() {
  for (const article of $('list').querySelectorAll('article[data-id]')) {
    const open = expandedItems.has(article.dataset.id);
    article.classList.toggle('expanded',open);
    article.querySelector('.product-toggle').setAttribute('aria-expanded',String(open));
    article.querySelector('.product-body').inert = !open;
  }
}
function card(item, index) {
  const budget = item.extra ? 'Fora da lista original' : 'Previsto: '+qtyText(item.planQty)+' '+item.unit+
    ' × '+money(item.planPrice)+' = '+money(item.planTotal)+(item.optional?' · opcional':'')+(item.estimate?' · teto estimado':'');
  const fields = item.lines.map((line,n) => '<div class="purchase" data-line="'+n+'">'+
    (item.lines.length>1 ? '<small>Compra '+(n+1)+'</small>':'') +
    '<div class="fields"><label>Qtd. ('+esc(item.unit)+')<input aria-label="Quantidade comprada" inputmode="decimal" data-key="qty" value="'+esc(line.qty)+'" placeholder="0"></label>'+
    '<label>Preço / '+esc(item.unit)+'<input aria-label="Preço unitário real" inputmode="decimal" data-key="price" value="'+esc(line.price)+'" placeholder="0,00"></label>'+
    '<div><label>Total calculado</label><div class="amount">'+money(lineTotals(line).total)+'</div></div></div>'+
    '<details'+(num(line.discount)>0?' open':'')+'><summary>Desconto</summary><input aria-label="Desconto total" inputmode="decimal" data-key="discount" value="'+esc(line.discount)+'" placeholder="0,00">'+
    (item.lines.length>1?'<button type="button" class="link" data-action="remove-line">Remover compra '+(n+1)+'</button>':'')+'</details></div>').join('');
  const open = expandedItems.has(item.id);
  const bodyId = 'product-body-' + item.id;
  const compactStatus = skipped(item) ? decisionText(item) : item.removed ? 'Retirado' : item.done ? 'Comprado' : bought(item)>0 ? 'Parcial' : 'Pendente';
  return '<article class="card product-card '+(item.done?'done':bought(item)>0?'partial':'')+(open?' expanded':'')+'" data-id="'+esc(item.id)+'"><div class="top">'+
    '<input type="checkbox" aria-label="Concluir '+esc(item.name)+'" data-key="done" '+(item.done?'checked ':'')+(item.removed||skipped(item)?'disabled':'')+'>'+
    '<button type="button" class="product-toggle" data-action="toggle" aria-expanded="'+open+'" aria-controls="'+esc(bodyId)+'">'+
    '<span class="name"><b>'+esc(item.name)+'</b><small class="compact-meta">'+
    (item.extra ? 'Extra · ' : esc(qtyText(item.planQty)+' '+item.unit)+' · Prev. '+money(item.planTotal)+' · ')+
    '<span class="compact-status">'+compactStatus+'</span></small></span>'+
    '<span class="compact-real"><small>Real</small><strong class="itemTotal">'+money(real(item))+'</strong></span><span aria-hidden="true" class="chevron"></span></button></div>'+
    '<div class="product-body" id="'+esc(bodyId)+'"'+(open?'':' inert')+'><div class="product-body-inner">'+
    '<p class="muted"><small>Item '+(index+1)+' · '+esc(item.category)+' · '+esc(budget)+(incoming.has(item.id)?' · Transferido da semana anterior':'')+
    ([item.brand,item.pack].some(Boolean)?' · '+esc([item.brand,item.pack].filter(Boolean).join(' · ')):'')+'</small></p>'+
    (item.note?'<p class="muted"><small>'+esc(item.note)+'</small></p>':'')+
    (!item.removed && !skipped(item) ? fields+'<label class="notes">Observação da compra<input data-key="observation" value="'+esc(item.observation)+'"></label>' : '')+
    '<div class="bottom"><small class="status">'+esc(status(item))+'</small></div>'+
    '<div class="toolbar">'+(!item.extra && !item.done && !item.removed ?
      (skipped(item) ? '<button class="link" data-action="resume-item">Restaurar produto</button>' :
      '<button class="link" data-action="skip">Não necessário nesta semana</button>'+
      (nextPlan && bought(item)<item.planQty ? '<button class="link" data-action="transfer">Transferir restante</button>' : '')) : '')+
      (!item.removed && !skipped(item)?'<button class="link" data-action="more">Adicionar outra compra</button><button class="link" data-action="edit">Editar produto</button>':'')+
    (!skipped(item)?'<button class="link" data-action="remove">'+(item.extra?'Excluir extra':item.removed?'Voltar à lista':'Retirar do carrinho')+'</button>':'')+'</div></div></div></article>';
}

function render() {
  const query = $('search').value.trim().toLocaleLowerCase('pt-BR');
  const searchable = item => [item.name,item.category,item.brand,item.pack].join(' ').toLocaleLowerCase('pt-BR').includes(query);
  const visible = items.filter(item => searchable(item) && (filter==='all' || (filter==='extra' ? item.extra :
    filter==='decisions' ? skipped(item) : !item.removed && !skipped(item) && (filter==='done' ? item.done : !item.done))));
  $('list').innerHTML = [...new Set(visible.map(item=>item.category))].map(category =>
    '<h2>'+esc(category)+'</h2>'+visible.filter(item=>item.category===category).map(item=>card(item,items.indexOf(item))).join('')
  ).join('') || '<p class="muted">Nenhum produto nesta visualização.</p>';
  for (const button of $('filters').querySelectorAll('button')) {
    const active = button.dataset.filter === filter;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',active);
  }
  totals();
}
function commit() { save(); render(); }
$('expandAll').onclick = () => {
  for (const article of $('list').querySelectorAll('article[data-id]')) expandedItems.add(article.dataset.id);
  visibleAccordionState();
};
$('collapseAll').onclick = () => { expandedItems.clear(); visibleAccordionState(); };
$('search').oninput = render;
$('filters').onclick = event => {
  if (event.target.dataset.filter) { filter = event.target.dataset.filter; render(); }
};
$('list').oninput = event => {
  const input = event.target, field = input.dataset.key;
  const article = input.closest('article');
  if (!article || !field) return;
  const item = items.find(entry=>entry.id===article.dataset.id);
  if (field==='done') {
    item.done=input.checked;
    if (item.done) expandedItems.delete(item.id);
    save();
    if (filter==='pending' || filter==='done') { render(); return; }
    article.classList.toggle('done',item.done);
    article.classList.toggle('partial',!item.done && bought(item)>0);
    article.querySelector('.compact-status').textContent=item.done?'Comprado':bought(item)>0?'Parcial':'Pendente';
    article.querySelector('.status').textContent=status(item);
    visibleAccordionState(); totals(); return;
  }
  if (field==='observation') { item.observation=input.value; save(); return; }
  const block = input.closest('[data-line]');
  const line = item.lines[Number(block.dataset.line)];
  if (!valid(input.value)) { input.value=line[field]; return; }
  line[field]=input.value;
  block.querySelector('.amount').textContent=money(lineTotals(line).total);
  article.querySelector('.itemTotal').textContent=money(real(item));
  article.querySelector('.status').textContent=status(item);
  article.querySelector('.compact-status').textContent=item.done?'Comprado':bought(item)>0?'Parcial':'Pendente';
  article.classList.toggle('partial',!item.done && bought(item)>0);
  totals(); save();
};
function editor(item) {
  editing = item ?? null;
  $('editTitle').textContent = item ? 'Editar produto ou substituição' : 'Adicionar produto extra';
  $('pname').value = item?.name ?? '';
  $('pcat').value = item?.category ?? 'Extras';
  $('punit').value = item?.unit ?? 'un.';
  $('pbrand').value = item?.brand ?? '';
  $('pdesc').value = item?.pack ?? '';
  $('pnote').value = item?.observation ?? '';
  const line = item?.lines[0] ?? emptyLine();
  $('pqty').value = line.qty; $('pprice').value = line.price; $('pdiscount').value = line.discount;
  $('punit').disabled = Boolean(item && (!item.extra || item.lines.length>1));
  $('editForm').oninput();
  $('editor').showModal();
}
$('editForm').oninput = () => {
  $('editTotal').textContent = money(lineTotals({qty:$('pqty').value,price:$('pprice').value,discount:$('pdiscount').value}).total);
};
$('editForm').onsubmit = event => {
  event.preventDefault();
  const line = {qty:$('pqty').value.trim(), price:$('pprice').value.trim(), discount:$('pdiscount').value.trim()};
  const fields = {name:$('pname').value.trim(),category:$('pcat').value.trim(),unit:$('punit').value,
    brand:$('pbrand').value.trim(),pack:$('pdesc').value.trim(),observation:$('pnote').value.trim()};
  if (!fields.name || !fields.category || !Object.values(line).every(valid)) { alert('Confira o nome, a categoria e os valores.'); return; }
  if (editing) { Object.assign(editing,fields); editing.lines[0]=line; }
  else {
    items.push({...fields,id:globalThis.crypto?.randomUUID?.() ?? Date.now()+'-'+Math.random(),extra:true,
      done:false,removed:false,planQty:0,planPrice:0,planTotal:0,note:'',lines:[line]});
    filter='all'; $('search').value='';
  }
  $('editor').close(); commit();
};
$('add').onclick = $('addTop').onclick = () => editor();
$('cancel').onclick = () => $('editor').close();
$('list').onclick = event => {
  const action=event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;
  const item=items.find(entry=>entry.id===event.target.closest('article').dataset.id);
  if (action==='toggle') {
    const trigger = event.target.closest('[data-action]');
    const top = trigger.getBoundingClientRect().top;
    const wasOpen = expandedItems.has(item.id);
    const anchor = wasOpen ? null : [...$('list').querySelectorAll('.product-card.expanded')]
      .some(card => card.getBoundingClientRect().top < top) ? trigger : null;
    if (wasOpen) expandedItems.delete(item.id);
    else { expandedItems.clear(); expandedItems.add(item.id); }
    visibleAccordionState();
    if (anchor) {
      $('list').classList.add('stabilize');
      const delta = anchor.getBoundingClientRect().top - top;
      if (delta) window.scrollBy(0,delta);
      requestAnimationFrame(()=>$('list').classList.remove('stabilize'));
    }
    return;
  }
  if (['skip','transfer','resume-item'].includes(action)) {
    if (action==='resume-item') delete item.decision;
    else item.decision=action;
    commit(); return;
  }
  if (action==='edit') { editor(item); return; }
  if (action==='more') { item.lines.push(emptyLine()); item.done=false; }
  if (action==='remove-line') {
    if (!confirm('Remover esta compra?')) return;
    item.lines.splice(Number(event.target.closest('[data-line]').dataset.line),1); item.done=false;
  }
  if (action==='remove') {
    if (item.removed) item.removed=false;
    else if (!confirm(item.extra?'Excluir este produto extra?':'Retirar este produto e zerar suas compras?')) return;
    else if (item.extra) items=items.filter(entry=>entry!==item);
    else { item.removed=true; item.done=false; item.lines=[emptyLine()]; }
  }
  commit();
};
function report() {
  const date = new Date().toLocaleDateString('pt-BR');
  const summary = stats();
  const data = items.map(item=>({...item,original:plan.items.find(source=>source.id===item.id)??null,
    status:status(item),quantityBought:bought(item),totalReal:real(item),
    lines:item.lines.map(line=>({...line,...lineTotals(line)}))}));
  const text = [plan.week+' · '+date,'Previsto: '+money(plan.budget),'Real: '+money(summary.total),
    (summary.balance<0?'Acima do orçamento: ':'Saldo: ')+money(Math.abs(summary.balance)),
    'Descontos: '+money(summary.discount),'Extras: '+money(summary.extra),'',...data.map(item=>
      item.name+(item.extra?' (extra)':'')+' · '+item.category+' · '+item.status+'\n'+
      [item.brand,item.pack,item.original && item.original.name!==item.name?'Substitui '+item.original.name:''].filter(Boolean).join(' · ')+'\n'+
      (item.extra?'Fora da lista':'Previsto: '+qtyText(item.planQty)+' '+item.unit+' × '+money(item.planPrice)+' = '+money(item.planTotal))+'\n'+
      'Comprado: '+qtyText(item.quantityBought)+' '+item.unit+' · '+money(item.totalReal)+'\n'+
      (!item.removed?item.lines.filter(line=>line.qty||line.price||line.discount).map(line=>
        qtyText(num(line.qty))+' '+item.unit+' × '+money(cents(line.price))+' − '+money(line.discount)+' = '+money(line.total)).join('\n'):'')+
      '\n'+[item.note,item.observation].filter(Boolean).join(' · '))].join('\n');
  return {text,date,summary,items:data};
}
function download(value,name) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url; link.download=name; link.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('finish').onclick = () => { $('reportText').textContent=report().text; $('copy').textContent='Copiar resumo'; $('report').showModal(); };
$('closeReport').onclick = () => $('report').close();
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(report().text); $('copy').textContent='Copiado!'; }
  catch { const range=document.createRange(); range.selectNodeContents($('reportText')); getSelection().removeAllRanges(); getSelection().addRange(range); $('copy').textContent='Texto selecionado. Copie para continuar.'; }
};
$('reportExport').onclick = () => download({listId:plan.id,week:plan.week,version:1,budget:plan.budget,...report()},'resumo-'+plan.id+'.json');
$('export').onclick = () => download(backup(),'backup-'+plan.id+'.json');
$('import').onclick = () => $('file').click();
$('file').onchange = async event => {
  if (!event.target.files[0]) return;
  try {
    const imported=restore(JSON.parse(await event.target.files[0].text()));
    if (!confirm('Substituir o progresso desta lista pelo backup?')) return;
    items=imported; storageUnreadable=false; setSubtitle(); commit();
  } catch(error) { alert('Não foi possível importar. '+error.message); }
  finally { $('file').value=''; }
};
function setSubtitle() {
  $('demo').textContent=plan.from+' a '+plan.to+' · '+plan.items.length+' itens · orçamento com opcionais '+money(plan.optionalBudget);
}
$('week').textContent='— '+plan.week;
$('weekSelector').replaceChildren(...plans.map(w=>new Option(w.week+' · '+w.from.slice(8)+'–'+w.to.slice(8)+'/12',w.id,false,w===plan)));
$('weekSelector').onchange = event => {
  const url = new URL(location.href);
  url.searchParams.set('semana',event.target.value);
  location.assign(url);
};
if (!storageUnreadable) setSubtitle();
render();


if (window.shoppingFirebaseConfig) enableSharedShopping(window.shoppingFirebaseConfig);

function enableSharedShopping(config) {
  const panel = $('syncPanel'), status = $('syncStatus');
  panel.hidden = false;
  const queueKey = key + ':pending:' + config.projectId;
  const migrationKey = key + ':migrated:' + config.projectId;
  let queue, backend, user, unsubscribe, unsubscribePrior, ready = false, timer, writing = false, deferred, deferredPrior;
  try { queue = new Map(JSON.parse(localStorage.getItem(queueKey) || '[]')); }
  catch { status.textContent = 'Fila indisponível. A lista continua local.'; return; }
  const original = new Map(fresh().map(item => [item.id, JSON.stringify(item)]));
  const snapshot = () => new Map(items.map(item => [item.id, JSON.stringify(item)]));
  let previous = snapshot();
  const tell = value => { status.textContent = value; };
  const persist = () => localStorage.setItem(queueKey, JSON.stringify([...queue]));
  function schedule(delay = 800) {
    clearTimeout(timer);
    if (ready && navigator.onLine && queue.size) timer = setTimeout(flush, delay);
  }
  async function flush() {
    if (writing || !ready || !navigator.onLine) return;
    writing = true;
    const account = user;
    let delay = 800;
    try {
      for (const [id, value] of queue.entries()) {
        if (account !== user || !ready) break;
        await backend.write(id, value === null ? null : JSON.parse(value));
        if (queue.has(id) && queue.get(id) === value) { queue.delete(id); persist(); }
        else break;
      }
      if (account === user && ready) tell(queue.size ? 'Sincronizando…' : 'Sincronização ativa.');
    } catch {
      delay = 30000;
      tell('Sincronização temporariamente indisponível. Alterações salvas neste aparelho.');
    } finally { writing = false; schedule(delay); }
  }
  trackSharedChanges = () => {
    const current = snapshot();
    for (const id of new Set([...previous.keys(), ...current.keys()])) {
      if (previous.get(id) !== current.get(id)) queue.set(id, current.get(id) ?? null);
    }
    persist();
    previous = current;
    if (user && queue.size) tell(navigator.onLine ? 'Alterações salvas. Aguardando sincronização.' : 'Sem conexão. Alterações salvas neste aparelho.');
    schedule();
  };
  function isEditing() {
    const active = document.activeElement;
    return ($('list').contains(active) && active.matches('input:not([type=checkbox])')) || $('editor').open;
  }
  function applyRemote(remote) {
    if (isEditing()) {
      deferred = remote; return;
    }
    deferred = undefined;
    const merged = new Map(items.map(item => [item.id, item]));
    for (const [id, value] of remote) {
      if (queue.has(id)) continue;
      if (value === null) { if (!original.has(id)) merged.delete(id); }
      else if (value.id === id) merged.set(id, value);
    }
    const next = restore({listId:plan.id, version:1, items:[...merged.values()]});
    if (JSON.stringify(next) === JSON.stringify(items)) return;
    localStorage.setItem(key, JSON.stringify({...backup(), items:next}));
    items = next;
    previous = snapshot();
    render();
  }
  function applyPrior(remote) {
    if (isEditing()) { deferredPrior = remote; return; }
    deferredPrior = undefined;
    const local = JSON.parse(localStorage.getItem('lista-compras:'+previousPlan.id+':v1') || '{}');
    const combined = new Map((local.items || []).map(item=>[item.id,item]));
    for (const [id,item] of remote) combined.set(id,item);
    refreshIncoming([...combined.values()]);
    previous = snapshot();
    render();
  }
  function listen() {
    unsubscribe?.();
    unsubscribePrior?.();
    ready = false;
    if (!user) return;
    if (previousPlan) unsubscribePrior = backend.listen(remote=>{
      try { applyPrior(remote); } catch { tell('A cópia local foi mantida.'); }
    },()=>{},previousPlan.id);
    unsubscribe = backend.listen(remote => {
      if (storageUnreadable) { tell('Restaure um backup local antes de sincronizar.'); return; }
      try {
        if (!localStorage.getItem(migrationKey)) {
          localStorage.setItem(migrationKey+':backup', JSON.stringify(backup()));
          for (const [id, value] of snapshot()) {
            const item = items.find(entry => entry.id === id);
            const derived = item.transferred && !item.done && !item.removed && !item.decision &&
              !item.observation && item.lines.length === 1 && Object.values(item.lines[0]).every(field => !field);
            if (!derived && value !== original.get(id) && !remote.has(id) && !queue.has(id)) queue.set(id,value);
          }
          persist();
          localStorage.setItem(migrationKey,'1');
        }
        ready = true;
        applyRemote(remote);
        tell(queue.size ? 'Sincronizando…' : 'Sincronização ativa.');
        schedule();
      } catch { tell('A atualização compartilhada falhou. Sua cópia local foi mantida.'); }
    }, error => {
      ready = false;
      tell(error.code === 'permission-denied' ? 'Esta conta não tem acesso à lista.' : 'Sincronização indisponível. A lista continua local.');
    });
  }
  const resume = () => setTimeout(() => {
    if (!user) return;
    try {
      if (deferred) applyRemote(deferred);
      if (deferredPrior) applyPrior(deferredPrior);
    } catch { tell('A cópia local foi mantida.'); }
  },0);
  $('list').addEventListener('focusout',resume);
  $('editor').addEventListener('close',resume);
  window.addEventListener('offline',() => { if (user) tell('Sem conexão. Alterações salvas neste aparelho.'); });
  window.addEventListener('online',() => { if (user && !ready) listen(); else schedule(); });
  import('./firebase-sync.js').then(module => module.connectFirebase(config,plan.id)).then(connection => {
    backend = connection;
    backend.observeUser(account => {
      user = account;
      deferred = undefined;
      deferredPrior = undefined;
      $('syncEnter').hidden = Boolean(account);
      $('syncLeave').hidden = !account;
      tell(account ? 'Verificando acesso…' : 'Cópia local. Entre para sincronizar.');
      listen();
    });
    $('syncEnter').onclick = () => backend.signIn().catch(() => tell('Não foi possível entrar. A lista continua local.'));
    $('syncLeave').onclick = () => {
      if (queue.size && !confirm('Sair e manter neste aparelho as alterações pendentes?')) return;
      backend.signOut().catch(() => tell('Não foi possível sair.'));
    };
  }).catch(() => tell('Sincronização indisponível. A lista continua local.'));
}
