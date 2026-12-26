import test from 'node:test';import assert from 'node:assert/strict';
import {readSpinPrizes,setSpinPrize,spinSummary,spinMismatch,removeExtraSpins,formSnapshot,changedSince} from '../spin-prizes.mjs';
const rossi='Spin 1: 3 spots on Rossi\nSpin 2: 5 spots on Rossi\n\nOnly paid members on Rossi group.';
test('reads the formats already used on real minis',()=>{
  assert.deepEqual([...readSpinPrizes(rossi)],[[1,'3 spots on Rossi'],[2,'5 spots on Rossi']]);
  assert.equal(readSpinPrizes('9 SPIN!!! There will be 9 Winners!\n\nSPIN 1 - spot on Kuna\nSPIN 9 - *** 2 SPOTS ON KUNA!').get(9),'*** 2 SPOTS ON KUNA!');
  assert.equal(readSpinPrizes('SIG SAUER Tango-MSR 1-6x24mm LPVO').size,0);
  assert.equal(readSpinPrizes('2 Spins: 2 Winners').size,0);
});
test('editing one prize leaves all other text alone',()=>{
  assert.equal(setSpinPrize(rossi,2,'6 spots on Rossi'),rossi.replace('5 spots','6 spots'));
  assert.equal(setSpinPrize(rossi,3,'1 spot'),rossi.replace('5 spots on Rossi','5 spots on Rossi\nSpin 3: 1 spot'));
  assert.equal(setSpinPrize('Main text',1,'5 spots'),'Spin 1: 5 spots\n\nMain text');
  assert.equal(setSpinPrize('',1,'5 spots'),'Spin 1: 5 spots');
  assert.equal(setSpinPrize('Spin 2: b',1,'a'),'Spin 1: a\nSpin 2: b');
  assert.equal(setSpinPrize('Spin 1: a',1,''),'');
});
test('member summary is hidden for one spin and capped at three lines',()=>{
  assert.equal(spinSummary({spin_count:1,details:rossi}),null);assert.equal(spinSummary(null),null);
  assert.deepEqual(spinSummary({spin_count:2,details:rossi}).prizes.length,2);
  const nine=Array.from({length:9},(_,i)=>`Spin ${i+1}: spot`).join('\n');const s=spinSummary({spin_count:9,details:nine});
  assert.equal(s.prizes.length,3);assert.equal(s.more,6);assert.deepEqual(spinSummary({spin_count:2,details:'free text'}).prizes,[]);
});
test('prizes beyond the spin count are flagged and removable',()=>{
  assert.match(spinMismatch(rossi,1),/Spin 2/);assert.equal(spinMismatch(rossi,2),'');
  assert.equal(removeExtraSpins(rossi,1),'Spin 1: 3 spots on Rossi\n\nOnly paid members on Rossi group.');
});
test('stale form check names what changed',()=>{
  const c={id:'a',callsign:'M',details:'x',spin_count:2,wheel_settings:{rpm:90}};const snap=formSnapshot(c);
  assert.deepEqual(changedSince(snap,{...c,artwork_path:'new'}),[]);assert.deepEqual(changedSince(snap,{...c,details:'y',spin_count:1}),['details','number of spins']);
});
