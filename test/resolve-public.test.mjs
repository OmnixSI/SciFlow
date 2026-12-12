import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { searchOpenAlex } from '../src/open-literature.mjs';

test('proxy DNS fallback still checks private and mixed answers before requests', async t => {
  const saved = process.env.HTTPS_PROXY;
  process.env.HTTPS_PROXY = 'https://proxy.example';
  t.after(() => { if (saved) process.env.HTTPS_PROXY = saved; else delete process.env.HTTPS_PROXY; });
  t.mock.method(dns, 'lookup', async () => { throw Object.assign(new Error('lookup failed'),{code:'ENOTFOUND'}); });
  let answers = ['93.184.216.34','127.0.0.1'];
  t.mock.method(dns, 'resolve4', async () => answers);
  t.mock.method(dns, 'resolve6', async () => []);
  let requests = 0;
  const run = () => searchOpenAlex(async () => {
    requests++;
    return Response.json({results:[{title:'Railway bridge response',doi:'10.5555/a12',publication_year:2017,open_access:{oa_url:'https://journal.example/article'}}]});
  }, 'railway', {from:2000,to:2026,perRound:5});
  await assert.rejects(run());
  assert.equal(requests, 0);
  answers = ['93.184.216.34'];
  const result = await run();
  assert.equal(result[0].doi,'10.5555/a12');
});
