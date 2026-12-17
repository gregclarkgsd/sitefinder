import {stagingEnvironment} from './staging-environment.mjs';

process.env = stagingEnvironment(process.env);
await import('../server.js');
