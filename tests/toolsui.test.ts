import test from 'node:test';
import assert from 'node:assert/strict';
import { facilityGroup } from '../src/toolsui';
import { WASTE_KINDS } from '../src/garbage';
import { CLEAN_KINDS, CULTURE_KINDS } from '../src/neighborhood';

test('facility picker routes every specialized facility into its original group',()=>{
 for(const kind of WASTE_KINDS)assert.equal(facilityGroup(kind),'garbage',kind);
 for(const kind of CULTURE_KINDS)assert.equal(facilityGroup(kind),'culture',kind);
 for(const kind of CLEAN_KINDS)assert.equal(facilityGroup(kind),'energy',kind);
});

test('ordinary, landmark and passenger facilities retain the services fallback',()=>{
 for(const kind of ['utility','school','lighthouse','airport'] as const)assert.equal(facilityGroup(kind),'services',kind);
});
