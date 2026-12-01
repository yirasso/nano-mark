import { useEffect, useMemo, useRef } from 'react'
import { highlightCodeBlocks, renderMarkdown } from '../lib/markdown'
import { typesetMath } from '../lib/math'

interface PreviewProps {
  source: string
  active: boolean
}

export function Preview({ source, active }: PreviewProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)

  // Hidden previews are not re-rendered, so typing never pays for markdown parsing.
  // The object is what is kept, not the string: React writes innerHTML again for a
  // new one, which would wipe the formulas and the highlighting drawn over it.
  const html = useMemo(
    () => ({ __html: active ? renderMarkdown(source) : '' }),
    [source, active]
  )

  useEffect(() => {
    if (!active || !ref.current) return
    void highlightCodeBlocks(ref.current)
    void typesetMath(ref.current)
  }, [html, active])

  const onClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    const anchor = (event.target as HTMLElement).closest('a')
    const href = anchor?.getAttribute('href')
    if (!href) return
    event.preventDefault()
    if (href.startsWith('#')) {
      ref.current?.querySelector(`[id="${CSS.escape(href.slice(1))}"]`)?.scrollIntoView({
        behavior: 'smooth'
      })
      return
    }
    void window.nano.openExternal(href)
  }

  return (
    <div className="markdown" onClick={onClick}>
      <div className="markdown-body" ref={ref} dangerouslySetInnerHTML={html} />
    </div>
  )
}
