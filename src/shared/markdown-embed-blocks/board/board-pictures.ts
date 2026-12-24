import { parseSvgSource } from '../svg-embed-source'

/** A tinted tile with a crossed-out picture in its middle, whatever size it is given. */
const MISSING_PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#8f959e" fill-opacity=".16"/><svg x="50%" y="50%" overflow="visible"><g transform="translate(-12 -12)" fill="none" stroke="#8f959e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 2 20 20M10.41 10.41a2 2 0 1 1-2.83-2.83M13.5 13.5 6 21M18 12l3 3M3.59 3.59A1.99 1.99 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.55 0 1.052-.22 1.41-.59M21 15V5a2 2 0 0 0-2-2H9"/></g></svg></svg>'
)}`

/** Left alone, a browser stretches its broken-image sign over the picture's whole place. */
export function markMissingPictures(root: SVGSVGElement): void {
  root.addEventListener(
    'error',
    ({ target }) => {
      if (target instanceof SVGImageElement && target.getAttribute('href') !== MISSING_PICTURE) {
        target.setAttribute('href', MISSING_PICTURE)
      }
    },
    true
  )
}

const dataUriOf = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

/** Brings the file at an address. */
export type BringPicture = (address: string) => Promise<Blob>

const bringHere: BringPicture = async (address) => (await fetch(address)).blob()

async function pictureAsData(address: string, bring: BringPicture): Promise<string> {
  try {
    const picture = new Image()
    picture.src = await dataUriOf(await bring(address))
    // A page that says there is no such picture is not one.
    await picture.decode()
    return picture.src
  } catch {
    // Some servers show a picture on a page and still do not hand it over.
    return MISSING_PICTURE
  }
}

const addressOf = (picture: Element): string =>
  picture.getAttribute('href') ?? picture.getAttribute('xlink:href') ?? ''

const picturesFromElsewhere = (drawing: Element): Element[] =>
  Array.from(drawing.querySelectorAll('image')).filter(
    (picture) => !/^(?:data:|#|$)/i.test(addressOf(picture))
  )

/** A drawing used as a picture loads nothing itself, so what it shows from elsewhere goes into it. */
export async function embedPictures(drawing: Element, bring = bringHere): Promise<void> {
  await Promise.all(
    picturesFromElsewhere(drawing).map(async (picture) =>
      picture.setAttribute('href', await pictureAsData(addressOf(picture), bring))
    )
  )
}

/** `embedPictures` for markup, which stays as it is when it shows nothing from elsewhere. */
export async function withPictures(markup: string, bring: BringPicture): Promise<string> {
  const drawing = parseSvgSource(markup)?.root
  if (!drawing || picturesFromElsewhere(drawing).length === 0) {
    return markup
  }
  await embedPictures(drawing, bring)
  return new XMLSerializer().serializeToString(drawing)
}
