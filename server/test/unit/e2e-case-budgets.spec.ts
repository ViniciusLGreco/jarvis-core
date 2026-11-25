import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterEach, expect, it, vi } from 'vitest';
import { createE2eDatabaseOptions } from '../../src/database/database-options.js';
import { KnowledgeFixtures } from '../support/fixtures.js';
import { newRun } from '../../scripts/postgres/isolation.mjs';
import { workerContextSchema } from '../../scripts/postgres/contract.mjs';
import type { BrokerModule } from '../../scripts/postgres/isolation.mjs';

const source = readFileSync(
  new URL('../knowledge.e2e-spec.ts', import.meta.url),
  'utf8',
);
const ast = ts.createSourceFile(
  'knowledge.e2e-spec.ts',
  source,
  ts.ScriptTarget.Latest,
  true,
);
const cases: ts.CallExpression[] = [];
const visit = (node: ts.Node) => {
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'it'
  )
    cases.push(node);
  ts.forEachChild(node, visit);
};
visit(ast);
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('gives only composed Knowledge cases a finite budget for their sequential HTTP rounds', () => {
  expect(cases).toHaveLength(13);
  const budgets = cases.map((node) => {
    const timeout = node.arguments[2];
    return timeout && ts.isNumericLiteral(timeout)
      ? Number(timeout.text)
      : 5000;
  });
  expect(budgets).toEqual([
    11000, 11000, 11000, 5000, 5000, 5000, 14000, 11000, 11000, 26000, 11000,
    5000, 21000,
  ]);
});

interface TemporalReport {
  passed: number;
  failed: number;
  skipped: number;
  errors: number;
  timeoutFailure: boolean;
  assertionFailure: boolean;
  httpTimeoutMs: number | null;
  observation: {
    elapsedMs: number;
    httpTimeout: boolean;
    assertions: number;
    maxConcurrent?: number;
    patchMs?: number;
    deleteMs?: number;
    statuses?: number[];
  };
}

async function temporalCase(mode: string): Promise<TemporalReport> {
  // Execute the actual ordinal 1 declaration, including its assertions and
  // timeout. Only its application/fixture transport is synthetic and local.
  const declaration = ts.transpileModule(cases[0]!.getText(ast), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2023,
    },
  }).outputText;
  const testCode = String.raw`
import {it,expect,beforeAll,afterEach,afterAll} from 'vitest';
import {createServer} from 'node:http';
import request from 'supertest';
import {KnowledgeFixtures} from '../support/fixtures.js';
const mode=MODE;
const observation={elapsedMs:0,httpTimeout:false,assertions:0};
const timers=new Set(); let releaseAssertion,record,started;
const delay=(callback,ms)=>{const timer=setTimeout(()=>{timers.delete(timer);callback();},ms);timers.add(timer);};
const server=createServer((req,res)=>{
 const chunks=[];req.on('data',chunk=>chunks.push(chunk));req.on('end',()=>{
  if(req.method==='POST'){
   record={...JSON.parse(Buffer.concat(chunks).toString()),id:'0e791ac1-adc5-4bf4-853e-15d235d21d46'};
   delay(()=>{res.writeHead(201,{'content-type':'application/json'});res.end(JSON.stringify(record));},mode==='legitimate'?4500:mode==='http-timeout'?5500:0);
  }else{
   delay(()=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({items:[{id:record.id,title:mode==='assertion'?'wrong synthetic title':record.title}],pagination:{page:1,limit:100,totalPages:1}}));},mode==='legitimate'?3300:0);
  }
 });
});
beforeAll(async()=>{await new Promise(ok=>server.listen(0,'127.0.0.1',ok));started=performance.now();});
const http=async action=>{try{return await action();}catch(error){observation.httpTimeout=error.timeout===5000;throw error;}};
const fixtures=new KnowledgeFixtures('a'.repeat(32),{
 post:body=>http(()=>request(server).post('/knowledge').send(body).timeout({response:5000,deadline:5000})),
 list:(page,limit)=>http(()=>request(server).get('/knowledge').query({page,limit}).timeout({response:5000,deadline:5000})),
 get:async()=>({status:404,body:{}}),softDelete:async()=>({affected:1}),
});
const evidence={perform:async(_operation,_stage,_expected,action)=>{
 observation.assertions++;
 if(mode==='total-timeout'&&observation.assertions===2)await new Promise(ok=>{releaseAssertion=ok;delay(ok,12000);});
 return action();
}};
afterEach(({task})=>{observation.elapsedMs=Math.round(performance.now()-started);task.meta.budgetObservation={...observation};});
afterAll(async()=>{for(const timer of timers)clearTimeout(timer);releaseAssertion?.();server.closeAllConnections();await new Promise(ok=>server.close(ok));});
DECLARATION
`
    .replace('MODE', JSON.stringify(mode))
    .replace('DECLARATION', declaration);
  return runSyntheticCase(testCode, 11000, 20000);
}

async function runSyntheticCase(
  testCode: string,
  caseTimeout: number,
  watchdog: number,
): Promise<TemporalReport> {
  const childSource = String.raw`
import {createVitest} from VITEST_URL;
import {resolve} from 'node:path';
import {Writable} from 'node:stream';
const root=SERVER_ROOT,path=resolve(root,'test/unit/__case_budget_synthetic__.spec.ts').replaceAll('\\','/');
const quiet=new Writable({write(_data,_encoding,done){done();}});
const ctx=await createVitest('test',{root,config:false,watch:false,globals:true,pool:'forks',maxWorkers:1,fileParallelism:false,cache:false,reporters:[],testTimeout:5000},{envFile:false,server:{watch:null},plugins:[{
 name:'case-budget-regression',enforce:'pre',resolveId:id=>id.endsWith('__case_budget_synthetic__.spec.ts')?path:undefined,load:id=>id===path?TEST_CODE:undefined,
}]},{stdout:quiet,stderr:quiet});
let report;
try{
 await ctx.init();const result=await ctx.runTestSpecifications([ctx.projects[0].createSpecification(path)]);
 const tests=result.testModules.flatMap(module=>[...module.children.allTests()]);
 const test=tests[0],state=test?.result();
 report={passed:tests.filter(t=>t.result().state==='passed').length,failed:tests.filter(t=>t.result().state==='failed').length,skipped:tests.filter(t=>t.result().state==='skipped').length,
 errors:result.unhandledErrors.length+result.testModules.reduce((n,m)=>n+m.errors().length,0),
 timeoutFailure:state?.errors?.some(e=>e.message?.includes('Test timed out in '+EXPECTED_CASE_TIMEOUT+'ms'))??false,
 httpTimeoutMs:state?.errors?.find(e=>e.code==='ECONNABORTED'&&typeof e.timeout==='number')?.timeout??null,
 assertionFailure:state?.errors?.some(e=>e.name==='AssertionError')??false,observation:test?.meta().budgetObservation};
}finally{await ctx.close();}
console.log(JSON.stringify(report));process.exitCode=0;
`
    .replace(
      'VITEST_URL',
      JSON.stringify(
        new URL('../../node_modules/vitest/dist/node.js', import.meta.url).href,
      ),
    )
    .replace(
      'SERVER_ROOT',
      JSON.stringify(fileURLToPath(new URL('../../', import.meta.url))),
    )
    .replace('TEST_CODE', JSON.stringify(testCode))
    .replace('EXPECTED_CASE_TIMEOUT', String(caseTimeout));
  const child = spawn(
    process.execPath,
    ['--input-type=module', '-e', childSource],
    {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { SystemRoot: process.env.SystemRoot, PATH: '', NODE_ENV: 'test' },
    },
  );
  let stdout = '',
    stderr = '';
  child.stdout!.on('data', (value) => {
    stdout += String(value);
  });
  child.stderr!.on('data', (value) => {
    stderr += String(value);
  });
  await new Promise<void>((ok, fail) => {
    const timer = setTimeout(() => {
      child.kill();
      fail(new Error('SYNTHETIC_CASE_TIMEOUT'));
    }, watchdog);
    child.once('error', () => {
      clearTimeout(timer);
      fail(new Error('SYNTHETIC_CASE_START_FAILED'));
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) ok();
      else fail(new Error('SYNTHETIC_CASE_EXIT_FAILED'));
    });
  });
  expect(stderr).toBe('');
  return JSON.parse(stdout) as TemporalReport;
}

it.each(['legitimate', 'http-timeout', 'total-timeout', 'assertion'])(
  'enforces the actual composed case budget and existing HTTP/assertion failures: %s',
  async (mode) => {
    const result = await temporalCase(mode);
    expect(result.errors).toBe(0);
    expect(result.skipped).toBe(0);
    if (mode === 'legitimate') {
      expect(result.passed).toBe(1);
      expect(result.failed).toBe(0);
      expect(result.observation.elapsedMs).toBeGreaterThan(5000);
      expect(result.observation.elapsedMs).toBeLessThan(11000);
      expect(result.observation.assertions).toBe(2);
    } else {
      expect(result.passed).toBe(0);
      expect(result.failed).toBe(1);
      if (mode === 'http-timeout')
        expect(result.observation.httpTimeout).toBe(true);
      if (mode === 'total-timeout') expect(result.timeoutFailure).toBe(true);
      if (mode === 'assertion') expect(result.assertionFailure).toBe(true);
    }
  },
  25000,
);

it('keeps the real pg query timeout at 15000 ms with a simulated wire and no connection', async () => {
  vi.useFakeTimers();
  const run = newRun(55433);
  const options = createE2eDatabaseOptions(
    {
      schemaVersion: 1,
      mode: 'e2e',
      runId: run.runId,
      privateDirectory: run.privateDirectory,
      nodeEnv: 'test',
      database: {
        host: run.host,
        port: run.port,
        database: run.database,
        username: 'jarvis_app',
        passwordFile: join(run.privateDirectory, 'app.secret'),
      },
      applicationName: `je2e-${run.runId.slice(0, 8)}-${'e'.repeat(32)}`,
    },
    'synthetic',
  );
  const extra = options.extra as {
    query_timeout: number;
    statement_timeout: number;
    connectionTimeoutMillis: number;
  };
  expect(extra).toMatchObject({
    query_timeout: 15000,
    statement_timeout: 15000,
    connectionTimeoutMillis: 5000,
  });
  const wire = Object.assign(new EventEmitter(), {
    query: vi.fn(),
    parsedStatements: {},
    submittedNamedStatements: {},
  });
  const pg = createRequire(import.meta.url)('pg') as {
    Client: new (options: Record<string, unknown>) => {
      readyForQuery: boolean;
      query(sql: string): Promise<unknown>;
      end(): Promise<void>;
    };
  };
  const client = new pg.Client({
    host: 'transport.invalid',
    port: 1,
    user: 'synthetic',
    database: 'synthetic',
    password: 'synthetic',
    ssl: false,
    connection: wire,
    ...extra,
  });
  client.readyForQuery = true;
  const operation = client.query('SELECT 1');
  const rejected = expect(operation).rejects.toThrow('Query read timeout');
  expect(wire.query).toHaveBeenCalledOnce();
  let finished = false;
  void operation.then(
    () => {
      finished = true;
    },
    () => {
      finished = true;
    },
  );
  await vi.advanceTimersByTimeAsync(14999);
  expect(finished).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await rejected;
  await client.end();
});

it('keeps fixture cleanup within its own 5000 ms even for a longer composed test', async () => {
  vi.useFakeTimers();
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const fixtures = new KnowledgeFixtures('a'.repeat(32), {
    post: async () => ({
      status: 201,
      body: { id: '0e791ac1-adc5-4bf4-853e-15d235d21d46' },
    }),
    get: async () => ({ status: 404, body: {} }),
    list: async () => ({ status: 200, body: {} }),
    softDelete: async () => new Promise(() => {}),
  });
  await fixtures.create({});
  const cleanup = fixtures.cleanup(),
    rejected = expect(cleanup).rejects.toThrow('E2E_FIXTURE_CLEANUP_FAILED');
  let finished = false;
  void cleanup.then(
    () => {
      finished = true;
    },
    () => {
      finished = true;
    },
  );
  await vi.advanceTimersByTimeAsync(4999);
  expect(finished).toBe(false);
  clock.mockReturnValue(5000);
  await vi.advanceTimersByTimeAsync(1);
  await rejected;
  expect(fixtures.pendingIds).toHaveLength(1);
  expect(() => fixtures.assertClean()).toThrow('E2E_FIXTURE_CLEANUP_FAILED');
});

it('keeps the worker launch absolute deadline at 180000 ms without renewal', async () => {
  vi.useFakeTimers();
  const run = newRun(55433);
  const context = workerContextSchema.parse({
    ...run,
    state: 'ready',
    containerId: 'a'.repeat(64),
    volume: `${run.project}_provision_data`,
    network: { id: 'b'.repeat(64), name: `${run.project}_default` },
    imageId: `sha256:${'c'.repeat(64)}`,
    systemIdentifier: '123',
    credentials: { app: join(run.privateDirectory, 'app.secret') },
    sourceHashes: Object.fromEntries(
      [
        'compose.provision.yaml',
        'infra/postgres/init/10-provision.sh',
        'infra/postgres/sql/provision.sql',
        'infra/postgres/sql/verify.sql',
      ].map((name) => [name, 'd'.repeat(64)]),
    ),
    broker: {
      host: '127.0.0.1',
      port: 55434,
      capabilityFile: join(run.privateDirectory, 'broker.capability'),
    },
  });
  const server = Object.assign(new EventEmitter(), {
    listening: true,
    listen: (_options: unknown, done: () => void) => done(),
    address: () => ({ address: '127.0.0.1', port: 55434 }),
    close: (done: () => void) => done(),
  });
  const broker = (await import(
    new URL('../../scripts/e2e/broker.mjs', import.meta.url).href
  )) as BrokerModule;
  const service = await broker.startBroker(
    {
      context,
      capability: 'S'.repeat(64),
      admin: { query: async () => ({ rows: [] }) },
      verifyIdentity: async () => {},
      verifyPaths: async () => {},
      deadline: Date.now() + 300000,
    },
    { serverFactory: () => server },
  );
  try {
    const launch = broker.createWorkerLaunch(service.authority, context);
    await vi.advanceTimersByTimeAsync(179999);
    launch.assert();
    await vi.advanceTimersByTimeAsync(1);
    expect(launch.signal.aborted).toBe(true);
    expect(() => launch.assert()).toThrow('TIMEOUT');
  } finally {
    await service.close();
  }
});

it('changes individual HTTP limits only for PATCH 7 and PATCH/DELETE 13', () => {
  const timeouts = cases.map((node) => {
    const values: number[] = [];
    const visit = (child: ts.Node) => {
      if (
        ts.isCallExpression(child) &&
        ts.isPropertyAccessExpression(child.expression) &&
        child.expression.name.text === 'timeout'
      ) {
        const options = child.arguments[0];
        expect(options && ts.isObjectLiteralExpression(options)).toBe(true);
        if (options && ts.isObjectLiteralExpression(options)) {
          const entries = options.properties.filter(ts.isPropertyAssignment);
          expect(
            entries.map((entry) => entry.name.getText(ast)).sort(),
          ).toEqual(['deadline', 'response']);
          const limits = entries.map((entry) =>
            ts.isNumericLiteral(entry.initializer)
              ? Number(entry.initializer.text)
              : NaN,
          );
          expect(limits[0]).toBe(limits[1]);
          values.push(limits[0]!);
        }
      }
      ts.forEachChild(child, visit);
    };
    visit(node.arguments[1]!);
    return values;
  });
  expect(timeouts).toEqual([
    [],
    [5000],
    [5000],
    [5000],
    [],
    [5000],
    [8000],
    [5000],
    [5000],
    [5000, 5000, 5000, 5000],
    [5000],
    [5000],
    [10000, 10000, 5000],
  ]);
});

async function patchTemporalCase(
  ordinal: 7 | 13,
  mode: string,
): Promise<TemporalReport> {
  const deadline = ordinal === 7 ? 14000 : 21000;
  const declaration = ts.transpileModule(cases[ordinal - 1]!.getText(ast), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2023,
    },
  }).outputText;
  const testCode = String.raw`
import {it as vitestIt,expect,beforeAll,afterEach,afterAll} from 'vitest';
import {createServer} from 'node:http';
import request from 'supertest';
import {KnowledgeFixtures} from '../support/fixtures.js';
const ordinal=ORDINAL,mode=MODE,caseDeadline=CASE_DEADLINE;
const observation={elapsedMs:0,httpTimeout:false,assertions:0,maxConcurrent:0,statuses:[]};
let record,deleted=false,started,active=0,releaseCase;
const timers=new Set();
const delay=(fn,ms)=>{const timer=setTimeout(()=>{timers.delete(timer);fn();},ms);timers.add(timer);};
const server=createServer((req,res)=>{
 const chunks=[];req.on('data',chunk=>chunks.push(chunk));req.on('end',()=>{
  const input=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):{};
  const began=performance.now();active++;observation.maxConcurrent=Math.max(observation.maxConcurrent,active);
  const reply=(status,body)=>{active--;observation.statuses.push(status);res.writeHead(status,{'content-type':'application/json'});res.end(body===undefined?undefined:JSON.stringify(body));};
  if(req.method==='POST'){
   record={...input,id:'0e791ac1-adc5-4bf4-853e-15d235d21d46'};reply(201,record);
  }else if(req.method==='PATCH'){
   const ms=mode==='patch-http-timeout'?(ordinal===7?8500:10500):mode==='within'||mode==='delete-first'?6300:0;
   delay(()=>{
    observation.patchMs=Math.round(performance.now()-began);
    if(mode==='bad-patch'){reply(500,{message:'synthetic failure'});return;}
    if(deleted){reply(404,{});return;}
    record={...record,...input};reply(200,record);
   },ms);
  }else if(req.method==='DELETE'){
   const ms=mode==='delete-http-timeout'?10500:mode==='within'?8400:mode==='delete-first'?100:0;
   delay(()=>{observation.deleteMs=Math.round(performance.now()-began);deleted=true;reply(mode==='bad-delete'?200:204);},ms);
  }else{reply(deleted?404:200,deleted?{}:record);}
 });
});
const app={getHttpServer:()=>server};
const apiAuthorization='Bearer '+ 's'.repeat(43);
const fixtures=new KnowledgeFixtures('a'.repeat(32),{
 post:body=>request(server).post('/api/v1/knowledge').send(body).timeout({response:5000,deadline:5000}),
 get:async()=>({status:404,body:{}}),list:async()=>({status:200,body:{}}),softDelete:async()=>({affected:1}),
});
beforeAll(async()=>{await new Promise(ok=>server.listen(0,'127.0.0.1',ok));started=performance.now();});
// Additional local work models a case exceeding its total deadline while
// every HTTP has already met its independent limit. The E2E body is unchanged.
const it=(title,body,timeout)=>vitestIt(title,async()=>{
 await body();
 if(mode==='case-timeout')await new Promise(ok=>{releaseCase=ok;delay(ok,caseDeadline+1000);});
},timeout);
afterEach(({task})=>{observation.elapsedMs=Math.round(performance.now()-started);task.meta.budgetObservation={...observation};});
afterAll(async()=>{for(const timer of timers)clearTimeout(timer);releaseCase?.();server.closeAllConnections();await new Promise(ok=>server.close(ok));});
DECLARATION
`
    .replace('ORDINAL', String(ordinal))
    .replace('MODE', JSON.stringify(mode))
    .replace('CASE_DEADLINE', String(deadline))
    .replace('DECLARATION', declaration);
  return runSyntheticCase(testCode, deadline, deadline + 10000);
}

it.each<{ ordinal: 7 | 13; mode: string }>([
  { ordinal: 7, mode: 'within' },
  { ordinal: 7, mode: 'patch-http-timeout' },
  { ordinal: 7, mode: 'case-timeout' },
  { ordinal: 7, mode: 'bad-patch' },
  { ordinal: 13, mode: 'within' },
  { ordinal: 13, mode: 'delete-first' },
  { ordinal: 13, mode: 'patch-http-timeout' },
  { ordinal: 13, mode: 'delete-http-timeout' },
  { ordinal: 13, mode: 'case-timeout' },
  { ordinal: 13, mode: 'bad-patch' },
  { ordinal: 13, mode: 'bad-delete' },
])(
  'uses the real ordinal $ordinal declaration and preserves failures: $mode',
  async ({ ordinal, mode }) => {
    const result = await patchTemporalCase(ordinal, mode);
    expect(result.errors).toBe(0);
    expect(result.skipped).toBe(0);
    if (mode === 'within' || mode === 'delete-first') {
      expect(result.passed).toBe(1);
      expect(result.failed).toBe(0);
      expect(result.observation.patchMs).toBeGreaterThan(5000);
      expect(result.observation.patchMs).toBeLessThan(
        ordinal === 7 ? 8000 : 10000,
      );
      if (ordinal === 13) {
        expect(result.observation.maxConcurrent).toBe(2);
        expect(result.observation.deleteMs).toBeLessThan(10000);
        expect(result.observation.statuses).toContain(
          mode === 'delete-first' ? 404 : 200,
        );
        expect(result.observation.statuses).toContain(204);
      }
    } else {
      expect(result.passed).toBe(0);
      expect(result.failed).toBe(1);
      if (mode.endsWith('http-timeout'))
        expect(result.httpTimeoutMs).toBe(ordinal === 7 ? 8000 : 10000);
      if (mode === 'case-timeout') expect(result.timeoutFailure).toBe(true);
      if (mode === 'bad-patch')
        expect(result.observation.statuses).toContain(500);
      if (mode === 'bad-delete')
        expect(result.observation.statuses).toContain(200);
    }
  },
  35000,
);
