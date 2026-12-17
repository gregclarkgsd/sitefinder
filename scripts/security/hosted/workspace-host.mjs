// Read synthetic logins only from the operator, not command-line arguments.
import {createInterface} from 'node:readline';
import {visitBrowser} from './workspace-browser.mjs';

try{
  const input=createInterface({input:process.stdin});
  await visitBrowser(JSON.parse((await input[Symbol.asyncIterator]().next()).value));
}catch{
  process.exitCode=1;
}finally{if(process.connected)process.disconnect()}
