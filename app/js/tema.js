/* Alterna entre tema claro e escuro e guarda a escolha em localStorage ('xadrez-tema'). */
(function(){
  var btn=document.getElementById('theme-toggle'),cur=null;
  try{cur=localStorage.getItem('xadrez-tema');}catch(e){}
  if(cur!=='claro'&&cur!=='escuro') cur=window.matchMedia('(prefers-color-scheme: dark)').matches?'escuro':'claro';
  function set(t){cur=t;document.documentElement.setAttribute('data-theme',t);
    btn.textContent=t==='claro'?'☾ Tema escuro':'☀ Tema claro';}
  btn.onclick=function(){set(cur==='claro'?'escuro':'claro');
    try{localStorage.setItem('xadrez-tema',cur);}catch(e){}};
  set(cur);
})();
