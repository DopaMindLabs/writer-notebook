import type { Change, Stroke } from './ink.ts'

// One ordered transaction per edit. Panning and undo never rewrite the whole page.
export function openNotebook(): Promise<{ db: IDBDatabase; strokes: Stroke[] }> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('writer-notebook', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('ink', { keyPath: 'id' })
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('Close other notebook tabs and reload'))
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => db.close()
      const read = db.transaction('ink').objectStore('ink').getAll()
      read.onsuccess = () => resolve({ db, strokes: read.result })
      read.onerror = () => reject(read.error)
    }
  })
}
export function save(db: IDBDatabase, change: Change): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('ink', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    const ink = tx.objectStore('ink')
    for (const s of change.remove) ink.delete(s.id)
    for (const s of change.add) ink.put(s)
    // All requests are queued. Begin the commit now, including on pagehide.
    tx.commit?.()
  })
}
