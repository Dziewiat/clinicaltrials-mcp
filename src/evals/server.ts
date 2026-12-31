import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from '../server/create-server.js';
import { FrozenSource, loadCorpus } from './frozen-source.js';

// The real server and tools over stdio, on frozen data.
const source = new FrozenSource(loadCorpus().studies);
serveStdio(() => createServer(source));
