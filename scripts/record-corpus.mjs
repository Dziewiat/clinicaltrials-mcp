// Saves the real trials that the evals run on. Run by hand with `npm run corpus:record`; it needs
// network access. New data can change the right answers, so review every question again afterwards.
import { writeFile } from 'node:fs/promises';
import process from 'node:process';
import { CtGovSource } from '../dist/ctgov/source.js';
import { STUDY_FIELDS } from '../dist/ctgov/study.js';

const IDS = `
  NCT05636293 NCT07944625 NCT04530123 NCT06807463 NCT05114278 NCT07298343 NCT05574010
  NCT06767683 NCT06809803 NCT07363720 NCT05816382 NCT02611687 NCT06179407 NCT07540364
  NCT07889284 NCT04844814 NCT05586958 NCT04875702 NCT07938164 NCT07280156 NCT04596540 NCT06834230
  NCT06921850 NCT07384975 NCT07547813 NCT06768671 NCT06241573 NCT07213973 NCT05322473
  NCT06851559 NCT07112378 NCT06596252 NCT03245840 NCT05214599 NCT06705387
  NCT06193889 NCT07217587 NCT07072988 NCT05265273 NCT07215949 NCT06055959
  NCT00000109
`.trim().split(/\s+/);

const studies = await new CtGovSource().getStudies(IDS, Object.keys(STUDY_FIELDS), AbortSignal.timeout(60_000));
if (studies.length !== IDS.length) throw new Error(`Got ${studies.length} of ${IDS.length} trials`);
const id = (study) => study.protocolSection.identificationModule.nctId;
studies.sort((a, b) => id(a).localeCompare(id(b)));

const lines = studies.map((study) => JSON.stringify(study));
if (/[\w.+-]+@[\w-]+(\.[\w-]+)+/.test(lines.join())) throw new Error('The data contains an email address.');
const recordedAt = new Date().toISOString().slice(0, 10);
await writeFile(
  new URL('../evals/corpus.json', import.meta.url),
  `{"recordedAt":"${recordedAt}","studies":[\n${lines.join(',\n')}\n]}\n`,
);
process.stdout.write(`${studies.length} trials, ${lines.join().length} characters\n`);
