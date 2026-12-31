import type { Edit, Item } from '@dopamindlabs/drawing-engine'

// A separate local document. Never open or upgrade a previous notebook.
export async function openBoard() {
  const db = await new Promise<IDBDatabase>((ok, fail) => {
    const request = indexedDB.open('writer-board-webgl', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('objects', { keyPath: 'id' })
    request.onerror = () => fail(request.error)
    request.onblocked = () => fail(Error('Storage blocked'))
    request.onsuccess = () => ok(request.result)
  })
  db.onversionchange = () => db.close()
  const items = await new Promise<Item[]>((ok, fail) => {
    const read = db.transaction('objects').objectStore('objects').getAll()
    read.onsuccess = () => ok(read.result)
    read.onerror = () => fail(read.error)
  })
  return {
    items,
    save: (edit: Edit) =>
      new Promise<void>((ok, fail) => {
        const tx = db.transaction('objects', 'readwrite')
        tx.oncomplete = () => ok()
        tx.onabort = () => fail(tx.error)
        const objects = tx.objectStore('objects')
        tx.onerror = (event) => fail((event.target as IDBRequest).error)
        try {
          for (const item of edit.before) objects.delete(item.id)
          for (const item of edit.after) objects.put(item)
        } catch (error) {
          // A synchronous clone failure must also roll back earlier deletes.
          tx.abort()
          fail(error)
        }
      }),
  }
}
