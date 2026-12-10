import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const proposal=readFileSync(new URL('../server/db/proposals/foundation.sql',import.meta.url),'utf8');
const migration=readFileSync(new URL('../server/db/migrations/20261209103217_civil_foundation.sql',import.meta.url),'utf8');
function statements(sql){
 return sql.replace(/\r\n/g,'\n').split('\n').slice(2).join('\n').trim();
}

test('versioned baseline migration stays equivalent to the isolated schema proposal',()=>{
 assert.equal(statements(migration),statements(proposal));
});
