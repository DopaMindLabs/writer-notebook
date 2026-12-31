export const el = (id: string) => document.getElementById(id)!
export const btn = (id: string) => el(id) as HTMLButtonElement
export const field = (id: string) => el(id) as HTMLInputElement
export const all = (s: string) => document.querySelectorAll<HTMLButtonElement>(s)
export const press = (b: HTMLElement, on: boolean) => b.setAttribute('aria-pressed', String(on))
let timer = 0
export function toast(text: string, delay = 1800) {
  clearTimeout(timer)
  el('toast').textContent = text
  el('toast').hidden = !text
  if (delay) timer = window.setTimeout(() => (el('toast').hidden = true), delay)
}
