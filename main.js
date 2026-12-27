'use strict';
// This study owns only in-memory examples. Commands never contact a host.
const $ = id => document.getElementById(id);
const input = $('draft'), list = $('objects'), log = $('scroll');
const touch = matchMedia('(pointer: coarse), (max-width: 630px)');
const system = matchMedia('(prefers-color-scheme: dark)');
const root = document.documentElement;
function el(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function button(label, action) {
  const b = el('button', label);
  b.type = 'button';
  b.onclick = action;
  return b;
}
function say(message) { $('notice').textContent = message; }
function returnFocus() {
  if (touch.matches) input.blur();
  else input.focus({ preventScroll: true });
}

const labels = {
  new_session:'new', switch_session:'sessions', switch_model:'model', switch_agent:'agent',
  switch_agent_model:'agent-model', sub_sessions:'subs', select_variant:'variant', manage_mcp:'mcp',
  show_todos:'todos', show_tps:'tps', show_ttft:'ttft', show_cache:'cache', show_tree_usage:'usage',
  session_details:'details', summarize:'compact', generate_title:'title', export_session:'export',
  cycle_permission_mode:'permissions', toggle_help:'help', file_picker:'files', scroll_to_top:'top',
  scroll_to_bottom:'bottom', scroll_to_latest_user:'latest', go_to_parent:'parent', open_external_editor:'editor',
};
const descriptions = {
  sessions:'切换、改名或删除会话', new:'新建会话', model:'切换模型', agent:'切换或引用 Agent',
  usage:'上下文用量', permissions:'权限模式', variant:'模型变体', subs:'查看或停止子任务',
  files:'引用项目文件 #', skills:'引用技能 &', theme:'主题与配色', inventory:'全量能力清单',
  attach:'添加本机附件', shell:'模拟 Shell 模式', help:'交互说明', question:'体验内联提问',
  reset:'重置全部演示数据', custom:'自定义命令', prompts:'MCP Prompts', top:'回到顶部',
  bottom:'回到最新消息', latest:'最近的用户消息', todos:'任务进度', details:'会话详情',
};
const featured = ['sessions','new','model','agent','attach','files','skills','usage','permissions','theme','inventory','help','question','shell','subs','variant','reset'];
const commands = catalog.map(([id, name, hotkey]) => ({id, name, hotkey, cmd:labels[id] || id.replaceAll('_','-')}));
for (const cmd of ['attach','skills','theme','inventory','shell','reset','question','custom','prompts']) {
  commands.push({id:cmd, name:descriptions[cmd], cmd, hotkey:''});
}
const rank = cmd => featured.includes(cmd) ? featured.indexOf(cmd) : featured.length;
commands.sort((a,b) => rank(a.cmd) - rank(b.cmd));
const groups = [
  ['会话与模型','new sessions model agent agent-model subs variant undo sandbox quit'],
  ['环境与工具','workspace mcp set-env select-notifications select-data-masking files editor suspend'],
  ['其他示例命令',''],
];
$('count').textContent = `${catalog.length} 个示例命令，用于展示不同交互。部分命令仅有入口，所有操作均为本地模拟。`;
for (const [i,[heading]] of groups.entries()) {
  $('inventory').append(el('h3',heading));
  for (const c of commands.filter(c => catalog.some(([id]) => id === c.id))) {
    if (groups.findIndex(([,keys]) => !keys || keys.split(' ').includes(c.cmd)) !== i) continue;
    const row = el('div',''), desc = el('span', c.name);
    desc.append(el('small',`${c.id}  ${c.hotkey}`));
    row.append(el('code','/'+c.cmd),desc);
    $('inventory').append(row);
  }
}
const params = {
  sessions:[['open','打开'],['rename','改名'],['delete','删除']],
  agent:[['use','切换'],['mention','引用']], subs:[['open','查看'],['stop','停止']],
  files:[['mention','引用']], skills:[['mention','引用']], model:[['use','使用']],
};
const defaults = {sessions:'open',agent:'use',subs:'open',files:'mention',skills:'mention',model:'use'};
const prefixes = {agent:'@',files:'#',skills:'&'};
let serial = 0;
function session(name) {
  return {id:++serial, name, draft:'', messages:[], files:[], scroll:0, shell:false};
}
const sessions = ['命令菜单与会话切换','键盘与视口适配','工具调用时间线','修复权限提示','设计文件选择流程','整理开发文档','模型选择与变体','窗口焦点','审查权限提示','终端历史记录','Markdown 表格','代码块复制'].map(session);
const example = sessions[0];
let current = example;
const data = {
  sessions, model:['Astra','Sol','Luna'],
  agent:['Coder','Explore','General','Plan','Co-design','Deep-research'],
  files:['main.js','index.html','catalog.js','style.css','studio.css','phone.css'],
  skills:['review-code','write-tests'], subs:['审查交互','检查键盘事件'],
  variant:['low','medium','high'], mcp:['docs','workspace'], custom:['review-ui','check-build'],
  prompts:['summarize-changes','review-diff'], theme:['跟随系统','Indigo','Neutral','Spectrum'],
  permissions:['逐次询问','自动接受编辑'],
};
const state = {model:data.model[0],agent:'Coder',variant:'medium',theme:location.hash==='#s'?'Spectrum':'跟随系统',permissions:data.permissions[0]};
function tone() {
  const dark = state.theme === 'Neutral' || (state.theme === '跟随系统' && system.matches);
  root.toggleAttribute('data-dark',dark);
  root.dataset.tone = dark?'a':state.theme === 'Spectrum'?'s':'b';
}
system.onchange = tone;
tone();
let ctx = null, saved = null, pending = null, rename = null, running = null;
let rows = [], selected = 0, active = 0, composing = false, frame, deadline;
const nameOf = item => typeof item === 'string' ? item : item.name;
const status = () => current.shell ? '! Shell' : state.agent;
function controls() {
  const busy = running?.owner === current;
  const action = ctx || rename ? ['↵','确认'] : busy ? ['■','停止生成'] : current.shell ? ['▶','模拟执行'] : ['↑','发送'];
  $('send').textContent = action[0];
  $('send').setAttribute('aria-label', action[1]);
  $('send').disabled = !!ctx && (ctx.data ? !rows[selected] : !ctx.found.length);
  $('prompt').setAttribute('aria-label',ctx || pending || rename ? '取消' : '聚焦输入框');
  $('slash').setAttribute('aria-expanded',String(!!ctx));
  $('agent').textContent = status();
  $('model').textContent = state.model;
  $('cancelEdit').hidden = !(pending || rename) || !!ctx;
  document.body.classList.toggle('renaming',!!rename);
  document.body.classList.toggle('choosing',!!ctx);
  input.placeholder = current.shell ? '仅模拟命令，不会执行' : '输入消息，或用 / 查看命令';
  $('activity').hidden = !busy;
  $('activity').textContent = busy ? 'λ  正在模拟回复…' : '';
  $('files').hidden = !current.files.length || !!ctx;
  $('files').replaceChildren(...current.files.map(file => {
    const b = button(`${file}  −`, () => { current.files = current.files.filter(f => f !== file); controls(); });
    b.setAttribute('aria-label',`移除附件 ${file}`);
    return b;
  }));
  latest();
}
function size() {
  input.style.height='auto';
  input.style.height=Math.min(input.scrollHeight,104)+'px';
  const box=$('inputbox');
  box.style.removeProperty('--ghost-height');
  if(ctx?.data && $('suffix').textContent){
    const limit=Math.max(44,Math.min(104,Math.floor((window.visualViewport?.height||window.innerHeight)*.22)));
    box.style.setProperty('--ghost-height',Math.min(limit,Math.max(44,$('ghost').scrollHeight))+'px');
  }
  $('ghost').scrollTop=input.scrollTop;
}
function viewport(){
  const v=window.visualViewport;
  if(v && v.scale!==1)return;
  const h=Math.round(v?.height||window.innerHeight);
  root.style.setProperty('--visible',h+'px');
  root.style.setProperty('--top',(v?.offsetTop||0)+'px');
  document.body.classList.toggle('short',h<465);
  size();
}
function latest(){ $('latest').hidden=!!ctx || !$('info').hidden || log.scrollHeight-log.clientHeight-log.scrollTop<120; }
log.onscroll=latest;
$('latest').onclick=()=>{log.scrollTop=log.scrollHeight};
function full(show){
  $('info').hidden=!show;
  $('sample').hidden=show||current!==example;
  $('extra').hidden=show;
  $('topic').textContent=show?'‹ 返回会话':current.name;
  $('topic').setAttribute('aria-label',show?'返回会话':'切换会话');
  log.scrollTop=show?0:current.scroll;
  latest();
}
function renderMessages(){
  $('extra').replaceChildren();
  for(const m of current.messages){
    const block=el('section','');
    block.className=m.user?'user':'answer';
    block.append(el('label',m.user?'你':'Agent'),el('p',m.text));
    if(m.options){
      const actions=el('div','');actions.className='inline-actions';
      for(const option of m.options)actions.append(button(option,()=>{
        m.text+='\n› '+option;m.options=null;renderMessages();
      }));
      block.append(actions);
    }
    $('extra').append(block);
  }
  latest();
}
function append(owner,message,follow=true){
  owner.messages.push(message);
  if(owner!==current)return;
  if(!$('info').hidden && follow)full(false);
  const nearEnd=log.scrollHeight-log.clientHeight-log.scrollTop<100;
  renderMessages();
  if(follow||nearEnd)log.scrollTop=log.scrollHeight;
}
function selection(){return {text:input.value,start:input.selectionStart,end:input.selectionEnd,scroll:log.scrollTop}}
function reset(){
  ctx=null;rename=null;rows=[];
  document.body.classList.remove('rail');
  $('palette').hidden=true;
  $('suffix').textContent='';$('mirror').textContent='';
  input.removeAttribute('aria-activedescendant');
  cancelAnimationFrame(frame);
}
function clearPending(){clearTimeout(deadline);pending=null;$('pending').hidden=true}
function close(restore=true){
  reset();clearPending();
  if(restore && saved){input.value=saved.text;input.setSelectionRange(saved.start,saved.end)}
  const scroll=saved?.scroll;
  saved=null;size();say('');controls();
  if(scroll!==undefined)log.scrollTop=scroll;
}
function dismiss(){close();returnFocus()}
function openCmd(value){
  if(!saved)saved=selection();
  input.value=value;input.setSelectionRange(value.length,value.length);
  parse();returnFocus();
}
function show(s){current=s;input.value=s.draft;renderMessages();full(false);size();controls()}
function go(s){
  close();current.draft=input.value;
  if($('info').hidden)current.scroll=log.scrollTop;
  show(s);returnFocus();
}
function preview(){
  const item=rows[selected], q=ctx.query;
  const name=item?nameOf(item):'';
  $('mirror').textContent=input.value;
  $('suffix').textContent=!item?'':q&&!name.toLowerCase().startsWith(q.toLowerCase())?' → '+name:
    (/\s$/.test(input.value)||q||ctx.inline?'':' ')+name.slice(q.length);
  for(const [i,b] of [...list.children].entries())b.setAttribute('aria-selected',i===selected);
  $('position').textContent=touch.matches?`${rows.length} 项`:rows.length?`${selected+1} / ${rows.length}`:'0 / 0';
  if(item){
    input.setAttribute('aria-activedescendant','obj'+selected);
    say(touch.matches?'轻点对象补全 · ↵ 确认':'↑↓ 选对象 · Tab 补全 · Enter 确认 · Esc 取消');
  }else{
    input.removeAttribute('aria-activedescendant');
    say(rows.length?'轻点对象补全 · 〉 返回':'没有匹配的对象');
  }
  $('send').disabled=!item;
  size();
}
function center(){
  if(touch.matches || !ctx?.data || ctx.picked || !list.children.length)return;
  const h=list.children[0].offsetHeight;
  list.style.setProperty('--gap',Math.max(0,(list.clientHeight-h)/2)+'px');
  list.scrollTop=h*selected;
}
new ResizeObserver(center).observe(list);
list.onscroll=()=>{
  if(touch.matches || !ctx?.data || ctx.picked || !rows.length)return;
  const n=Math.min(rows.length-1,Math.max(0,Math.round(list.scrollTop/list.children[0].offsetHeight)));
  if(n!==selected){selected=n;preview()}
};
function objects(preferred){
  const {cmd,op,query}=ctx;
  document.body.classList.add('rail');$('kind').textContent='/'+cmd+'  '+op;
  rows=data[cmd].filter(o=>nameOf(o).toLowerCase().includes(query.toLowerCase()));
  const target=preferred??(cmd==='sessions'?(pending?.target||current):state[cmd]);
  selected=touch.matches ? -1 : Math.max(0,rows.indexOf(target));
  const exact=rows.findIndex(o=>nameOf(o).toLowerCase()===query.toLowerCase());
  if(exact>=0 && !preferred && !touch.matches)selected=exact;
  list.replaceChildren();
  if(touch.matches)list.scrollTop=0;
  rows.forEach((item,i)=>{
    const b=button('',()=>{
      if(touch.matches){selected=i;complete();return}
      if(selected===i){complete();return}
      selected=i;center();preview();returnFocus();
    });
    b.id='obj'+i;b.setAttribute('role','option');
    const meta=item.id?'#'+item.id+(item===current?' · 当前':''):state[cmd]===item?'当前':cmd;
    if(item===current || state[cmd]===item)b.setAttribute('aria-current','true');
    b.append(el('span',nameOf(item)),el('small',meta));
    b.onmousedown=e=>e.preventDefault();list.append(b);
  });
  preview();center();frame=requestAnimationFrame(center);
}
function options(items,paramsMode=false){
  const box=$('choices');box.replaceChildren();box.scrollTop=0;
  $('palette').hidden=paramsMode&&!items.length;
  $('palette').dataset.params=paramsMode;
  $('heading').textContent=items.length?`命令 · ${items.length}`:'无匹配命令';active=0;
  items.forEach(([key,title,run,shortcut],i)=>{
    const b=button('',run);
    b.append(el('code',key),el('span',title),el('kbd',shortcut||''));
    b.setAttribute('aria-selected',paramsMode?ctx.op===key:i===0);
    b.onmousedown=e=>e.preventDefault();box.append(b);
  });
  controls();
}
function setOp(op){
  const item=rows[selected];
  input.value='/'+ctx.cmd+' '+op+' ';
  parse(item);returnFocus();
}
function parse(preferred){
  size();if(rename||composing)return;
  const old=ctx;
  reset();say('');
  const text=input.value;
  const inline=!text.startsWith('/')&&!current.shell && /(?:^|\s)([@#&])([^\s]*)$/.exec(text.slice(0,input.selectionStart));
  if(inline && input.selectionStart===input.selectionEnd){
    const start=input.selectionStart-inline[2].length-1;
    saved={...selection(),text:text.slice(0,start)+text.slice(input.selectionStart),start,end:start,scroll:saved?.scroll??log.scrollTop};
    ctx={cmd:{'@':'agent','#':'files','&':'skills'}[inline[1]],op:'mention',query:inline[2],data:true,inline:true};
    objects();options([],true);return;
  }
  if(!text.startsWith('/')){
    if(!text && saved && !old?.inline)close();
    else{saved=null;if(text&&pending)clearPending();controls()}
    return;
  }
  if(!saved)saved={text:'',start:0,end:0,scroll:log.scrollTop};
  const match=text.match(/^\/(\S*)(?:\s+([\s\S]*))?$/);
  const cmd=match[1].toLowerCase(),tail=match[2]||'';
  if(Object.hasOwn(data,cmd)){
    const choices=params[cmd]||[],first=tail.split(/\s/)[0],explicit=choices.some(([op])=>op===first);
    const op=explicit?first:defaults[cmd]||'select';
    const query=explicit?tail.slice(first.length).trimStart():tail;
    ctx={cmd,op,query,data:true,explicit};objects(preferred);
    options(choices.map(([id,name])=>[id,name,()=>setOp(id)]),true);return;
  }
  const found=commands.filter(c=>[c.cmd,c.name,c.id,descriptions[c.cmd]||''].some(s=>s.toLowerCase().includes(cmd)))
    .sort((a,b)=>Number(b.cmd===cmd)-Number(a.cmd===cmd));
  ctx={cmd,found};options(found.map(c=>['/'+c.cmd,descriptions[c.cmd]||c.name,()=>run(c),c.hotkey]));
}
function insertReference(cmd,item){
  close();input.setRangeText(prefixes[cmd]+item+' ',input.selectionStart,input.selectionEnd,'end');size();input.focus();
}
function complete(){
  if(!ctx)return;
  if(!ctx.data){if(ctx.found[active])openCmd('/'+ctx.found[active].cmd);return}
  const item=rows[selected];if(!item)return;
  if(ctx.op==='mention')return insertReference(ctx.cmd,item);
  // Accept text only. Keep the object identity and never execute a selection here.
  input.value='/'+ctx.cmd+' '+(ctx.explicit?ctx.op+' ':'')+nameOf(item);
  if(touch.matches){
    ctx.picked=true;
    cancelAnimationFrame(frame);
    document.body.classList.remove('rail');
    $('palette').hidden=true;
    $('suffix').textContent='';$('mirror').textContent='';
    input.removeAttribute('aria-activedescendant');
    input.setSelectionRange(input.value.length,input.value.length);
    say(ctx.op==='delete'?'↵ 请求删除 · 〉 取消':'');
    size();controls();
    if(saved)log.scrollTop=saved.scroll;
  }else parse(item);
  returnFocus();
}
$('suffix').onpointerdown=e=>e.preventDefault();
$('suffix').onclick=complete;
function remove(item){
  if(!pending||pending.target!==item||Date.now()>pending.until){
    clearPending();pending={target:item,until:Date.now()+30000};
    $('pending').hidden=false;
    $('pending').textContent=`删除「${item.name}」 #${item.id} · 30 秒内再次输入 /sessions delete 并选同一会话`;
    deadline=setTimeout(()=>{close();say('删除请求已过期')},30000);
    reset();input.value='';size();say('不会删除真实会话');controls();returnFocus();return;
  }
  const i=sessions.indexOf(item);if(i<0)return close();
  if(running?.owner===item)stop();
  sessions.splice(i,1);close();if(!sessions.length)sessions.push(session('新会话'));
  if(current===item)show(sessions[0]);say('已移除模拟会话 · '+item.name);returnFocus();
}
function chooseData(){
  const item=rows[selected];if(!item)return;
  const {cmd,op}=ctx;
  if(cmd==='sessions'){
    if(op==='delete')return remove(item);
    if(op==='rename'){
      reset();clearPending();rename=item;input.value=item.name;controls();size();input.focus();input.select();say('输入新标题 · ↵ 保存');return;
    }
    return go(item);
  }
  if(op==='mention')return insertReference(cmd,item);
  close();
  if(Object.hasOwn(state,cmd)){
    state[cmd]=item;if(cmd==='theme')tone();if(cmd==='agent')current.shell=false;
    say(`${cmd} · ${item}`);
  }else if(cmd==='subs' && op==='stop'){
    data.subs.splice(data.subs.indexOf(item),1);say('已停止模拟子任务 · '+item);
  }else say(`模拟选择 · ${op} ${item} · 未执行`);
  controls();returnFocus();
}
function run(c){
  if(!c)return;
  const cmd=c.cmd;
  if(Object.hasOwn(data,cmd))return openCmd('/'+cmd+' ');
  if(cmd==='new'){const s=session('新会话 '+(serial+1));sessions.unshift(s);go(s);return}
  close();returnFocus();
  switch(cmd){
    case 'inventory':
      if($('info').hidden)current.scroll=log.scrollTop;
      full($('info').hidden);break;
    case 'reset':location.reload();break;
    case 'attach':$('pickFile').click();break;
    case 'shell':current.shell=!current.shell;controls();say(current.shell?'仅模拟，不执行命令 · 点 ! Shell 退出':'返回消息模式');break;
    case 'question':append(current,{text:'这次希望优先查看哪一部分？',options:['命令菜单','会话切换','输入区域']});break;
    case 'usage':say('模拟用量 · 32% · 41k / 128k · 缓存命中 72%');break;
    case 'details':say(`${current.name} · ${state.agent} · ${state.model} · ${state.variant} · ${state.permissions}`);break;
    case 'todos':say('2/4 · 已完成输入与补全，待测试旋转和长会话');break;
    case 'top':log.scrollTop=0;break;
    case 'bottom':log.scrollTop=log.scrollHeight;break;
    case 'latest':[...log.querySelectorAll('.user')].filter(node=>node.offsetHeight).at(-1)?.scrollIntoView({block:'start'});break;
    case 'help':say('〉 返回 · / 命令 · @ 引用 Agent · # 文件 · & 技能 · /inventory 全量 · /reset 重置');break;
    default:say('仅展示入口 · '+c.name+' · 未执行');
  }
}
function stop(){
  if(!running)return;
  const owner=running.owner;clearTimeout(running.timer);running=null;controls();
  append(owner,{text:'已停止本次模拟生成。'},false);
}
function submit(){
  if(composing)return;
  if(rename){if(!input.value.trim())return;rename.name=input.value.trim();$('topic').textContent=current.name;dismiss();return}
  if(ctx)return ctx.data?chooseData():run(ctx.found[active]);
  if(running?.owner===current)return stop();
  if(!input.value.trim()&&!current.files.length)return;
  if(running){say('另一个会话正在模拟生成，请稍候');return}
  clearPending();say('');
  const owner=current;
  const text=[current.shell?'$ '+input.value:input.value,...owner.files.map(name=>'↳ '+name)].filter(Boolean).join('\n');
  input.value='';owner.files=[];size();
  append(owner,{user:true,text});
  if(owner.shell){append(owner,{text:'模拟 Shell · 未执行任何命令。'});controls();return}
  running={owner,timer:setTimeout(()=>{
    running=null;controls();append(owner,{text:'这是本地模拟回复。试试 /sessions 切换会话，或输入 /question 体验内联提问。'},false);
  },3200)};
  controls();log.scrollTop=log.scrollHeight;
}
function attach(files){
  for(const f of files)if(!current.files.includes(f.name))current.files.push(f.name);
  controls();say('仅显示附件名，不读取或上传文件');
}
$('pickFile').onchange=e=>{if(e.target.files.length)attach(e.target.files);e.target.value=''};
input.onpaste=e=>{if(!ctx&&!rename&&e.clipboardData?.files.length){e.preventDefault();attach(e.clipboardData.files)}};
input.oncompositionstart=()=>composing=true;
input.oncompositionend=()=>{composing=false;parse()};
input.oninput=()=>parse();input.onscroll=()=>$('ghost').scrollTop=input.scrollTop;
input.onkeydown=e=>{
  if(e.isComposing||composing||e.keyCode===229)return;
  if(e.key==='Enter'&&!e.shiftKey&&(!touch.matches||ctx||rename||e.ctrlKey||e.metaKey)){
    e.preventDefault();if(!e.repeat)submit();return;
  }
  if(!ctx||ctx.picked)return;
  const step=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0;
  if(step&&ctx.data&&rows.length){
    e.preventDefault();selected=Math.max(0,Math.min(rows.length-1,selected+step));
    if(touch.matches)list.children[selected].scrollIntoView({block:'nearest'});else center();
    preview();
  }
  else if(step&&ctx.found?.length){
    e.preventDefault();active=(active+step+ctx.found.length)%ctx.found.length;
    const bs=[...$('choices').children];bs.forEach((b,i)=>b.setAttribute('aria-selected',i===active));bs[active].scrollIntoView({block:'nearest'});
  }else if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();complete()}
};
document.onkeydown=e=>{
  if(e.isComposing||composing)return;
  if(e.key==='Escape'){
    if(ctx||rename||pending)dismiss();else if(!$('info').hidden)full(false);else if(running?.owner===current)stop();else input.blur();
  }
  const shortcut={p:'/',s:'/sessions ',l:'/model ',n:'/new'}[e.key];
  if(e.ctrlKey&&shortcut&&!e.altKey&&!e.metaKey&&!rename){e.preventDefault();if(e.key==='n')run({cmd:'new'});else openCmd(shortcut)}
};
$('cancelEdit').onclick=dismiss;
$('prompt').onclick=()=>ctx||pending||rename?dismiss():input.focus({preventScroll:true});
document.addEventListener('click',event=>{
  if(!ctx||event.target.closest('button,textarea,summary,a,#pending,#suffix'))return;
  if(event.target.closest('#scroll,.palettehead,.asidehead')||event.target===list)dismiss();
});
$('slash').onclick=()=>ctx||rename?dismiss():openCmd('/');
$('model').onclick=()=>openCmd('/model ');
$('agent').onclick=()=>current.shell?run({cmd:'shell'}):openCmd('/agent ');
$('topic').onclick=()=>!$('info').hidden?full(false):openCmd('/sessions ');
$('usage').onclick=()=>run({cmd:'usage'});
$('send').onclick=submit;
const approval=$('approval');
function decide(label){approval.replaceChildren(el('span',label+' · 模拟'))}
function deny(){
  approval.replaceChildren(button('直接拒绝',()=>decide('已拒绝')),button('附理由',()=>{
    const reason=el('input','');reason.placeholder='拒绝理由';reason.setAttribute('aria-label',reason.placeholder);
    approval.replaceChildren(reason,button('拒绝',()=>decide('已拒绝 · '+reason.value)),button('返回',deny));reason.focus();
  }),button('返回',ask));
}
function ask(){
  approval.replaceChildren(button('拒绝',deny),button('本次会话',()=>decide('已允许本次会话')),button('允许一次 →',()=>decide('已允许一次')));
}
ask();
window.visualViewport?.addEventListener('resize',viewport);
window.visualViewport?.addEventListener('scroll',viewport);
window.addEventListener('resize',viewport);
show(current);viewport();controls();
