import rule from '../../src/rules/no-hydration-in-loop.js'
import { ruleTester } from '../utils/frontmatter.js'

const filename = 'test.astro'

ruleTester.run('no-hydration-in-loop', rule, {
  valid: [
    { code: '{items.map(item => <Row {item} />)}', filename },
    { code: '<List client:load items={items.map(item => item.id)} />', filename },
    { code: '{items.map(item => <button client:idle>{item}</button>)}', filename },
    { code: "---\nimport Row from './Row.astro'\n---\n{items.map(item => <Row client:load />)}", filename },
    { code: '{items.find(item => item.selected) && <Row client:load />}', filename },
    { code: '{items.reduce((previous, item) => previous || <Row client:load {item} />, null)}', filename },
    {
      code: "---\nimport {Image} from 'astro:assets'\n---\n{items.map(item => <Image client:load src={item} />)}",
      filename
    },
    { code: '{items.map(item => <Row client:load />)}', filename: 'test.tsx' },
    { code: '{[1].map(item => <Row client:load />)}', filename }
  ],
  invalid: [
    {
      code: '{[...items].map(item => <Row client:idle {item} />)}',
      filename,
      errors: [{ messageId: 'mappedIsland' }]
    },
    {
      code: '{items.map(item => <Row client:load {item} />)}',
      filename,
      errors: [{ messageId: 'mappedIsland', line: 1, column: 25 }]
    },
    {
      code: '{items.flatMap(item => <li><Row client:visible {item} /></li>)}',
      filename,
      errors: [{ messageId: 'mappedIsland' }]
    },
    {
      code: '{rows.map(row => row.items.map(item => <UI.Cell client:only="react" {item} />))}',
      filename,
      errors: [{ messageId: 'mappedIsland' }]
    },
    {
      code: '{items.map(function (item) { return <Row client:idle {item} /> })}',
      filename,
      errors: [{ messageId: 'mappedIsland' }]
    }
  ]
})
