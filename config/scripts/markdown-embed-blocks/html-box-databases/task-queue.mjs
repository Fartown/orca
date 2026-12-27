// Stands in for the library's own scheduling: one task per message, so a page at rest, whose timers
// stand still, still finishes a transaction, and Safari does not wait 4 ms between two requests.
const waiting = []
const channel = new MessageChannel()
channel.port1.onmessage = () => waiting.shift()()

export function queueTask(run) {
  waiting.push(run)
  channel.port2.postMessage(null)
}
