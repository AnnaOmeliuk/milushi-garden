// Компіляція api/orders.ts (разом із src/data та src/types, які він імпортує)
// у тимчасовий каталог, щоб запускати обробник у чистому Node без Vercel.
// Репозиторій не змінюється: усе записується лише в outDir.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'

export function buildApi({ repo, outDir }) {
  repo = resolve(repo)
  outDir = resolve(outDir)
  const entry = join(repo, 'api', 'orders.ts')
  if (!existsSync(entry)) throw new Error(`Не знайдено ${entry}. Вкажіть корінь проєкту: --repo <шлях>`)

  // Execute the local JavaScript CLI with this Node binary: no shell or .cmd wrapper.
  // TSC remains supported as a path to a TypeScript CLI JavaScript file.
  const localTsc = join(repo, 'node_modules', 'typescript', 'bin', 'tsc')
  const tsc = process.env.TSC || localTsc
  if (!existsSync(tsc)) throw new Error(`Не знайдено TypeScript CLI: ${tsc}. Встановіть залежності або задайте TSC як шлях до bin/tsc.`)
  const typeRoots = process.env.TYPE_ROOTS
    ? process.env.TYPE_ROOTS.split(delimiter).filter(Boolean)
    : [join(repo, 'node_modules', '@types')]

  mkdirSync(outDir, { recursive: true })
  const tsconfig = join(outDir, 'tsconfig.json')
  writeFileSync(tsconfig, JSON.stringify({
    compilerOptions: {
      target: 'ES2023', lib: ['ES2023'], module: 'ESNext', moduleResolution: 'Bundler',
      strict: true, skipLibCheck: true, types: ['node'], typeRoots,
      rootDir: repo, outDir: join(outDir, 'out'), noEmitOnError: true,
    },
    files: [entry],
  }, null, 2))

  const result = spawnSync(process.execPath, [tsc, '-p', tsconfig], { encoding: 'utf8', shell: false })
  if (result.error) throw new Error(`Не вдалося запустити TypeScript (${tsc}): ${result.error.message}. Задайте TSC=<шлях до bin/tsc>.`)
  if (result.status !== 0) throw new Error(`TypeScript compilation failed (exit ${result.status}):\n${result.stdout}${result.stderr}`)

  const handlerFile = join(outDir, 'out', 'api', 'orders.js')
  if (!existsSync(handlerFile)) {
    throw new Error(`tsc не створив ${handlerFile}:\n${result.stdout}${result.stderr}`)
  }
  writeFileSync(join(outDir, 'out', 'package.json'), '{"type":"module"}\n')
  return { handlerFile }
}
