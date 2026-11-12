// Mailbox dialog (#81). Opens from the ✉ chip in the alerts bar; read-only, no choices.
import { dateLabel, type SimState } from './sim'
import { unreadLetters, type Letter } from './letters'

export type MailHooks = {
 locate: (letter: Letter) => void
 read: (id: string) => void
}

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!

let hooks: MailHooks | null = null
let selected: string | null = null

export const mailDialog = () => $<HTMLDialogElement>('#mail-dialog')

export function wireMailbox(h: MailHooks) {
 hooks = h
 $('#mail-locate').onclick = () => {
  const l = current()
  if (l) hooks?.locate(l)
 }
 $('#mail-from').onclick = () => {
  const l = current()
  if (l) hooks?.locate(l)
 }
}

function current(): Letter | null {
 const sim = hooksSim
 if (!sim || !selected) return null
 return sim.letters.find(l => l.id === selected) ?? null
}

// The latest sim is kept here so click handlers can read it without a getSim closure going stale mid-render.
let hooksSim: SimState | null = null

export function paintMailbox(s: SimState) {
 hooksSim = s
 const list = $('#mail-list'), empty = $('#mail-empty'), read = $('#mail-read')
 const letters = [...s.letters].reverse()
 empty.hidden = letters.length > 0
 list.hidden = letters.length === 0
 if (!letters.length) { read.hidden = true; selected = null; list.innerHTML = ''; return }
 if (!selected || !s.letters.some(l => l.id === selected)) selected = (letters.find(l => !l.read) ?? letters[0]).id
 list.innerHTML = letters.map(l => {
  const cur = l.id === selected
  return `<li><button type="button" data-mail="${l.id}" class="${l.read ? '' : 'unread'}"${cur ? ' aria-current="true"' : ''}><span>${l.from}</span><small>${l.body}</small></button></li>`
 }).join('')
 list.querySelectorAll<HTMLButtonElement>('[data-mail]').forEach(b => b.onclick = () => openLetter(s, b.dataset.mail!))
 showRead(s)
}

function showRead(s: SimState) {
 const l = s.letters.find(x => x.id === selected)
 const box = $('#mail-read')
 if (!l) { box.hidden = true; return }
 box.hidden = false
 $('#mail-from').textContent = l.from
 $('#mail-date').textContent = dateLabel(l.day)
 $('#mail-body').textContent = l.body
 if (!l.read) hooks?.read(l.id)
}

function openLetter(s: SimState, id: string) {
 selected = id
 paintMailbox(s)
}

export function openMailbox(s: SimState) {
 // The chip says there is an unread letter, so open on it rather than on the last one read.
 if (s.letters.some(l => !l.read)) selected = null
 paintMailbox(s)
 const dlg = mailDialog()
 if (!dlg.open) dlg.showModal()
}

export function closeMailbox() {
 const dlg = mailDialog()
 if (dlg.open) dlg.close()
}

export function mailboxChip(s: SimState): string {
 if (!s.letters.length) return ''
 const n = unreadLetters(s)
 const label = n ? `✉ ${n} 封未读` : '✉ 信箱'
 const title = n ? `有 ${n} 封还没读的居民来信` : '打开信箱，看看最近的来信'
 const warn = n ? ' warn' : ''
 return `<button type="button" class="chip${warn}" data-alert="mail" title="${title}">${label}</button>`
}
