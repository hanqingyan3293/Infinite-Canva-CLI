export const resultsBefore=`        signal.throwIfAborted();
        return results.map((item) => {
            if (item.status === "rejected") throw item.reason;
            return item.value;
        });`;
export const resultsAfter=`        const successful = await settleModelResults(storage.directory, taskId, results, request.action === "image" ? Number(request.options?.count ?? sources.length) : sources.length);
        signal.throwIfAborted();
        return successful;`;
export function adaptModelExecution(source){
  if(source.split(resultsBefore).length!==2)throw Error('MODEL_EXECUTION_ANCHOR_CHANGED');
  const media='            const bytes = Buffer.from(await blob.arrayBuffer());';
  if(source.split(media).length!==2)throw Error('MODEL_MEDIA_ANCHOR_CHANGED');
  return "import {settleModelResults, validateModelMedia} from '@local/infinite-canvas-cli/model-results';\n"+source.replace(resultsBefore,resultsAfter).replace(media,media+'\n            await validateModelMedia(bytes, collection === "images" ? "image" : request.action === "audio" ? "audio" : "video");');
}
