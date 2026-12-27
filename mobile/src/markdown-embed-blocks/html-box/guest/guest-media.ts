/** Films and sounds: the frame may load neither. The app plays those with buttons, and this the page's own sounds. */
export const GUEST_MEDIA = String.raw`// —— Films, and sounds with buttons. The app plays them over the whole screen.
const sourceOf = (media) => given.get(media) || media.getAttribute('src') || media.querySelector('source[src]')?.getAttribute('src') || ''
const nameOf = (media) => {
  const said = media.title || media.getAttribute('aria-label')
  const address = webAddress(sourceOf(media))
  if (said || !address) return said || ''
  const { pathname, host } = new URL(address)
  try { return decodeURIComponent(pathname.split('/').pop()) || host } catch (_) { return host }
}
const playInApp = async (media) => {
  const url = webAddress(sourceOf(media)), own = url ? null : ownFile(sourceOf(media))
  if (!url && !own) return lack('other')
  const kind = media instanceof HTMLVideoElement ? 'video' : 'audio'
  tell('play', { media: kind, name: nameOf(media), url, type: own ? own.type : '', body: own ? await own.arrayBuffer() : null })
}
const adoptMedia = (media) => {
  if (!sourceOf(media) || media.srcObject) return
  waiting.add(media)
  const isFilm = media instanceof HTMLVideoElement
  const poster = webAddress(media.getAttribute('poster'))
  // A film behind the text and a sound without buttons take no card.
  const isScenery = isFilm ? media.autoplay && (media.muted || media.defaultMuted) && !media.controls : !media.controls
  const card = isScenery ? null : standIn(media, ['\u25b6\ufe0e ' + (isFilm ? PHONE.words.film : PHONE.words.sound), nameOf(media)], () => playInApp(media))
  if (poster) copyOf(poster).then((url) => {
    if (!card) return media.setAttribute('poster', url)
    card.style.aspectRatio = '16 / 9'
    card.style.color = '#fff'
    card.style.background = 'linear-gradient(rgba(0,0,0,.4),rgba(0,0,0,.4)),url("' + url + '") center/cover'
  }, () => {})
}
// An address of a file the page made itself counts too; one of a stream does not.
addressed(HTMLMediaElement, 'src', (media, source) => {
  given.set(media, source)
  if (media instanceof HTMLAudioElement) startOver(media)
  if (media.isConnected) adoptMedia(media)
  return true
}, (value) => webAddress(value) || (/^data:/i.test(value) || made.has(String(value)) ? String(value) : null))
const { play, pause, load } = HTMLMediaElement.prototype
HTMLMediaElement.prototype.play = function () {
  if (this.srcObject || !sourceOf(this)) return play.call(this)
  if (this instanceof HTMLAudioElement && !this.controls) return playSound(this)
  if (navigator.userActivation?.isActive === false) return play.call(this)
  playInApp(this)
  return Promise.resolve()
}

// —— A page that is put away is silent, whatever in it makes the sound, and goes on when it is back.
const speakers = new Set(), hushed = new Set()
const { suspend: hush, resume: wake } = AudioContext.prototype
const hushOne = (speaker) => {
  if (speaker.state !== 'running') return
  hushed.add(speaker)
  hush.call(speaker).catch(() => {})
}
window.AudioContext = new Proxy(AudioContext, {
  construct(native, args, made) {
    const speaker = Reflect.construct(native, args, made)
    speakers.add(speaker)
    speaker.addEventListener('statechange', () => {
      if (speaker.state === 'closed') speakers.delete(speaker)
      else if (document.hidden) hushOne(speaker)
    })
    return speaker
  }
})
AudioContext.prototype.resume = function () {
  if (!document.hidden || this.state === 'closed') return wake.call(this)
  hushed.add(this)
  return Promise.resolve()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return speakers.forEach(hushOne)
  hushed.forEach((speaker) => wake.call(speaker).catch(() => {}))
  hushed.clear()
})

// —— Sounds of the page's own, without buttons: decoded here, and played by the frame itself.
let speaker = null
const sounds = new WeakMap(), decoded = new Map()
const say = (audio, ...names) => names.forEach((name) => audio.dispatchEvent(new Event(name)))
const loudness = (audio) => (audio.muted ? 0 : audio.volume)
const soundOf = (audio) => {
  let sound = sounds.get(audio)
  if (!sound) {
    sounds.set(audio, sound = { at: 0, since: 0, length: NaN, node: null, gain: null, clock: 0, wanted: false, ended: false })
    audio.addEventListener('volumechange', () => { if (sound.gain) sound.gain.gain.value = loudness(audio) })
  }
  return sound
}
const decodeSound = (source) => {
  const address = webAddress(source)
  if (!decoded.has(source)) {
    speaker = speaker || new AudioContext()
    const file = address
      ? relay(address, 'file').then(({ status, body }) => { if (status >= 400) throw new TypeError('Failed to fetch'); return body.slice().buffer })
      : ownFile(source).arrayBuffer()
    const sound = file.then((bytes) => speaker.decodeAudioData(bytes))
    decoded.set(source, sound)
    // A decoded song takes a hundred megabytes: only short ones stay for the next time.
    sound.then(({ duration }) => { if (duration > 30) decoded.delete(source) }, () => decoded.delete(source))
  }
  return decoded.get(source)
}
const bringSound = async (audio) => {
  const buffer = await decodeSound(sourceOf(audio)), sound = soundOf(audio)
  if (sound.length !== buffer.duration) {
    sound.length = buffer.duration
    say(audio, 'loadedmetadata', 'durationchange', 'loadeddata', 'canplay', 'canplaythrough')
  }
  return buffer
}
const placeIn = (sound) => {
  if (!sound.node) return sound.at
  const at = (speaker.currentTime - sound.since) * sound.node.playbackRate.value
  return sound.node.loop ? at % sound.length : Math.min(at, sound.length)
}
const halt = (sound) => {
  sound.at = placeIn(sound)
  const { node } = sound
  sound.node = null
  sound.wanted = false
  clearInterval(sound.clock)
  if (node) node.stop()
}
const playSound = async (audio) => {
  const sound = soundOf(audio)
  if (sound.wanted) return
  sound.wanted = true
  sound.ended = false
  // While the reader's touch still counts.
  speaker = speaker || new AudioContext()
  speaker.resume()
  say(audio, 'play')
  const source = sourceOf(audio)
  let buffer
  try { buffer = await bringSound(audio) } catch (error) {
    sound.wanted = false
    lack(error instanceof TypeError ? 'sound' : 'codec')
    throw new DOMException('Failed to load because no supported source was found.', 'NotSupportedError')
  }
  if (!sound.wanted || sourceOf(audio) !== source) throw new DOMException('The play() request was interrupted.', 'AbortError')
  if (sound.node) return
  const node = speaker.createBufferSource(), from = sound.at < buffer.duration ? sound.at : 0
  node.buffer = buffer
  node.loop = audio.loop
  node.playbackRate.value = audio.playbackRate
  sound.gain = speaker.createGain()
  sound.gain.gain.value = loudness(audio)
  node.connect(sound.gain).connect(speaker.destination)
  node.start(0, from)
  sound.node = node
  sound.since = speaker.currentTime - from / audio.playbackRate
  sound.clock = setInterval(say, 250, audio, 'timeupdate')
  node.onended = () => {
    if (sound.node !== node) return
    halt(sound)
    sound.at = sound.length
    sound.ended = true
    say(audio, 'timeupdate', 'pause', 'ended')
  }
  say(audio, 'playing')
}
HTMLAudioElement.prototype.pause = function () {
  const sound = sounds.get(this)
  if (!sound) return pause.call(this)
  if (!sound.wanted) return
  halt(sound)
  say(this, 'pause')
}
// With another address, or told to: what it played before is gone. Whether it has buttons shows only later.
const startOver = (audio) => {
  const sound = sounds.get(audio)
  if (sound) { halt(sound); Object.assign(sound, { at: 0, length: NaN, ended: false }) }
  queueMicrotask(() => {
    if (!audio.controls && audio.preload !== 'none') bringSound(audio).catch(() => say(audio, 'error'))
  })
}
HTMLAudioElement.prototype.load = function () {
  if (this.controls || this.srcObject || !sourceOf(this)) load.call(this)
  else startOver(this)
}
const heard = (name, get, set) => {
  const native = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, name)
  define(HTMLAudioElement.prototype, name,
    function () { const sound = sounds.get(this); return sound ? get(sound) : native.get.call(this) },
    function (value) { const sound = sounds.get(this); if (sound && set) set(this, sound, value); else if (native.set) native.set.call(this, value) })
}
heard('paused', (sound) => !sound.wanted)
heard('ended', (sound) => sound.ended)
heard('duration', (sound) => sound.length)
heard('readyState', (sound) => (sound.length ? 4 : 0))
heard('currentTime', placeIn, (audio, sound, value) => {
  const plays = sound.wanted
  halt(sound)
  sound.at = Math.max(0, Number(value) || 0)
  sound.ended = false
  say(audio, 'seeking', 'seeked', 'timeupdate')
  if (plays) playSound(audio).catch(() => {})
})
const NativeAudio = window.Audio
window.Audio = function (source) {
  const audio = new NativeAudio()
  if (source !== undefined) audio.src = source
  return audio
}
window.Audio.prototype = NativeAudio.prototype
`
