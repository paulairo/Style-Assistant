(function(){
  const state={gender:null,occasion:null,budget:null,style:null,size:null};
  let lastLookIds=[];
  const STEPS=['gender','occasion','budget','style','size'];
  const $=s=>document.querySelector(s), $$=s=>document.querySelectorAll(s);

  function showStep(n){
    $$('.sa-question').forEach((q,i)=>q.classList.toggle('visible', i===n));
    $('.sa-loading')?.classList.remove('visible');
    $('.sa-results')?.classList.remove('visible');
    $$('.sa-dot').forEach((d,i)=>{ d.classList.remove('active','done'); if(i<n) d.classList.add('done'); if(i===n) d.classList.add('active'); });
    const label=$('.sa-progress-label'); if(label) label.textContent=`Step ${n+1} of ${STEPS.length}`;
  }

  function openPanel(){ $('#style-assistant-panel')?.classList.add('open'); $('#sa-overlay')?.classList.add('open'); document.body.style.overflow='hidden'; showStep(0); }
  function closePanel(){ $('#style-assistant-panel')?.classList.remove('open'); $('#sa-overlay')?.classList.remove('open'); document.body.style.overflow=''; }
  function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function updateCartBadge(n){ $$('.cart-badge').forEach(el=>el.textContent=n); }
  function toast(msg){ const t=$('#sa-toast'); if(!t) return; t.textContent=msg; t.style.opacity='1'; t.style.transform='translateY(0)'; setTimeout(()=>{ t.style.opacity='0'; t.style.transform='translateY(10px)'; },2200); }

  window.saAddToCart=function(id,btn){
    btn.disabled=true; btn.textContent='Adding…';
    fetch('/cart/add',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},body:`product_id=${id}&quantity=1`})
      .then(r=>r.json()).then(d=>{ btn.textContent='✓ Added'; updateCartBadge(d.cart_count||0); toast('Item added to cart'); })
      .catch(()=>{ btn.disabled=false; btn.textContent='Add to Cart'; });
  };

  function render(data){
    $('.sa-loading')?.classList.remove('visible');
    $('.sa-results')?.classList.add('visible');
    lastLookIds=(data.products||[]).map(x=>x.id);
    const summary=$('#sa-look-summary');
    if(summary) summary.innerHTML=`<strong>${esc(data.title||'Styled look')}</strong><div class="text-muted">${esc(data.subtitle||'')}</div><div class="text-muted">Estimated total: <strong>$${Number(data.total||0).toFixed(2)}</strong></div>`;
    const grid=$('#sa-look-grid');
    const items=data.products||[];
    if(grid) grid.innerHTML=items.map(p=>`<div class="look-slot"><div class="prod-img">${esc(p.image_emoji||'🛍️')}</div><div class="card-body"><div class="card-title">${esc(p.name)}</div><div class="sa-card-meta">${esc(p.category_name)} · ${esc(p.role_tags)}</div><div class="price-current">$${Number(p.price).toFixed(2)}</div><button class="sa-card-btn w-100" onclick="saAddToCart(${p.id}, this)">Add to Cart</button></div></div>`).join('');
    const addAll=$('#sa-add-all-btn');
    if(addAll) addAll.dataset.ids=JSON.stringify(items.map(x=>x.id));
  }

  function fetchLook(useVariation=false){
    $$('.sa-question').forEach(q=>q.classList.remove('visible'));
    $('.sa-results')?.classList.remove('visible');
    $('.sa-loading')?.classList.add('visible');

    const payload={...state};
    if(useVariation && lastLookIds.length) payload.excludeIds=lastLookIds;

    fetch('/api/style-assistant',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload)
    })
    .then(r=>r.json())
    .then(render)
    .catch(()=>{
      $('.sa-loading')?.classList.remove('visible');
      $('.sa-results')?.classList.add('visible');
      toast('Could not generate another look');
    });
  }

  function initAssistant(){
    if(!$('#style-assistant-panel')) return;
    showStep(0);
    $('#style-assistant-fab')?.addEventListener('click', openPanel);
    $$('.sa-invite-btn').forEach(b=>b.addEventListener('click', openPanel));
    $('.sa-close')?.addEventListener('click', closePanel);
    $('#sa-overlay')?.addEventListener('click', closePanel);
    document.addEventListener('keydown',e=>{ if(e.key==='Escape') closePanel(); });

    $$('.sa-option').forEach(opt=>opt.addEventListener('click',()=>{
      const pref=opt.dataset.pref, val=opt.dataset.value;
      document.querySelectorAll(`[data-pref="${pref}"]`).forEach(o=>o.classList.remove('selected'));
      opt.classList.add('selected');
      state[pref]=val;
      const idx=STEPS.indexOf(pref);
      setTimeout(()=> idx<STEPS.length-1 ? showStep(idx+1) : fetchLook(false), 180);
    }));

    $('#sa-redo-btn')?.addEventListener('click',e=>{ e.preventDefault(); fetchLook(true); });
    $('#sa-add-all-btn')?.addEventListener('click',()=>{
      const ids=JSON.parse($('#sa-add-all-btn').dataset.ids||'[]');
      Promise.all(ids.map(id=>fetch('/cart/add',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},body:`product_id=${id}&quantity=1`}).then(r=>r.json())))
        .then(res=>{ const last=res[res.length-1]||{}; updateCartBadge(last.cart_count||0); toast('Entire look added to cart'); })
        .catch(()=>toast('Could not add entire look'));
    });
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', initAssistant); else initAssistant();
})();