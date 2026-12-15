import rule from '../../src/rules/no-non-serializable-island-props.js'
import { ruleTester } from '../utils/frontmatter.js'

const filename = 'test.astro'
const handlers = `---
const handleClick = (value: string) => value.trim()
function submit() {}
---
`

ruleTester.run('no-non-serializable-island-props', rule, {
  valid: [
    { code: `${handlers}<Form handle={handleClick} {submit} />`, filename },
    { code: `${handlers}<Form client:load value={handleClick('ok')} />`, filename },
    { code: `${handlers}{values.map(submit => <Form client:idle {submit} />)}`, filename },
    { code: '<Button client:visible options={{ date: new Date(), labels: ["click"] }} />', filename },
    { code: '<Button client:load text={values.map(value => value.name)} />', filename },
    { code: '<Button client:load onClick={Astro.props.callback} />', filename },
    { code: '---\nlet action = () => {}\naction = undefined\n---\n<Form client:load {action} />', filename },
    { code: '---\nconst options = { get value() { return 1 } }\n---\n<Form client:idle {options} />', filename },
    { code: '<button client:load onClick={() => {}} />', filename },
    { code: "---\nimport Card from './Card.astro'\n---\n<Card client:load callback={() => {}} />", filename },
    { code: '<Button client:load callback={() => {}} />', filename: 'test.tsx' },
    { code: '---\nconst recursive = { recursive }\n---\n<Form client:idle {...recursive} />', filename }
  ],
  invalid: [
    {
      code: `${handlers}<Form client:visible actions={[...[handleClick]]} options={{ ...{ submit } }} />`,
      filename,
      errors: [{ messageId: 'functionProp' }, { messageId: 'functionProp' }]
    },
    {
      code: '<Button client:load onClick={() => alert("ok")} />',
      filename,
      errors: [{ messageId: 'functionProp', line: 1, column: 21 }]
    },
    {
      code: `${handlers}<Form client:only="react" handle={handleClick} {submit} />`,
      filename,
      errors: [{ messageId: 'functionProp' }, { messageId: 'functionProp' }]
    },
    {
      code: '<Widget.Card client:visible actions={[{ run: function () {} }]} />',
      filename,
      errors: [{ messageId: 'functionProp' }]
    },
    {
      code: '---\nconst props = { action() {} } as const\n---\n<Form client:idle {...props} />',
      filename,
      errors: [{ messageId: 'functionProp', line: 4 }]
    },
    {
      code: `${handlers}<Form client:media="(min-width: 40em)" options={{ submit }} />`,
      filename,
      errors: [{ messageId: 'functionProp' }]
    }
  ]
})
