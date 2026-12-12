import stableStringify from 'fast-json-stable-stringify';
import {sha256} from '@noble/hashes/sha2.js';
import {bytesToHex,utf8ToBytes} from '@noble/hashes/utils.js';
export const digest=(value:unknown)=>bytesToHex(sha256(utf8ToBytes(stableStringify(value)??'undefined')));
