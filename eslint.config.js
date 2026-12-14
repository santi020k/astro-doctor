import { eslint } from '@santi020k/pawl'
import noOnlyTests from 'eslint-plugin-no-only-tests'
import unusedImports from 'eslint-plugin-unused-imports'

export default eslint({
  root: import.meta.dirname,
  plugins: { 'no-only-tests': noOnlyTests, 'unused-imports': unusedImports }
})
