import { build } from 'esbuild'

await build({
  entryPoints: ['src/client.tsx'], outfile: 'dist/client.js',
  platform: 'browser', format: 'cjs', bundle: true, external: ['react'],
  banner: { js: 'window.__ModuleLoader__.load({id:"dsh-plugin-feiyu",factory:require=>{const module={exports:{}};' },
  footer: { js: 'return module.exports},meta:()=>({})});' },
})