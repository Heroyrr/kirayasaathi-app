import React, { useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AntDesign } from '@expo/vector-icons'
import { useSettings } from '../../settings/SettingsProvider'
import { useAuth } from '../../auth/AuthProvider'
import { Logo } from '../../ui/Logo'
import { HeaderTools } from '../../ui/Screen'
import { T } from '../../ui/AppText'
import { Button } from '../../ui/Button'
import { TextField } from '../../ui/TextField'

// Two ways in:
//  - email + password: only for accounts the admin made in Supabase (partner staff, admin ...). Nobody signs up here.
//  - Continue with Google: this is how every new owner joins. A new owner gets a profile and the free plan (30-day trial) automatically.
// The old phone + OTP login is kept in /later/login-otp.tsx for when SMS login is added.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export default function Login() {
  const { t, colors, errText } = useSettings()
  const { signInWithGoogle, signInWithEmail } = useAuth()
  const insets = useSafeAreaInsets()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [googleBusy, setGoogleBusy] = useState(false)
  const [error, setError] = useState('')

  const emailErr = !EMAIL_RE.test(email.trim()) ? t('errEmail') : ''
  const passErr = password.length === 0 ? t('errPass') : ''
  const anyBusy = busy || googleBusy

  async function submit() {
    if (emailErr || passErr) { setTried(true); return }
    setBusy(true)
    setError('')
    try {
      await signInWithEmail(email.trim(), password)
      // the app moves to the tabs by itself when the login is saved
    } catch (e) {
      setError(errText(e))
      setBusy(false)
    }
  }

  async function google() {
    setGoogleBusy(true)
    setError('')
    try {
      await signInWithGoogle()
    } catch (e) {
      if ((e as { code?: string })?.code !== 'GOOGLE_CANCELLED') setError(errText(e))
      setGoogleBusy(false)
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.hd }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 46 }}>
          <View style={{ alignItems: 'flex-end' }}>
            <HeaderTools />
          </View>
          <View style={{ alignItems: 'center', marginTop: 18 }}>
            <Logo size={84} />
            <T w="bold" size={26} color="#fff" style={{ marginTop: 12 }}>{t('appN')}</T>
            <T size={14} color="rgba(255,255,255,0.8)" style={{ textAlign: 'center', marginTop: 2 }}>{t('tag')}</T>
          </View>
        </View>

        <View style={{ flex: 1, marginTop: -22, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: colors.bg, padding: 20, paddingBottom: insets.bottom + 20 }}>
          <T w="bold" size={17} style={{ marginBottom: 14 }}>{t('welcomeL')}</T>

          <TextField
            label={t('emailL')}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            error={tried ? emailErr : ''}
          />
          <TextField
            label={t('passL')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPw}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="current-password"
            textContentType="password"
            onSubmitEditing={anyBusy ? undefined : submit}
            error={tried ? passErr : ''}
            right={
              <Pressable onPress={() => setShowPw((v) => !v)} hitSlop={8}>
                <T w="semibold" size={12.5} color={colors.pri}>{showPw ? t('hidePw') : t('showPw')}</T>
              </Pressable>
            }
          />
          <Button title={t('loginBtn')} onPress={submit} loading={busy} disabled={googleBusy} />
          {error ? <T size={13} color={colors.red} style={{ marginTop: 12, textAlign: 'center' }}>{error}</T> : null}
          <T size={12.5} color={colors.muted} style={{ textAlign: 'center', marginTop: 12 }}>{t('forgotPw')}</T>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 18 }}>
            <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
            <T size={12.5} color={colors.muted}>{t('orL')}</T>
            <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
          </View>

          <Pressable
            onPress={anyBusy ? undefined : google}
            accessibilityRole="button"
            style={({ pressed }) => ({
              height: 50, borderRadius: 12, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.card,
              flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
              opacity: anyBusy ? 0.6 : pressed ? 0.85 : 1,
            })}
          >
            {googleBusy ? <ActivityIndicator color={colors.pri} /> : <AntDesign name="google" size={20} color="#DB4437" />}
            <T w="semibold" size={15}>{t('googleBtn')}</T>
          </Pressable>
          <T size={12.5} color={colors.muted} style={{ textAlign: 'center', marginTop: 10 }}>{t('googleNote')}</T>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
