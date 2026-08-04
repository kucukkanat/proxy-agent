import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/element.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  treeshake: true,
  outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
})
