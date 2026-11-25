import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { vi } from 'vitest';
import { KnowledgeFixtures, type FixtureResponse } from '../support/fixtures.js';
import { createProtectedTestApplication, closeProtectedTestApplication, testResourceFailures } from '../support/application.js';

const bootstrap = vi.hoisted(() => vi.fn());
vi.mock('../support/e2e-context.js', async original => ({
  ...await original<typeof import('../support/e2e-context.js')>(), initializePrivateE2eWorker: bootstrap,
}));

function fixture() {
  const id = randomUUID();
  const io = {
    post: vi.fn(async (_payload: Record<string, unknown>): Promise<FixtureResponse> => ({ status: 201, body: { id } })),
    get: vi.fn(async (_id: string): Promise<FixtureResponse> => ({ status: 404, body: {} })),
    list: vi.fn(async (_page: number, _limit: number): Promise<FixtureResponse> => ({ status: 200, body: {
      items: [{ id, title: 'synthetic' }], pagination: { page: 1, limit: 100, totalPages: 1 },
    } })),
    softDelete: vi.fn(async (_id: string): Promise<{ affected: number | undefined }> => ({ affected: 1 })),
  };
  return { id, io, registry: new KnowledgeFixtures('a'.repeat(32), io) };
}

describe('synthetic fixtures and protected application lifecycle', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  it('uses a distinct namespace for every registry, preserving the supplied synthetic payload', async () => {
    const f = fixture(), second = fixture(), payload = { title: 'synthetic', metadata: { version: 1 } };
    await f.registry.create(payload);
    expect(f.registry.namespace).not.toBe(second.registry.namespace);
    expect(f.io.post).toHaveBeenCalledWith({ title: 'synthetic', metadata: { version: 1, fixtureRun: f.registry.namespace } });
    expect(payload).toEqual({ title: 'synthetic', metadata: { version: 1 } });
  });
  it('records a successful ID before the caller can fail an assertion and cleans only that ID', async () => {
    const f = fixture(); await f.registry.create({ title: 'synthetic' });
    expect(f.registry.pendingIds).toEqual([f.id]);
    expect(Object.isFrozen(f.registry.pendingIds)).toBe(true);
    await f.registry.cleanup(); await f.registry.cleanup();
    expect(f.io.softDelete).toHaveBeenCalledExactlyOnceWith(f.id);
    expect(f.registry.pendingIds).toEqual([]); f.registry.assertClean();
  });
  it('tracks an unexpected successful POST even when the functional test expected rejection', async () => {
    const f = fixture(); expect((await f.registry.post({ sourceType: 'audio' })).status).toBe(201);
    expect(f.registry.pendingIds).toEqual([f.id]);
  });
  it('does not register IDs returned by rejected POSTs', async () => {
    const f = fixture(); f.io.post.mockResolvedValue({ status: 400, body: { id: f.id } });
    expect((await f.registry.post({ sourceType: 'audio' })).status).toBe(400);
    await expect(f.registry.create({})).rejects.toThrow('E2E_FIXTURE_CREATE_FAILED');
    await f.registry.cleanup(); expect(f.io.softDelete).not.toHaveBeenCalled();
  });
  it.each([{}, { id: 'invalid' }, null])('invalidates success without a recoverable ID: %j', async body => {
    const f = fixture(); f.io.post.mockResolvedValue({ status: 201, body });
    await expect(f.registry.create({})).rejects.toThrow('E2E_FIXTURE_ID_UNKNOWN');
    expect(f.registry.diagnostics).toEqual([{ code: 'E2E_FIXTURE_ID_UNKNOWN' }]);
    expect(() => f.registry.assertClean()).toThrow('E2E_FIXTURE_CLEANUP_FAILED');
    expect(f.io.softDelete).not.toHaveBeenCalled();
  });
  it('preserves created IDs on a subsequent partial creation failure without logging native errors', async () => {
    const f = fixture(); await f.registry.create({});
    f.io.post.mockRejectedValue(new Error('synthetic-private-network-error'));
    await expect(f.registry.create({})).rejects.toThrow('E2E_FIXTURE_CREATE_FAILED');
    expect(f.registry.pendingIds).toEqual([f.id]);
    await f.registry.cleanup();
    expect(f.io.softDelete).toHaveBeenCalledWith(f.id);
    expect(JSON.stringify(f.registry.diagnostics)).not.toContain('synthetic-private');
    expect(() => f.registry.assertClean()).toThrow();
  });
  it('keeps failed cleanup IDs, tries other owned IDs, and remains invalid even after a successful retry', async () => {
    const f = fixture(), other = randomUUID(); await f.registry.create({});
    f.io.post.mockResolvedValue({ status: 201, body: { id: other } }); await f.registry.create({});
    f.io.softDelete.mockRejectedValueOnce(new Error('synthetic-private-driver-error'));
    const failure = await f.registry.cleanup().catch((error: unknown) => error) as Error & { pendingFixtureIds: readonly string[]; fixtureDiagnostics: unknown };
    expect(failure.message).toBe('E2E_FIXTURE_CLEANUP_FAILED');
    expect(failure.pendingFixtureIds).toEqual([f.id]);
    expect(JSON.stringify(failure)).not.toContain('synthetic-private-driver-error');
    expect(f.registry.pendingIds).toEqual([f.id]); expect(f.io.softDelete.mock.calls).toEqual([[f.id], [other]]);
    expect(f.registry.diagnostics).toEqual([{ code: 'E2E_FIXTURE_CLEANUP_FAILED', id: f.id }]);
    await f.registry.cleanup(); expect(f.registry.pendingIds).toEqual([]);
    expect(() => f.registry.assertClean()).toThrow('E2E_FIXTURE_CLEANUP_FAILED');
  });
  it.each([0, undefined, 2])('handles affected=%s conservatively and idempotently', async affected => {
    const f = fixture(); await f.registry.create({}); f.io.softDelete.mockResolvedValue({ affected });
    if (affected === 0) { await f.registry.cleanup(); f.registry.assertClean(); }
    else { await expect(f.registry.cleanup()).rejects.toThrow(); expect(f.registry.pendingIds).toEqual([f.id]); }
  });
  it('serializes cleanup and waits for an in-flight creation before deleting its ID', async () => {
    const f = fixture(); let complete!: (response: FixtureResponse) => void;
    f.io.post.mockImplementation(() => new Promise(ok => { complete = ok; }));
    const creating = f.registry.create({}), cleaning = f.registry.cleanup();
    expect(f.registry.cleanup()).toBe(cleaning);
    await expect(f.registry.create({})).rejects.toThrow('E2E_FIXTURE_CLEANUP_PENDING');
    expect(f.io.softDelete).not.toHaveBeenCalled();
    complete({ status: 201, body: { id: f.id } }); await creating; await cleaning;
    expect(f.io.softDelete).toHaveBeenCalledExactlyOnceWith(f.id);
  });
  it('bounds cleanup waiting for creation and retains an ID returned after timeout', async () => {
    vi.useFakeTimers(); const f = fixture(); let complete!: (response: FixtureResponse) => void;
    f.io.post.mockImplementation(() => new Promise(ok => { complete = ok; }));
    const creating = f.registry.create({}), cleaning = expect(f.registry.cleanup()).rejects.toThrow('E2E_FIXTURE_CLEANUP_FAILED');
    await vi.advanceTimersByTimeAsync(5001); await cleaning;
    complete({ status: 201, body: { id: f.id } }); await creating;
    expect(f.registry.pendingIds).toEqual([f.id]); expect(f.io.softDelete).not.toHaveBeenCalled();
    expect(f.registry.diagnostics).toEqual([{ code: 'E2E_FIXTURE_CLEANUP_TIMEOUT' }]);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('does not dispatch more cleanup writes or clear IDs after timeout and a late result', async () => {
    vi.useFakeTimers(); const f = fixture(), other = randomUUID(); await f.registry.create({});
    f.io.post.mockResolvedValue({ status: 201, body: { id: other } }); await f.registry.create({});
    let complete!: (result: { affected: number }) => void;
    f.io.softDelete.mockImplementationOnce(() => new Promise(ok => { complete = ok; }));
    const cleaning = expect(f.registry.cleanup()).rejects.toThrow('E2E_FIXTURE_CLEANUP_FAILED');
    await vi.advanceTimersByTimeAsync(5001); await cleaning; complete({ affected: 1 }); await Promise.resolve();
    expect(f.io.softDelete).toHaveBeenCalledTimes(1); expect(f.registry.pendingIds).toEqual([f.id, other]);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('finds its fixture beyond page one without modifying any listed records', async () => {
    const f = fixture(); await f.registry.create({});
    f.io.list.mockImplementation(async page => ({ status: 200, body: { items: page === 1 ? [{ id: randomUUID() }] : [{ id: f.id }],
      pagination: { page, limit: 100, totalPages: 2 } } }));
    expect((await f.registry.listed(f.id)).item.id).toBe(f.id);
    expect(f.io.list.mock.calls).toEqual([[1, 100], [2, 100]]); expect(f.io.softDelete).not.toHaveBeenCalled();
  });
  it('refuses invalid pagination and attempts to list an unowned ID', async () => {
    const f = fixture(); await expect(f.registry.listed(f.id)).rejects.toThrow('E2E_FIXTURE_NOT_OWNED');
    await f.registry.create({}); f.io.list.mockResolvedValue({ status: 200, body: { items: [], pagination: { page: 1, limit: 100, totalPages: Infinity } } });
    await expect(f.registry.listed(f.id)).rejects.toThrow('E2E_FIXTURE_RESPONSE_INVALID');
  });
  it('uses fresh, preflighted missing IDs and refuses collision without mutation', async () => {
    const f = fixture(), first = await f.registry.missingId(), second = await f.registry.missingId();
    expect(first).not.toBe(second); expect(f.io.get.mock.calls).toEqual([[first], [second]]);
    f.io.get.mockResolvedValue({ status: 200, body: {} }); await expect(f.registry.missingId()).rejects.toThrow('E2E_FIXTURE_ID_COLLISION');
    expect(f.io.softDelete).not.toHaveBeenCalled(); expect(f.io.post).not.toHaveBeenCalled();
  });
  it('closes the application after cleanup and reports cleanup failure even if closing succeeds', async () => {
    const trace: string[] = [], failure = new Error('E2E_FIXTURE_CLEANUP_FAILED');
    const fixtures = { cleanup: async () => { trace.push('cleanup'); throw failure; }, assertClean: vi.fn() };
    await expect(closeProtectedTestApplication({ close: async () => { trace.push('close'); } }, fixtures)).rejects.toBe(failure);
    expect(trace).toEqual(['cleanup', 'close']); expect(testResourceFailures(failure)).toEqual(['E2E_FIXTURE_CLEANUP_FAILED']);
  });
  it('preserves the original test error when both cleanup and shutdown fail', async () => {
    const first = Object.freeze(new Error('synthetic-test-failure'));
    await expect(closeProtectedTestApplication({ close: async () => { throw new Error('private-close'); } },
      { cleanup: async () => { throw new Error('private-cleanup'); }, assertClean() {} }, first)).rejects.toBe(first);
    expect(testResourceFailures(first)).toEqual(['E2E_FIXTURE_CLEANUP_FAILED', 'E2E_WORKER_CLOSE_FAILED']);
  });
  it('reports partial shutdown and safely handles a failure before application creation', async () => {
    await closeProtectedTestApplication();
    const failure = new Error('bootstrap'); await expect(closeProtectedTestApplication(undefined, undefined, failure)).rejects.toBe(failure);
    await expect(closeProtectedTestApplication({ close: async () => { throw new Error('private'); } })).rejects.toThrow('E2E_WORKER_CLOSE_FAILED');
  });
  it('does not reconstruct authority or provide a runtime fallback through the public helper', async () => {
    const actual = await vi.importActual<typeof import('../support/e2e-context.js')>('../support/e2e-context.js');
    expect(() => actual.initializePrivateE2eWorker()).toThrow('ATTESTATION_FAILED');
    const first = new Error('ATTESTATION_FAILED'); bootstrap.mockRejectedValueOnce(first);
    await expect(createProtectedTestApplication()).rejects.toBe(first);
  });
  it('closes an initialized worker that cannot provide an HTTP application', async () => {
    const close = vi.fn(async () => {}); bootstrap.mockResolvedValueOnce({ application: {}, close });
    await expect(createProtectedTestApplication()).rejects.toThrow('E2E_HTTP_PREPARATION_FAILED'); expect(close).toHaveBeenCalledOnce();
  });
  it.each(['app', 'knowledge'])('preserves all named %s cases and routes initialization through the protected helper', async name => {
    const file = await readFile(new URL(`../${name}.e2e-spec.ts`, import.meta.url), 'utf8');
    const ast = ts.createSourceFile('functional.ts', file, ts.ScriptTarget.Latest, true);
    const cases: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'it') {
        const title = node.arguments[0]; if (title && ts.isStringLiteral(title)) cases.push(title.text);
      }
      if (ts.isImportDeclaration(node)) expect(node.getText(ast)).not.toContain('app.module');
      ts.forEachChild(node, visit);
    };
    visit(ast);
    expect(cases).toHaveLength(name === 'app' ? 2 : 13);
    expect(new Set(cases).size).toBe(cases.length);
    expect(file).toContain('createProtectedTestApplication()'); expect(file).toContain('closeProtectedTestApplication(worker');
    expect(file).not.toMatch(/forRuntime|createTestingModule|\.skip\(|\.only\(|\.todo\(/);
    if (name === 'knowledge') {
      expect(cases).toContain('PATCH and DELETE should remain consistent when executed concurrently');
      expect(file).toContain('Promise.all(['); expect(file).toContain('expect([200, 404]).toContain(updated.status)');
      expect(file).toContain('fixtures!.listed('); expect(file).not.toContain('createdIds.splice');
    }
  });

  it('executes all 15 unchanged functional scenarios with HTTP/Nest and an in-memory repository only', async () => {
    const setup = String.raw`
import {vi,expect,afterEach} from 'vitest';
import {randomUUID} from 'node:crypto';
import {Test} from '@nestjs/testing';
import {getRepositoryToken} from '@nestjs/typeorm';
import {DataSource} from 'typeorm';
import {KnowledgeSource} from '../../src/knowledge/entities/knowledge-source.entity.js';
import {KnowledgeController} from '../../src/knowledge/knowledge.controller.js';
import {ApiAuthModule} from '../../src/auth/api-auth.module.js';
import {KnowledgeService} from '../../src/knowledge/knowledge.service.js';
import {HealthController} from '../../src/health/health.controller.js';
import {HealthService} from '../../src/health/health.service.js';
import {configureHttpApp} from '../../src/http-setup.js';
const metrics=vi.hoisted(()=>({created:0,closed:0,pages:[],physical:0}));
vi.mock('../support/functional-evidence.js',async original=>{
 const actual=await original();
 return {...actual,createKnowledgeEvidence:async()=>new actual.KnowledgeEvidence(line=>{JSON.parse(line);},()=>{},{observePool:()=>()=>{}})};
});
vi.mock('../support/application.js',async original=>{
 const actual=await original();
 return {...actual,createProtectedTestApplication:async()=>{
  const physical=vi.spyOn(DataSource.prototype,'initialize').mockImplementation(async()=>{metrics.physical++;throw Error('PHYSICAL_DATABASE_FORBIDDEN');});
  const rows=new Map(),owned=new Set();
  for(let i=0;i<110;i++){const id=randomUUID();rows.set(id,{id,title:'synthetic unowned '+i,content:'synthetic',sourceType:'note',sourceUrl:null,tags:[],metadata:{},createdAt:new Date('2099-01-01'),updatedAt:new Date('2099-01-01'),deletedAt:null});}
  const initial=JSON.stringify([...rows]);
  let queue=Promise.resolve();
  const locked=work=>{const next=queue.then(work);queue=next.then(()=>{},()=>{});return next;};
  const repo={
   create:data=>({...data}),
   save:async data=>{
    const id=data.id??randomUUID(),previous=rows.get(id);
    if(!previous){owned.add(id);metrics.created++;}
    const row={id,createdAt:new Date(),updatedAt:new Date(),deletedAt:null,...data};rows.set(id,structuredClone(row));return structuredClone(row);
   },
   findOneBy:async({id})=>{const row=rows.get(id);return row&&!row.deletedAt?structuredClone(row):null;},
   findOne:async({where})=>repo.findOneBy(where),
   findAndCount:async({skip,take,select})=>{
    metrics.pages.push(skip/take+1);
    const all=[...rows.values()].filter(row=>!row.deletedAt).sort((a,b)=>Number(b.createdAt)-Number(a.createdAt)||b.id.localeCompare(a.id));
    return [all.slice(skip,skip+take).map(row=>Object.fromEntries(Object.keys(select).map(key=>[key,row[key]]))),all.length];
   },
   softDelete:async criteria=>locked(async()=>{
    const id=typeof criteria==='string'?criteria:criteria.id;
    if(!owned.has(id)&&rows.has(id))throw Error('UNOWNED_MUTATION_FORBIDDEN');
    const row=rows.get(id);if(!row||row.deletedAt)return {affected:0};row.deletedAt=new Date();return {affected:1};
   }),
   manager:{transaction:work=>locked(()=>work({getRepository:()=>repo}))},
  };
  const module=await Test.createTestingModule({imports:[ApiAuthModule.forE2e()],controllers:[HealthController,KnowledgeController],providers:[HealthService,KnowledgeService,
   {provide:getRepositoryToken(KnowledgeSource),useValue:repo}]}).compile();
  const application=module.createNestApplication({logger:false});configureHttpApp(application);await application.init();
  const originalGet=application.get.bind(application);
  application.get=token=>token===DataSource?{getRepository:()=>repo}:originalGet(token);
  return {application,config:{runId:'a'.repeat(32)},close:async()=>{
   try{
    expect(JSON.stringify([...rows].filter(([id])=>!owned.has(id)))).toBe(initial);
    expect([...owned].every(id=>rows.get(id).deletedAt!==null)).toBe(true);
    expect(metrics.physical).toBe(0);
   }finally{await application.close();physical.mockRestore();metrics.closed++;}
  }};
 }};
});
afterEach(({task})=>{task.meta.synthetic={...metrics};});
`;
    const source = String.raw`
import {createVitest} from VITEST_URL;
import {Writable} from 'node:stream';
import {resolve} from 'node:path';
const root=SERVER_ROOT,setup=resolve(root,'test/unit/__jarvis_functional_mock__.ts').replaceAll('\\','/');
const quiet=new Writable({write(_chunk,_encoding,done){done();}});
const ctx=await createVitest('test',{root,config:false,watch:false,globals:true,pool:'forks',maxWorkers:1,fileParallelism:false,
 cache:false,reporters:[],setupFiles:[setup],testTimeout:10000,hookTimeout:10000},{envFile:false,server:{watch:null},plugins:[{
 name:'synthetic-functional-setup',enforce:'pre',resolveId:id=>id.endsWith('__jarvis_functional_mock__.ts')?setup:undefined,
 load:id=>id===setup?SETUP_CODE:undefined,
}]},{stdout:quiet,stderr:quiet});
let report;
try{
 await ctx.init();
 const result=await ctx.runTestSpecifications(['app','knowledge'].map(name=>ctx.projects[0].createSpecification(resolve(root,'test/'+name+'.e2e-spec.ts'))));
 const tests=result.testModules.flatMap(module=>[...module.children.allTests()]);
 report={passed:tests.filter(t=>t.result().state==='passed').length,failed:tests.filter(t=>t.result().state==='failed').length,
  skipped:tests.filter(t=>t.result().state==='skipped').length,errors:result.unhandledErrors.length+result.testModules.reduce((n,m)=>n+m.errors().length,0),
  modules:result.testModules.length,metas:tests.map(t=>t.meta())};
}finally{await ctx.close();}
process.exitCode=0;console.log(JSON.stringify(report));
`
      .replace('VITEST_URL', JSON.stringify(new URL('../../node_modules/vitest/dist/node.js', import.meta.url).href))
      .replace('SERVER_ROOT', JSON.stringify(fileURLToPath(new URL('../../', import.meta.url))))
      .replace('SETUP_CODE', JSON.stringify(setup));
    const child = spawn(process.execPath, ['--input-type=module', '-e', source], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { SystemRoot: process.env.SystemRoot, PATH: '', NODE_ENV: 'test' },
    });
    let stdout = '', stderr = '';
    child.stdout!.on('data', value => { stdout += value; }); child.stderr!.on('data', value => { stderr += value; });
    await new Promise<void>((ok, fail) => {
      const timer = setTimeout(() => { child.kill(); fail(new Error('SYNTHETIC_FUNCTIONAL_TIMEOUT')); }, 20000);
      child.once('error', () => { clearTimeout(timer); fail(new Error('SYNTHETIC_FUNCTIONAL_START_FAILED')); });
      child.once('exit', code => { clearTimeout(timer); if (code === 0) ok(); else fail(new Error('SYNTHETIC_FUNCTIONAL_EXIT_FAILED')); });
    });
    expect(stderr).toBe('');
    const report = JSON.parse(stdout) as { passed: number; failed: number; skipped: number; errors: number; modules: number;
      metas: { synthetic?: { created: number; physical: number; pages: number[] } }[] };
    expect(report).toMatchObject({ passed: 15, failed: 0, skipped: 0, errors: 0, modules: 2 });
    expect(report.metas.every(meta => meta.synthetic?.physical === 0)).toBe(true);
    expect(report.metas.some(meta => meta.synthetic?.pages.includes(2))).toBe(true);
    expect(Math.max(...report.metas.map(meta => meta.synthetic?.created ?? 0))).toBe(6);
  }, 25000);
});
