import { basename } from 'node:path'
import { minify } from 'vite'

// Compact the compiled ESM before content hashing. Catalog data and binary assets stay byte-exact.
export async function minimizeMobileWebScripts(files, catalogOutputs) {
  return Promise.all(
    files.map(async (file) => {
      if (!file.path.endsWith('.js') || catalogOutputs.has(basename(file.path))) {
        return file
      }
      const { code, errors } = await minify(
        file.path,
        Buffer.from(file.contents).toString('utf8'),
        {
          module: true,
          compress: { target: 'es2022', dropDebugger: false },
          codegen: { legalComments: 'inline' }
        }
      )
      if (errors.length > 0) {
        throw new Error(
          `[minimize-mobile-web-scripts] ${file.path}: ${errors.map((error) => error.message).join(', ')}`
        )
      }
      const contents = Buffer.from(code)
      return contents.byteLength < file.contents.byteLength ? { path: file.path, contents } : file
    })
  )
}
