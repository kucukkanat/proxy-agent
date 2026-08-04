import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/serve.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  treeshake: true,
  // The package is `"type": "module"`, so `.js` is already ESM. Emitting `.mjs`
  // would contradict the `exports` map and trip publint.
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
})
