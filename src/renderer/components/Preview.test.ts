// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { Preview } from './Preview'

// React writes innerHTML again whenever the prop object changes, even when the
// markup does not, and that wipes whatever was drawn over it after the render.
it('keeps formulas and highlighting when the app renders again', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const render = (): Promise<void> =>
    act(async () =>
      root.render(
        createElement(Preview, { source: '$x$\n\n```js\nconst a = 1\n```', active: true })
      )
    )

  await render()
  await vi.waitFor(() => {
    expect(host.querySelector('[data-math="done"] svg')).not.toBeNull()
    expect(host.querySelector('.hljs-keyword')).not.toBeNull()
  })

  await render()
  expect(host.querySelector('[data-math="done"] svg')).not.toBeNull()
  expect(host.querySelector('.hljs-keyword')).not.toBeNull()
  await act(async () => root.unmount())
})
