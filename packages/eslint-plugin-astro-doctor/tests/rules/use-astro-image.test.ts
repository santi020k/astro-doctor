import rule from '../../src/rules/use-astro-image.js'
import { ruleTester } from '../utils/frontmatter.js'

const optimizedImages = {
  optimizedPaths: ['/generated/hero.webp', '/component-previews/'],
  optimizedHelpers: [{ from: '../catalog', name: 'thumbnailHref' }]
}

ruleTester.run('use-astro-image', rule, {
  valid: [
    ...[
      "interface Props { size?: 'sm' | 'lg' }",
      "type Props = { size: 'sm' | 'lg' }",
      "type Size = 'sm' | 'lg'; interface Props { size?: Size }",
      "import type { LogoProps } from './logo'; interface Props { size?: LogoProps['size'] }"
    ].map(props => ({
      code: [
        '---',
        props,
        "const { size: variant = 'sm' } = Astro.props",
        'const width = { sm: 80, lg: 160 }[variant]',
        '---',
        '<img src="/logo.svg" width={width} height={width / 2} />'
      ].join('\n'),
      filename: 'test.astro'
    })),
    {
      code: [
        '---',
        "import leavesStart from '@/assets/start.svg?url'",
        "import leavesEnd from '@/assets/end.svg?url'",
        '---',
        '<img src={side === "start" ? leavesStart : leavesEnd} width="640" height="520" alt="" />',
        '<img src={dark ? leavesStart : alt ? "/light.svg" : `/fallback.SVG#icon`} width="80" height="40" />'
      ].join('\n'),
      filename: 'test.astro'
    },
    {
      code: [
        '---',
        "import logo from './logo.svg?url'",
        "const { size = 'sm' } = Astro.props",
        'const width = { sm: 128, md: 160, lg: 224, xl: 320 }[size]',
        '---',
        '<img src={logo} width={width} height={width * 153 / 544} alt="Logo" />'
      ].join('\n'),
      filename: 'test.astro'
    },
    {
      code: '<img src="/logo.svg" width={wide ? 80 : 40} height={20 * 2} alt="" />',
      filename: 'test.astro'
    },
    {
      code: [
        '---',
        "import { thumbnailHref as preview } from '../catalog'",
        '---',
        '<img src="/generated/hero.webp" />',
        '<img src={`/component-previews/card/light.webp`} />',
        '<img src={preview(item.slug)} />'
      ].join('\n'),
      filename: 'test.astro',
      options: [optimizedImages]
    },
    {
      code: '<img src="/logo.svg?v=2#brand" width="80" height="40" alt="Logo" />',
      filename: 'test.astro'
    },
    {
      code: '<img src={"/logo.SVG"} width={80} height={40} alt="" />',
      filename: 'test.astro'
    },
    {
      code: [
        '---',
        "import wheel from '../assets/index-wheel.svg?url'",
        '---',
        '{showLogo && <img src={wheel} alt="" width="480" height="480" />}'
      ].join('\n'),
      filename: 'test.astro'
    },
    {
      code: '<img src="/hero.jpg" srcset="/hero-400.jpg 400w, /hero-800.jpg 800w" sizes="100vw" alt="" />',
      filename: 'test.astro'
    },
    {
      code: '{tall && <img src={tall.src} srcset={tall.srcSet.attribute} sizes="min(84vw, 26rem)" alt="" />}',
      filename: 'test.astro'
    },
    // Using <Image> from astro:assets — correct
    {
      code: [
        '---',
        "import { Image } from 'astro:assets'",
        "import myImage from '../assets/hero.png'",
        '---',
        '<Image src={myImage} alt="hero" />'
      ].join('\n'),
      filename: 'test.astro'
    },
    // Using <Picture> from astro:assets — also correct
    {
      code: [
        '---',
        "import { Picture } from 'astro:assets'",
        "import myImage from '../assets/hero.png'",
        '---',
        '<Picture src={myImage} alt="hero" formats={["avif", "webp"]} />'
      ].join('\n'),
      filename: 'test.astro'
    },
    // Remote img in a markdown-output context with explicit opt-out comment is fine
    // (this tests that valid code with no img passes silently)
    {
      code: "---\nconst title = 'Hello'\n---\n<h1>{title}</h1>",
      filename: 'test.astro'
    },
    {
      code: '---\n---\n<dialog><img alt="" /></dialog>',
      filename: 'test.astro'
    },
    // Non-astro files are ignored
    {
      code: '<img src="/logo.png" alt="logo" />',
      filename: 'test.tsx'
    }
  ],
  invalid: [
    {
      code: [
        '---',
        "const { size = 'sm' }: { size?: 'sm' | 'lg' } = Astro.props",
        'const width = { sm: 80 }[size]',
        '---',
        '<img src="/logo.svg" width={width} height={width / 2} />'
      ].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }]
    },
    ...[
      "interface Props { size?: 'sm' | 'lg' }",
      "type Props = { size: 'sm' | 'lg' }",
      "type Size = 'sm' | 'lg'; interface Props { size?: Size }",
      'interface Props { size?: string }',
      "interface Props { size?: 'sm' | null }",
      "interface Props { size?: 'sm' | 'md' | 'lg' }",
      "type Size = 'sm' | Size; interface Props { size?: Size }",
      "interface LogoProps { size?: 'sm' | 'lg' }; interface Props { size?: LogoProps['size'] }",
      "interface BaseProps { size?: 'sm' | 'lg' }; interface Props extends BaseProps {}"
    ].map(props => ({
      code: [
        '---',
        props,
        "const { size: variant = 'sm' } = Astro.props",
        'const width = { sm: 80 }[variant]',
        '---',
        '<img src="/logo.svg" width={width} height={width / 2} />'
      ].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }]
    })),
    {
      code: [
        '---',
        "interface Props { size?: 'sm' | 'md' | 'lg' }",
        "const {size = 'sm'} = Astro.props",
        'const width = { sm: 80, md: 100 }[size]',
        '---',
        '<img src="/logo.svg" width={width} height={width / 2} />'
      ].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }]
    },
    {
      code: [
        '---',
        "import logo from './logo.svg?url'",
        "import cover from './cover.jpg?url'",
        '---',
        '<img src={dark ? logo : cover} width="80" height="40" />',
        '<img src={dark ? logo : unknown} width="80" height="40" />',
        '<img src={dark ? "/logo.svg" : "/cover.jpg"} width="80" height="40" />',
        '{items.map(logo => <img src={dark ? logo : "/logo.svg"} width="80" height="40" />)}'
      ].join('\n'),
      filename: 'test.astro',
      errors: [5, 6, 7, 8].map(line => ({ line, messageId: 'useAstroImage' }))
    },
    {
      code: '<img src={dark ? "/dark.svg" : "/light.svg"} width="80" height="40" />',
      filename: 'test.astro',
      options: [{ allowDimensionedSvg: false }],
      errors: [{ messageId: 'useAstroImage' }]
    },
    {
      code: [
        '---',
        'const width = 80',
        '---',
        '{sizes.map(width => <img src="/logo.svg" width={width} height={width / 2} />)}'
      ].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }]
    },
    ...[
      'const width = { sm: 128, lg: 0 }[size]',
      'const width = { sm: 128, lg: unknown }[size]',
      'const width = { md: 160, lg: 320 }[size]',
      'const width = { sm: 128, ...sizes }[size]',
      'const width = { sm: 128, lg: 320 }[unknown]',
      'const width = { sm: 128, lg: 320 }["missing"]',
      'const width = width',
      'const width = 1 / 0',
      'const width = 2 + unknown',
      'const width = 1e400',
      'const width = dark ? 80 : 0',
      'const width = 81',
      'let width = 80; width = unknown'
    ].map(declaration => ({
      code: [
        '---',
        "const { size = 'sm' } = Astro.props",
        declaration,
        '---',
        '<img src="/logo.svg" width={width} height={width / 2} />'
      ].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }]
    })),
    {
      code: [
        '---',
        "import { thumbnailHref } from '../catalog'",
        '---',
        '<img src="/generated/hero.webp" />',
        '<img src={thumbnailHref(item.slug)} />'
      ].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }, { messageId: 'useAstroImage' }]
    },
    {
      code: [
        '---',
        "import { thumbnailHref } from '../catalog'",
        'thumbnailHref = originalHref',
        '---',
        '<img src={thumbnailHref(item.slug)} />',
        `<img src={\`/component-previews/\${name}.webp\`} />`
      ].join('\n'),
      filename: 'test.astro',
      options: [optimizedImages],
      errors: [{ messageId: 'useAstroImage' }, { messageId: 'useAstroImage' }]
    },
    {
      code: [
        '---',
        "import { thumbnailHref, originalHref } from '../catalog'",
        "import { thumbnailHref as other } from '../other'",
        '---',
        '<img src={thumbnailHref(item.slug)} />',
        '<img src={originalHref(item.slug)} />',
        '<img src={other(item.slug)} />',
        '{items.map(thumbnailHref => <img src={thumbnailHref(item.slug)} />)}',
        '<img src={collection.thumbnailHref(item.slug)} />'
      ].join('\n'),
      filename: 'test.astro',
      options: [optimizedImages],
      errors: [6, 7, 8, 9].map(line => ({ line, messageId: 'useAstroImage' }))
    },
    ...[
      '/generated/hero.webp.png',
      '/component-previews-originals/card.webp',
      '/component-previews/../original.jpg',
      '/component-previews/..',
      '/component-previews/%2e%2e/original.jpg',
      '/component-previews/',
      '//component-previews/card.webp',
      'https://example.org/component-previews/card.webp'
    ].map(path => ({
      code: `<img src="${path}" />`,
      filename: 'test.astro',
      options: [optimizedImages],
      errors: [{ messageId: 'useAstroImage' }]
    })),
    {
      code: '<div>{rows.map(row => row.logo && <img src={row.logo} />)}{show && <img src="/logo.png" />}</div>',
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }, { messageId: 'useAstroImage' }]
    },
    {
      code: [
        '---',
        "import wheel from '../assets/index-wheel.svg?url'",
        '---',
        '<img src={wheel} width="80" height="80" alt="" />',
        '{items.map(wheel => <img src={wheel} width="80" height="80" alt="" />)}'
      ].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage', line: 5 }]
    },
    {
      code: '<img src="/logo.svg" width="80" height="40" alt="Logo" />',
      filename: 'test.astro',
      options: [{ allowDimensionedSvg: false }],
      errors: [{ messageId: 'useAstroImage', data: { guidance: '' } }]
    },
    {
      code: '<img src="/hero.jpg" srcset="/hero-400.jpg 400w, /hero-800.jpg 800w" sizes="100vw" alt="" />',
      filename: 'test.astro',
      options: [{ allowResponsive: false }],
      errors: [{ messageId: 'useAstroImage', data: { guidance: '' } }]
    },
    ...[
      '<img src="/logo.svg" width="80" />',
      '<img src="/logo.svg" width={0} height={40} />',
      '<img src="/logo.svg.png" width={80} height={40} />',
      '<img src="/logo.png?format=.svg" width={80} height={40} />',
      '<img src="/hero.jpg" srcset="/a.jpg 400w, /b.jpg 800w" />',
      '<img src="/hero.jpg" srcset="/a.jpg 400w, /b.jpg 800w" sizes="" />',
      '<img src="/hero.jpg" srcset="/a.jpg 400w, /b.jpg 400w" sizes="100vw" />',
      '<img src="/hero.jpg" srcset="/a.jpg 1x, /b.jpg 2x" sizes="100vw" />',
      '<img src="/hero.jpg" srcset={unknown} sizes="100vw" />'
    ].map(code => ({ code, filename: 'test.astro', errors: [{ messageId: 'useAstroImage' }] })),
    // Raw <img> tag should trigger the error
    {
      code: '---\n---\n<img src="/hero.png" alt="hero" />',
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }]
    },
    // <img> without alt also triggers (use-astro-image takes priority here)
    {
      code: '---\n---\n<img src="/logo.png" />',
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }]
    },
    {
      code: '---\n---\n<img src="" alt="" />',
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }]
    },
    // Multiple raw img tags — one error per tag
    {
      code: ['---', '---', '<img src="/hero.png" alt="hero" />', '<img src="/logo.png" alt="logo" />'].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }, { messageId: 'useAstroImage' }]
    },
    // <img> inside a component template
    {
      code: [
        '---',
        "import Card from './Card.astro'",
        '---',
        '<Card>',
        '  <img src="/thumb.jpg" alt="thumbnail" />',
        '</Card>'
      ].join('\n'),
      filename: 'test.astro',
      errors: [{ messageId: 'useAstroImage' }]
    }
  ]
})
