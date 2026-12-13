import { privateFixture } from './handler.js';

Deno.serve((req: Request) => privateFixture(req, (name: string) => Deno.env.get(name)));
