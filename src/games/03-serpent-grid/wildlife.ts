import type { GridPoint, SerpentWorldState } from './types';

export type WildSpecies = 'ashen' | 'amethyst' | 'obsidian';
export type WildSerpent = {
  species: WildSpecies; segments: GridPoint[]; prevSegments: GridPoint[];
  dir: GridPoint; moveProgress: number; stepClock: number; age: number; lifetime: number;
  digestPulse: number; memory: GridPoint | null; memoryTicks: number;
  history: GridPoint[]; mode: 'hunt' | 'forage' | 'evade' | 'leave';
};
export type WildlifeState = { rng: number; spawnIn: number; active: WildSerpent | null };
export const WILD_SPECIES = {
  ashen: { length: 5, sense: 10, cadence: 2, aggression: false, space: 0.15 },
  amethyst: { length: 7, sense: 12, cadence: 1, aggression: true, space: 0.20 },
  obsidian: { length: 9, sense: 13, cadence: 1, aggression: true, space: 0.24 },
} as const;
const DIRS: readonly GridPoint[] = [{x:1,y:0},{x:0,y:1},{x:-1,y:0},{x:0,y:-1}];
const same = (a: GridPoint, b: GridPoint) => a.x === b.x && a.y === b.y;
const add = (a: GridPoint, b: GridPoint): GridPoint => ({x:a.x+b.x,y:a.y+b.y});
const dist = (a: GridPoint,b: GridPoint) => Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
const copy = (p: GridPoint) => ({...p});
const inBounds = (w: SerpentWorldState,p: GridPoint) => p.x>=0 && p.y>=0 && p.x<w.gridCols && p.y<w.gridRows;
const edge = (w: SerpentWorldState,p:GridPoint) => Math.min(p.x,p.y,w.gridCols-1-p.x,w.gridRows-1-p.y);
function random(s: WildlifeState): number {
  let x = s.rng | 0; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; s.rng = x || 0x6d2b79f5;
  return (s.rng >>> 0) / 4294967296;
}
export function createWildlife(seed: number): WildlifeState {
  const s: WildlifeState = {rng: (seed ^ 0x4a39b70d) | 0 || 1,spawnIn:0,active:null};
  s.spawnIn = 20 + random(s)*22; return s;
}
function nextArrival(s: WildlifeState) { s.spawnIn = 24+random(s)*32; }
export function wildOccupies(w: SerpentWorldState,p: GridPoint): boolean {
  return !!w.wildlife.active?.segments.some(s=>same(s,p));
}
export function playerWildContact(w:SerpentWorldState,p:GridPoint,boost=false): 'none'|'block'|'bite' {
  const wild=w.wildlife.active;
  if(!wild || !wild.segments.some(s=>same(s,p))) return 'none';
  if(same(wild.segments[0],p) && w.segments.length >= wild.segments.length + (boost?0:2)) return 'bite';
  return 'block';
}
export function removeWild(w:SerpentWorldState): void { w.wildlife.active=null; nextArrival(w.wildlife); }
export function defeatWild(w:SerpentWorldState): number {
  const wild=w.wildlife.active; if(!wild) return 0;
  const points=40+5*wild.segments.length; removeWild(w); return points;
}
function spawn(w:SerpentWorldState): boolean {
  const s=w.wildlife;
  const roll=random(s); const species:WildSpecies=roll<0.38?'ashen':roll<0.73?'amethyst':'obsidian';
  const length=Math.min(14,WILD_SPECIES[species].length+Math.floor(random(s)*3)+Math.floor(w.eatenCount/12));
  const options: {segments:GridPoint[];dir:GridPoint}[]=[];
  // Tail starts on the outer boundary, head faces inwards. No overlap, no close spawn.
  for(const d of DIRS){
    const n=d.x!==0?w.gridRows:w.gridCols;
    for(let k=1;k<n-1;k++){
      const tail={x:d.x===1?0:d.x===-1?w.gridCols-1:k,y:d.y===1?0:d.y===-1?w.gridRows-1:k};
      const segments=Array.from({length},(_,i)=>({x:tail.x+d.x*(length-1-i),y:tail.y+d.y*(length-1-i)}));
      if(segments.some(p=>!inBounds(w,p)||dist(p,w.segments[0])<8||w.segments.some(q=>same(p,q))||w.rocks.some(r=>same(p,r))||same(p,w.prey))) continue;
      const front=add(segments[0],d); if(!inBounds(w,front)||w.rocks.some(r=>same(r,front))||w.segments.some(p=>same(p,front))) continue;
      options.push({segments,dir:copy(d)});
    }
  }
  if(!options.length) return false;
  const o=options[Math.floor(random(s)*options.length)];
  s.active={species,segments:o.segments,prevSegments:o.segments.map(copy),dir:o.dir,moveProgress:1,stepClock:0,age:0,lifetime:35+random(s)*30,digestPulse:-1,memory:null,memoryTicks:0,history:[],mode:'forage'};
  return true;
}
export function updateWildlife(w:SerpentWorldState,dt:number,stepInterval:number): void {
  const s=w.wildlife;
  if(s.active){const a=s.active;a.age+=dt;a.moveProgress=Math.min(1,a.moveProgress+dt/Math.max(0.09,stepInterval));if(a.digestPulse>=0){a.digestPulse+=dt*3.8;if(a.digestPulse>1.15)a.digestPulse=-1;}return;}
  s.spawnIn-=dt;
  if(s.spawnIn<=0){if(w.eatenCount<3&&w.elapsedTime<40){s.spawnIn=5;return;} if(!spawn(w))s.spawnIn=5+random(s)*5;}
}

// Bounded pathfinding: at most one BFS per legal next step; queue is arena-sized.
function territory(w:SerpentWorldState,start:GridPoint,blocked:Set<number>,target:GridPoint|null):{area:number;distance:number;escape:boolean} {
  const cols=w.gridCols, rows=w.gridRows, size=cols*rows;
  const id=(p:GridPoint)=>p.y*cols+p.x;
  const seen=new Int16Array(size); seen.fill(-1);
  const q=new Int32Array(size);let begin=0,end=0;const startId=id(start);q[end++]=startId;seen[startId]=0;
  let area=0,nearest=target?dist(start,target):0,exact=Infinity,escape=false;
  while(begin<end){const i=q[begin++],p={x:i%cols,y:Math.floor(i/cols)},depth=seen[i];
    area++; if(edge(w,p)===0)escape=true;
    if(target){nearest=Math.min(nearest,dist(p,target));if(same(p,target))exact=Math.min(exact,depth);}
    if(depth>=12)continue;
    for(const d of DIRS){const n=add(p,d);if(!inBounds(w,n))continue;const j=id(n);if(seen[j]>=0||blocked.has(j))continue;seen[j]=depth+1;q[end++]=j;}
  }
  return {area,distance:Number.isFinite(exact)?exact:(target?dist(start,target)+nearest+5:0),escape};
}
function canHunt(w:SerpentWorldState,a:WildSerpent){return WILD_SPECIES[a.species].aggression && a.segments.length>=w.segments.length+2;}
export function chooseWildMove(w:SerpentWorldState,a:WildSerpent): GridPoint|null {
  const cfg=WILD_SPECIES[a.species], head=a.segments[0], player=w.segments[0];
  const seePlayer=dist(head,player)<=cfg.sense, seePrey=dist(head,w.prey)<=cfg.sense;
  const hunter=canHunt(w,a); const danger=seePlayer&&!hunter&&dist(head,player)<=7;
  let target:GridPoint|null=null;
  if(a.age>=a.lifetime){a.mode='leave';a.memory=null;a.memoryTicks=0;}
  else if(danger){a.mode='evade';a.memory=null;a.memoryTicks=0;}
  else if(hunter&&seePlayer){a.mode='hunt';
    // Aim at a reachable body segment or projected head, rather than blindly following the tail.
    const visible=w.segments.filter(p=>dist(head,p)<=cfg.sense);
    target=visible.reduce((best,p)=>dist(head,p)<dist(head,best)?p:best,player);
    const projected=add(add(player,w.dir),w.dir);
    if(inBounds(w,projected)&&dist(head,projected)+1<dist(head,target))target=projected;
    a.memory=copy(target);a.memoryTicks=7;
  }else if(seePrey){a.mode='forage';target=copy(w.prey);a.memory=copy(target);a.memoryTicks=5;}
  else if(a.memory&&a.memoryTicks>0){target=a.memory;a.memoryTicks--;}
  else{a.mode='forage';a.memory=null;a.memoryTicks=0;}
  const id=(p:GridPoint)=>p.y*w.gridCols+p.x;
  const rocks=new Set(w.rocks.map(id)); // also avoid rocks about to solidify
  const playerBody=new Set(w.segments.map(id));
  const own=new Set(a.segments.slice(0,-1).map(id));
  const nextPlayer=DIRS.filter(d=>!(d.x===-w.dir.x&&d.y===-w.dir.y)).map(d=>add(player,d)).filter(p=>inBounds(w,p)&&!rocks.has(id(p)));
  const lunge:GridPoint[]=[];if(w.segments.length>3&&w.boostCooldown<=0){let p=player;for(let i=0;i<3;i++){p=add(p,w.dir);if(!inBounds(w,p)||rocks.has(id(p)))break;lunge.push(p);}}
  let best:GridPoint|null=null, bestScore=-Infinity;
  for(const d of DIRS){
    if(d.x===-a.dir.x&&d.y===-a.dir.y)continue;
    const p=add(head,d),i=id(p),eating=same(p,w.prey),bite=playerBody.has(i);
    if(!inBounds(w,p)||rocks.has(i)||own.has(i)||(eating&&same(p,a.segments[a.segments.length-1]))||(bite&&!hunter))continue;
    if(bite&&hunter)return p;
    const blocked=new Set([...rocks,...playerBody,...a.segments.slice(0,eating?undefined:-1).map(id)]);blocked.delete(i);
    // A target occupied by the player is treated as reachable only for a hunter.
    if(hunter&&target)blocked.delete(id(target));
    const space=territory(w,p,blocked,target);
    const exits=DIRS.filter(v=>{const n=add(p,v);return inBounds(w,n)&&!blocked.has(id(n));}).length;
    let score=Math.min(100,space.area)*cfg.space+exits*3;
    if(space.area<a.segments.length+3)score-=65+(a.segments.length-space.area)*2;
    if(target)score-=space.distance*3.2;
    if(eating)score+=38;
    if(a.mode==='leave')score-=edge(w,p)*12+(space.escape?0:25);
    else score+=Math.min(edge(w,p),3)*0.7;
    if(seePlayer&&!hunter){score+=dist(p,player)*3;if(nextPlayer.some(q=>same(q,p)))score-=28;if(lunge.some(q=>same(q,p)))score-=45;}
    if(a.history.some(q=>same(q,p)))score-=5;
    score+=random(w.wildlife)*0.45;
    if(score>bestScore){bestScore=score;best=p;}
  }
  return best;
}
export type WildTick = 'none'|'ate'|'player-hit';
export function stepWildlife(w:SerpentWorldState):WildTick {
  const a=w.wildlife.active;if(!a)return 'none';
  a.stepClock++;if(a.stepClock<WILD_SPECIES[a.species].cadence)return 'none';a.stepClock=0;
  if(a.age>=a.lifetime&&edge(w,a.segments[0])===0){removeWild(w);return 'none';}
  const p=chooseWildMove(w,a);if(!p){removeWild(w);return 'none';} // trapped: leave the board rather than create an immovable obstacle
  if(w.segments.some(q=>same(q,p)))return 'player-hit';
  const old=a.segments,ate=same(p,w.prey);
  a.dir={x:p.x-old[0].x,y:p.y-old[0].y};a.history=[copy(old[0]),...a.history].slice(0,8);
  a.prevSegments=old.map(copy);a.segments=[p,...(ate?old:old.slice(0,-1))];
  if(ate){a.prevSegments.push(copy(old[old.length-1]));a.digestPulse=0;}
  a.moveProgress=0;
  return ate?'ate':'none';
}

export function serializeWildlife(s:WildlifeState):Record<string,unknown>{
  const a=s.active;return {version:1,rng:s.rng,spawnIn:s.spawnIn,active:a?{species:a.species,segments:a.segments.map(copy),dir:copy(a.dir),age:a.age,lifetime:a.lifetime,stepClock:a.stepClock,memory:a.memory?copy(a.memory):null,memoryTicks:a.memoryTicks,history:a.history.map(copy),mode:a.mode}:null};
}
export function restoreWildlife(w:SerpentWorldState,raw:unknown):void {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return;
  const s=raw as Record<string,unknown>;if(s.version!==1)return;
  const finite=(v:unknown,lo:number,hi:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
  if(!finite(s.rng,-2147483648,2147483647)||!Number.isInteger(s.rng)||s.rng===0||!finite(s.spawnIn,-1,90))return;
  const restored:WildlifeState={rng:s.rng,spawnIn:Math.max(0,s.spawnIn),active:null};
  w.wildlife=restored;
  const v=s.active;if(!v||typeof v!=='object'||Array.isArray(v))return;const a=v as Record<string,unknown>;
  const point=(p:unknown):p is GridPoint=>!!p&&typeof p==='object'&&Number.isInteger((p as GridPoint).x)&&Number.isInteger((p as GridPoint).y)&&inBounds(w,p as GridPoint);
  if(typeof a.species!=='string'||!Object.prototype.hasOwnProperty.call(WILD_SPECIES,a.species)||!Array.isArray(a.segments)||a.segments.length<3||a.segments.length>w.gridCols*w.gridRows||!a.segments.every(point)||!finite(a.age,0,1e7)||!finite(a.lifetime,20,120))return;
  const segments:GridPoint[]=a.segments.map(copy);
  if(new Set(segments.map(p=>`${p.x},${p.y}`)).size!==segments.length||segments.some((p,i)=>i>0&&dist(p,segments[i-1])!==1)||segments.some(p=>w.segments.some(q=>same(p,q))||w.rocks.some(r=>same(p,r))))return;
  const dir={x:segments[0].x-segments[1].x,y:segments[0].y-segments[1].y};
  const mode:WildSerpent['mode']=a.mode==='hunt'||a.mode==='evade'||a.mode==='leave'?a.mode:'forage';
  restored.active={species:a.species as WildSpecies,segments,prevSegments:segments.map(copy),dir,moveProgress:1,stepClock:finite(a.stepClock,0,1)?Math.floor(a.stepClock):0,age:a.age,lifetime:a.lifetime,digestPulse:-1,memory:point(a.memory)?copy(a.memory):null,memoryTicks:finite(a.memoryTicks,0,7)?Math.floor(a.memoryTicks):0,history:Array.isArray(a.history)?a.history.filter(point).slice(0,8).map(copy):[],mode};
}
