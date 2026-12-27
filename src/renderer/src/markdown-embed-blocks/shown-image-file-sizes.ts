import { BoundedMap } from '../../../shared/collections/bounded-map'

/** As many as the images Orca keeps loaded at once. */
const fileSizes = new BoundedMap<string, number>({ maxEntries: 48 })

/** Keeps how large the file was that an image was made of, under the address the image is shown by. */
export function rememberImageFile(address: string, file: Blob, shown: Blob): void {
  if (file !== shown) {
    fileSizes.set(address, file.size)
  }
}

/** The size of the file behind a shown image, where the two differ. */
export const imageFileSize = (address: string | undefined): number | undefined =>
  address === undefined ? undefined : fileSizes.get(address)
