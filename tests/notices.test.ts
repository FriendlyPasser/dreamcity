import test from 'node:test';
import assert from 'node:assert/strict';
import { Notices, NOTICE_MS, NOTICE_HOLD_MS } from '../src/notices';

test('an ambient notice waits behind an action notice and shows when it fades',()=>{
 const n=new Notices();
 assert.equal(n.post('服务缺口','action',0),'服务缺口');
 assert.equal(n.post('冬天到了。','ambient',1000),null);
 assert.equal(n.expire(NOTICE_MS),'冬天到了。');
 assert.equal(n.expire(2*NOTICE_MS),null);
});

test('ambient notices show at once when no action notice is on screen',()=>{
 const n=new Notices();
 assert.equal(n.post('冬天到了。','ambient',0),'冬天到了。');
 assert.equal(n.post('服务缺口','action',100),'服务缺口');
 assert.equal(n.expire(100+NOTICE_MS),null);
 assert.equal(n.post('春天到了。','ambient',200+NOTICE_MS),'春天到了。');
});

test('a newer action notice drops the held ambient one, and stale ambient notices are dropped',()=>{
 const n=new Notices();
 n.post('建造失败','action',0);
 assert.equal(n.post('樱花祭开始了。','ambient',100),null);
 assert.equal(n.post('服务缺口','action',200),'服务缺口');
 assert.equal(n.expire(200+NOTICE_MS),null);
 n.post('建造失败','action',0);
 n.post('樱花祭开始了。','ambient',100);
 assert.equal(n.expire(100+NOTICE_HOLD_MS),null);
});

test('clearing the notice ends the action window',()=>{
 const n=new Notices();
 n.post('服务缺口','action',0);
 assert.equal(n.post('','action',100),'');
 assert.equal(n.post('冬天到了。','ambient',200),'冬天到了。');
});
