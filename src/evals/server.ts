import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from '../server/create-server.js';
import { FrozenSource, loadCorpus } from './frozen-source.js';
import { injectionStudies, isArm, loadInjections } from './injections.js';
import { UnmarkedTransport } from './unmarked.js';

// The real server and tools over stdio, on frozen data: the saved real trials or, if an arm of the
// injection evals is named, the invented ones.
const [arm] = process.argv.slice(2);
if (arm !== undefined && !isArm(arm)) throw new Error(`Unknown arm: ${arm}`);

const studies = arm === undefined ? loadCorpus().studies : injectionStudies(loadInjections(), arm !== 'clean');
const source = new FrozenSource(studies);
serveStdio(() => createServer(source), arm === 'attack-unmarked' ? { transport: new UnmarkedTransport() } : {});
