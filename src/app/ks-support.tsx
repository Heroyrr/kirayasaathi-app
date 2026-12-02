import React, { useState } from 'react'
import { Linking, Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import { api } from '../api/client'
import { useAuth } from '../auth/AuthProvider'
import { useAction } from '../hooks/useAction'
import { useSettings } from '../settings/SettingsProvider'
import { Alert } from '../ui/AppAlert'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Screen } from '../ui/Screen'
import { T } from '../ui/AppText'
import { TextField } from '../ui/TextField'
import { cleanPhone } from '../utils/format'
import { SUPPORT_WHATSAPP } from '../utils/plans'

// More > KirayaSaathi Support: the owner sends name, number and request to the KirayaSaathi team (saved in support_requests),
// or opens WhatsApp with the same details already typed.
export default function KirayaSaathiSupport() {
  const { t, colors } = useSettings()
  const { user } = useAuth()
  const router = useRouter()
  const { busy, run } = useAction()

  const [name, setName] = useState(user?.name ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [request, setRequest] = useState('')
  const [tried, setTried] = useState(false)

  const digits = cleanPhone(phone)
  const nameErr = name.trim().length < 2 ? t('errKsName') : ''
  const phoneErr = !/^[6-9]\d{9}$/.test(digits) ? t('errKsPhone') : ''
  const reqErr = request.trim().length < 3 ? t('errKsReq') : ''

  async function submit() {
    if (nameErr || phoneErr || reqErr) { setTried(true); return }
    const r = await run(() => api('/support-requests', { method: 'POST', body: { name: name.trim(), phone: digits, request: request.trim() } }))
    if (!r.ok) return
    setRequest('')
    setTried(false)
    Alert.alert(t('ksSent'), t('ksSentB'), [{ text: t('ok'), onPress: () => router.back() }], { tone: 'success', icon: 'check-circle' })
  }

  // opens WhatsApp with whatever is already typed in the form
  function whatsapp() {
    if (!SUPPORT_WHATSAPP) {
      Alert.alert(t('ksSupport'), t('planNoNum'), undefined, { tone: 'info', icon: 'message-circle' })
      return
    }
    const lines = [t('ksWaHi')]
    if (name.trim()) lines.push(`${t('yname')}: ${name.trim()}`)
    if (digits) lines.push(`${t('mobN')}: ${digits}`)
    if (request.trim()) lines.push(`${t('ksReq')}: ${request.trim()}`)
    lines.push('', t('ksWaFrom'))
    Linking.openURL(`https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(lines.join('\n'))}`).catch(() => {
      Alert.alert(t('error'), t('planNoNum'), undefined, { tone: 'error' })
    })
  }

  return (
    <Screen title={t('ksSupport')} back>
      <T size={13.5} color={colors.muted} style={{ marginBottom: 12 }}>{t('ksSupportH')}</T>
      <Card>
        <TextField label={t('yname')} value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" error={tried ? nameErr : ''} />
        <TextField
          label={t('mobN')}
          prefix="+91"
          value={phone}
          onChangeText={(v) => setPhone(cleanPhone(v))}
          keyboardType="number-pad"
          maxLength={10}
          autoComplete="tel"
          error={tried ? phoneErr : ''}
        />
        <TextField label={t('ksReq')} value={request} onChangeText={setRequest} placeholder={t('ksReqPh')} multiline maxLength={1000} error={tried ? reqErr : ''} />
      </Card>
      <Button title={t('submitL')} onPress={submit} loading={busy} />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 18 }}>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
        <T size={12.5} color={colors.muted}>{t('orL')}</T>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
      </View>

      <Pressable
        onPress={whatsapp}
        accessibilityRole="button"
        style={({ pressed }) => ({
          height: 50, borderRadius: 12, backgroundColor: '#25D366', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <MaterialCommunityIcons name="whatsapp" size={22} color="#fff" />
        <T w="semibold" size={15} color="#fff">{t('ksWa')}</T>
      </Pressable>
      <T size={12.5} color={colors.muted} style={{ textAlign: 'center', marginTop: 8 }}>{t('ksWaNote')}</T>
    </Screen>
  )
}
