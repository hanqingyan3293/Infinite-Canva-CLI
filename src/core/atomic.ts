import {rename} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

// Windows readers/virus scanners can briefly hold a destination open. Retry the
// atomic rename only; never unlink the committed destination or repeat a job.
export async function atomicReplace(source:string,destination:string,move=rename,platform=process.platform){
  for(let attempt=0;;attempt++){
    try{await move(source,destination);return;}catch(error){
      if(platform!=='win32'||attempt>=9||!['EPERM','EACCES','EBUSY'].includes((error as NodeJS.ErrnoException).code??''))throw error;
      await delay(Math.min(8*2**attempt,100));
    }
  }
}
