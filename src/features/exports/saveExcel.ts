import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { COLUMNS, tenantDetailsFileName } from './tenantDetails'
import { monthLabel } from '../../utils/dates'

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/**
 * Writes the rows to a real .xlsx file and opens the phone's share sheet
 * (Save to Files / Drive, WhatsApp, Gmail, or open directly in Excel).
 * The Excel library is loaded only here, so it does not slow down the app start.
 */
export async function shareTenantDetails(aoa: (string | number)[][], month: string): Promise<'shared' | 'unavailable'> {
  if (!(await Sharing.isAvailableAsync())) return 'unavailable'

  const XLSX = await import('xlsx')
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = COLUMNS.map((c) => ({ wch: c.width }))
  const dataRows = aoa.length - 2 // header + total row are not part of the filter
  if (dataRows > 0) {
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: dataRows, c: COLUMNS.length - 1 } }) }
  }
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, monthLabel(month))
  const base64: string = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' })

  const file = new File(Paths.cache, tenantDetailsFileName(month))
  if (file.exists) file.delete()
  file.create()
  file.write(base64, { encoding: 'base64' })

  await Sharing.shareAsync(file.uri, {
    mimeType: XLSX_MIME,
    UTI: 'org.openxmlformats.spreadsheetml.sheet',
    dialogTitle: tenantDetailsFileName(month),
  })
  return 'shared'
}
