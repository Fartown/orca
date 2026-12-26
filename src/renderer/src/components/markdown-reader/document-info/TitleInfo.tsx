import { useReaderDocument } from '../reader-document'
import { useReaderSnapshot } from '../reader-session'
import { DocumentInfo } from './DocumentInfo'
import { titleLine } from './title-line'

/** After a first-level heading: the line about the document, when that heading is its title. */
export function TitleInfo({ line }: { line: number | undefined }): React.JSX.Element | null {
  const reader = useReaderDocument()
  const isLong = useReaderSnapshot(({ view }) => view?.isLong ?? false)
  return reader && line !== undefined && !isLong && titleLine(reader.content) === line ? (
    <DocumentInfo />
  ) : null
}
