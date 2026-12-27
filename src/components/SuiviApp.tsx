import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import * as Calendar from 'expo-calendar';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { journalPdfHtml } from './journalPdf';
import { journalXlsx } from './journalXlsx';
import { appointmentIcs, appointmentTimes } from './appointmentCalendar';
import { downloadWebFile, openPrintableJournal } from './webDownload';
import { apiRequest, apiUrl, registerWorker, vapidKeyBytes } from './cloudApi';

type Symptom = 'Conjonctivite' | 'Rhinite' | 'Toux' | 'Asthme' | 'Toux / asthme';
type Day = { prise?: 'faite' | 'oubliée'; symptomatique?: boolean; symptomes: Symptom[]; note: string; rdvHeure: string; rdvMedecin: string };
type Profile = { nom: string; allergene: string; dose: string; heure: string; medecin: string; telephone?: string; email?: string; adresse?: string; rappelActif?: boolean; rappelMinutes?: number; timezone?: string };
type Data = { profile: Profile; jours: Record<string, Day> };
const emptyDay: Day = { symptomes: [], note: '', rdvHeure: '', rdvMedecin: '' };
const initial: Data = { profile: { nom: '', allergene: '', dose: '', heure: '', medecin: '', telephone: '', email: '', adresse: '', rappelActif: false, rappelMinutes: 60, timezone: 'Europe/Paris' }, jours: {} };
const symptoms: Symptom[] = ['Conjonctivite', 'Rhinite', 'Toux', 'Asthme'];
const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const navy = '#19304D', blue = '#1479A8', green = '#16866F', coral = '#E77B70', muted = '#607183';
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateOf = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const labelOf = (key: string) => { const d = dateOf(key); return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`; };
const draftKey = (name: string) => `suivi-allergies-brouillon:${name}`;

function Field({ label, value, change, hint, multi = false }: { label: string; value: string; change: (v: string) => void; hint?: string; multi?: boolean }) {
  return <View style={s.field}><Text style={s.label}>{label}</Text><TextInput style={[s.input, multi && s.multi]} value={value} onChangeText={change} placeholder={hint} placeholderTextColor="#8A98A4" multiline={multi} textAlignVertical={multi ? 'top' : 'center'} /></View>;
}
function Choice({ text, active, press, color = blue }: { text: string; active: boolean; press: () => void; color?: string }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={press} style={[s.choice, active && { backgroundColor: color, borderColor: color }]}><Text style={[s.choiceText, active && { color: '#FFF' }]}>{text}</Text></Pressable>;
}

export default function App() {
  const [data, setData] = useState<Data>(initial);
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [registrationCode, setRegistrationCode] = useState('');
  const [registering, setRegistering] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [vapidPublicKey, setVapidPublicKey] = useState('');
  const [registrationEnabled, setRegistrationEnabled] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [calendarLink, setCalendarLink] = useState('');
  const [recoverableDraft, setRecoverableDraft] = useState<Data | null>(null);
  const versionRef = useRef(0);
  const lastSavedRef = useRef('');
  const savingRef = useRef(false);
  const pendingRef = useRef<Data | null>(null);
  const currentDataRef = useRef(data);
  currentDataRef.current = data;
  const flushCloud = useCallback(async () => {
    if (savingRef.current || !pendingRef.current || !signedIn) return;
    savingRef.current = true;
    const snapshot = pendingRef.current;
    pendingRef.current = null;
    try {
      const result = await apiRequest<{ version: number }>('/data', 'PUT', { data: snapshot, version: versionRef.current });
      versionRef.current = result.version;
      lastSavedRef.current = JSON.stringify(snapshot);
      if (JSON.stringify(currentDataRef.current) === lastSavedRef.current) void AsyncStorage.removeItem(draftKey(username));
      setSyncMessage('Journal synchronisé.');
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : 'Enregistrement impossible');
      pendingRef.current = null;
    } finally {
      savingRef.current = false;
      if (pendingRef.current) void flushCloud();
    }
  }, [signedIn, username]);
  const [exporting, setExporting] = useState(false);
  const [selected, setSelected] = useState(keyOf(new Date()));
  const [month, setMonth] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const tab = tabParam === 'journal' || tabParam === 'traitement' ? tabParam : 'calendrier';
  const setTab = (next: 'calendrier' | 'journal' | 'traitement') => router.setParams({ tab: next });
  useEffect(() => {
    if (Platform.OS === 'web' && apiUrl) {
      apiRequest<{ vapidPublicKey: string; registrationEnabled: boolean }>('/config').then(result => { setVapidPublicKey(result.vapidPublicKey); setRegistrationEnabled(result.registrationEnabled); }).catch(() => setSyncMessage('Serveur inaccessible.'));
      void loadCloud();
      return;
    }
    AsyncStorage.getItem('suivi-allergies-v1').then(raw => { if (raw) { const saved = JSON.parse(raw); if (saved.profile && saved.jours) setData(saved); } }).catch(() => Alert.alert('Données indisponibles', 'Le journal enregistré n’a pas pu être chargé.')).finally(() => setReady(true));
  }, []);
  useEffect(() => {
    if (!ready) return;
    if (Platform.OS === 'web' && apiUrl) {
      if (!signedIn || JSON.stringify(data) === lastSavedRef.current) return;
      void AsyncStorage.setItem(draftKey(username), JSON.stringify({ version: versionRef.current, data }));
      const timeout = window.setTimeout(() => { pendingRef.current = data; void flushCloud(); }, 600);
      return () => window.clearTimeout(timeout);
    }
    AsyncStorage.setItem('suivi-allergies-v1', JSON.stringify(data)).catch(() => Alert.alert('Enregistrement impossible', 'Les dernières modifications n’ont pas été sauvegardées.'));
  }, [data, ready, signedIn, username, flushCloud]);

  async function loadCloud() {
    setReady(false);
    setRecoverableDraft(null);
    try {
      const result = await apiRequest<{ username: string; data: Data; version: number }>('/data');
      let cloudData = result.data;
      let version = result.version;
      let importWarning = '';
      let hasUnmergedDraft = false;
      let unmergedDraft: Data | null = null;
      try {
        const draftRaw = await AsyncStorage.getItem(draftKey(result.username));
        if (draftRaw) {
          const draft = JSON.parse(draftRaw) as { data: Data; version: number };
          if (draft.data?.profile && draft.data?.jours && JSON.stringify(draft.data) !== JSON.stringify(cloudData)) {
            hasUnmergedDraft = true;
            unmergedDraft = draft.data;
            if (draft.version === version) {
              const saved = await apiRequest<{ version: number }>('/data', 'PUT', draft);
              cloudData = draft.data;
              version = saved.version;
              await AsyncStorage.removeItem(draftKey(result.username));
              hasUnmergedDraft = false;
              unmergedDraft = null;
            } else {
              setRecoverableDraft(draft.data);
              importWarning = 'Une copie non synchronisée existe dans ce navigateur. Exportez-la depuis le Journal avant de la comparer aux données du serveur.';
            }
          } else {
            await AsyncStorage.removeItem(draftKey(result.username));
          }
        }
      } catch (error) {
        setRecoverableDraft(unmergedDraft);
        importWarning = error instanceof Error ? `Récupération du brouillon impossible : ${error.message}` : 'Récupération du brouillon impossible';
      }
      try {
        const rawLocal = await AsyncStorage.getItem('suivi-allergies-v1');
        if (rawLocal && !hasUnmergedDraft && !Object.keys(cloudData.jours || {}).length && !cloudData.profile.nom) {
          const local = JSON.parse(rawLocal) as Data;
          if (local.profile && local.jours && (Object.keys(local.jours).length || local.profile.nom)) {
            const imported = { ...local, profile: { ...initial.profile, ...local.profile, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris' } };
            const saved = await apiRequest<{ version: number }>('/data', 'PUT', { data: imported, version });
            cloudData = imported;
            version = saved.version;
          }
        }
      } catch (error) {
        importWarning = error instanceof Error ? `Import local impossible : ${error.message}` : 'Import local impossible';
      }
      versionRef.current = version;
      lastSavedRef.current = JSON.stringify(cloudData);
      setData(cloudData);
      setSignedIn(true);
      setUsername(result.username);
      setSyncMessage(importWarning || 'Journal synchronisé.');
      void registerWorker().then(async registration => {
        const subscription = await registration.pushManager.getSubscription();
        setPushEnabled(!!subscription);
      }).catch(() => {});
    } catch (error) {
      setSignedIn(false);
      setSyncMessage(error instanceof Error && error.message !== 'Connexion nécessaire' ? error.message : '');
    } finally { setReady(true); }
  }

  async function authenticate() {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await apiRequest(registering ? '/auth/register' : '/auth/login', 'POST', { username: username.trim(), password, ...(registering ? { code: registrationCode } : {}) });
      setPassword('');
      setRegistrationCode('');
      await loadCloud();
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Connexion impossible'); }
    finally { setAuthBusy(false); }
  }

  async function togglePush() {
    if (!signedIn || !vapidPublicKey) return;
    try {
      if (!('Notification' in window)) throw new Error('Notifications indisponibles sur cet appareil');
      const permissionPromise = Notification.permission === 'default' ? Notification.requestPermission() : Promise.resolve(Notification.permission);
      const registration = await registerWorker();
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        await apiRequest('/push/subscription', 'DELETE', { endpoint: existing.endpoint });
        await existing.unsubscribe();
        setPushEnabled(false);
        return;
      }
      const permission = await permissionPromise;
      if (permission !== 'granted') throw new Error('Autorisation des notifications refusée');
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes(vapidPublicKey) });
      await apiRequest('/push/subscription', 'POST', subscription.toJSON());
      setPushEnabled(true);
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Notifications indisponibles. Sur iPhone, ajoutez d’abord l’application à l’écran d’accueil.'); }
  }

  async function prepareCalendarLink() {
    if (!signedIn) return;
    try {
      const result = await apiRequest<{ url: string }>('/calendar/link', 'POST');
      setCalendarLink(result.url);
      setSyncMessage('Lien prêt. Touchez « Ouvrir Calendrier iOS » pour vous abonner à vos rendez-vous.');
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Lien indisponible'); }
  }
  async function revokeCalendarLinks() {
    if (!signedIn || !window.confirm('Supprimer tous les liens Calendrier créés pour ce compte ? Les abonnements existants ne pourront plus se mettre à jour.')) return;
    try {
      await apiRequest('/calendar/links', 'DELETE');
      setCalendarLink('');
      setSyncMessage('Liens Calendrier révoqués.');
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Révocation impossible'); }
  }
  const day = { ...emptyDay, ...data.jours[selected] };
  const updateDay = (change: Partial<Day>) => setData(old => ({ ...old, jours: { ...old.jours, [selected]: { ...emptyDay, ...old.jours[selected], ...change } } }));
  const updateProfile = (change: Partial<Profile>) => setData(old => ({ ...old, profile: { ...old.profile, ...change } }));
  const start = (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7;
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(start).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
  const entries = Object.entries(data.jours).filter(([, d]) => d.prise || d.symptomatique || d.symptomes?.length || d.note || d.rdvMedecin || d.rdvHeure).sort(([a], [b]) => b.localeCompare(a));
  const monthAppointments = Object.entries(data.jours).filter(([date, d]) => date.startsWith(`${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`) && (d.rdvHeure || d.rdvMedecin)).sort(([a], [b]) => a.localeCompare(b));
  const changeMonth = (delta: number) => { const next = new Date(month.getFullYear(), month.getMonth() + delta, 1); setMonth(next); setSelected(keyOf(next)); };
  const openDay = (key: string) => { const d = dateOf(key); setSelected(key); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setTab('calendrier'); };
  const shareJournal = async () => {
    if (exporting || !entries.length) return;
    setExporting(true);
    try {
      if (Platform.OS === 'web') {
        openPrintableJournal(journalPdfHtml(data));
        return;
      }
      if (!await Sharing.isAvailableAsync()) {
        Alert.alert('Partage indisponible', 'Le partage du PDF est disponible dans l’application mobile.');
        return;
      }
      const { uri } = await Print.printToFileAsync({ html: journalPdfHtml(data) });
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: '.pdf', dialogTitle: 'Partager mon journal de traitement' });
    } catch {
      Alert.alert('Export impossible', 'Le PDF du journal n’a pas pu être partagé. Réessayez.');
    } finally {
      setExporting(false);
    }
  };
  const shareExcel = async () => {
    if (exporting || !entries.length) return;
    setExporting(true);
    try {
      if (Platform.OS === 'web') {
        downloadWebFile(journalXlsx(data), `journal-allergies-${keyOf(new Date())}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        return;
      }
      if (!await Sharing.isAvailableAsync()) {
        Alert.alert('Partage indisponible', 'Le partage du fichier Excel est disponible dans l’application mobile.');
        return;
      }
      const file = new File(Paths.cache, `journal-allergies-${Date.now()}.xlsx`);
      file.create();
      await file.write(journalXlsx(data));
      await Sharing.shareAsync(file.uri, { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', dialogTitle: 'Partager mon journal Excel' });
    } catch {
      Alert.alert('Export impossible', 'Le fichier Excel n’a pas pu être partagé. Réessayez.');
    } finally {
      setExporting(false);
    }
  };
  const exportTransfer = () => {
    if (Platform.OS !== 'web') return;
    downloadWebFile(JSON.stringify({ format: 'suivi-allergies-transfer-v1', exportedAt: new Date().toISOString(), data }, null, 2), `suivi-allergies-transfert-${keyOf(new Date())}.json`, 'application/json');
  };
  const importTransfer = () => {
    if (Platform.OS !== 'web') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      try {
        const file = input.files?.[0];
        if (!file || file.size > 900_000) throw new Error('Fichier absent ou trop volumineux.');
        const payload = JSON.parse(await file.text());
        const incoming = payload?.data as Data;
        if (payload?.format !== 'suivi-allergies-transfer-v1' || !incoming?.profile || !incoming?.jours || typeof incoming.jours !== 'object' || Array.isArray(incoming.jours)) throw new Error('Format de transfert invalide.');
        if (!Object.entries(incoming.jours).every(([date, value]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && value && typeof value === 'object' && Array.isArray(value.symptomes))) throw new Error('Jours du journal invalides.');
        if (!window.confirm('Importer ce journal ? Les données actuelles de ce compte seront remplacées.')) return;
        setData({ profile: { ...initial.profile, ...incoming.profile }, jours: incoming.jours });
        setSyncMessage('Import en cours de synchronisation…');
      } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Import impossible.'); }
    };
    input.click();
  };
  const appointment = () => {
    const usesSavedDoctor = !day.rdvMedecin || day.rdvMedecin.trim().toLocaleLowerCase() === data.profile.medecin.trim().toLocaleLowerCase();
    return { date: selected, time: day.rdvHeure, doctor: day.rdvMedecin || data.profile.medecin, address: usesSavedDoctor ? data.profile.adresse : undefined, phone: usesSavedDoctor ? data.profile.telephone : undefined, email: usesSavedDoctor ? data.profile.email : undefined };
  };
  const shareAppointmentIcs = async () => {
    const event = appointment();
    try { appointmentTimes(event); }
    catch { Alert.alert('Heure invalide', 'Saisissez l’heure du rendez-vous au format HH:MM.'); return; }
    try {
      if (Platform.OS === 'web') {
        downloadWebFile(appointmentIcs(event), `rendez-vous-medecin-${selected}.ics`, 'text/calendar');
        return;
      }
      if (!await Sharing.isAvailableAsync()) throw new Error('Partage indisponible');
      const file = new File(Paths.cache, `rendez-vous-medecin-${selected}.ics`);
      file.create({ overwrite: true });
      await file.write(appointmentIcs(event));
      await Sharing.shareAsync(file.uri, { mimeType: 'text/calendar', dialogTitle: 'Partager le rendez-vous médical' });
    } catch {
      Alert.alert('Invitation impossible', 'Le fichier calendrier n’a pas pu être partagé. Réessayez.');
    }
  };
  const addAppointmentToDeviceCalendar = async () => {
    const event = appointment();
    let times: ReturnType<typeof appointmentTimes>;
    try { times = appointmentTimes(event); }
    catch { Alert.alert('Heure invalide', 'Saisissez l’heure du rendez-vous au format HH:MM.'); return; }
    if (Platform.OS !== 'ios' || isRunningInExpoGo()) { await shareAppointmentIcs(); return; }
    try {
      const permission = await Calendar.requestCalendarPermissions(true);
      if (permission.status !== 'granted') {
        Alert.alert('Accès au calendrier refusé', 'Vous pouvez partager une invitation calendrier à la place.', [
          { text: 'Annuler', style: 'cancel' }, { text: 'Partager une invitation', onPress: () => { void shareAppointmentIcs(); } },
        ]);
        return;
      }
      await Calendar.getDefaultCalendarSync().addEventWithForm({
        title: `Rendez-vous médical${event.doctor ? ` - ${event.doctor}` : ''}`,
        startDate: times.start, endDate: times.end, location: event.address,
        notes: [event.phone && `Téléphone : ${event.phone}`, event.email && `Courriel : ${event.email}`].filter(Boolean).join('\n'),
      });
    } catch {
      Alert.alert('Calendrier indisponible', 'Vous pouvez partager une invitation calendrier à la place.', [
        { text: 'Annuler', style: 'cancel' }, { text: 'Partager une invitation', onPress: () => { void shareAppointmentIcs(); } },
      ]);
    }
  };
  if (!ready) return <SafeAreaView style={s.root}><StatusBar style="dark" /><View style={s.loading}><Text style={s.brand}>Mon suivi allergies</Text><Text style={s.subhead}>Chargement du journal…</Text></View></SafeAreaView>;
  if (Platform.OS === 'web' && apiUrl && !signedIn) return <SafeAreaView style={s.root}><StatusBar style="dark" /><ScrollView contentContainerStyle={s.content}>
    <Text style={s.brand}>Mon suivi allergies</Text>
    <View style={s.card}>
      <Text style={s.title}>{registering ? 'Créer mon compte' : 'Connexion'}</Text>
      <Text style={s.helper}>Votre journal sera synchronisé entre vos appareils via votre compte personnel.</Text>
      <View style={s.field}><Text style={s.label}>Identifiant</Text><TextInput style={s.input} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} autoComplete="username" /></View>
      <View style={s.field}><Text style={s.label}>Mot de passe</Text><TextInput style={s.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete={registering ? 'new-password' : 'current-password'} /></View>
      {registering && <View style={s.field}><Text style={s.label}>Code d’inscription</Text><TextInput style={s.input} value={registrationCode} onChangeText={setRegistrationCode} secureTextEntry autoCapitalize="none" /></View>}
      {!!syncMessage && <Text style={s.helper}>{syncMessage}</Text>}
      <Pressable accessibilityRole="button" disabled={authBusy} onPress={() => { void authenticate(); }} style={[s.shareButton, authBusy && s.shareButtonDisabled]}><Text style={s.shareButtonText}>{authBusy ? 'Veuillez patienter…' : registering ? 'Créer le compte' : 'Se connecter'}</Text></Pressable>
      {(registrationEnabled || registering) && <Pressable accessibilityRole="button" onPress={() => { setRegistering(!registering); setSyncMessage(''); }} style={{ marginTop: 16 }}><Text style={s.appointmentText}>{registering ? 'J’ai déjà un compte' : 'Créer un compte avec un code'}</Text></Pressable>}
    </View>
  </ScrollView></SafeAreaView>;
  return <SafeAreaView style={s.root}><StatusBar style="dark" />
    <View style={s.header}><Text style={s.brand}>Mon suivi allergies</Text><Text style={s.subhead}>Mon calendrier de traitement</Text></View>
    <View style={s.tabs}>{(['calendrier', 'journal', 'traitement'] as const).map(t => <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} onPress={() => setTab(t)} style={[s.tab, tab === t && s.activeTab]}><Text style={[s.tabText, tab === t && { color: blue }]}>{t === 'calendrier' ? 'Calendrier' : t === 'journal' ? 'Journal' : 'Traitement'}</Text></Pressable>)}</View>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      {tab === 'calendrier' && <>
        {Platform.OS === 'web' && <View style={s.info}><Text style={s.infoTitle}>{apiUrl ? 'Journal synchronisé' : 'Données locales'}</Text><Text style={s.infoText}>{apiUrl ? 'Vos données sont enregistrées sur votre serveur personnel. Exportez régulièrement le journal pour garder une copie supplémentaire.' : 'Votre journal reste dans ce navigateur. Il ne se synchronise pas avec vos autres appareils. Exportez-le régulièrement pour en conserver une copie.'}</Text>{!!syncMessage && <Text style={s.infoText}>{syncMessage}</Text>}</View>}
        <View style={s.card}><View style={s.monthHeader}><Pressable accessibilityLabel="Mois précédent" onPress={() => changeMonth(-1)} style={s.arrow}><Text style={s.arrowText}>‹</Text></Pressable><Text style={s.monthTitle}>{months[month.getMonth()]} {month.getFullYear()}</Text><Pressable accessibilityLabel="Mois suivant" onPress={() => changeMonth(1)} style={s.arrow}><Text style={s.arrowText}>›</Text></Pressable></View>
          <View style={s.grid}>{['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((w, i) => <Text key={i} style={s.weekday}>{w}</Text>)}{cells.map((n, i) => { if (!n) return <View key={`empty-${i}`} style={s.cell} />; const key = keyOf(new Date(month.getFullYear(), month.getMonth(), n)); const d = data.jours[key]; return <Pressable key={key} accessibilityRole="button" accessibilityLabel={labelOf(key)} onPress={() => setSelected(key)} style={[s.cell, selected === key && s.cellSelected]}><Text style={[s.dayNum, selected === key && { color: '#FFF' }]}>{n}</Text><View style={s.dots}>{d?.prise && <View style={[s.dot, { backgroundColor: d.prise === 'faite' ? green : coral }]} />}{!!d?.symptomatique && <View style={[s.dot, { backgroundColor: '#D5A124' }]} />}{!!d?.symptomes?.length && <View style={[s.dot, { backgroundColor: blue }]} />}{!!(d?.rdvMedecin || d?.rdvHeure) && <View style={[s.dot, { backgroundColor: navy }]} />}</View></Pressable>; })}</View>
          <Text style={s.legend}>🟢 Prise   🔴 Oubli   🟡 Symptomatique   🔵 Symptômes   ⚫ RDV</Text>
          {!!monthAppointments.length && <View style={s.appointmentList}>
            <Text style={s.label}>Rendez-vous du mois</Text>
            {monthAppointments.map(([key, appointmentDay]) => <Pressable key={key} accessibilityRole="button" onPress={() => setSelected(key)} style={s.appointmentItem}><Text style={s.appointmentText}>{labelOf(key)}{appointmentDay.rdvHeure ? ` · ${appointmentDay.rdvHeure}` : ''}</Text><Text style={s.helper}>{appointmentDay.rdvMedecin || data.profile.medecin || 'Médecin à préciser'}</Text></Pressable>)}
          </View>}
        </View>
        <View style={s.card}><Text style={s.title}>{labelOf(selected)}</Text><Text style={s.helper}>{data.profile.nom || 'Renseignez votre traitement dans l’onglet Traitement.'}{data.profile.dose ? ` · ${data.profile.dose}` : ''}</Text><Text style={s.label}>Prise du traitement</Text><View style={s.row}><Choice text="Prise effectuée" active={day.prise === 'faite'} press={() => updateDay({ prise: day.prise === 'faite' ? undefined : 'faite' })} color={green} /><Choice text="Oubliée" active={day.prise === 'oubliée'} press={() => updateDay({ prise: day.prise === 'oubliée' ? undefined : 'oubliée' })} color={coral} /></View><Text style={s.label}>Traitement symptomatique</Text><View style={s.row}><Choice text="Pris ce jour" active={!!day.symptomatique} press={() => updateDay({ symptomatique: !day.symptomatique })} /></View><Text style={s.label}>Symptômes observés</Text><View style={s.row}>{symptoms.map(symptom => <Choice key={symptom} text={symptom} active={day.symptomes?.includes(symptom) || false} press={() => updateDay({ symptomes: day.symptomes?.includes(symptom) ? day.symptomes.filter(x => x !== symptom) : [...(day.symptomes || []), symptom] })} />)}</View>{day.symptomes?.includes('Toux / asthme') && <View style={s.legacySymptom}><Text style={s.helper}>Ancienne saisie « Toux / asthme » : retirez-la puis cochez Toux et/ou Asthme si vous souhaitez la préciser.</Text><Choice text="Retirer l’ancienne saisie" active={false} press={() => updateDay({ symptomes: day.symptomes.filter(x => x !== 'Toux / asthme') })} /></View>}<Field label="Notes du jour" value={day.note} change={note => updateDay({ note })} hint="Ressenti, questions pour le médecin…" multi /></View>
        <View style={s.card}>
          <Text style={s.title}>Rendez-vous médical</Text>
          <Text style={s.helper}>Date : {labelOf(selected)}</Text>
          <Field label="Heure" value={day.rdvHeure} change={rdvHeure => updateDay({ rdvHeure })} hint="Ex. 14:30" />
          <Field label="Médecin ou lieu" value={day.rdvMedecin} change={rdvMedecin => updateDay({ rdvMedecin })} hint={data.profile.medecin || 'Nom du médecin ou cabinet'} />
          {!!appointment().address && <Text style={s.helper}>Cabinet : {appointment().address}</Text>}
          {Platform.OS === 'web' && apiUrl ? <>
            <Pressable accessibilityRole="button" onPress={() => { if (calendarLink) window.location.href = calendarLink; else void prepareCalendarLink(); }} style={s.shareButton}><Text style={s.shareButtonText}>{calendarLink ? 'Ouvrir Calendrier iOS' : 'Préparer le lien Calendrier iOS'}</Text></Pressable>
            <Text style={s.shareHint}>Le lien permet de s’abonner à tous vos rendez-vous. Calendrier les affiche en lecture seule et les actualise périodiquement.</Text>
            <Pressable accessibilityRole="button" onPress={() => { void revokeCalendarLinks(); }}><Text style={s.appointmentText}>Révoquer les liens Calendrier</Text></Pressable>
          </> : <Pressable accessibilityRole="button" disabled={!day.rdvHeure} onPress={addAppointmentToDeviceCalendar} style={[s.shareButton, !day.rdvHeure && s.shareButtonDisabled]}><Text style={s.shareButtonText}>{Platform.OS === 'web' ? 'Télécharger une invitation calendrier' : Platform.OS === 'ios' && !isRunningInExpoGo() ? 'Ajouter au calendrier iPhone' : 'Partager une invitation calendrier'}</Text></Pressable>}
          <Text style={s.shareHint}>Durée proposée : 30 minutes. Vérifiez la date, l’heure et le lieu avant d’enregistrer l’événement.</Text>
        </View>
      </>}
      {tab === 'journal' && <>
        <Text style={s.pageTitle}>Mon journal</Text>
        <Text style={s.helper}>Les journées renseignées, de la plus récente à la plus ancienne.</Text>
        {recoverableDraft && <Pressable accessibilityRole="button" onPress={() => downloadWebFile(journalXlsx(recoverableDraft), 'copie-non-synchronisee.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')} style={s.shareButton}><Text style={s.shareButtonText}>Exporter la copie non synchronisée</Text></Pressable>}
        <Pressable accessibilityRole="button" disabled={!entries.length || exporting} onPress={shareJournal} style={[s.shareButton, (!entries.length || exporting) && s.shareButtonDisabled]}><Text style={s.shareButtonText}>{exporting ? 'Préparation du PDF…' : Platform.OS === 'web' ? 'Ouvrir le journal imprimable' : 'Partager le journal en PDF'}</Text></Pressable>
        <Pressable accessibilityRole="button" disabled={!entries.length || exporting} onPress={shareExcel} style={[s.shareButton, (!entries.length || exporting) && s.shareButtonDisabled]}><Text style={s.shareButtonText}>{exporting ? 'Préparation de l’export…' : Platform.OS === 'web' ? 'Télécharger le journal Excel' : 'Partager le journal en Excel'}</Text></Pressable>
        {Platform.OS === 'web' && <Pressable accessibilityRole="button" onPress={exportTransfer} style={s.shareButton}><Text style={s.shareButtonText}>Exporter mes données pour transfert</Text></Pressable>}
        {Platform.OS === 'web' && !!apiUrl && <Pressable accessibilityRole="button" onPress={importTransfer} style={s.shareButton}><Text style={s.shareButtonText}>Importer un fichier de transfert</Text></Pressable>}
        {Platform.OS === 'web' && !!syncMessage && <Text style={s.helper}>{syncMessage}</Text>}
        {Platform.OS === 'web' && <Text style={s.shareHint}>Utilisez ce fichier JSON pour transférer le journal vers la nouvelle application. Il contient des données de santé.</Text>}
        <Text style={s.shareHint}>{Platform.OS === 'web' ? 'Dans le nouvel onglet, utilisez Imprimer puis Enregistrer en PDF. Les exports contiennent des données de santé.' : 'Le PDF contient votre traitement, vos symptômes, vos notes et vos rendez-vous. Choisissez son destinataire dans la feuille de partage.'}</Text>
        {entries.length === 0 ? <View style={s.card}><Text style={s.helper}>Aucune journée renseignée pour le moment.</Text></View> : entries.map(([key, d]) => <Pressable key={key} style={s.card} onPress={() => openDay(key)}><Text style={s.title}>{labelOf(key)}  ›</Text><Text style={s.line}>{d.prise === 'faite' ? '✓ Prise effectuée' : d.prise === 'oubliée' ? '○ Prise oubliée' : 'Prise non renseignée'}</Text>{!!d.symptomatique && <Text style={s.line}>Traitement symptomatique pris</Text>}{!!d.symptomes?.length && <Text style={s.line}>Symptômes : {d.symptomes.join(', ')}</Text>}{!!(d.rdvMedecin || d.rdvHeure) && <Text style={s.line}>RDV : {d.rdvMedecin || data.profile.medecin || 'Médecin à préciser'}{d.rdvHeure ? ` à ${d.rdvHeure}` : ''}</Text>}{!!d.note && <Text style={s.helper}>{d.note}</Text>}</Pressable>)}
      </>}
      {tab === 'traitement' && <>
        <Text style={s.pageTitle}>Mon traitement</Text>
        <View style={s.card}>
          <Text style={s.title}>Ma prescription</Text>
          <Text style={s.helper}>Recopiez les informations de votre ordonnance. L’application ne calcule pas la dose.</Text>
          <Field label="Nom du traitement" value={data.profile.nom} change={nom => updateProfile({ nom })} hint="Ex. Staloral" />
          <Field label="Allergène traité" value={data.profile.allergene} change={allergene => updateProfile({ allergene })} hint="Ex. pollens de graminées" />
          <Field label="Dose prescrite" value={data.profile.dose} change={dose => updateProfile({ dose })} hint="Ex. nombre de pressions / jour" />
          <Field label="Heure habituelle" value={data.profile.heure} change={heure => updateProfile({ heure })} hint="Ex. 08:00" />
        </View>
        <View style={s.card}>
          <Text style={s.title}>Coordonnées du médecin</Text>
          <Field label="Nom" value={data.profile.medecin} change={medecin => updateProfile({ medecin })} hint="Nom du médecin" />
          <Field label="Téléphone" value={data.profile.telephone ?? ''} change={telephone => updateProfile({ telephone })} hint="Ex. 01 23 45 67 89" />
          <Field label="Courriel" value={data.profile.email ?? ''} change={email => updateProfile({ email })} hint="Ex. cabinet@exemple.fr" />
          <Field label="Adresse du cabinet" value={data.profile.adresse ?? ''} change={adresse => updateProfile({ adresse })} hint="Adresse complète" multi />
        </View>
        {Platform.OS === 'web' && apiUrl && <View style={s.card}>
          <Text style={s.title}>Rappel de prise</Text>
          <Text style={s.helper}>Si aucune prise n’est renseignée après l’heure habituelle, l’application peut vous envoyer une notification.</Text>
          <Choice text={data.profile.rappelActif ? 'Rappel activé' : 'Activer le rappel'} active={!!data.profile.rappelActif} press={() => updateProfile({ rappelActif: !data.profile.rappelActif, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris' })} />
          <Text style={s.label}>Délai après l’heure habituelle</Text>
          <View style={s.row}>{[15, 30, 60, 120, 240, 480, 720, 1440].map(minutes => <Choice key={minutes} text={minutes < 60 ? `${minutes} min` : `${minutes / 60} h`} active={(data.profile.rappelMinutes || 60) === minutes} press={() => updateProfile({ rappelMinutes: minutes })} />)}</View>
          <Text style={s.helper}>Heure de prise : {data.profile.heure || 'à renseigner ci-dessus au format HH:MM'}. Activez aussi les notifications sur chaque appareil concerné.</Text>
          <Pressable accessibilityRole="button" onPress={() => { void togglePush(); }} style={s.shareButton}><Text style={s.shareButtonText}>{pushEnabled ? 'Désactiver les notifications sur cet appareil' : 'Activer les notifications sur cet appareil'}</Text></Pressable>
          <Text style={s.shareHint}>Sur iPhone, ajoutez d’abord ce site à l’écran d’accueil, ouvrez-le depuis son icône puis autorisez les notifications.</Text>
        </View>}
        <View style={s.info}><Text style={s.infoTitle}>À garder en tête</Text><Text style={s.infoText}>Respectez la prescription de votre médecin. En cas d’effet indésirable, de question ou d’interruption du traitement, contactez-le avant de modifier la prise.</Text></View>
        <Text style={s.storage}>{Platform.OS === 'web' ? apiUrl ? `Compte : ${username || 'connecté'} · ${syncMessage || 'Synchronisation activée'}` : 'Données enregistrées dans ce navigateur uniquement. Exportez régulièrement votre journal pour en garder une copie.' : 'Données enregistrées uniquement sur cet appareil.'}</Text>
        {Platform.OS === 'web' && apiUrl && <Pressable accessibilityRole="button" onPress={() => { void apiRequest('/auth/logout', 'POST').catch(() => {}); setSignedIn(false); setData(initial); setSyncMessage(''); setCalendarLink(''); }}><Text style={s.appointmentText}>Se déconnecter</Text></Pressable>}
      </>}
    </ScrollView></KeyboardAvoidingView>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFF8F4' }, header: { paddingHorizontal: 20, paddingBottom: 16 }, brand: { color: navy, fontSize: 26, fontWeight: '800' }, subhead: { color: muted, fontSize: 14, marginTop: 3 },
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 8 },
  tabs: { flexDirection: 'row', backgroundColor: '#FFF', borderBottomWidth: 1, borderColor: '#DDE8ED' }, tab: { flex: 1, alignItems: 'center', paddingVertical: 13 }, activeTab: { borderBottomWidth: 3, borderColor: blue }, tabText: { color: muted, fontSize: 13, fontWeight: '600' }, content: { padding: 16, paddingBottom: 42, gap: 14 },
  card: { backgroundColor: '#FFF', borderRadius: 18, padding: 17, borderWidth: 1, borderColor: '#EEF2F4' }, title: { color: navy, fontSize: 19, fontWeight: '700', marginBottom: 8 }, pageTitle: { color: navy, fontSize: 23, fontWeight: '800' }, helper: { color: muted, fontSize: 13, lineHeight: 19, marginBottom: 14 },
  shareButton: { backgroundColor: blue, borderRadius: 12, padding: 14, alignItems: 'center', minHeight: 48, justifyContent: 'center' }, shareButtonDisabled: { opacity: 0.45 }, shareButtonText: { color: '#FFF', fontSize: 15, fontWeight: '700' }, shareHint: { color: muted, fontSize: 12, lineHeight: 18 },
  appointmentList: { borderTopWidth: 1, borderTopColor: '#D9E5EB', marginTop: 16, paddingTop: 14 }, appointmentItem: { paddingVertical: 8 }, appointmentText: { color: navy, fontWeight: '700', fontSize: 14 },
  legacySymptom: { backgroundColor: '#FFF8E8', borderRadius: 10, padding: 12, marginBottom: 16 },
  monthHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }, monthTitle: { color: navy, fontSize: 19, fontWeight: '700', textTransform: 'capitalize' }, arrow: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, arrowText: { color: blue, fontSize: 32, lineHeight: 36 }, grid: { flexDirection: 'row', flexWrap: 'wrap' }, weekday: { width: '14.2857%', textAlign: 'center', color: muted, fontWeight: '700', fontSize: 12, paddingVertical: 8 }, cell: { width: '14.2857%', height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12 }, cellSelected: { backgroundColor: blue }, dayNum: { color: navy, fontSize: 15, fontWeight: '600' }, dots: { flexDirection: 'row', height: 7, gap: 2, marginTop: 2 }, dot: { width: 5, height: 5, borderRadius: 3 }, legend: { color: muted, textAlign: 'center', fontSize: 11, marginTop: 10 },
  label: { color: navy, fontSize: 13, fontWeight: '700', marginBottom: 8 }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 }, choice: { borderWidth: 1, borderColor: '#D9E5EB', borderRadius: 30, paddingVertical: 9, paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' }, choiceText: { color: navy, fontSize: 13, fontWeight: '600' }, field: { marginBottom: 15 }, input: { borderWidth: 1, borderColor: '#D9E5EB', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, backgroundColor: '#FFF', color: navy, fontSize: 15, minHeight: 44 }, multi: { minHeight: 88 }, line: { color: navy, fontSize: 14, marginBottom: 5 }, info: { backgroundColor: '#E8F6FB', borderRadius: 16, padding: 17 }, infoTitle: { color: blue, fontWeight: '800', marginBottom: 7 }, infoText: { color: navy, fontSize: 13, lineHeight: 19 }, storage: { color: muted, fontSize: 12, textAlign: 'center' },
});
