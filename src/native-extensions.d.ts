/** fs-native-extensions 1.5.3 index.js: exact synchronous lock signature used by upstream FsStorage. */
declare module 'fs-native-extensions' {
  export function tryLock(fd: number, offset?: number, length?: number, options?: { shared?: boolean }): boolean;
}
