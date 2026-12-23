/**
 * The exhibit strip underlines the exhibit being read: the last one whose top has passed just
 * under the sticky top bar, where a strip link lands it. On a wide screen the first three
 * exhibits stand side by side with equal tops; there the one the reader chose is marked, and
 * otherwise the first.
 */
export function trackExhibitStrip(): void {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.exhibit-strip-item'))
  const targets = links.map((link) => document.getElementById(link.hash.slice(1)))
  let chosen = links.findIndex((link) => link.hash === location.hash)
  let frame = 0
  const update = (): void => {
    frame = 0
    const tops = targets.map((target) => target?.getBoundingClientRect().top ?? Infinity)
    let current = -1
    tops.forEach((top, index) => {
      if (top <= 96) current = index
    })
    if (current >= 0) {
      const beside = tops.map((top) => Math.abs(top - tops[current]) < 4)
      current = beside[chosen] ? chosen : beside.indexOf(true)
    }
    links.forEach((link, index) => {
      if (index === current) link.setAttribute('aria-current', 'true')
      else link.removeAttribute('aria-current')
    })
  }
  const queue = (): void => {
    if (!frame) frame = requestAnimationFrame(update)
  }
  links.forEach((link, index) => {
    link.addEventListener('click', () => {
      chosen = index
      queue()
    })
  })
  window.addEventListener('scroll', queue, { passive: true })
  window.addEventListener('resize', queue, { passive: true })
  update()
}
