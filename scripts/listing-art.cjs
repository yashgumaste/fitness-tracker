// The Google Play pictures: one long day in 8 pictures, from first light to night, with the app's own cards enlarged
// over a faint phone (the "big numbers" style Yash chose, 28 Dec 2026). Used by listing-shots.cjs, which takes the
// screens; everything shown, the numbers under the headlines too, is read from the app, so it changes when the app does.
// At most 8 pictures (Play's limit). To show a new feature, change the least important entry in DAY and take its screen
// in listing-shots.cjs. Play's rules: no "best", "new" or "free", no "download now", nothing medical.
const path=require('path'),fs=require('fs'),os=require('os');
const {pathToFileURL}=require('url');
const root=path.join(__dirname,'..'),N=1080,H=1920;

// time, headline (what you do there, so a picture makes sense by itself; never a bare number), the line under it (what the
// app shows, read from its screen), badge icon, badge colour, its ink, then the enlarged cards:
// [which box of the screen, x, y, width]
const DAY=[
  {screen:'home',light:1,clock:'2:15',time:'TODAY',head:'Calories in,<br>calories out',sub:()=>'What you ate and what you burned',icon:'restaurant',col:'#00857F',ink:'#fff',cards:[[0,70,602,745],[1,265,1290,745]]},
  {screen:'sleep',light:1,clock:'6:10',time:'6:10 AM',head:'Enter your<br>sleep',sub:t=>{const [,h,m]=need(t[0],/(\d+)\s*hrs?\s*(\d+)\s*min/);return`${h} hours ${m} minutes last night`;},icon:'bedtime',col:'#5746C9',ink:'#fff',cards:[[0,50,720,980],[1,50,1150,980]]},
  {screen:'walk',light:1,clock:'6:49',time:'6:49 AM',head:'Record your<br>walks',sub:t=>`${need(t.page,/Steps\s+([\d,]+)/)[1]} steps before breakfast`,icon:'directions_walk',col:'#08713F',ink:'#fff',cards:[[0,50,700,980],[1,50,1380,980]]},
  {screen:'caffeine',light:1,clock:'2:00',time:'2:00 PM',head:'Track your<br>caffeine',sub:t=>`${need(t[0],/(\d+)\s*cups?/)[1]} cups so far, about ${need(t[0],/left, about (\d+)\s*cup/)[1]} left today`,icon:'coffee',col:'#9A5B00',ink:'#fff',cards:[[0,50,700,980],[1,50,1135,980]]},
  {screen:'tummy',light:1,clock:'2:15',time:'2:15 PM',head:'Know when<br>to eat next',sub:t=>`Tummy: ${need(t[0],/(\d+)%/)[1]}% full, hungry by ${need(t[0],/hungry by ~?(\d+(?::\d+)?\s*[AP]M)/i)[1]}`,icon:'gastroenterology',col:'#00857F',ink:'#fff',cards:[[0,50,720,980],[1,50,1374,980]]},
  {screen:'voice',clock:'8:30',time:'8:30 PM',head:'Say what<br>you ate',sub:()=>'The AI counts the calories',icon:'mic',col:'#B9A2FF',ink:'#22104F',cards:[[0,50,860,980]]},
  {screen:'coach',clock:'8:30',time:'AFTER DINNER',head:'Meet your<br>AI coach',sub:()=>'Reviews your food, walks and sleep',icon:'psychology',col:'#FF6FD1',ink:'#4A0035',cards:[[0,50,710,980],[1,50,1206,980]]},
  {screen:'widgets',clock:'2:15',time:'ALL DAY',head:'Your day on the<br>home screen',sub:()=>'Widgets for steps, food and Tummy',icon:'widgets',col:'#7AB8FF',ink:'#002B52',cards:[]},
];
function need(text,re){const m=String(text||'').match(re);if(!m)throw new Error(`the screen no longer says ${re}`);return m;}
const uri=png=>'data:image/png;base64,'+png.toString('base64');

// ---- the scene: one sky, 8 pictures wide ----
const shape=(n,a)=>{let d='';for(let i=0;i<=360;i++){const t=i*Math.PI/180,r=50*(1+a*Math.cos(n*t))/(1+a);d+=(i?'L':'M')+(50+r*Math.cos(t)).toFixed(2)+' '+(50+r*Math.sin(t)).toFixed(2);}return d+'Z';};
const cookie=(x,y,s,c,n,a)=>`<svg style="position:absolute;left:${x}px;top:${y}px" width="${s}" height="${s}" viewBox="0 0 100 100"><path d="${shape(n,a)}" fill="${c}"/></svg>`;
const W=N*8,SKY='linear-gradient(90deg,#FFE3C2,#FFD9B8 8%,#FCE9CF 18%,#E4F1EE 30%,#CFE8EC 44%,#F9DDB6 57%,#F0B48C 61.5%,#B4587A 65%,#6E3F86 74%,#2C2C66 82%,#10163C)';
const scene=(()=>{
  const sin=(x,f,p=0)=>Math.sin(x/W*Math.PI*2*f+p);
  let line='';for(let x=-60;x<=W+60;x+=8)line+=(line?'L':'M')+x+' '+(1500+130*sin(x,3.5,.6)+26*sin(x,48)).toFixed(1);
  const hill=(y,a,f,p)=>{let d=`M0 ${H}`;for(let x=0;x<=W;x+=20)d+=`L${x} ${(y+a*sin(x,f,p)+a*.35*sin(x,f*2.3,p)).toFixed(1)}`;return d+`L${W} ${H}Z`;};
  const grad=(id,s)=>`<linearGradient id="${id}">${s.map(([o,c])=>`<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  const stars=Array.from({length:46},(_,i)=>{const x=6350+i*487%2260,y=60+i*211%1080,s=5+i*7%8,px=x%N;
    return px>60&&px<960&&y>70&&y<480?'':`<i style="position:absolute;left:${x}px;top:${y}px;width:${s}px;height:${s}px;border-radius:50%;background:#fff;opacity:${.35+i%5*.12}"></i>`;}).join('');
  const cloud=(x,y)=>`<svg style="position:absolute;left:${x}px;top:${y}px" width="300" height="120" viewBox="0 0 100 40"><path d="M14 38a12 12 0 0 1 0-24 18 18 0 0 1 33-6 15 15 0 0 1 27 6 12 12 0 0 1 10 24Z" fill="#fff" opacity=".7"/></svg>`;
  return`<svg width="${W}" height="${H}" style="position:absolute;left:0;top:0"><defs>${grad('h1',[[0,'#F3B98E'],[.3,'#9FD0B8'],[.5,'#8CC8BC'],[.64,'#C9705F'],[.8,'#28265C'],[1,'#0A0E2C']])}${grad('h2',[[0,'#E08F63'],[.3,'#5FAE90'],[.5,'#4C9F95'],[.64,'#99455A'],[.8,'#1B1A48'],[1,'#060920']])}${grad('ln',[[0,'#00857F'],[.55,'#00857F'],[.72,'#5CF2E8'],[1,'#00FFFF']])}</defs>`+
    `<path d="${hill(1330,90,5,1)}" fill="url(#h1)" opacity=".75"/><path d="${hill(1560,70,7,0)}" fill="url(#h2)" opacity=".85"/><path d="${line}" fill="none" stroke="url(#ln)" stroke-width="44" stroke-linecap="round" stroke-linejoin="round"/></svg>`+
    cookie(765,-90,290,'#FFB347',16,.035)+cookie(806,-49,209,'#FFD27A',16,.035)+
    `<svg style="position:absolute;left:7270px;top:90px" width="340" height="340" viewBox="0 0 100 100"><mask id="mo"><rect width="100" height="100" fill="#fff"/><path transform="translate(28 -9) scale(.82)" d="${shape(12,.05)}" fill="#000"/></mask><path d="${shape(12,.05)}" fill="#F4EBC8" mask="url(#mo)"/></svg>`+
    stars+cloud(3020,90)+cloud(3960,60)+cloud(5110,70);
})();

// ---- the phone and its cards ----
const statusBar=(k,t,light)=>`<div style="position:absolute;left:0;right:0;top:0;height:${34*k}px;padding:0 ${24*k}px;display:flex;align-items:center;justify-content:space-between;font-weight:700;font-size:${13*k}px;color:${light?'#17201f':'#fff'}"><span>${t}</span><svg width="${20*k}" height="${11*k}" viewBox="0 0 20 11"><rect width="18" height="11" rx="3" fill="currentColor"/><rect x="18.6" y="3.5" width="1.4" height="4" rx=".7" fill="currentColor"/></svg></div>`;
const phone=(inner,light,clock)=>{const w=820,b=4,k=(w-2*b)/360,R=94;
  return`<div style="position:absolute;left:130px;top:430px;width:${w}px;height:${780*k+2*b}px;border-radius:${R}px;padding:${b}px;background:${light?'rgba(10,50,50,.55)':'rgba(255,255,255,.7)'}"><div style="position:relative;width:100%;height:100%;border-radius:${R-b}px;overflow:hidden;background:${light?'#F4F9F9':'#000'}">${inner(k)}${statusBar(k,clock,light)}<div style="position:absolute;inset:0;background:${light?'rgba(244,249,249,.72)':'rgba(0,0,0,.72)'}"></div></div></div>`;};
const shadow=light=>light?'box-shadow:0 30px 70px rgba(10,30,40,.34),0 4px 12px rgba(10,30,40,.16);':'box-shadow:0 0 0 2px rgba(255,255,255,.10),0 34px 80px rgba(0,0,0,.6);';
const enlarged=(s,[i,x,y,w],light)=>{const b=s.boxes[i];if(!b)throw new Error('a card is missing');const k=w/b.w;
  return`<div style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${b.h*k}px;border-radius:${b.r.map(v=>v*k+'px').join(' ')};overflow:hidden;background:${b.bg};${shadow(light)}"><img src="${uri(s.png)}" style="position:absolute;width:${s.w*k}px;left:${-b.x*k}px;top:${-b.y*k}px"></div>`;};
const picture=(d,i,s,icons)=>{
  let inner,cards;
  if(d.screen==='widgets'){const at=(n,x,y,w,css='')=>`<img src="${uri(s[n])}" style="position:absolute;left:${x}px;top:${y}px;width:${w}px;${css}">`,sh='border-radius:64px;'+shadow(0);
    inner=k=>`<div style="position:absolute;inset:0;background:linear-gradient(170deg,#1D3B4F,#2B2450 55%,#4A2A47)">${at('dash',14*k,52*k,332*k)}</div>`;
    cards=at('dash',80,690,920,sh)+at('steps',80,1420,450,sh)+at('tummy',550,1420,450,sh);
  }else{inner=k=>`<img src="${uri(s.png)}" style="position:absolute;left:0;top:${(s.top||0)*k}px;width:100%">`;cards=d.cards.map(c=>enlarged(s,c,d.light)).join('');}
  if(!icons[d.icon])throw new Error(`the icon ${d.icon} isn't in the icon fonts`);
  return`<div class="f" style="background:${SKY} ${-i*N}px 0/${W}px ${H}px no-repeat"><div style="position:absolute;left:${-i*N}px;top:0">${scene}</div>`+
    `<div style="position:absolute;left:74px;top:78px;font-size:42px;font-weight:850;font-stretch:115%;letter-spacing:.06em;color:${d.light?'#00655F':'#A8FFF9'}">${d.time}</div>`+
    `<div style="position:absolute;left:70px;top:138px;width:1000px;font-size:108px;font-weight:850;font-stretch:120%;line-height:1;letter-spacing:-.015em;color:${d.light?'#0E2B2A':'#fff'}">${d.head}</div>`+
    `<div style="position:absolute;left:74px;top:372px;font-size:42px;font-weight:650;white-space:nowrap;color:${d.light?'#28504D':'#E3E6FF'}">${d.sub(s.text)}</div>`+
    `<div style="position:absolute;left:0;top:${d.screen==='widgets'?20:36}px">${phone(inner,d.light,d.clock)}${cards}`+
    `<div style="position:absolute;left:812px;top:346px;width:216px;height:216px;display:grid;place-items:center">${cookie(0,0,216,d.col,9,.07)}<span style="position:relative;font:112px/1 Sym;color:${d.ink}">&#${icons[d.icon]};</span></div></div></div>`;};

// ---- the home-screen widgets: native/WidgetPlugin.kt's drawing (dark: Dashboard 4×3, Steps and Tummy 2×2) on a canvas.
// Android draws the real ones, so when their look changes there, change it here too. Runs in the page. ----
function drawWidgets(m){
  const C={BG:'#131B1D',S3:'#1C2628',S4:'#263235',FG:'#EAFEFE',FG2:'#A4BEC0',MINT:'#5CF2A6',AMBER:'#FFC247',REST:'#8A6A2C',VIOLET:'#B9A2FF',PINK:'#FF6FD1'},ACC='#00FFFF',ACC_C='#004D4D',BAND='#004747';
  let g;const fmt=n=>Math.round(n).toLocaleString('en-US');
  const font=(z,w)=>{g.font=`${w} ${z}px "Roboto Flex"`;},width=(s,z,w)=>{font(z,w);return g.measureText(s).width;};
  const fill=(x,y,w,h,r,c)=>{g.fillStyle=c;g.beginPath();g.roundRect(x,y,Math.max(0,w),Math.max(0,h),Math.max(0,Math.min(r,w/2,h/2)));g.fill();};
  const text=(s,x,y,z,c,w=720,al='left',max=0)=>{while(max&&z>7&&width(s,z,w)>max)z-=.5;font(z,w);g.fillStyle=c;g.textAlign=al;g.fillText(s,x,y);g.textAlign='left';return g.measureText(s).width;};
  const num=(s,x,y,z,c=C.FG,al='left',max=0)=>text(s,x,y,z,c,850,al,max);
  const arc=(cx,cy,r,a,b,c,sw)=>{if(b-a<=.002)return;g.strokeStyle=c;g.lineWidth=sw;g.lineCap='round';g.beginPath();g.arc(cx,cy,r,-Math.PI/2+a*2*Math.PI,-Math.PI/2+Math.min(b,a+.999)*2*Math.PI);g.stroke();};
  const ring=(cx,cy,r,f,c,sw)=>{const gap=f>=.999||f<=.001?0:.045;arc(cx,cy,r,f+gap,1-gap,C.S4,sw);g.beginPath();
    for(let i=0;i<=260;i++){const u=i/260*f,t=-Math.PI/2+u*2*Math.PI,q=r*(1+.045*Math.sin(22*Math.PI*u));g.lineTo(cx+q*Math.cos(t),cy+q*Math.sin(t));}
    g.strokeStyle=c;g.lineWidth=sw;g.lineCap=g.lineJoin='round';g.stroke();};
  const tile=(x,y,w,h)=>fill(x,y,w,h,18,C.S3),stepCol=m.steps>=m.stepGoal?C.MINT:ACC,eatCol=m.eat>=m.lo?C.MINT:ACC;
  const hbar=(x,y,w,h,parts,top,band)=>{fill(x,y,w,h,h/2,C.S4);if(band)fill(x+m.lo/top*w,y-2,Math.max(2,(m.hi-m.lo)/top*w),h+4,3,BAND);let cx=x;const v=parts.filter(p=>p[0]>0);
    v.forEach(([a,c],i)=>{const pw=a/top*w;fill(cx,y,Math.max(h*.6,pw-(i<v.length-1?2:0)),h,h/2,c);cx+=pw;});};
  const cell=(x,y,len,th,up)=>{const nubL=th*.09+2,nubT=th*.42,bl=len-nubL,r=Math.max(3,th*.2),pad=Math.max(2.5,th*.09),cap=bl*.13,gap=Math.max(1.5,th*.06),sr=Math.max(1.5,Math.min(4,th*.08)),sl=(bl-2*pad-cap-4*gap)/5;
    const box=(x,y,w,h,r)=>{fill(x,y,w,h,r,ACC_C);g.strokeStyle=ACC;g.lineWidth=1.5;g.beginPath();g.roundRect(x+.75,y+.75,w-1.5,h-1.5,r);g.stroke();},on=i=>i<Math.round(m.tummy/20);
    const capLine=f=>{g.save();g.globalAlpha=.55;f();g.restore();};
    if(up){const by=y+nubL;box(x+(th-nubT)/2,y,nubT,nubL+2,2);box(x,by,th,bl,r);capLine(()=>fill(x+1.5,by+cap,th-3,1,0,ACC));for(let i=0;i<5;i++)fill(x+pad,by+bl-pad-(i+1)*sl-i*gap,th-2*pad,sl,sr,on(i)?ACC:C.S4);}
    else{box(x+bl-3,y+(th-nubT)/2,nubL+3,nubT,2);box(x,y,bl,th,r);capLine(()=>fill(x+bl-cap,y+1.5,1,th-3,0,ACC));for(let i=0;i<5;i++)fill(x+pad+i*(sl+gap),y+pad,sl,th-2*pad,sr,on(i)?ACC:C.S4);}};
  const wrap=(s,x,y,w,z,c)=>{let l='',yy=y;for(const d of s.split(' ')){const t=l?l+' '+d:d;if(width(t,z,720)>w&&l){text(l,x,yy,z,c);yy+=z*1.3;l=d;}else l=t;}text(l,x,yy,z,c);};
  const make=(w,h,draw)=>{const c=document.createElement('canvas');c.width=w*3;c.height=h*3;g=c.getContext('2d');g.scale(3,3);fill(0,0,w,h,26,C.BG);draw();return c.toDataURL('image/png').split(',')[1];};
  return{
    dash:make(376,280,()=>{
      const d=102,cx=62,cy=62,r=d/2-d*.06;ring(cx,cy,r,Math.min(1,m.steps/m.stepGoal),stepCol,d*.055);num(fmt(m.steps),cx,cy,d*.235,C.FG,'center',d*.68);
      text(`of ${fmt(m.stepGoal)}`,cx,cy+d*.125,9.7,C.FG2,720,'center');text('steps',cx,cy+d*.23,9.7,C.FG2,720,'center');
      let x=122,y=10,w=244,h=104,px=x+13,pw=w-26,rx=x+w-13,by=y+(h-85)/2+12;const top=Math.max(m.out,m.eat,m.hi)*1.06,net=m.out-m.eat,netL=net>=0?'deficit':'surplus';
      tile(x,y,w,h);text('Eaten',px,by,11.5,C.FG2);const tgt=` of ${fmt(m.lo)}–${fmt(m.hi)}`,tw=text(tgt,rx,by,10.5,C.FG2,720,'right');num(fmt(m.eat),rx-tw,by,16,eatCol,'right');hbar(px,by+6,pw,8,[[m.eat,eatCol]],top,true);by+=36;
      text('Burned',px,by,11.5,C.FG2);num(fmt(m.out),rx,by,16,C.AMBER,'right');hbar(px,by+6,pw,8,[[m.rest,C.REST],[m.out-m.rest,C.AMBER]],top);by+=36;
      const nw=num(fmt(Math.abs(net)),px,by,20,net<0?C.PINK:net>1000?C.AMBER:C.MINT);text('kcal '+netL,px+nw+5,by,11,C.FG2);
      y=120;h=86;w=175;tile(10,y,w,h);by=y+(h-60)/2+12;text('Tummy',23,by,11.5,C.FG2);num(m.tummy+'% full',10+w-13,by,15,ACC,'right');cell(23,by+8,w-26,20,false);text(`Hungry by ~${m.hungry}`,23,by+46,11,C.FG2);
      x=191;tile(x,y,w,h);[['Protein',m.pro,m.tPro,C.VIOLET],['Carbs',m.carbs,m.tCarbs,C.AMBER],['Fat',m.fat,m.tFat,C.PINK]].forEach(([l,v,t,c],i)=>{const b=y+19+i*24;text(l,x+13,b,11.5,c,800);
        const uw=text(` / ${t} g`,x+w-13,b,10.5,C.FG2,720,'right');num(fmt(v),x+w-13-uw,b,13,C.FG,'right');fill(x+13,b+4,w-26,4,2,C.S4);fill(x+13,b+4,(w-26)*Math.min(1,v/t),4,2,c);});
      y=212;w=356;h=58;tile(10,y,w,h);by=y+24;const lw=num(m.next.meal,23,by,13,ACC);text(` · by ${m.next.by}`,23+lw,by,11,C.FG2);text(`${m.next.kcal} kcal · ${m.next.pro} g`,353,by,11,C.FG2,760,'right');text(m.next.eat,23,by+18,12.5,C.FG,720,'left',w-26);}),
    steps:make(184,184,()=>{const d=132,cx=92,cy=76;ring(cx,cy,d/2-4,Math.min(1,m.steps/m.stepGoal),stepCol,7*d/128);num(fmt(m.steps),cx,cy+6,30*d/128,C.FG,'center',d-30);text(`of ${fmt(m.stepGoal)}`,cx,cy+24.6,11,C.FG2,720,'center');
      text(`${m.km.toFixed(1)} km · ${m.walks} walk${m.walks===1?'':'s'}`,cx,168,12,C.FG2,720,'center');}),
    tummy:make(184,184,()=>{cell(16,18,148,40,true);text('Tummy',72,34,13,C.FG,820);num(m.tummy+'%',72,70,30,ACC);text('full',72,90,14,C.FG);wrap(`Hungry by ~${m.hungry.replace(' ','\u00a0')}`,72,124,96,12,C.FG2);}),
  };
}

// screens: {home,sleep,…: {png,w,top,boxes:[{x,y,w,h,r:[4],bg}],text:[…]}}, day: the numbers for the widgets.
// Returns {pictures:{'screenshot-1':png…}, banner (all 8 side by side, only when all were made), failed:[…]}
async function listingArt(browser,screens,day){
  const icons=JSON.parse(fs.readFileSync(path.join(root,'src','icons.map.json'),'utf8')).names,dir=fs.mkdtempSync(path.join(os.tmpdir(),'listing-')),www=f=>pathToFileURL(path.join(root,'www',f)).href;
  const head=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${www('vendor/fonts.css')}"><style>@font-face{font-family:Sym;src:url(${www('icons.woff2')})}*{box-sizing:border-box}body{margin:0;font-family:'Roboto Flex',sans-serif}.f{position:relative;width:${N}px;height:${H}px;overflow:hidden}</style>`;
  const p=await browser.newPage({viewport:{width:N,height:H}});
  const show=async(html)=>{const f=path.join(dir,'p.html');fs.writeFileSync(f,head+html);await p.goto(pathToFileURL(f).href);
    await p.evaluate(()=>Promise.all([document.fonts.ready,...[...document.images].map(i=>i.decode())]));};
  const pictures={},failed=[];
  try{
    if(day){await show('<p style="font-weight:720">0</p><p style="font-weight:850">0</p>');const w=await p.evaluate(drawWidgets,day);
      screens={...screens,widgets:{...Object.fromEntries(Object.entries(w).map(([k,v])=>[k,Buffer.from(v,'base64')])),text:[]}};}
    for(const [i,d] of DAY.entries()){const name='screenshot-'+(i+1);
      try{if(!screens[d.screen])throw new Error(`no ${d.screen} screen`);await show(picture(d,i,screens[d.screen],icons));pictures[name]=await p.screenshot();}
      catch(e){failed.push(name);console.log(`::warning::${name}: ${e.message.split('\n')[0]} (its old picture stays)`);}}
    let banner=null;
    if(!failed.length){const w=2560,h=Math.round(w*H/W);await p.setViewportSize({width:w,height:h});
      await show(`<style>html,body{background:transparent}</style><div style="display:flex;width:${w}px;height:${h}px;border-radius:44px;overflow:hidden">${Object.values(pictures).map(b=>`<img src="${uri(b)}" style="width:${w/8}px;height:${h}px;display:block">`).join('')}</div>`);
      banner=await p.screenshot({omitBackground:true});}
    return{pictures,banner,failed};
  }finally{await p.close();fs.rmSync(dir,{recursive:true,force:true});}
}
module.exports={listingArt};
