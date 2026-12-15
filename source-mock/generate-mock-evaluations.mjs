// Reporting fixture, not a journey-mesh run-record format.
// Node.js, no dependencies. All names, observations and tickets are synthetic.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';
const out = dirname(fileURLToPath(import.meta.url));
const releases = ['33.0.12','34.0.7','35.0.4'];
const experiences = [
  {id:'browse',label:'Browse files and folders'},
  {id:'actions',label:'Access file actions'},
  {id:'move-copy',label:'Move and copy files'},
];
const journeys = [
  {id:'A',label:'Browse and inspect actions'},
  {id:'B',label:'Explore destination dialogs'},
  {id:'setup',label:'Prepare signed-in session'},
];
const subjects = [];
function add(prefix, experienceId, labels) {
  labels.forEach((label,i)=>subjects.push({id:`${prefix}${i+1}`, label, experienceIds:[experienceId]}));
}
add('b','browse',['Open file list','Open folder','Return to parent','Select file','Clear selection','Select folder','Change sorting','Change sort direction','Open breadcrumb destination','Return to file list']);
add('a','actions',['Open file actions','Dismiss file actions','Open folder actions','Dismiss folder actions','Open another file action menu','Dismiss another file action menu','Open actions for copy','Choose copy']);
add('m','move-copy',['Choose move from file actions','Open destination folder','Select destination','Cancel destination dialog','Inspect copy destination','Confirm copy']);
subjects.push({id:'s1',label:'Prepare authenticated session',experienceIds:[],inScope:false});
// Reviewed reporting mappings. Do not expect journey-mesh to emit finding IDs.
const findingDefinitions = [
  {id:'F1',label:'File selection control lacks an accessible name',methodId:'axe/label@1',evaluationSubjectId:'selection-control'},
  {id:'F2',label:'File action menu control lacks an accessible name',methodId:'axe/button-name@1',evaluationSubjectId:'file-action-control'},
  {id:'F3',label:'Focus not restored after closing destination dialog',methodId:'focus/restore@1',evaluationSubjectId:'move-dialog-return'},
];
const issueSnapshots = [
  {findingId:'F1',url:'https://example.invalid/issues/101',status:'open',observedAt:'2026-12-10T18:00:00Z'},
  {findingId:'F3',url:'https://example.invalid/issues/102',status:'open',observedAt:'2026-12-10T18:00:00Z'},
  {findingId:'F3',url:'https://example.invalid/issues/102',status:'closed',observedAt:'2026-12-11T18:00:00Z'},
];
const methods = [
  {id:'axe/label@1',label:'axe: label',kind:'axe',revision:'mock-1'},
  {id:'axe/button-name@1',label:'axe: button-name',kind:'axe',revision:'mock-1'},
  {id:'focus/restore@1',label:'Focus restoration',kind:'focus',revision:'mock-1'},
];
function execution(cycle,version,journeyId,mode) {
  const id = `${cycle}-${version}-${journeyId}-${mode}`;
  const segment = {id:`${id}/main`,journeyId,modality:mode,touchpointId:'web',
    resolver:{id:journeyId==='A'?'scenario':'dialog-paths',revision:'mock-1'},
    paths:[]};
  function path(pathId, ids) {
    const p = {id:pathId,operations:ids.map((subjectId,i)=>({id:`${segment.id}/${pathId}/${i+1}`,subjectId,
      kind:'interaction',status:'completed',
      // Actual selected materialisation, separate from the logical subject and resolver.
      materialisationId:`${mode}/${subjectId}/${version==='35.0.4'&&subjectId==='a1'?'variant-2':'variant-1'}`}))};
    segment.paths.push(p);return p;
  }
  const main=journeyId==='A'?path('browse-actions',[...subjects.filter(s=>/^b|^a[1-6]$/.test(s.id)).map(s=>s.id)]):path('move-dialog',['m1','m2','m3','m4']);
  if(journeyId==='B'&&cycle===3)path('copy-dialog',['a7','a8','m2','m3','m5','m6']);
  const checks=[];
  function check(methodId, evaluationSubjectId, p, subjectId, outcome) {
    const atOperationId=p.operations.find(o=>o.subjectId===subjectId).id;
    checks.push({id:`${id}/check/${checks.length+1}`,methodId,evaluationSubjectId,atOperationId,
      ...(methodId==='focus/restore@1'?{targetOperationId:p.operations.find(o=>o.subjectId==='m1').id}:{}),
      result:{outcome},evidence:[]});
  }
  const major=Number(version.split('.')[0]);
  if(journeyId==='A')check('axe/label@1','selection-control',main,'b4','failed');
  if((journeyId==='A'&&mode==='keyboard')||(journeyId==='B'&&mode==='default')) {
    check('axe/button-name@1','file-action-control',main,journeyId==='A'?'a1':'m1',major===35&&cycle===3?'passed':'failed');
  }
  if(journeyId==='B'&&mode==='keyboard')check('focus/restore@1','move-dialog-return',main,'m4',major===35||(major===34&&cycle===3)?'passed':'failed');
  const setup={id:`${id}/setup`,journeyId:'setup',touchpointId:'web',modality:'default',resolver:{id:'scenario',revision:'mock-1'},paths:[{id:'setup',operations:[{id:`${id}/setup/1`,subjectId:'s1',kind:'interaction',status:'completed',materialisationId:'default/s1/variant-1'}]}]};
  return {id,testId:journeyId,inputModeId:mode,environment:{release:version,touchpoint:'web',browser:'chromium',fixtureRevision:'mock-1'},
    modelRevision:`mock-model-${cycle}`,status:'completed',segments:[setup,segment],checks};
}
const cycles=['2026-12-07','2026-12-10','2026-12-14'].map((date,i)=>{
  const n=i+1;const executions=[];
  for(const version of releases)for(const j of n===1?['A']:['A','B'])for(const m of ['default','keyboard'])executions.push(execution(n,version,j,m));
  return {id:`cycle-${n}`,startedAt:`${date}T08:00:00Z`,finishedAt:`${date}T09:00:00Z`,plannedExecutionIds:executions.map(r=>r.id),executions};
});
const fixture={schemaVersion:1,synthetic:true,productId:'nextcloud',releases,experiences,journeys,subjects,methods,findingDefinitions,issueSnapshots,cycles};
// Assertions and expected values are separate from the fixture consumed by the statistics generator.
const subjectById=new Map(subjects.map(s=>[s.id,s]));
const unique=a=>new Set(a);
function summarize(c,version,experienceId){
  const executions=c.executions.filter(e=>!version||e.environment.release===version);
  const operations=executions.flatMap(e=>e.segments.flatMap(s=>s.paths.flatMap(p=>p.operations)));
  const allowed=new Set(operations.filter(o=>{const s=subjectById.get(o.subjectId);return s.inScope!==false&&(!experienceId||s.experienceIds.includes(experienceId))}).map(o=>o.id));
  const checks=executions.flatMap(e=>e.checks).filter(ch=>allowed.has(ch.atOperationId));
  const failures=checks.filter(ch=>ch.result?.outcome==='failed');
  const findingIds=[...unique(failures.map(ch=>findingDefinitions.find(f=>f.methodId===ch.methodId&&f.evaluationSubjectId===ch.evaluationSubjectId)?.id))].sort();
  assert.ok(findingIds.every(Boolean));
  const evaluated=operations.filter(o=>allowed.has(o.id)&&o.status==='completed');
  const focus=checks.filter(ch=>ch.methodId==='focus/restore@1');
  return {evaluatedInteractions:unique(evaluated.map(o=>o.subjectId)).size,evaluatedExperiences:unique(evaluated.flatMap(o=>subjectById.get(o.subjectId).experienceIds)).size,executions:executions.length,completedExecutions:executions.filter(e=>e.status==='completed').length,findings:findingIds.length,findingIds,axeViolationOccurrences:failures.filter(ch=>ch.methodId.startsWith('axe/')).length,focusRestoration:{passed:focus.filter(ch=>ch.result?.outcome==='passed').length,verified:focus.filter(ch=>['passed','failed'].includes(ch.result?.outcome)).length}};
}
const latest=cycles.at(-1);
const expected={coverageHistory:cycles.map(c=>({cycleId:c.id,...summarize(c)})),latest:{...summarize(latest),findingsWithLinkedTickets:summarize(latest).findingIds.filter(id=>issueSnapshots.some(i=>i.findingId===id&&i.observedAt<=latest.finishedAt)).length,byRelease:Object.fromEntries(releases.map(v=>[v,summarize(latest,v)])),experienceMatrix:Object.fromEntries(experiences.map(e=>[e.id,Object.fromEntries(releases.map(v=>[v,summarize(latest,v,e.id).findingIds]))]))}};
assert.deepEqual(expected.coverageHistory.map(c=>c.evaluatedInteractions),[16,20,24]);
assert.deepEqual(expected.coverageHistory.map(c=>c.executions),[6,12,12]);
assert.equal(expected.latest.findingsWithLinkedTickets,2);assert.equal(expected.latest.findings,3);assert.equal(expected.latest.axeViolationOccurrences,10);
assert.deepEqual(expected.latest.focusRestoration,{passed:2,verified:3});
assert.deepEqual(Object.values(expected.latest.experienceMatrix).map(x=>Object.values(x).map(a=>a.length)),[[1,1,1],[1,1,0],[2,1,0]]);
for(const c of cycles)for(const r of c.executions){const ids=r.segments.flatMap(s=>s.paths.flatMap(p=>p.operations.map(o=>o.id)));assert.equal(unique(ids).size,ids.length);for(const ch of r.checks)assert.ok(ids.includes(ch.atOperationId));}
writeFileSync(join(out,'mock-evaluations.json'),JSON.stringify(fixture,null,2)+'\n');
writeFileSync(join(out,'mock-evaluations-expected.json'),JSON.stringify(expected,null,2)+'\n');
// Independent negative fixture: never merge it into the dashboard's historical series.
const edge = structuredClone(fixture);
edge.cycles = [edge.cycles.at(-1)];
const ec = edge.cycles[0];
const blocked = ec.executions.find(e=>e.testId==='B'&&e.inputModeId==='default'&&e.environment.release==='33.0.12');
blocked.status='blocked';blocked.reason='synthetic environment unavailable';blocked.segments=[];blocked.checks=[];
const missing = ec.executions.find(e=>e.testId==='B'&&e.inputModeId==='keyboard'&&e.environment.release==='34.0.7');
missing.checks.find(c=>c.methodId==='focus/restore@1').result=null;
const unknown = ec.executions.find(e=>e.testId==='B'&&e.inputModeId==='keyboard'&&e.environment.release==='35.0.4');
unknown.checks.find(c=>c.methodId==='focus/restore@1').result={outcome:'unverifiable',reason:'synthetic target identity unavailable'};
const absent = ec.executions.find(e=>e.testId==='A'&&e.inputModeId==='default'&&e.environment.release==='35.0.4');
ec.executions=ec.executions.filter(e=>e.id!==absent.id); // remains planned, no execution record
const failed=ec.executions.find(e=>e.testId==='A'&&e.inputModeId==='default'&&e.environment.release==='34.0.7');
failed.status='failed';const failedOps=failed.segments[1].paths[0].operations;failedOps[1].status='failed';for(const op of failedOps.slice(2))op.status='not-executed';failed.checks=failed.checks.map(ch=>({...ch,result:null}));
writeFileSync(join(out,'mock-evaluations-edge-cases.json'),JSON.stringify(edge,null,2)+'\n');
console.log('Fixture and test expectations generated. All baseline assertions passed.');
