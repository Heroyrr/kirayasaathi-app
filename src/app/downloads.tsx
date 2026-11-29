import React, { useMemo, useState } from 'react'
import { View } from 'react-native'
import { Feather } from '@expo/vector-icons'
import { useSettings } from '../settings/SettingsProvider'
import { useAction } from '../hooks/useAction'
import { useGetBookingsQuery } from '../store/api/bookings'
import { useGetInvoicesQuery } from '../store/api/invoices'
import { buildTenantDetails, tenantDetailsFileName, type Scope } from '../features/exports/tenantDetails'
import { shareTenantDetails } from '../features/exports/saveExcel'
import { Alert } from '../ui/AppAlert'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { EmptyState } from '../ui/EmptyState'
import { Loader } from '../ui/Loader'
import { MonthPicker } from '../ui/MonthPicker'
import { Screen } from '../ui/Screen'
import { Segmented } from '../ui/Segmented'
import { StatTile } from '../ui/StatTile'
import { T } from '../ui/AppText'
import { currentMonth, shiftMonth } from '../utils/dates'
import { inr } from '../utils/format'

/** More > Download Excel: pick a month, get "Nov-2026-tenant-details.xlsx" with every tenant and that month's invoice */
export default function Downloads() {
  const { t, colors, errText } = useSettings()
  const [month, setMonth] = useState(currentMonth())
  const [scope, setScope] = useState<Scope>('month')
  const { busy, run } = useAction()
  const maxMonth = shiftMonth(currentMonth(), 2) // same limit as the Invoices tab

  // the same two lists the Invoices and Tenants screens already use, so they usually come straight from the cache
  const bk = useGetBookingsQuery()
  const inv = useGetInvoicesQuery()
  const loading = bk.isLoading || inv.isLoading
  const error = bk.error ?? inv.error
  const refresh = () => { bk.refetch(); inv.refetch() }

  const built = useMemo(
    () => (bk.data && inv.data ? buildTenantDetails(bk.data, inv.data, month, scope) : null),
    [bk.data, inv.data, month, scope],
  )

  const download = async () => {
    if (!built) return
    const r = await run(() => shareTenantDetails(built.aoa, month))
    if (r.ok && r.data === 'unavailable') Alert.alert(t('error'), t('dlNoShare'), undefined, { tone: 'error' })
  }

  return (
    <Screen title={t('m9')} back refreshing={(bk.isFetching || inv.isFetching) && !loading} onRefresh={refresh}>
      <Card>
        <T size={13.5} color={colors.muted}>{t('dlIntro')}</T>
      </Card>

      <MonthPicker label={t('dlMonth')} value={month} onChange={(ym) => { if (ym <= maxMonth) setMonth(ym) }} />

      <T w="medium" size={12.5} color={colors.muted} style={{ marginBottom: 6 }}>{t('dlWho')}</T>
      <View style={{ marginBottom: 14 }}>
        <Segmented<Scope>
          value={scope}
          onChange={setScope}
          options={[{ v: 'month', label: t('dlWhoMonth') }, { v: 'all', label: t('dlWhoAll') }]}
        />
      </View>

      {loading ? (
        <Loader label={t('loading')} />
      ) : error ? (
        <Card style={{ gap: 10 }}>
          <T color={colors.red}>{errText(error)}</T>
          <Button title={t('retry')} variant="ghost" onPress={refresh} />
        </Card>
      ) : built && built.tenants === 0 ? (
        <EmptyState icon="file-excel-outline" title={t('dlEmpty')} />
      ) : built ? (
        <>
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Feather name="file-text" size={20} color={colors.pri} />
              <View style={{ flex: 1 }}>
                <T w="semibold" size={14} numberOfLines={1}>{tenantDetailsFileName(month)}</T>
                <T size={12.5} color={colors.muted}>{t('dlCount', { a: built.tenants, b: built.invoices })}</T>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <StatTile compact tone="grey" label={t('billed')} value={inr(built.billed)} />
              <StatTile compact tone="green" label={t('collectedL')} value={inr(built.paid)} />
              <StatTile compact tone="red" label={t('pendingL')} value={inr(built.due)} />
            </View>
          </Card>
          <Button title={t('dlBtn')} loading={busy} onPress={download} />
          <T size={12} color={colors.muted} style={{ marginTop: 12 }}>{t('dlNote')}</T>
        </>
      ) : null}
    </Screen>
  )
}
