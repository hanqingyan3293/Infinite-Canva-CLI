import {z} from 'zod';
export function jsonSchema(schema:z.ZodTypeAny):Record<string,unknown>{
  const def=(schema as any)._def,description=schema.description?{description:schema.description}:{};let result:Record<string,unknown>={};
  switch(def.typeName){
    case 'ZodObject':{const shape=typeof def.shape==='function'?def.shape():def.shape,properties:Record<string,unknown>={},required:string[]=[];for(const [key,value]of Object.entries(shape) as Array<[string,z.ZodTypeAny]>){properties[key]=jsonSchema(value);if(!value.isOptional())required.push(key);}result={type:'object',properties,...(required.length?{required}:{}),additionalProperties:def.unknownKeys==='passthrough'};break;}
    case 'ZodString':{result={type:'string'};for(const check of def.checks??[]){if(check.kind==='min')result.minLength=check.value;if(check.kind==='max')result.maxLength=check.value;if(['email','url','uuid'].includes(check.kind))result.format=check.kind==='url'?'uri':check.kind;if(check.kind==='regex')result.pattern=check.regex.source;}break;}
    case 'ZodNumber':{result={type:(def.checks??[]).some((check:any)=>check.kind==='int')?'integer':'number'};for(const check of def.checks??[]){if(check.kind==='min')result[check.inclusive?'minimum':'exclusiveMinimum']=check.value;if(check.kind==='max')result[check.inclusive?'maximum':'exclusiveMaximum']=check.value;}break;}
    case 'ZodBoolean':result={type:'boolean'};break;
    case 'ZodEnum':result={type:'string',enum:def.values};break;
    case 'ZodLiteral':result={const:def.value};break;
    case 'ZodArray':{result={type:'array',items:jsonSchema(def.type)};if(def.minLength)result.minItems=def.minLength.value;if(def.maxLength)result.maxItems=def.maxLength.value;if(def.exactLength)result.minItems=result.maxItems=def.exactLength.value;break;}
    case 'ZodOptional':case 'ZodDefault':result=jsonSchema(def.innerType);if(def.typeName==='ZodDefault')result.default=def.defaultValue();break;
    case 'ZodNullable':result={anyOf:[jsonSchema(def.innerType),{type:'null'}]};break;
    case 'ZodRecord':result={type:'object',additionalProperties:jsonSchema(def.valueType)};break;
    case 'ZodUnion':case 'ZodDiscriminatedUnion':result={[def.typeName==='ZodDiscriminatedUnion'?'oneOf':'anyOf']:[...def.options].map((option:z.ZodTypeAny)=>jsonSchema(option))};break;
    case 'ZodIntersection':result={allOf:[jsonSchema(def.left),jsonSchema(def.right)]};break;
    case 'ZodEffects':result=jsonSchema(def.schema);break;
    default:result={};
  }
  return {...result,...description};
}
