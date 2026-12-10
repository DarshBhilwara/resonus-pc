/**
 * Replaces expo-modules-core's web `requireNativeModule` (see metro-desktop.js).
 *
 * The app's own code reaches each Android module through
 * `requireOptionalNativeModule('Name')`. On the web that always answers null;
 * here it answers for the modules native-modules.ts registers, and null for the
 * rest, as in any build without them.
 */
export const registry: Record<string, unknown> = {};

export function requireOptionalNativeModule<ModuleType = any>(moduleName: string): ModuleType | null {
  return (registry[moduleName] as ModuleType | undefined) ?? null;
}

export function requireNativeModule<ModuleType = any>(moduleName: string): ModuleType {
  const found = requireOptionalNativeModule<ModuleType>(moduleName);
  if (found != null) return found;
  // Same as upstream's web file: the static export renders in Node, where
  // nothing is registered and nothing should throw.
  if (typeof window === 'undefined') return {} as ModuleType;
  throw new Error(`Cannot find native module '${moduleName}'`);
}
