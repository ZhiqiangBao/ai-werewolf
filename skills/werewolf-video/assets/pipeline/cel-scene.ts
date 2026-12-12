import { canvasFontFamily } from './fonts';
import { breathing, drawingAt, type Exposure, type Strip, expression, position, readAlbum, type Album, type Layer, type Tableau } from './cel-actor';
import { Path, brush, clamp, createCanvas, ease, loadImage, mix, type Pen } from './cel-draw';
import type { Cast } from './project';
import type { Cel, CelShot, Scene } from './stage';

const { sin, cos, PI } = Math;
const W = 1920, H = 1080, ivory = '#fff5da', gold = '#fccc84';
const timeOf = (s: Scene,frame: number) => (frame-s.start)/30;

function castFor(s: Scene, cast: Cast[]) {
  if (s.cel) return s.cel.seats;
  if (s.transfer) return [s.transfer.from,s.transfer.to];
  if (s.kind==='dawn' && s.deaths.length) return s.deaths.slice(0,2) as number[];
  const n = s.seat ?? (s.kind==='seer.result'?s.caster:undefined);
  if (s.kind==='wolf.chat' && n) {
    const other=cast.find(c=>c.role==='werewolf' && c.seat!==n && !s.dead.includes(c.seat));
    return other ? [n,other.seat].sort((a,b)=>a-b) : [n];
  }
  if (n && s.target && n!==s.target) return [n,s.target];
  if (n || s.target) return [n || s.target];
  const alive=cast.filter(c=>!s.dead.includes(c.seat));
  return (alive.length?alive:cast).slice(0,2).map(c=>c.seat);
}

export function camera(s: Scene, seats: number[], local: number) {
  if (s.cel) {
    const shots=s.cel.shots;
    const i=shots.findLastIndex(q=>q.at<=local);
    const shot=shots[i];
    return { ...shot, travel:(local-shot.at)/((shots[i+1]?.at??s.frames)-shot.at) };
  }
  const t=local/30, u=local/s.frames;
  let focus=s.seat ?? seats[0], view: CelShot['view']='face', push=.082;
  if (s.transfer && s.kind==='badge.transfer') {
    if(u<.26) view='pair';
    else if(u<.62) view='hands';
    else { view='reaction'; focus=s.transfer.to; }
  } else if (s.transfer) {
    const d=t-s.transfer.at;
    if (d>1.87) { view='reaction'; focus=s.transfer.to; }
    else if (d>-.75) view='pair';
    else if (t>3.7) view='profile';
  } else if (s.kind==='phase') view='wide';
  else if (s.kind==='dawn') { view='pair'; focus=seats[u>.53 && seats.length>1?1:0]; }
  else if (s.kind==='seer.result' || s.kind==='witch-choice' || s.kind==='seer-choice') {
    view=s.kind!=='seer.result' && u<.45?'face':'pair';
    if (s.kind!=='seer-choice' && u>.6) { focus=s.target; view='reaction'; }
  } else if (t>2.91 && (t%6.1)<4.96) { view='pair'; push=-.02; }
  else if (t>5.2) view='profile';
  return { at:0, view, focus, push, travel:u };
}


function selectBoard(album: Album, s:Scene, seats:number[], shot:ReturnType<typeof camera>) {
  const focus=shot.focus ?? s.seat ?? seats[0];
  const action=s.transfer?'badge.transfer':s.kind;
  const board=album.actions[action+'-'+seats.join('-')] ?? album.actions[action];
  const portrait=album.portraits[focus];
  const take=album.actions[s.kind+'@'+focus]??portrait;
  const close=shot.view==='face' || shot.view==='eyes' || shot.view==='profile' ||
    shot.view==='over' || shot.view==='reaction' && !!album.actions[s.kind+'@'+focus];
  const chosen=close && take ? take : board ?? portrait;
  if (!chosen) throw new Error('Missing 2D artwork for '+s.id+' / seat '+focus);
  return { chosen, focus, solo:chosen===take };
}

// Extract complete cels once. A dark-blue matte keeps the original dark hair and warm rim light.
export function sheetFrame(source:Awaited<ReturnType<typeof loadImage>>,strip: Strip,cell:number,feather?:Layer['feather']) {
  const w=source.width/strip.columns,h=source.height/strip.rows;
  if(!Number.isInteger(w)||!Number.isInteger(h)) throw Error('Sheet dimensions do not match the grid');
  const canvas=createCanvas(w,h), g=canvas.getContext('2d');
  g.drawImage(source,cell%strip.columns*w,Math.floor(cell/strip.columns)*h,w,h,0,0,w,h);
  if(strip.matte==='navy') {
    const image=g.getImageData(0,0,w,h),px=image.data;
    for(let i=0;i<px.length;i+=4) {
      const r=px[i],v=px[i+1],b=px[i+2];
      const blue=ease((b-r-1)/8)*ease((b-v-2)/7)*ease((54-Math.max(r,v))/29);
      px[i+3]=Math.round(px[i+3]*(1-blue));
    }
    g.putImageData(image,0,0);
  }
  if (feather) featherEdges(brush(g),feather,w,h);
  return canvas;
}

function featherEdges(p:Pen,edge:NonNullable<Layer['feather']>,w:number,h:number) {
  const [a,b,length]=edge;
  const grad=p.g.createLinearGradient(a,0,b,0);
  grad.addColorStop(0,'transparent'); grad.addColorStop(length/(b-a),'#000');
  grad.addColorStop(1-length/(b-a),'#000'); grad.addColorStop(1,'transparent');
  p.g.save();
  p.g.fillStyle=grad;p.g.globalCompositeOperation='destination-in';p.g.fillRect(0,0,w,h);
  p.g.restore();
}

async function prepare(album:Album) {
  const sources=new Map(await Promise.all(Object.entries(album.images).map(async ([k,file]) => [k,await loadImage(file)] as const)));
  const cells=new Map<Exposure, ReturnType<typeof sheetFrame>>();
  const parts=new Map<Layer,ReturnType<typeof createCanvasPart>>();
  function createCanvasPart(l:Layer) {
    const src=sources.get(l.art)!;
    if (!l.mask && !l.feather) return src;
    const canvas=createCanvas(src.width,src.height);
    const g=canvas.getContext('2d');
    if (l.mask) g.clip(new Path(l.mask));
    g.drawImage(src,0,0);
    if (l.feather) featherEdges(brush(g),l.feather,src.width,src.height);
    return canvas;
  }
  return {
    drawing:(strip:Strip,key:Exposure,feather?:Layer['feather'])=>{
      if (!cells.has(key)) cells.set(key,sheetFrame(sources.get(key.art)!,strip,key.cell,feather));
      return cells.get(key)!;
    },
    closed:(key?:string)=>key?sources.get(key):undefined,
    backdrop:(b:Tableau)=>sources.get(b.backdrop)!,
    sprite:(l:Layer)=>{
      if (!parts.has(l)) parts.set(l,createCanvasPart(l));
      return parts.get(l)!;
    }
  };
}

function paintLayer(p:Pen,l:Layer,art:Awaited<ReturnType<typeof prepare>>,s:Scene,frame:number,u:number) {
  const t=frame/30;
  const [ox,oy,scale]=l.at??[0,0,1];
  const [x,y]=l.pivot??[0,0];
  const [dx,dy,angle]=l.motion ? position(l.motion,u) : [0,0,0];
  const [bx,by,tilt]=l.face ? breathing(l.face,s,frame) : [0,0,0];
  const breeze=(l.drift??0)*(.7*sin(t*3.21+x)+.3*sin(t*5.82+y));
  p.stack(ox,oy,0,scale,Math.abs(scale));
  p.stack(x+dx+bx,y+dy+by,tilt+(angle+breeze)*PI/180);
  p.g.translate(-x,-y);
  if(l.strip) {
    const key=drawingAt(l.strip,frame-s.start);
    p.g.drawImage(art.drawing(l.strip,key,l.feather),0,0);
    if (key.lips && l.strip.seat) expression(p,{seat:l.strip.seat,lips:key.lips,eyes:[]},s,frame);
  } else p.g.drawImage(art.sprite(l),0,0);
  if (l.face) expression(p,l.face,s,frame,art.closed(l.face.closedArt));
  if (l.flare) {
    const [fx,fy,r,color]=l.flare;
    p.glow(fx,fy,r*(1+.23*cos(7*t)),r,color);
    if(l.effect==='reflection'){
      const f=s.kind==='seer.result'?1:ease((u-.4)*1.67);
      for(let i=0;i<7;i++){
        const a=t*1.87+i*2.9;
        p.g.beginPath();
        p.g.ellipse(fx,fy,r*(.68+.047*i),r*(.56+.034*i),-.51,a,a+1.6);
        p.g.strokeStyle=i%2?'#97f4ff9f':'#d0faff92';p.g.lineWidth=f*(1.7+1.3*cos(i+.76*t))+.02;p.g.stroke();
        p.glow(fx+r*.83*cos(a),fy+r*.71*sin(a-.21),f*68+1,f*53+1,'#bbffffd9');
      }
      p.glow(fx,fy,r*1.5,r*1.5,'#ddffff'+Math.round(sin(f*PI)*191).toString(16).padStart(2,'0'));
    } else if (l.effect==='stream') {
      for(let i=0;i<4;i++){
        const phase=clamp((u-.22-.079*i)*3.84);
        if(!phase || phase===1) continue;
        const h=115*phase*phase;
        p.oval(fx+4*sin(i+phase),fy+h,5,8+phase*6,'#ddea86');
        p.glow(fx,fy+h,27,39,'#b5ff5cde');
      }
    } else {
      const glint=Math.pow(Math.max(0,cos(t*5.75+fx)),9);
      p.glow(fx,fy,r*(1+glint*2.7),r*.07,'#fff3c6ae');
      p.glow(fx,fy,r*.038,r*(.6+glint),'#ffedc3a3');
    }
  }
  for (const child of l.children??[]) paintLayer(p,child,art,s,frame,u);
  p.pop();p.pop();
}

// Fixed frame, transparent background. A layered actor can also be exported on its own.
export async function createCelActor(album:Album,seat:number) {
  const board=album.portraits[seat];
  if (!board) throw new Error('Missing portrait for seat '+seat);
  const art=await prepare(album);
  return (p:Pen,s:Scene,frame:number,progress:number)=>{
    for (const l of board.layers) paintLayer(p,l,art,s,frame,progress);
  };
}

function compose(p:Pen,art:Awaited<ReturnType<typeof prepare>>,album:Album,cast:Cast[],s:Scene,frame:number) {
  const local=frame-s.start, u=local/s.frames, t=frame/30;
  const seats=castFor(s,cast), shot=camera(s,seats,local);
  const {chosen:b,focus,solo}=selectBoard(album,s,seats,shot);
  const {view,travel,push}=shot;
  const [x,y]=b.focus[focus]??Object.values(b.focus)[0];
  const tight=view==='eyes';
  const wide=view==='wide' || view==='pair';
  const hands=view==='hands' && b.contact;
  const zoom=hands?1.94:wide?1.075:tight?1.66:view==='over'?1.28:solo?1.14:1.62;
  const z=Math.max(1.033,zoom*(1+(push??.06)*(ease(travel)-.35)));
  const cx=hands?hands[0]:wide?836:x+(x<836?1:-1)*(tight?32:92);
  const cy=hands?hands[1]:wide?470:y+(tight?24:96);
  const limit=(v:number,r:number)=>Math.max(r/z,Math.min(2*r-r/z,v));
  const mx=limit(cx+10.4*sin(t*1.157),836),my=limit(cy+6.3*cos(t*1.316),470.25);
  const scale=W*z/1672;
  p.stack(W*.5,H*.5,0,scale);
  p.g.translate(-mx,-my);
  const bg=art.backdrop(b);
  p.g.drawImage(bg,-48+13*sin(t*.48),-28+9*cos(t*.57),1768,997);
  p.g.fillStyle='#0d0b1f64';p.g.fillRect(-1,-1,1674,944);
  const play=!solo && s.transfer && s.kind!=='badge.transfer' ? clamp((timeOf(s,frame)-s.transfer.at+1.14)/3.49) : u;
  for(const layer of b.layers) paintLayer(p,layer,art,s,frame,play);
  p.pop();
}


function ambience(p:Pen,t:number,night:number,film:boolean) {
  const { g, path, stack, pop, oval, glow, grad, line }=p;
  g.save();
  if (night>0) {
    g.globalAlpha=night*.66;
    g.fillStyle='#1038631a'; g.fillRect(0,0,W,H);
    glow(977,218,594,654,'#7ceedf2a');
    glow(476,888,696,474,'#02144647');
    glow(1649,891,580,468,'#16285747');
  }
  g.globalAlpha=1-night;
  glow(704,63,608,876,'#ffcc7715');
  const flame=71*sin(t*2.34)+14*cos(9*t);
  glow(14,682,564+flame,594,'#ff793d3c');
  glow(1892,494,506-flame,644,'#ffa74147');
  g.restore();
  for (let j=0; j<59; j++) {
    const q=(t*(.052+.019*cos(j))+j*.537)%1;
    const x=(j*359.39+106*sin(t*.74+j)+153*q+100)%2176-128;
    const y=1109-1122*q;
    g.save();
    g.globalAlpha*=sin(q*PI)*(.57+.36*cos(j*.68+t*2.6));
    if(j%7 || !film){
      const r=1.8+1.6*sin(j*2.92);
      oval(x,y,r,r*1.15,night>.5?'#b3ffff':'#ffd392');
    } else {
      stack(x,1121-y,j+t*(1+.7*sin(j)),.87+.39*sin(j+1),sin(t*3+j)*.68);
      path('M-27 0 Q-9 -14 16 -7 L24 -3 L16 1 L27 2 Q4 21 -27 0',
        grad(-16,0,19,0,'#b0344b','#ff8a76','#ffc8a2'));
      pop();
    }
    g.restore();
  }
  if(!film){
    // Curved lacquer table along the foot of the spectator view.
    path('M-44 921 Q966 781 1968 921 V1100 H-44Z',grad(0,859,0,1100,'#2d232a','#120f21'),gold,3);
    line('M-20 930 Q966 792 1966 930','#bc8758',2);
  }
}

function overlay(p:Pen, cast:Cast[]) {
  const { g, stack, pop, grad, path, line, oval }=p;
  const title=canvasFontFamily('serifBold'), body=canvasFontFamily('bodyBold');
  function text(label:string,x:number,y:number,size:number,fill:string,align:CanvasTextAlign='center',font=body,width=1730) {
    g.save();
    g.textAlign=align; g.textBaseline='middle';
    g.font=size+'px '+font;
    if(g.measureText(label).width>width) g.font=Math.floor(size*width/g.measureText(label).width)+'px '+font;
    g.lineJoin='round'; g.lineWidth=size*.087; g.strokeStyle='#110e19d9';
    g.strokeText(label,x,y);
    g.fillStyle=fill; g.fillText(label,x,y);
    g.restore();
  }
  return (s:Scene,frame:number) => {
    const film=!!s.cel;
    const t=frame/30, d=timeOf(s,frame);
    const player=cast.find(c=>c.seat===s.seat);
    const gold2='#ffe3a8';
    g.fillStyle=grad(0,0,0,film?144:188,'#0b0815e6','#0e0b1668','#0c091700');g.fillRect(0,0,W,200);
    g.fillStyle=grad(0,film?789:693,0,H,'#07071300','#0d0b185e','#080819ed');g.fillRect(0,film?789:693,W,390);
    if(film) {
      g.fillStyle='#0b0b15';g.fillRect(0,0,W,68);g.fillRect(0,966,W,114);
      text('月 影 议 事 厅',64,35,32,gold2,'left',title);
      text('AI 狼人杀   ·   上帝视角',1856,35,28,ivory,'right');
      if(player) text(player.seat+' 号　'+player.name+'   /   '+player.roleName,960,35,31,player.role==='werewolf'?'#ffae92':'#beede4');
    } else {
      stack(80,81);
      path('M-4 -37 C-38 -4 -5 38 33 15 A38 38 0 1 1 -4 -37',gold2);
      path('M12 -32 Q14 -12 29 -11 Q13 -9 12 9 Q10 -10 -2 -11 Q11 -12 12 -32',gold2);
      pop();
      text('月影议事厅',135,63,47,gold2,'left',title);
      text('AI 狼人杀  ·  上帝视角',138,116,26,ivory,'left');
      const names:Record<string,string>={'wolf.chat':'狼队密谈','seer-choice':'预言家行动','seer.result':'查验结果',
        'witch-choice':'女巫行动','badge.transfer':'移交警徽',dawn:'天亮了','vote.result':'放逐投票'};
      const phase='第'+s.day+(s.night?'夜':'天')+(names[s.kind]?'  ·  '+names[s.kind]:'');
      text(phase,1852,69,40,ivory,'right');
      let update='';
      if(s.transfer && d>s.transfer.at+1.03) update=s.transfer.from+' 号  →  '+s.transfer.to+' 号';
      if(s.result && s.target && d>1.02) update=s.target+' 号   '+s.result;
      if(s.deaths.length && d>1.4) update=s.deaths.join('、')+' 号出局';
      if(update) text(update,1852,126,34,gold2,'right');
      const gap=Math.min(88,871/cast.length);
      for(const [i,c] of cast.entries()) {
        const n=c.seat, active=s.seat===n, marked=s.target===n || s.transfer?.to===n && d>s.transfer.at+.12;
        const dead=!active && (s.dead.includes(n)||s.deaths.includes(n) && d>1.36);
        const color=active?'#ffd780':marked?'#8ceadf':dead?'#918792':'#efebd7';
        stack(960+gap*(i-(cast.length-1)/2),71);
        oval(0,0,29,29,active?'#853328':'#0b1322da',color,active?3:1.65);
        if(active||marked) {
          oval(0,0,34+1.85*sin(t*8),34+1.85*sin(t*8),'',color,1.8);
          path('M0 37L6 43L0 49L-6 43Z',color);
        }
        text(String(n),0,0,31,color);
        if(dead) line('M-20 19L20 -19',color,2.8);
        pop();
      }
      if(player) {
        stack(960,844,0,.97+.03*ease(d*7));
        const tint=player.role==='werewolf'?'#ffa485':'#b2ebe4';
        path('M-352 0 Q-172 -61 274 -40 L249 -33L335 -29 L301 -19 L354 -23 L319 0 L329 24 Q87 52 -319 28 L-292 17 L-344 21 L-312 9Z','#121320ef');
        line('M-311 25 Q-33 49 294 27','#f9cf7f',1.62);
        text(player.seat+'号发言　'+player.name+'  ·  '+player.roleName,0,-3,38,tint,'center',body,512);
        pop();
      }
    }
    const caption=s.captions.find(c=>d>=c.start && d<c.end);
    if(caption) text(caption.text,960,film?1023:970,film?57:62,'#fffcf3');
  };
}
export async function createCelPainter(cel: Cel, cast: Cast[], scenes: Scene[]) {
  const album=await readAlbum(cel.album), art=await prepare(album);
  const canvas=createCanvas(W,H), g=canvas.getContext('2d'),p=brush(g);
  const titles=overlay(p,cast);
  return (frame: number) => {
    const index=scenes.findLastIndex(s=>s.start<=frame);
    const s=scenes[index], film=!!s.cel, t=frame/30;
    const u=(frame-s.start)/s.frames;
    const dark=s.kind==='phase' && s.night?ease(u*1.61):s.kind==='dawn'?1-ease(u*1.64):s.night?1:0;
    g.save();
    compose(p,art,album,cast,s,frame);
    ambience(p,t,dark,film);
    titles(s,frame);
    if(index===scenes.length-1 && u>.838) {
      g.globalAlpha=ease((u-.838)/.152);
      g.fillStyle='#0b0b15'; g.fillRect(0,0,W,H);
    }
    g.restore();
    return canvas;
  };
}
