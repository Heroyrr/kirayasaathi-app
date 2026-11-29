import type { BookingFull, InvoiceRow } from '../../api/types'
import { monthLabel, showDate, toYmd } from '../../utils/dates'

/*
| Builds the rows of the "month-tenant-details" Excel file.
| Pure function: no network, no files. It only reads the bookings and invoices the app already has in memory,
| so the screen can show a preview instantly and the download is just "write the file".
|
| To remove or rename an Excel column, change COLUMNS and the row array in buildTenantDetails (same order).
*/

export type Scope = 'month' | 'all' // month = tenants staying in the chosen month, all = every tenant ever
type Cell = string | number

export const COLUMNS: { header: string; width: number }[] = [
  { header: 'Tenant', width: 22 },
  { header: 'Phone', width: 13 },
  { header: 'Property', width: 22 },
  { header: 'Room', width: 8 },
  { header: 'Created Date', width: 14 },
  { header: 'Move-in Date', width: 14 },
  { header: 'Notice Date', width: 14 },
  { header: 'Move-out Date', width: 14 },
  { header: 'Tenant Balance', width: 15 },
  { header: 'Invoice Rent', width: 13 },
  { header: 'Meter Initial', width: 13 },
  { header: 'Meter Final', width: 12 },
  { header: 'Unit', width: 8 },
  { header: 'Total Electric Amount', width: 21 },
  { header: 'Extra Amount', width: 13 },
  { header: 'Total Amount', width: 13 },
]

const col = (h: string) => COLUMNS.findIndex((c) => c.header === h)

const r2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown) => Number(v) || 0
const dateCell = (v?: string | null) => (v ? showDate(String(v).slice(0, 10)) : '')
const createdCell = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return isNaN(d.getTime()) ? dateCell(iso) : showDate(toYmd(d)) // in the phone's own time zone
}

/** "Room 2" before "Room 10" */
function nat(a: string, b: string) {
  const x = a.match(/\d+|\D+/g) ?? []
  const y = b.match(/\d+|\D+/g) ?? []
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue
    const nx = /^\d/.test(x[i]) && /^\d/.test(y[i])
    if (nx) return Number(x[i]) - Number(y[i])
    return x[i] < y[i] ? -1 : 1
  }
  return x.length - y.length
}

export type TenantDetails = {
  aoa: Cell[][] // header + rows + total row, ready for the Excel writer
  tenants: number
  invoices: number
  billed: number
  paid: number
  due: number
}

export function buildTenantDetails(bookings: BookingFull[], invoices: InvoiceRow[], month: string, scope: Scope): TenantDetails {
  const [y, m] = month.split('-').map(Number)
  const first = `${month}-01`
  const last = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`

  // one pass over the invoices: the month's live (not cancelled) invoices of each booking
  const byBooking = new Map<number, InvoiceRow[]>()
  for (const i of invoices) {
    if (i.cancelled || String(i.period_start).slice(0, 7) !== month) continue
    const l = byBooking.get(i.booking_id)
    if (l) l.push(i)
    else byBooking.set(i.booking_id, [i])
  }

  const stayedInMonth = (b: BookingFull) => {
    const s = String(b.start_date).slice(0, 10)
    const o = b.out_date ? String(b.out_date).slice(0, 10) : null
    return s <= last && (!o || o >= first)
  }
  const list = bookings
    .filter((b) => scope === 'all' || byBooking.has(b.id) || stayedInMonth(b))
    .sort((a, b) =>
      nat(a.property?.name ?? '', b.property?.name ?? '') ||
      nat(a.room?.room_no ?? '', b.room?.room_no ?? '') ||
      nat(a.bed?.label ?? '', b.bed?.label ?? '') ||
      nat(a.tenant?.name ?? '', b.tenant?.name ?? ''))

  const rows: Cell[][] = []
  const sum = { rent: 0, units: 0, elec: 0, extra: 0, total: 0, paid: 0, due: 0, balance: 0 }
  let invCount = 0

  for (const b of list) {
    sum.balance += num(b.balance)
    const head: Cell[] = [
      b.tenant?.name ?? '',
      b.tenant?.phone ?? '',
      b.property?.name ?? '',
      b.room?.room_no ?? '',
      createdCell(b.created_at),
      dateCell(b.start_date),
      dateCell(b.notice_date),
      dateCell(b.out_date),
      r2(num(b.balance)),
    ]
    const invs = (byBooking.get(b.id) ?? []).sort((p, q) => String(p.period_start).localeCompare(String(q.period_start)))
    if (!invs.length) {
      rows.push([...head, ...Array<string>(COLUMNS.length - head.length).fill('')]) // no invoice this month: blank invoice columns
      continue
    }
    for (const i of invs) {
      const rent = num(i.rent)
      const elec = num(i.electricity)
      const total = num(i.total)
      const paid = Math.min(num(i.paid), total)
      const due = Math.max(total - num(i.paid), 0)
      const hasMeter = i.start_reading != null && i.end_reading != null
      const units = hasMeter ? r2(Math.max(num(i.end_reading) - num(i.start_reading), 0)) : ''
      const extra = r2(total - rent - elec) // total = rent + electricity + extras, so extras are what is left
      rows.push([
        ...head,
        r2(rent),
        i.start_reading != null ? num(i.start_reading) : '',
        i.end_reading != null ? num(i.end_reading) : '',
        units,
        r2(elec),
        extra,
        r2(total),
      ])
      invCount++
      sum.rent += rent; sum.elec += elec; sum.extra += extra; sum.total += total; sum.paid += paid; sum.due += due
      if (units !== '') sum.units += units
    }
  }

  const aoa: Cell[][] = [COLUMNS.map((c) => c.header), ...rows]
  if (rows.length) {
    const t: Cell[] = COLUMNS.map(() => '')
    t[0] = 'TOTAL'
    t[col('Tenant Balance')] = r2(sum.balance)
    t[col('Invoice Rent')] = r2(sum.rent)
    t[col('Unit')] = r2(sum.units)
    t[col('Total Electric Amount')] = r2(sum.elec)
    t[col('Extra Amount')] = r2(sum.extra)
    t[col('Total Amount')] = r2(sum.total)
    aoa.push(t)
  }
  return { aoa, tenants: list.length, invoices: invCount, billed: sum.total, paid: sum.paid, due: sum.due }
}

/** "2026-11" -> "Nov-2026-tenant-details.xlsx" */
export const tenantDetailsFileName = (month: string) => `${monthLabel(month).replace(' ', '-')}-tenant-details.xlsx`
