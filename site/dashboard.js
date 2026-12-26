{
const D=JSON.parse(document.getElementById('data').textContent),$=id=>document.getElementById(id);
const P=D.posts.map((p,i)=>({i,id:p[0],text:p[1].replace(/(\s*https:\/\/t\.co\/\w+)+\s*$/,''),who:p[2],src:p[3],day:p[4],c:p[5],near:p[6],when:p[7]??p[4]}));
const C=D.concepts.map((c,i)=>({i,cid:c[0],label:c[1],short:c[2],kind:c[3],x:c[4],y:c[5],twins:new Set(c[6]),usual:c[7],proper:c[8]===1,many:c[8]===2}));
{const taken=new Set(C.map(c=>c.short));for(const c of C)if(c.many&&!taken.has(c.short+'s'))c.short+='s'}
const ORD=D.ordinary.posts,TRIED=D.ordinary.tried; // How many ordinary posts there are to compare with; `usual` says in how many of them a concept appears.
for(const p of P){p.low=(p.text+' '+p.who).toLowerCase();p.year=p.day==null?null:new Date(p.day*864e5).getUTCFullYear()}
const years=[...new Set(P.map(p=>p.year).filter(y=>y!=null))].sort((a,b)=>a-b),Y0=years[0],Y1=years.at(-1);
const hasLiked=P.some(p=>p.src&1),hasSaved=P.some(p=>p.src&2);
const dated=P.filter(p=>p.day!=null),timed=D.posts.filter(p=>p[7]!=null).length; // How many have a date for the like itself.
const S={sel:[],src:0,from:Y0,to:Y1,q:'',tab:'topics',sort:'new',like:null,shown:30,random:null};
// Hidden concepts are remembered, except on the web page, which promises to keep nothing.
let hidden=new Set();try{if(!D.visit)hidden=new Set(JSON.parse(localStorage.getItem('uce-hidden')||'[]'))}catch{}
const nf=new Intl.NumberFormat('en'),num=n=>nf.format(n);
const pct=x=>x>0&&x<.001?'<0.1%':(100*x).toFixed(x<.1?1:0)+'%',posts=n=>num(n)+(n===1?' post':' posts');
const date=d=>d==null?'date unknown':new Date(d*864e5).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
// Post text and labels only ever enter the page as text nodes.
const h=(tag,props={},...kids)=>{const e=document.createElement(tag);for(const[k,v]of Object.entries(props)){if(v==null)continue;if(k.startsWith('on'))e.addEventListener(k.slice(2),v);else if(k==='style')e.style.cssText=v;else if(k==='class')e.className=v;else e.setAttribute(k,v)}e.append(...kids.flat().filter(k=>k!=null));return e};
const fill=(e,...kids)=>e.replaceChildren(...kids.flat().filter(k=>k!=null));

/* Tooltip */
const tip=$('tip');
const showTip=(e,head,...lines)=>{fill(tip,h('b',{},head),lines.filter(Boolean).map(l=>h('div',{},l)));const r=e.currentTarget?.getBoundingClientRect?.()||{left:0,bottom:0};
  const x=e.clientX||r.left,y=e.clientY||r.bottom,b=tip.getBoundingClientRect();tip.style.left=Math.max(8,Math.min(x+14,innerWidth-b.width-8))+'px';tip.style.top=(y+18+b.height>innerHeight?Math.max(8,y-b.height-12):y+18)+'px';tip.style.visibility='visible'};
const hideTip=()=>tip.style.visibility='hidden';
const tips=(e,...a)=>{for(const t of['pointermove','focus'])e.addEventListener(t,ev=>showTip(ev,...a.map(x=>typeof x==='function'?x():x)));for(const t of['pointerleave','blur'])e.addEventListener(t,hideTip);return e};
addEventListener('scroll',hideTip,{passive:true,capture:true});

/* Slices */
const match=p=>(!S.src||(p.src&S.src))&&(p.year==null?S.from===Y0&&S.to===Y1:p.year>=S.from&&p.year<=S.to)&&(!S.q||p.low.includes(S.q));
const count=list=>{const n=new Uint32Array(C.length);for(const p of list)for(const c of p.c)n[c]++;return n};
const usable=c=>c.kind===0&&!hidden.has(c.cid); // Topics. Words and styles only turn up in searches, and in the section on styles.
// Largest first, skipping concepts that light up on nearly the same posts as one already listed.
const distinct=(list,limit)=>{const out=[];for(const c of list){if(out.length>=limit)break;if(!out.some(o=>o.twins.has(c.i)))out.push(c)}return out};
let base=[],baseN=[],picked=[];

/* Chance: every claim that something stands out goes through these. tools/check_chance.mjs tests them on shuffled posts. */
const LF=[0];const lf=n=>{while(LF.length<=n)LF.push(LF.at(-1)+Math.log(LF.length));return LF[n]};
// Chance that groups of a and b posts out of n share k or more, if one has nothing to do with the other (hypergeometric).
const atLeast=(k,a,b,n)=>{const low=Math.max(0,a+b-n),high=Math.min(a,b);if(k<=low)return 1;if(k>high)return 0;
  const term=j=>Math.exp(lf(a)-lf(j)-lf(a-j)+lf(n-a)-lf(b-j)-lf(n-a-b+j)-lf(n)+lf(b)+lf(n-b));let s=0;
  if(k>a*b/n){for(let j=k,t=term(k);j<=high&&t>s*1e-16;j++){s+=t;t*=(a-j)*(b-j)/((j+1)*(n-a-b+j+1))}return Math.min(1,s)}
  for(let j=k-1,t=term(k-1);j>=low&&t>s*1e-16;j--){s+=t;t*=j*(n-a-b+j)/((a-j+1)*(b-j+1))}return Math.max(0,1-s)};
// The entries that stand out once we allow for how many were tried, at a 10% false discovery rate (Benjamini and Hochberg).
const standOut=(list,tried=list.length)=>{const l=[...list].sort((a,b)=>a.p-b.p);let cut=0;l.forEach((c,i)=>{if(c.p<=.1*(i+1)/tried)cut=i+1});return l.slice(0,cut)};
// Concepts whose share differs between two groups of posts. A concept needs 5 posts to be tried.
const contrast=(ids,na,A,nb,B)=>standOut(ids.filter(i=>na[i]+nb[i]>=5).map(i=>{const k=na[i]+nb[i],N=A+B;
  return{i,a:na[i]/A,b:nb[i]/B,p:Math.min(1,2*Math.min(atLeast(nb[i],k,B,N),1-atLeast(nb[i]+1,k,B,N)))}}));
// Concepts clearly more common in N posts than in M ordinary ones: `n` and `usual` say how many of each a concept is on in.
// It takes 3 posts and one and a half times the ordinary share to count. `tried` is how many concepts ordinary posts have
// 3 times or more: all of them had the chance to stand out by luck, also those that never came up here.
const times=(n,N,usual,M)=>n/N/((usual+.5)/(M+.5));
const beyond=(list,N,M,tried)=>standOut(list.filter(c=>c.n>=3).map(c=>({...c,p:atLeast(c.n,c.n+c.usual,N,N+M),x:times(c.n,N,c.usual,M)})),tried+list.filter(c=>c.usual<3&&c.n+c.usual>=3).length).filter(c=>c.x>=1.5).sort((a,b)=>b.n*Math.log(Math.min(b.x,50))-a.n*Math.log(Math.min(a.x,50)));
// Upper tail of a chi-square with k degrees of freedom (Wilson and Hilferty, with the normal tail from Abramowitz and Stegun 26.2.17).
const chiTail=(x,k)=>{const v=2/(9*k),z=(Math.cbrt(x/k)-1+v)/Math.sqrt(v),t=1/(1+.2316419*Math.abs(z)),q=Math.exp(-z*z/2)/Math.sqrt(2*Math.PI)*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));return z>0?q:1-q};
// For each concept, the chance that its posts spread over the periods this unevenly if time made no difference. `rows` has
// each concept's posts per period and `all` every post per period. The usual formula needs 5 expected posts everywhere.
// With fewer, this shuffles all posts and deals them out: the first t of them stand in for a concept with t posts.
const drift=(rows,all,random)=>{const N=all.reduce((s,v)=>s+v,0),e=all.map(n=>n/N),least=Math.min(...e),few=[],TRIES=20000;
  const uneven=(o,e,t)=>o.reduce((s,v,k)=>s+v*v/e[k],0)/t-t;
  const p=rows.map(seen=>{const t=seen.reduce((s,v)=>s+v,0);if(t<400&&t*least<5){const f={t,real:uneven(seen,e,t)-1e-9,hits:0};few.push(f);return f}
    const o=[],m=[];seen.forEach((v,k)=>{if(o.length&&t*m.at(-1)<5){o[o.length-1]+=v;m[m.length-1]+=e[k]}else{o.push(v);m.push(e[k])}});
    if(o.length>1&&t*m.at(-1)<5){const v=o.pop(),w=m.pop();o[o.length-1]+=v;m[m.length-1]+=w}return o.length<2?1:chiTail(uneven(o,m,t)/(1-t/N||1),o.length-1)});
  if(few.length){const deck=new Uint16Array(N),o=new Uint32Array(all.length),order=[...few].sort((a,b)=>a.t-b.t);let at=0;all.forEach((n,k)=>{deck.fill(k,at,at+=n)});
    for(let r=0;r<TRIES;r++){let i=0,q=0;o.fill(0);for(const f of order){for(;i<f.t;i++){const j=i+Math.floor(random()*(N-i)),k=deck[j];deck[j]=deck[i];deck[i]=k;q+=(2*o[k]+++1)/e[k]}if(q/f.t-f.t>=f.real)f.hits++}}}
  return p.map(v=>v.hits==null?v:(v.hits+1)/(TRIES+1))};
// Repeatable random numbers (mulberry32), so the same posts always give the same answer.
const seeded=a=>()=>{a=a+0x6d2b79f5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
/* End of chance */

/* Map */
const NS='http://www.w3.org/2000/svg',svg=$('map'),ruler=document.createElement('canvas').getContext('2d');
const sv=(t,a)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);return e};
const wrapText=(text,r)=>{for(let size=Math.min(24,Math.max(11,r*.36));size>=11;size-=1){ruler.font=`600 ${size}px system-ui,"Segoe UI",sans-serif`;const words=text.split(' '),lh=size*1.12;
  for(let n=1;n<=4;n++){const lines=[];let k=0;for(let l=0;l<n&&k<words.length;l++){const y=Math.abs((l-(n-1)/2)*lh)+lh/2,w=2*Math.sqrt(Math.max(0,(r-4)**2-y*y));let line='';while(k<words.length&&ruler.measureText(line?line+' '+words[k]:words[k]).width<=w){line=line?line+' '+words[k]:words[k];k++}if(!line)break;lines.push(line)}if(k===words.length)return{lines,size,lh}}}return null};
// The first part of a name says enough: "Food" for "Food and culinary topics". Not when it is vague, as in "Expressions and mentions of thanks".
const VAGUE=/^(The|A|An|Large|Local|Named?|Names|Titles|Lists|Topics|Content|Text|Information|Questions|Answers|Mentions|Expressions|Descriptions|Explanations|Definitions|Statements|References|Requests|Requirements|Instructions|Announcements|Discussions|Meaning|Timing|Finding|Changing|Solving|Connecting|Transferring|Absence|Presence|Negative|Positive|\S+(ical|ional|omic|thnic)(?= $)) /;
const part=text=>{const p=text.split(/ and | or |, |\/| \u2013 /)[0];return VAGUE.test(p+' ')?text:p};
// The whole name if it fits, else its first part, else at least two whole words of it.
const fitLabel=(text,r)=>{const p=part(text),words=p.split(' ');let fit=wrapText(text,r)||wrapText(p,r);for(let n=words.length-1;n>1&&!fit&&!VAGUE.test(p);n--)if(!/^(and|or|of|the|a|an|in|to|for|with|word)$/.test(words[n-1]))fit=wrapText(words.slice(0,n).join(' ')+'\u2026',r);return fit};
// On the map, "Food and culinary topics" is just "Food", unless a bigger island has that name.
const mapNames=list=>{const taken=new Set(),names=new Map();for(const c of list){const p=/ (topics|content|concepts|text)$/.test(c.short)?part(c.short):c.short,name=taken.has(p.toLowerCase())?c.short:p;taken.add(name.toLowerCase());names.set(c.i,name)}return names};
// An island's outline: a circle with a slightly uneven edge, always the same one for the same topic. `out` pushes the edge out, for shallow water.
const coast=(n,out=0)=>{let d='';const s=n.c.cid;for(let i=0;i<48;i++){const a=i/24*Math.PI,r=(n.r+out)*(1+.04*Math.sin(3*a+s)+.028*Math.sin(5*a+s*2.3)+.016*Math.sin(9*a+s*.7));d+=(i?'L':'M')+(n.x+r*Math.cos(a)).toFixed(1)+' '+(n.y+r*Math.sin(a)).toFixed(1)}return d+'Z'};
let lastW=0;
function drawMap(){
  const W=svg.clientWidth,H=svg.clientHeight;if(!W)return;lastW=W;svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.replaceChildren();
  const max=Math.min(W,H)*.16,size=l=>Math.sqrt(.52*W*H/Math.PI/l.reduce((s,c)=>s+baseN[c.i],0)),radius=(c,k)=>Math.min(max,k*Math.sqrt(baseN[c.i]));
  let nodes=distinct(C.filter(c=>usable(c)&&baseN[c.i]>0).sort((a,b)=>baseN[b.i]-baseN[a.i]||a.cid-b.cid),90);
  // As many topics as fit with a readable name. The list has them all.
  while(nodes.length>18&&size(nodes)*Math.sqrt(baseN[nodes.at(-1).i])<24)nodes.pop();
  const names=mapNames(nodes);{const k=size(nodes),taken=new Set(),named=nodes.filter(c=>{const shown=fitLabel(names.get(c.i),radius(c,k))?.lines.join(' ').toLowerCase();return shown&&!taken.has(shown)&&taken.add(shown)});if(named.length>5)nodes=named}
  if(!nodes.length){const t=sv('text',{x:W/2,y:H/2,'text-anchor':'middle',fill:'var(--mi)'});t.textContent='No topics in these posts';svg.append(t);return}
  const k=size(nodes),xs=nodes.map(c=>c.x),ys=nodes.map(c=>c.y),x0=Math.min(...xs),xr=Math.max(...xs)-x0||1,y0=Math.min(...ys),yr=Math.max(...ys)-y0||1,E=16;
  const N=nodes.map(c=>{const r=Math.max(9,radius(c,k)),ax=E+r+(c.x-x0)/xr*(W-2*r-2*E),ay=E+r+(c.y-y0)/yr*(H-2*r-2*E);return{c,r,ax,ay,x:ax,y:ay}});
  for(let it=0;it<320;it++){const pull=.03*(1-it/320);for(const n of N){n.x+=(n.ax-n.x)*pull;n.y+=(n.ay-n.y)*pull}
    for(let i=0;i<N.length;i++)for(let j=i+1;j<N.length;j++){const a=N[i],b=N[j];let dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);const need=(a.r+b.r)*1.015;if(d<need){if(d<.01){dx=.5-(i%3)/2;dy=1;d=1}const m=(need-d)/d,wa=b.r/(a.r+b.r);a.x-=dx*m*wa;a.y-=dy*m*wa;b.x+=dx*m*(1-wa);b.y+=dy*m*(1-wa)}}
    for(const n of N){n.x=Math.max(n.r+E,Math.min(W-n.r-E,n.x));n.y=Math.max(n.r+E,Math.min(H-n.r-E,n.y))}}
  for(const[out,color]of[[24,'--s1'],[11,'--s2']])svg.append(sv('path',{d:N.map(n=>coast(n,out)).join(''),style:`fill:var(${color})`}));
  const near=S.sel.length?count(picked):null;
  for(const n of N){const c=n.c,on=S.sel.includes(c.i);
    const g=sv('g',{class:'isle'+(hot.has(c.i)?' hot':'')+(on?' on':near&&!near[c.i]?' dim':''),tabindex:0,role:'button','aria-pressed':on,'aria-label':`${c.label}, ${posts(baseN[c.i])}${hot.has(c.i)?', clearly more common than in ordinary posts':''}`});
    g.append(sv('path',{d:coast(n)}));const fit=fitLabel(names.get(c.i),n.r);
    if(fit)fit.lines.forEach((l,i)=>{const t=sv('text',{x:n.x.toFixed(1),y:(n.y+(i-(fit.lines.length-1)/2)*fit.lh+fit.size*.35).toFixed(1),'font-size':fit.size.toFixed(1)});t.textContent=l;g.append(t)});
    tips(g,c.label,`${posts(baseN[c.i])}, ${pct(baseN[c.i]/base.length)} of those shown`,usually(c),near&&!on?`${posts(near[c.i])} in your selection`:null);
    g.addEventListener('click',()=>toggle(c.i));g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle(c.i)}});svg.append(g)}
}
const usually=c=>{const x=times(baseN[c.i],base.length,c.usual,ORD),share=c.usual?`${pct(c.usual/ORD)} of ordinary posts`:'none of the ordinary posts';return hot.has(c.i)?`${x>=50?'Over 50':x>=10?Math.round(x):x.toFixed(1)}× as common as usual (${share})`:`Against ${share}`};

/* Panel */
const chip=(c,on)=>tips(h('button',{class:'chip'+(on?' on':''),onclick:()=>toggle(c.i)},c.short+(on?' ×':'')),c.label);
// A bar for the share of your posts, with a line at the share of ordinary posts.
const versus=(share,usual,m,on)=>h('span',{class:'tr'+(on?' hot':'')},h('i',{style:`width:${Math.max(.8,100*share/m)}%`}),usual==null?null:h('u',{style:`left:min(${100*usual/m}%,100% - 2px)`}));
// Months, quarters or years, whichever suits how spread out the posts are; a thin early stretch becomes one "Before" column.
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const periods=list=>{const days=list.map(p=>p.when).filter(d=>d!=null).sort((a,b)=>a-b);if(!days.length)return{keys:[],of:()=>null};
  const spread=days[Math.floor(.9*(days.length-1))]-days[Math.floor(.1*(days.length-1))],step=spread<400?1:spread<1100?3:12;
  const at=d=>{const t=new Date(d*864e5);return Math.floor((t.getUTCFullYear()*12+t.getUTCMonth())/step)},name=k=>{const y=Math.floor(k*step/12),m=k*step%12;return step===12?String(y):step===3?`${y} Q${m/3+1}`:`${MON[m]} ${y}`};
  const n={};for(const d of days){const k=at(d);n[k]=(n[k]||0)+1}let first=at(days[0]);const last=at(days.at(-1)),start=first;while(first<last&&(n[first]||0)<8)first++;
  if((n[first]||0)<8||first-start<2)first=start;const early=first>start?`Before ${name(first)}`:null,keys=early?[early]:[];for(let k=first;k<=last;k++)keys.push(name(k));
  return{keys,of:p=>{if(p.when==null)return null;const k=at(p.when);return k<first?early:name(k)}}};
const postCard=p=>{const cs=p.c.map(i=>C[i]).filter(c=>usable(c)&&!S.sel.includes(c.i));
  return h('article',{class:'post'},h('div',{class:'t'},p.text),h('div',{class:'meta'},p.who?h('span',{},'@'+p.who):null,h('span',{},date(p.day)),p.src&1?h('span',{class:'tag',style:'--c:var(--liked)'},'Liked'):null,p.src&2?h('span',{class:'tag',style:'--c:var(--saved)'},'Bookmarked'):null,
    p.near.length?h('button',{class:'lnk',onclick:()=>{S.like=p.i;S.sel=[];S.tab='posts';S.shown=30;render();focusPanel()}},'More like this'):null,D.sample?null:h('a',{href:'https://x.com/i/web/status/'+p.id,target:'_blank',rel:'noopener noreferrer'},'Open on X')),
    cs.length?h('div',{class:'chips'},distinct(cs,5).map(c=>chip(c))):null)};
function drawPicked(){
  const e=$('picked');if(S.like!=null){fill(e,h('div',{class:'chips'},h('button',{class:'chip on',onclick:()=>{S.like=null;render()}},'More like one post ×')),h('p',{class:'sub'},'The post you chose, then its closest matches in meaning.'));return}
  if(!S.sel.length){fill(e);return}
  const cs=S.sel.map(i=>C[i]),kids=[h('div',{class:'chips'},cs.map(c=>chip(c,true)))];
  if(cs.length===1){const c=cs[0],n=picked.length,{keys,of}=periods(base);if(c.label!==c.short)kids.push(h('p',{},c.label));kids.push(h('p',{class:'sub'},`${posts(n)}, ${pct(n/(base.length||1))} of those shown. ${usually(c)}.`));
    if(keys.length>1){const by={};for(const p of picked){const k=of(p);by[k]=(by[k]||0)+1}const m=Math.max(1,...keys.map(k=>by[k]||0));kids.push(h('div',{style:`max-width:${keys.length*26}px`},h('div',{class:'months'},keys.map(k=>tips(h('span',{},h('i',{style:`height:${100*(by[k]||0)/m}%`})),posts(by[k]||0),k))),h('div',{class:'ends'},h('span',{},keys[0]),h('span',{},keys.at(-1)))))}}
  const co=count(picked),others=C.filter(c=>usable(c)&&!S.sel.includes(c.i)&&!cs.some(s=>s.twins.has(c.i))&&baseN[c.i]>1);
  const mates=distinct(standOut(others.filter(c=>co[c.i]>1).map(c=>({...c,p:atLeast(co[c.i],picked.length,baseN[c.i],base.length),s:co[c.i]*Math.log(co[c.i]*base.length/(picked.length*baseN[c.i]))})),others.length).sort((a,b)=>b.s-a.s),5);
  if(mates.length)kids.push(h('div',{class:'chips'},h('span',{class:'sub',style:'font-size:14px;padding:3px 0'},'Often with'),mates.map(c=>chip(C[c.i]))));
  if(cs.length===1&&cs[0].kind===0)kids.push(h('div',{},h('button',{class:'lnk',style:'font-size:14px',onclick:()=>{hidden.add(cs[0].cid);saveHidden();S.sel=[];render()}},'Hide this topic')));
  fill(e,kids)}
const saveHidden=()=>{try{if(!D.visit)localStorage.setItem('uce-hidden',JSON.stringify([...hidden]))}catch{}};
let find='';
function drawBody(){
  const b=$('body');for(const t of['topics','posts'])$('tab-'+t).setAttribute('aria-selected',S.tab===t);
  $('tab-posts').textContent=`Posts (${num(S.like!=null?P[S.like].near.length+1:picked.length)})`;
  if(S.tab==='topics'){
    const list=h('div',{class:'list'}),draw=()=>{const some=S.sel.length>0,n=some?count(picked):baseN,N=(some?picked:base).length||1,most=(a,b)=>n[b.i]-n[a.i]||a.cid-b.cid;
      const row=(c,m)=>h('button',{class:'row',onclick:()=>toggle(c.i),title:c.label===c.short?null:c.label},h('span',{class:'nm'},c.short),h('span',{class:'n'},num(n[c.i])),versus(n[c.i]/N,some?null:c.usual/ORD,m,!some&&hot.has(c.i)));
      const group=(name,l,m)=>l.length?[h('h3',{},name),...l.map(c=>row(c,m))]:[];
      if(find||some){const all=C.filter(c=>(find?!hidden.has(c.cid)&&c.label.toLowerCase().includes(find):usable(c))&&n[c.i]>0&&!S.sel.includes(c.i)).sort(most),show=(find?all:distinct(all,150)).slice(0,150),m=show.length?n[show[0].i]/N:1;
        fill(list,show.length?group(find?'Topics, words and styles':'Also in these posts',show,m):h('p',{class:'empty'},'Nothing matches.'))}
      else{const up=distinct([...hot.values()].map(c=>C[c.i]),150),seen=new Set(hot.keys()),rest=distinct(C.filter(c=>usable(c)&&n[c.i]>0&&!seen.has(c.i)).sort(most),150-up.length),m=Math.max(.001,...[...up,...rest].map(c=>n[c.i]/N));
        fill(list,group('What sets you apart',up,m),group('Other topics',rest,m),up.length+rest.length?h('p',{class:'ends',style:'padding-top:10px'},'Bar: your posts. Line: ordinary posts.'):h('p',{class:'empty'},'No topics in these posts.'))}
      if(hidden.size)list.append(h('p',{style:'padding-top:12px;font-size:14px'},h('button',{class:'lnk',onclick:()=>{hidden.clear();saveHidden();render()}},`Show ${hidden.size} hidden topic${hidden.size>1?'s':''}`)))};
    const box=h('input',{type:'search',id:'find',placeholder:'Find a topic, word or style','aria-label':'Find a topic, word or style',style:'width:100%;margin-bottom:8px',oninput:e=>{find=e.target.value.trim().toLowerCase();draw()}});box.value=find;draw();fill(b,box,list);return}
  let list=picked;if(S.like!=null)list=[P[S.like],...P[S.like].near.map(i=>P[i])];
  else{const day=p=>p.day??-1;list=[...list].sort(S.sort==='new'?(a,z)=>day(z)-day(a):S.sort==='old'?(a,z)=>(a.day??1e9)-(z.day??1e9):(a,z)=>S.sel.reduce((s,c)=>s+a.c.indexOf(c)-z.c.indexOf(c),0))}
  const sort=h('select',{id:'sort','aria-label':'Sort posts',onchange:e=>{S.sort=e.target.value;drawBody()}},[['new','Newest first'],['old','Oldest first'],...(S.sel.length?[['best','Strongest match first']]:[])].map(([v,t])=>h('option',{value:v},t)));sort.value=S.sort;
  fill(b,S.like==null&&list.length>1?h('div',{style:'margin-bottom:14px'},sort):null,list.length?list.slice(0,S.shown).map(postCard):h('p',{class:'empty'},'No posts match these filters.'),list.length>S.shown?h('button',{class:'plain',onclick:()=>{S.shown+=50;drawBody()}},`Show more of ${num(list.length)}`):null)}

/* Sections under the map */
let era={}; // The last test of the periods, kept until the filters change: it takes a moment with many posts.
function drawEras(){
  const {keys,of}=periods(base),n={};for(const p of base){const k=of(p);if(k)n[k]=(n[k]||0)+1}
  const known=base.filter(p=>p.when!=null),N=known.length,cols=keys.filter(k=>n[k]),thin=k=>n[k]<8,full=cols.filter(k=>!thin(k));$('s-eras').hidden=full.length<3||N<30;if($('s-eras').hidden)return;
  const by=new Map();for(const p of known){const k=of(p);for(const c of p.c){let m=by.get(c);if(!m)by.set(c,m={});m[k]=(m[k]||0)+1}}
  const floor=Math.max(8,N*.004),all=full.map(k=>n[k]),key=JSON.stringify([S.src,S.q,S.from,S.to,...hidden]);
  if(era.key!==key){const scored=[];for(const[c,m]of by){if(!usable(C[c]))continue;const seen=full.map(k=>m[k]||0),t=seen.reduce((s,v)=>s+v,0);if(t<floor)continue;
    const w=seen.map((v,k)=>v/all[k]),sum=w.reduce((s,v)=>s+v,0);scored.push({...C[c],m,seen,r:t/all.reduce((s,v)=>s+v,0),t,mean:w.reduce((s,v,k)=>s+k*v,0)/sum})}
    drift(scored.map(c=>c.seen),all,seeded(1)).forEach((p,i)=>{scored[i].p=p});era={key,scored}}
  const scored=era.scored;
  const rows=distinct(standOut(scored),14).sort((a,b)=>a.mean-b.mean);$('s-eras').hidden=!rows.length;if(!rows.length)return;
  {let peak={x:0};for(const c of rows)for(const k of full){const x=(c.m[k]||0)/n[k]/c.r;if(x>peak.x)peak={x,c,k,n:c.m[k],of:n[k]}}facts.eras=peak}
  $('eras-when').textContent=!timed?'Dates are when a post was written, because these files do not say when you liked it.':'Dates are when you liked each post, estimated from the order of your archive.'+(timed<dated.length?' Posts not in its list of likes go by when they were written.':'');
  fill($('eras'),h('thead',{},h('tr',{},h('th',{},''),cols.map(k=>h('th',{},k)))),h('tbody',{},rows.map(c=>h('tr',{},h('td',{},h('button',{class:'lnk',onclick:()=>go([c.i])},c.short)),cols.map(k=>{const o=c.m[k]||0,x=o/n[k]/c.r,a=Math.max(0,Math.min(1,(x-1)/2));
    return tips(h('td',{style:thin(k)||x<.75?'color:var(--soft)':`background:color-mix(in oklab,var(--liked) ${Math.round(a*50)}%,var(--wash))`},thin(k)?'–':x>=10?Math.round(x)+'×':x.toFixed(1)+'×'),`${num(o)} of ${posts(n[k])}`,`${c.label}, ${k}`,thin(k)?'Too few posts in this period to compare':`${pct(o/n[k])} here, ${pct(c.r)} on average`)})))))}
function drawLean(){
  const A=base.filter(p=>p.src===1),B=base.filter(p=>p.src&2);$('s-lean').hidden=A.length<10||B.length<10;if($('s-lean').hidden)return;
  const rows=contrast(C.filter(usable).map(c=>c.i),count(A),A.length,count(B),B.length).map(c=>({...C[c.i],...c,d:c.b-c.a}));$('s-lean').hidden=!rows.length;if(!rows.length)return;
  facts.lean={c:[...rows].sort((a,b)=>Math.abs(b.d)-Math.abs(a.d))[0],A:A.length,B:B.length};
  const sides=[distinct(rows.filter(c=>c.d>0),8),distinct(rows.filter(c=>c.d<0),8)],m=Math.max(.01,...sides.flat().map(c=>Math.abs(c.d)));
  fill($('lean'),sides.map((list,s)=>h('div',{},h('h3',{},s?'More common in posts you only liked':'More common in posts you bookmarked'),list.length?list.map(c=>tips(h('button',{class:'dv',onclick:()=>go([c.i])},h('span',{class:'nm'},c.short),h('span',{class:'tr'},h('i',{style:`width:${100*Math.abs(c.d)/m}%;background:var(--${s?'liked':'saved'})`})),h('span',{class:'v'},`+${(100*Math.abs(c.d)).toFixed(1)}`)),c.label,`${pct(c.b)} of bookmarked posts`,`${pct(c.a)} of posts you only liked`)):h('p',{class:'empty'},'No clear differences in these posts.'))))}
function drawWays(){
  const styles=distinct(beyond(C.filter(c=>c.kind===2).map(c=>({...c,n:baseN[c.i]})),base.length,ORD,TRIED[2]),7),m=Math.max(...styles.map(c=>Math.max(c.n/base.length,c.usual/ORD)));$('s-style').hidden=!styles.length;facts.style=styles[0];facts.people=null;
  fill($('style'),styles.map(c=>tips(h('button',{class:'dv',onclick:()=>go([c.i])},h('span',{class:'nm'},c.short),versus(c.n/base.length,c.usual/ORD,m,true),h('span',{class:'v'},`${pct(c.n/base.length)} vs ${pct(c.usual/ORD)}`)),c.label,`${posts(c.n)}, ${pct(c.n/base.length)} of those shown`,`${pct(c.usual/ORD)} of ordinary posts`)));
  const who=new Map();for(const p of base)if(p.who){if(!who.has(p.who))who.set(p.who,[]);who.get(p.who).push(p)}
  const top=[...who].filter(([,l])=>l.length>1).sort((a,b)=>b[1].length-a[1].length).slice(0,10);$('s-people').hidden=top.length<3;$('s-ways').hidden=$('s-style').hidden&&$('s-people').hidden;
  fill($('people'),h('thead',{},h('tr',{},h('th',{},'Account'),h('th',{class:'num',style:'text-align:end'},'Posts'),h('th',{},'Known for'))),h('tbody',{},top.map(([w,l])=>{const n=count(l),tried=C.filter(c=>usable(c)&&baseN[c.i]>1),best=standOut(tried.filter(c=>n[c.i]>1).map(c=>({...c,p:atLeast(n[c.i],l.length,baseN[c.i],base.length)})),tried.length).sort((a,b)=>n[b.i]/l.length-baseN[b.i]/base.length-n[a.i]/l.length+baseN[a.i]/base.length)[0];if(best&&!facts.people)facts.people={who:w,c:best,n:n[best.i],of:l.length};
    return h('tr',{},h('td',{},h('button',{class:'lnk',onclick:()=>{S.q=w.toLowerCase();$('q').value=w;S.sel=[];S.like=null;S.tab='posts';render();focusPanel()}},'@'+w.replaceAll('_','_\u200b'))),h('td',{class:'num'},num(l.length)),h('td',{},best?best.short:'A mix'))})))}
function drawAgain(){
  const ok=new Set(base.map(p=>p.i)),list=(S.random??D.odd).filter(i=>ok.has(i)).slice(0,3);$('s-again').hidden=!list.length;
  $('again-note').textContent=S.random?'Three posts at random.':'The ones least like anything else here.';fill($('again'),list.map(i=>postCard(P[i])))}

/* How each section was calculated, with the numbers it is showing. Worked out when opened. */
const facts={}; // An example from each section, noted down as it is drawn.
const RULES='https://github.com/JayantTaneja/uce-tweet-explorer/blob/main/docs/how-it-works.md',KINDS=[['Topics',37463],['Words and names',20884],['Language and style',3964]];
const step=(title,...kids)=>h('div',{},h('h3',{},title),...kids.flat().map(k=>typeof k==='string'?h('p',{},k):k));
// The clips are files on the site, so a saved dashboard goes without them. The text says the same.
const clips={},clip=(name,about)=>{if(!D.visit)return null;if(!clips[name]){const v=clips[name]=h('video',{controls:'',playsinline:'',preload:'metadata','aria-label':about,src:`clips/${name}-${matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'}.mp4`});v.muted=true}return h('figure',{},clips[name])};
// 200 posts as dots, with the topic's share of them in coral.
const dots=(share,name)=>{const on=Math.round(share*200),s=sv('svg',{viewBox:'0 0 200 100','aria-hidden':true});for(let i=0;i<200;i++)s.append(sv('circle',{cx:5+i%20*10,cy:5+Math.floor(i/20)*10,r:3.6,style:`fill:var(${i<on?'--hot':'--edge'});opacity:${i<on?1:.45}`}));return h('figure',{},s,h('figcaption',{},`${on||!share?on:'Under 1'} in 200 ${name}`))};
const sums=rows=>{const m=Math.max(...rows.map(r=>r[1]));return h('figure',{class:'sums'},rows.map(([name,share,color])=>[h('span',{},name),h('span',{class:'tr'},h('i',{style:`width:${Math.max(.8,100*share/m)}%;background:var(${color})`})),h('b',{},(100*share).toFixed(1)+'%')]).flat())};
const about=x=>x<10?x.toFixed(1):num(Math.round(x));
const HOW={
  map(){const c=hot.size?C[[...hot.keys()][0]]:C.filter(usable).sort((a,b)=>baseN[b.i]-baseN[a.i])[0],shown=c&&baseN[c.i];
    const blob=(x,y,r,cid)=>sv('path',{d:coast({c:{cid},x,y,r}),style:`fill:var(--land);stroke:var(--mi);stroke-width:1.5`}),move=sv('svg',{viewBox:'0 0 300 104','aria-hidden':true});move.append(blob(44,44,30,1),blob(74,62,24,2),blob(56,76,18,3),sv('path',{d:'M126 54h36m-9-8 9 8-9 8',style:'fill:none;stroke:var(--mi);stroke-width:2'}),blob(212,38,30,1),blob(263,58,24,2),blob(220,86,16,3));
    return[step('1. Tag each post','The model answers yes or no to 62,311 named concepts for every post. The map shows the ones that are topics.',clip('tagging','A post is checked against 62,311 concepts. Ten light up and sort into topics, which go on the map, words and names, which can be searched, and language and style, which show how posts are written.')),
      step('2. Compare with ordinary posts',shown?[`“${c.short}” is in ${num(baseN[c.i])} of these ${posts(base.length)}. At the usual rate it would be in about ${about(c.usual/ORD*base.length)}.`,h('div',{class:'pair'},dots(baseN[c.i]/base.length,'of these posts'),dots(c.usual/ORD,'ordinary posts'))]:[],`A topic turns coral if it is in at least 3 posts, at least 1.5 times as common as usual, and too common for chance to explain. The page tries about ${num(TRIED[0])} topics, and some would pass a simple test by chance, so each one has to pass a stricter test.`),
      step('3. Draw the islands',h('figure',{},move),'Topics from similar posts start close together. Then the islands are pushed apart until they fit. Neighbors are often related, but exact distances mean nothing.','A bigger island means more posts. The coastlines are only decoration.',h('p',{},h('a',{class:'lnk',href:RULES,target:'_blank',rel:'noopener noreferrer'},'Read every rule and threshold')))]},
  eras(){const f=facts.eras;if(!f?.c)return[];return[
      step('1. Compare each period with the whole',`“${f.c.short}” is in ${num(f.n)} of ${posts(f.of)} from ${f.k.replace(/^B/,'b')}. Its share there is ${f.x>=10?Math.round(f.x):f.x.toFixed(1)} times its share of all periods together.`,sums([[f.k,f.n/f.of,'--liked'],['All periods',f.c.r,'--edge']])),
      step('2. Rule out chance','If you shuffled the dates, every topic would still look a little uneven. The page works out how often chance alone would make a topic as uneven as yours, and lists it only if that is rare.',clip('shuffling','Sixty made-up posts from four years, twelve of them on one topic and mostly from one year. They are shuffled 2,000 times. Only 3 shuffles are as uneven as the original, so the topic is listed.'),'With few posts it really does shuffle them, 20,000 times. With many, a standard formula (chi-square) gives the odds.'+(D.visit?' The posts in the clip are made up.':''))]},
  lean(){const f=facts.lean;if(!f)return[];const{c}=f;return[
      step('1. Subtract one share from the other',`“${c.short}” is in ${num(Math.round(c.b*f.B))} of ${num(f.B)} bookmarked posts and ${num(Math.round(c.a*f.A))} of ${num(f.A)} that you only liked.`,sums([['Bookmarked',c.b,'--saved'],['Only liked',c.a,'--liked']]),`The gap is ${(100*Math.abs(c.d)).toFixed(1)} percentage points.`),
      step('2. Rule out chance','If you had bookmarked posts at random, there would still be small gaps. A topic is shown only if it is in at least 5 posts and its gap is too big for that. The more topics are tried, the stricter the test.')]},
  style(){const c=facts.style;if(!c)return[];
    // A short post with all three kinds, to show how they differ.
    const kinds=p=>[0,1,2].map(k=>p.c.map(i=>C[i]).filter(c=>c.kind===k&&!hidden.has(c.cid))),p=base.filter(p=>p.text.length<200&&kinds(p).every(l=>l.length)).sort((a,b)=>b.c.includes(c.i)-a.c.includes(c.i)||kinds(b).filter(l=>l.length>1).length-kinds(a).filter(l=>l.length>1).length||a.i-b.i)[0];
    return[step('1. Keep only the style concepts',`The model’s concepts come in three kinds: ${num(KINDS[0][1])} topics, ${num(KINDS[1][1])} words and names, and ${num(KINDS[2][1])} about language and style. This section uses only the last kind.`,p?h('figure',{class:'split'},h('p',{},p.text),kinds(p).map((l,k)=>h('div',{class:k===2?'use':null},h('small',{},KINDS[k][0]),l.slice(0,3).map(c=>h('span',{class:'chip'},c.short))))):null),
      step('2. Compare with ordinary posts',`“${c.short}” fits ${num(c.n)} of these ${posts(base.length)}.`,sums([['These posts',c.n/base.length,'--hot'],['Ordinary posts',c.usual/ORD,'--edge']]),'A style is listed if it passes the same test as the coral topics: at least 3 posts, at least 1.5 times as common as usual, and too common for chance to explain.')]},
  people(){const f=facts.people;return[
      f?step('1. Compare each account with the rest',`“${f.c.short}” is in ${num(f.n)} of the ${posts(f.of)} from @${f.who}, and in ${num(baseN[f.c.i])} of all ${num(base.length)}.`,sums([['@'+f.who.replaceAll('_','_\u200b'),f.n/f.of,'--liked'],['All posts',baseN[f.c.i]/base.length,'--edge']])):step('1. Compare each account with the rest','For the 10 accounts with the most posts here, the page compares each topic’s share of that account’s posts with its share of all posts.'),
      step('2. Pick the clearest topic','Of the topics too common there for chance to explain, the one with the biggest gap is shown. “A mix” means no topic passed.')]},
  again(){const p=P[(S.random??D.odd).find(i=>base.includes(P[i]))],near=!S.random&&p&&p.near.length?P[p.near[0]]:null,cut=t=>t.length>140?t.slice(0,140).replace(/\s+\S*$/,'')+'…':t;return[
      step('1. Turn posts into numbers','The model describes the meaning of each post with 768 numbers. Posts that mean similar things get similar numbers.'),
      step('2. Find the ones that stand alone','For every post, the page finds the closest match among your others. The three posts whose closest match is least similar are shown first.'+(S.random?' The three you see now were picked at random instead.':''),near?h('figure',{class:'split'},h('div',{},h('small',{},'The first post above'),cut(p.text)),h('div',{},h('small',{},'Its closest match'),cut(near.text))):null)]},
};
const explain=id=>{const d=$('how-'+id);if(d.open)fill(d.lastElementChild,HOW[id]())};
for(const id in HOW)$('how-'+id).addEventListener('toggle',e=>{explain(id);const v=e.target.querySelector('video');if(v&&e.target.open&&!matchMedia('(prefers-reduced-motion:reduce)').matches){v.currentTime=0;v.play().catch(()=>{})}});

/* Controls */
const focusPanel=()=>{const r=$('explorer').getBoundingClientRect(),narrow=innerWidth<=900,t=narrow?$('panel'):$('explorer');if(narrow||r.top<0||r.top>innerHeight*.6)t.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'})};
function toggle(i){hideTip();S.like=null;const at=S.sel.indexOf(i);if(at>=0)S.sel.splice(at,1);else S.sel.push(i);S.tab=S.sel.length?'posts':'topics';if(!S.sel.length&&S.sort==='best')S.sort='new';S.shown=30;render();$('body').scrollTop=0;if(S.sel.length)focusPanel()}
function go(list){hideTip();S.sel=list;S.like=null;S.tab='posts';S.shown=30;render();$('body').scrollTop=0;focusPanel()}
const above=list=>{const n=count(list);return new Map(beyond(C.filter(usable).map(c=>({...c,n:n[c.i]})),list.length,ORD,TRIED[0]).map(c=>[c.i,c]))}; // Topics clearly more common than in ordinary posts, most telling first.
let hot=new Map();
function render(){
  base=P.filter(match);baseN=count(base);picked=S.sel.length?base.filter(p=>S.sel.every(c=>p.c.includes(c))):base;hot=above(base);
  fill($('src'),[[0,'All'],[1,'Liked'],[2,'Bookmarked']].map(([v,t])=>h('button',{'aria-pressed':S.src===v,onclick:()=>{S.src=v;S.shown=30;render()}},t)));$('src').hidden=!(hasLiked&&hasSaved);$('from').value=S.from;$('to').value=S.to;
  $('reset').hidden=!(S.src||S.q||S.from!==Y0||S.to!==Y1||S.sel.length||S.like!=null);
  drawMap();drawPicked();drawBody();drawEras();drawLean();drawWays();drawAgain();for(const id in HOW)explain(id)}
for(const id of['from','to']){fill($(id),years.map(y=>h('option',{value:y},String(y))));$(id).addEventListener('change',e=>{S[id]=+e.target.value;if(S.from>S.to)S[id==='from'?'to':'from']=S[id];render()})}
let wait;$('q').addEventListener('input',e=>{clearTimeout(wait);wait=setTimeout(()=>{S.q=e.target.value.trim().toLowerCase();S.like=null;S.shown=30;render()},180)});
$('random').addEventListener('click',()=>{const left=base.map(p=>p.i),out=[];while(out.length<3&&left.length)out.push(left.splice(Math.random()*left.length|0,1)[0]);S.random=out;drawAgain();explain('again')});
$('reset').addEventListener('click',()=>{Object.assign(S,{sel:[],src:0,from:Y0,to:Y1,q:'',like:null,tab:'topics',sort:'new',shown:30,random:null});$('q').value='';render()});
for(const t of['topics','posts'])$('tab-'+t).addEventListener('click',()=>{S.tab=t;drawBody();$('body').scrollTop=0});
$('sample').hidden=!D.sample;
render();
{const names=[],clear=distinct([...hot.values()],20),plain=clear.filter(c=>!VAGUE.test(c.short+' ')&&part(c.short).length<33);for(const c of plain.length?plain:clear){const p=part(c.short),name=names.length&&!C[c.i].proper?p[0].toLowerCase()+p.slice(1):p;if(names.length<3&&!names.some(n=>n.toLowerCase()===name.toLowerCase()))names.push(name)}
 if(names.length)$('title').textContent=(names.length>1?names.slice(0,-1).join(', ')+' and ':'')+names.at(-1)+(names.length>1?' set you apart':' sets you apart');
 $('lede').textContent=`${posts(P.length)}${Y0==null?'':Y0===Y1?` from ${Y0}`:` from ${Y0} to ${Y1}`}. `+(names.length?'The coral topics turn up here clearly more often than in ordinary posts.':'None of your topics is clearly more common than in ordinary posts.');
 const link=(url,text)=>h('a',{class:'lnk',href:url,target:'_blank',rel:'noopener noreferrer'},text),SITE='https://jayanttaneja.github.io/uce-tweet-explorer/';
 fill($('foot'),h('div',{},h('h3',{},'Before you trust a number'),h('p',{},'The model can miss a topic or apply one loosely, so read a few of the posts behind it. '+(D.unreadable?`${posts(D.unreadable)} had no text to read (images, links or posts that are gone) and ${D.unreadable===1?'is':'are'} left out.`:'')),
   h('p',{},`“Ordinary posts” are ${num(ORD)} public posts in English, one each from as many accounts, that somebody liked. They were gathered by early 2023, so anything that has caught on since looks more unusual than it is.`)),
  h('div',{},h('h3',{},'About this demo'),h('p',{},'The concepts come from UCE Gemma, a Universal Concept Encoder by Kenny Peng, Jon Kleinberg and Nikhil Garg: ',link('https://kennypeng.me/uce','project page'),', ',link('https://arxiv.org/abs/2610.05794','paper'),', ',link('https://github.com/kennylpeng/UCE','code'),' and ',link('https://huggingface.co/klpeng/uce-gemma','model'),'.'),
   h('p',{},'Your posts were read on this computer, and nothing was sent anywhere. The web version runs an ',link('https://huggingface.co/jayant-taneja/uce-gemma-ONNX','8-bit copy of the model'),' in the browser. See ',link(SITE+'#built','how it’s built'),', the ',link('https://github.com/JayantTaneja/uce-tweet-explorer','source code'),' and ',link(RULES,'every rule and threshold'),'.')))}
if(D.open!=null&&C[D.open])toggle(D.open); // Opened from an island on the start page.
const ro=new ResizeObserver(()=>{if(Math.abs(svg.clientWidth-lastW)>4)drawMap()});ro.observe(svg);
}
