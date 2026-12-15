import rule from '../../src/rules/no-missing-alt.js'
import { ruleTester } from '../utils/frontmatter.js'

ruleTester.run('no-missing-alt', rule, {
  valid: [
    {
      code: [
        '---',
        "import { Picture, type LocalImageProps } from 'astro:assets'",
        "const nativeImageProps = { ...getDimensions(), alt: ariaHidden ? '' : alt, src: image } satisfies LocalImageProps",
        '---',
        '{ready && <div><Picture {...nativeImageProps} /></div>}',
        '{ready && !transition && <Picture {...nativeImageProps} />}'
      ].join('\n'),
      filename: 'test.astro'
    },
    {
      code: '---\nconst label = { alt } as const\nconst props = { src, ...label }\n---\n<img {...props} />',
      filename: 'test.astro'
    },
    {
      code: '<Image {...{ src, "alt": title }} /><img {...{src, ["alt"]: title}} />',
      filename: 'test.astro'
    },
    {
      code: '<div>{items.map(item => <img src={item.src} alt={item.alt} />)}{visible && <img {src} {alt} />}</div>',
      filename: 'test.astro'
    },
    // <img> with alt attribute
    {
      code: '---\n---\n<img src="/hero.png" alt="A scenic mountain landscape" />',
      filename: 'test.astro'
    },
    // <img> with empty alt (decorative image — intentional)
    {
      code: '---\n---\n<img src="/divider.png" alt="" role="presentation" />',
      filename: 'test.astro'
    },
    // <Image> from astro:assets with alt
    {
      code: [
        '---',
        "import { Image } from 'astro:assets'",
        "import hero from '../assets/hero.png'",
        '---',
        '<Image src={hero} alt="Hero image" />'
      ].join('\n'),
      filename: 'test.astro'
    },
    // Non-image elements need no alt
    {
      code: '---\n---\n<div><p>Hello world</p></div>',
      filename: 'test.astro'
    },
    // Non-astro files are ignored
    {
      code: '<img src="/logo.png" />',
      filename: 'test.tsx'
    }
  ],
  invalid: [
    {
      code: [
        '---',
        "const props = { alt: 'logo' }",
        '---',
        '<Picture {...props} />',
        '{items.map(props => <Picture {...props} />)}'
      ].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'missingAlt', line: 5 }]
    },
    ...[
      '<img {...Astro.props} />',
      '<img {...{ src, [alt]: title }} />',
      '<img {...{ src, details: { alt } }} />',
      '---\nconst props = { ...props }\n---\n<img {...props} />',
      '---\nlet props = { alt }\nprops = { src }\n---\n<Picture {...props} />',
      '---\nconst props = { src } satisfies ImageProps\n---\n<Picture {...props} />'
    ].map(code => ({ code, filename: 'test.astro', errors: [{ messageId: 'missingAlt' }] })),
    {
      code: [
        '<section>',
        '  {ready && <img src="/logo.svg" width="80" height="20" />}',
        '  {products.map(product => product.image ? <img src={product.image} /> : <Picture src={placeholder} />)}',
        '  {items.map(item => { return <><img src={item.src} /><img {alt} /></> })}',
        '  {[<img src="/one.jpg" />, <Image src={two} />]}',
        '  <img src="/direct.jpg" />',
        '</section>'
      ].join('\n'),
      filename: 'test.astro',
      errors: [
        { messageId: 'missingAlt', line: 2, column: 13 },
        { messageId: 'missingAlt', line: 3 },
        { messageId: 'missingAlt', line: 3 },
        { messageId: 'missingAlt', line: 4 },
        { messageId: 'missingAlt', line: 5 },
        { messageId: 'missingAlt', line: 5 },
        { messageId: 'missingAlt', line: 6 }
      ]
    },
    // <img> missing alt entirely
    {
      code: '---\n---\n<img src="/hero.png" />',
      filename: 'test.astro',
      errors: [{ messageId: 'missingAlt' }]
    },
    // <Image> from astro:assets missing alt
    {
      code: [
        '---',
        "import { Image } from 'astro:assets'",
        "import hero from '../assets/hero.png'",
        '---',
        '<Image src={hero} width={800} height={400} />'
      ].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'missingAlt' }]
    },
    // Multiple images missing alt — one error per image
    {
      code: ['---', '---', '<img src="/a.png" />', '<img src="/b.png" />'].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'missingAlt' }, { messageId: 'missingAlt' }]
    },
    // <img> with alt attribute that has an undefined expression (no static value)
    // Note: this is a known edge-case; we flag missing attribute, not empty values
    {
      code: '---\n---\n<img src="/hero.png" width={800} height={400} />',
      filename: 'test.astro',
      errors: [{ messageId: 'missingAlt' }]
    }
  ]
})
