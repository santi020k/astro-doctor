import assert from 'node:assert/strict'
import test from 'node:test'

import { getPackageManagerCommand } from './get-package-manager-command.mjs'

test('runs JavaScript package manager entry points through Node', () => {
  for (const entryPoint of [
    '/opt/pnpm/bin/pnpm.cjs',
    '/opt/pnpm/bin/pnpm.js',
    '/opt/pnpm/bin/pnpm.mjs',
    'C:\\pnpm\\bin\\PNPM.CJS'
  ]) {
    assert.deepEqual(getPackageManagerCommand(entryPoint, ['pack']), [process.execPath, [entryPoint, 'pack']])
  }
})

test('executes standalone package manager binaries directly', () => {
  for (const binary of ['/opt/pnpm/@pnpm/exe/pnpm', 'C:\\pnpm\\pnpm.exe']) {
    assert.deepEqual(getPackageManagerCommand(binary, ['exec', 'attw']), [binary, ['exec', 'attw']])
  }
})
