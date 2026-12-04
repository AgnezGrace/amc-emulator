import test from 'node:test';
import assert from 'node:assert/strict';
import { createSerpentWorld, serializeSerpentWorld, deserializeSerpentWorld, activateLightningBoost, stepSerpentWorld } from './engine';
import { createEmptyButtonRecord } from '../../types/amc';
import { updateWildlife, chooseWildMove, stepWildlife, wildOccupies, playerWildContact, restoreWildlife, serializeWildlife, type WildSerpent } from './wildlife';
import type { GridPoint } from './types';

const idle={held:createEmptyButtonRecord(),justPressed:createEmptyButtonRecord()};
const makeWild=(segments:GridPoint[], species:WildSerpent['species']='obsidian'):WildSerpent=>({species,segments,prevSegments:segments.map(p=>({...p})),dir:{x:1,y:0},moveProgress:1,stepClock:0,age:0,lifetime:50,digestPulse:-1,memory:null,memoryTicks:0,history:[],mode:'forage'});

test('wildlife spawn is seeded, safe, silent and starts at the boundary',()=>{
 const a=createSerpentWorld(0,381), b=createSerpentWorld(0,381);
 for(const w of [a,b]){w.elapsedTime=45;w.wildlife.spawnIn=0;updateWildlife(w,0.01,0.15);assert.ok(w.wildlife.active);const wild=w.wildlife.active!;assert.ok(wild.segments.every(p=>Math.abs(p.x-w.segments[0].x)+Math.abs(p.y-w.segments[0].y)>=8));assert.ok(wild.segments.every(p=>!w.segments.some(q=>p.x===q.x&&p.y===q.y)));const tail=wild.segments.at(-1)!;assert.ok(tail.x===0||tail.y===0||tail.x===w.gridCols-1||tail.y===w.gridRows-1);}
 assert.deepEqual(a.wildlife,b.wildlife);
});
test('wild AI avoids walls, its own body, and rocks',()=>{
 const w=createSerpentWorld();const a=makeWild([{x:18,y:0},{x:17,y:0},{x:16,y:0}]);w.wildlife.active=a;
 w.rocks=[{x:19,y:0,solid:true,seed:0,telegraphTimer:0}];
 assert.deepEqual(chooseWildMove(w,a),{x:18,y:1});
});
test('large cannibal attacks; smaller snake cannot bite player',()=>{
 const w=createSerpentWorld();w.segments=[{x:7,y:7},{x:6,y:7},{x:5,y:7}];w.prey.x=18;w.prey.y=20;
 const a=makeWild([{x:5,y:8},{x:4,y:8},{x:3,y:8},{x:2,y:8},{x:1,y:8}]);w.wildlife.active=a;
 assert.equal(stepWildlife(w),'player-hit');
 w.wildlife.active=makeWild([{x:5,y:8},{x:4,y:8},{x:3,y:8}]);assert.notEqual(stepWildlife(w),'player-hit');
});
test('wild eats prey and grows without adding player score or eaten count',()=>{
 const w=createSerpentWorld();w.prey.x=11;w.prey.y=1;
 const a=makeWild([{x:10,y:1},{x:9,y:1},{x:8,y:1}],'amethyst');w.wildlife.active=a;
 assert.equal(stepWildlife(w),'ate');assert.equal(a.segments.length,4);assert.equal(w.score,0);assert.equal(w.eatenCount,0);
});
test('all rival segments are edible, with or without boost',()=>{
 const w=createSerpentWorld();w.wildlife.active=makeWild([{x:9,y:13},{x:10,y:13},{x:11,y:13}]);
 assert.equal(playerWildContact(w,{x:9,y:13}),'bite');assert.equal(playerWildContact(w,{x:9,y:13},true),'bite');assert.equal(playerWildContact(w,{x:10,y:13},true),'bite');assert.equal(wildOccupies(w,{x:10,y:13}),true);
 w.segments.push({x:4,y:13},{x:3,y:13});assert.equal(playerWildContact(w,{x:9,y:13}),'bite');
});
test('save round trip and invalid wildlife data never inject overlapping body',()=>{
 const w=createSerpentWorld(0,100);w.wildlife.active=makeWild([{x:12,y:2},{x:11,y:2},{x:10,y:2}]);
 const save=serializeSerpentWorld(w);const restored=createSerpentWorld();assert.equal(deserializeSerpentWorld(restored,save),true);assert.deepEqual(restored.wildlife.active?.segments,w.wildlife.active.segments);
 assert.ok(!wildOccupies(restored,restored.prey));
 const invalid=serializeWildlife(w.wildlife);(invalid.active as any).segments=[{x:7,y:13},{x:6,y:13},{x:5,y:13}];restoreWildlife(restored,invalid);assert.equal(restored.wildlife.active,null);
 const old={...save};delete old.wildlife;assert.equal(deserializeSerpentWorld(restored,old),true);assert.equal(restored.wildlife.active,null);
});
test('engine boost consumes head or body and retains net length',()=>{
 const w=createSerpentWorld();w.segments.push({x:4,y:13});w.prevSegments=w.segments.map(p=>({...p}));w.prey.x=18;w.prey.y=2;
 w.wildlife.active=makeWild([{x:9,y:13},{x:10,y:13},{x:11,y:13}]);assert.equal(activateLightningBoost(w),true);assert.equal(w.wildlife.active,null);assert.ok(w.score>0);assert.equal(w.segments.length,4);
 const x=createSerpentWorld();x.segments.push({x:4,y:13});x.wildlife.active=makeWild([{x:9,y:12},{x:9,y:13},{x:10,y:13}]);x.prey.x=18;x.prey.y=2;assert.equal(activateLightningBoost(x),true);assert.equal(x.segments[0].x,9);assert.equal(x.wildlife.active,null);
});
test('engine player body contact eats rival and does not end game',()=>{
 const w=createSerpentWorld();w.wildlife.active=makeWild([{x:8,y:12},{x:8,y:13},{x:9,y:13}]);w.prey.x=17;w.prey.y=2;w.moveTimer=0.16;
 stepSerpentWorld(w,0.02,idle);assert.equal(w.gameOver,false);assert.equal(w.wildlife.active,null);assert.equal(w.segments.length,4);assert.ok(w.score>0);
});

test('independent rival clock produces multiple moves before two player ticks',()=>{
 const w=createSerpentWorld(); const a=makeWild([{x:10,y:1},{x:9,y:1},{x:8,y:1}],'ashen');w.wildlife.active=a;w.prey.x=18;w.prey.y=23;
 let moved=0, prev=a.segments[0];
 for(let i=0;i<16;i++){updateWildlife(w,0.02,0.168);if(a.segments[0]!==prev){moved++;prev=a.segments[0];}assert.ok(a.moveProgress>=0&&a.moveProgress<=1);}
 assert.ok(moved>=2);
});
