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

async function pictureAsData(address: string): Promise<string> {
  try {
    return await dataUriOf(await (await fetch(address)).blob())
  } catch {
    // Some servers show a picture on a page and still do not hand it over.
    return MISSING_PICTURE
  }
}

/** A drawing used as a picture loads nothing itself, so what it shows from elsewhere goes into it. */
export async function embedPictures(drawing: Element): Promise<void> {
  await Promise.all(
    Array.from(drawing.querySelectorAll('image'), async (picture) => {
      const address = picture.getAttribute('href') ?? picture.getAttribute('xlink:href') ?? ''
      if (!/^(?:data:|#|$)/i.test(address)) {
        picture.setAttribute('href', await pictureAsData(address))
      }
    })
  )
}
