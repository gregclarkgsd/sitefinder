import { z } from 'zod/v4';
import { compareStamp } from '../src/projectInbox.js';

// Preserve the six fractional digits accepted by the workspace comparator.
// Fail closed if a source needs finer precision.
export const instant = z.iso.datetime({offset:true}).refine(value =>
  Number.isFinite(Date.parse(value)) && !/\.\d{7}/.test(value));
export const observed = (time, now=Date.now()) =>
  compareStamp(time, new Date(now).toISOString()) <= 0;
export { compareStamp };
