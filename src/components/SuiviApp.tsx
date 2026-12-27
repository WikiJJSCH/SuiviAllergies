import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import * as Calendar from 'expo-calendar';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { journalPdfHtml } from './journalPdf';
import { journalXlsx } from './journalXlsx';
import { appointmentIcs, appointmentTimes } from './appointmentCalendar';
import { downloadWebFile, openPrintableJournal } from './webDownload';

type Symptom = 'Conjonctivite' | 'Rhinite' | 'Toux' | 'Asthme' | 'Toux / asthme';
type Day = { prise?: 'faite' | 'oubliée'; symptomatique?: boolean; symptomes: Symptom[]; note: string; rdvHeure: string; rdvMedecin: string };
type Profile = { nom: string; allergene: string; dose: string; heure: string; medecin: string; telephone?: string; email?: string; adresse?: string };
type Data = { profile: Profile; jours: Record<string, Day> };
const emptyDay: Day = { symptomes: [], note: '', rdvHeure: '', rdvMedecin: '' };
const initial: Data = { profile: { nom: '', allergene: '', dose: '', heure: '', medecin: '', telephone: '', email: '', adresse: '' }, jours: {} };
const symptoms: Symptom[] = ['Conjonctivite', 'Rhinite', 'Toux', 'Asthme'];
const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const navy = '#19304D', blue = '#1479A8', green = '#16866F', coral = '#E77B70', muted = '#607183';
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateOf = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const labelOf = (key: string) => { const d = dateOf(key); return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`; };

function Field({ label, value, change, hint, multi = false }: { label: string; value: string; change: (v: string) => void; hint?: string; multi?: boolean }) {
  return <View style={s.field}><Text style={s.label}>{label}</Text><TextInput style={[s.input, multi && s.multi]} value={value} onChangeText={change} placeholder={hint} placeholderTextColor="#8A98A4" multiline={multi} textAlignVertical={multi ? 'top' : 'center'} /></View>;
}
function Choice({ text, active, press, color = blue }: { text: string; active: boolean; press: () => void; color?: string }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={press} style={[s.choice, active && { backgroundColor: color, borderColor: color }]}><Text style={[s.choiceText, active && { color: '#FFF' }]}>{text}</Text></Pressable>;
}

export default function App() {
  const [data, setData] = useState<Data>(initial);
  const [ready, setReady] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [selected, setSelected] = useState(keyOf(new Date()));
  const [month, setMonth] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const tab = tabParam === 'journal' || tabParam === 'traitement' ? tabParam : 'calendrier';
  const setTab = (next: 'calendrier' | 'journal' | 'traitement') => router.setParams({ tab: next });
  useEffect(() => { AsyncStorage.getItem('suivi-allergies-v1').then(raw => { if (raw) { const saved = JSON.parse(raw); if (saved.profile && saved.jours) setData(saved); } }).catch(() => Alert.alert('Données indisponibles', 'Le journal enregistré n’a pas pu être chargé.')).finally(() => setReady(true)); }, []);
  useEffect(() => { if (ready) AsyncStorage.setItem('suivi-allergies-v1', JSON.stringify(data)).catch(() => Alert.alert('Enregistrement impossible', 'Les dernières modifications n’ont pas été sauvegardées.')); }, [data, ready]);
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
  return <SafeAreaView style={s.root}><StatusBar style="dark" />
    <View style={s.header}><Text style={s.brand}>Mon suivi allergies</Text><Text style={s.subhead}>Mon calendrier de traitement</Text></View>
    <View style={s.tabs}>{(['calendrier', 'journal', 'traitement'] as const).map(t => <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} onPress={() => setTab(t)} style={[s.tab, tab === t && s.activeTab]}><Text style={[s.tabText, tab === t && { color: blue }]}>{t === 'calendrier' ? 'Calendrier' : t === 'journal' ? 'Journal' : 'Traitement'}</Text></Pressable>)}</View>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      {tab === 'calendrier' && <>
        {Platform.OS === 'web' && <View style={s.info}><Text style={s.infoTitle}>Données locales</Text><Text style={s.infoText}>Votre journal reste dans ce navigateur. Il ne se synchronise pas avec vos autres appareils. Exportez-le régulièrement pour en conserver une copie.</Text></View>}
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
          <Pressable accessibilityRole="button" disabled={!day.rdvHeure} onPress={addAppointmentToDeviceCalendar} style={[s.shareButton, !day.rdvHeure && s.shareButtonDisabled]}><Text style={s.shareButtonText}>{Platform.OS === 'web' ? 'Télécharger une invitation calendrier' : Platform.OS === 'ios' && !isRunningInExpoGo() ? 'Ajouter au calendrier iPhone' : 'Partager une invitation calendrier'}</Text></Pressable>
          <Text style={s.shareHint}>Durée proposée : 30 minutes. Vérifiez la date, l’heure et le lieu avant d’enregistrer l’événement.</Text>
        </View>
      </>}
      {tab === 'journal' && <>
        <Text style={s.pageTitle}>Mon journal</Text>
        <Text style={s.helper}>Les journées renseignées, de la plus récente à la plus ancienne.</Text>
        <Pressable accessibilityRole="button" disabled={!entries.length || exporting} onPress={shareJournal} style={[s.shareButton, (!entries.length || exporting) && s.shareButtonDisabled]}><Text style={s.shareButtonText}>{exporting ? 'Préparation du PDF…' : Platform.OS === 'web' ? 'Ouvrir le journal imprimable' : 'Partager le journal en PDF'}</Text></Pressable>
        <Pressable accessibilityRole="button" disabled={!entries.length || exporting} onPress={shareExcel} style={[s.shareButton, (!entries.length || exporting) && s.shareButtonDisabled]}><Text style={s.shareButtonText}>{exporting ? 'Préparation de l’export…' : Platform.OS === 'web' ? 'Télécharger le journal Excel' : 'Partager le journal en Excel'}</Text></Pressable>
        {Platform.OS === 'web' && <Pressable accessibilityRole="button" onPress={exportTransfer} style={s.shareButton}><Text style={s.shareButtonText}>Exporter mes données pour transfert</Text></Pressable>}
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
        <View style={s.info}><Text style={s.infoTitle}>À garder en tête</Text><Text style={s.infoText}>Respectez la prescription de votre médecin. En cas d’effet indésirable, de question ou d’interruption du traitement, contactez-le avant de modifier la prise.</Text></View>
        <Text style={s.storage}>{Platform.OS === 'web' ? 'Données enregistrées dans ce navigateur uniquement. Exportez régulièrement votre journal pour en garder une copie.' : 'Données enregistrées uniquement sur cet appareil.'}</Text>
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
