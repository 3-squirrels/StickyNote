// Older system WebKit builds predate these APIs. Keep note, planner and
// per-window editor IDs in the same string format across desktop versions.
if (!Object.hasOwn) {
  Object.defineProperty(Object, 'hasOwn', {
    configurable:true, writable:true,
    value:(object,key) => Object.prototype.hasOwnProperty.call(object,key)
  })
}
if (!crypto.randomUUID) {
  crypto.randomUUID = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    bytes[6] = (bytes[6] & 15) | 64
    bytes[8] = (bytes[8] & 63) | 128
    return Array.from(bytes,(byte,index) =>
      ([4,6,8,10].includes(index) ? '-' : '') + byte.toString(16).padStart(2,'0')
    ).join('')
  }
}
