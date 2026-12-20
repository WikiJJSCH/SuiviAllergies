type JournalDay = {
  prise?: 'faite' | 'oubliée';
  symptomatique?: boolean;
  symptomes?: string[];
  note?: string;
  rdvHeure?: string;
  rdvMedecin?: string;
};

type JournalData = {
  profile: { nom: string; allergene: string; dose: string; heure: string; medecin: string; telephone?: string; email?: string; adresse?: string };
  jours: Record<string, JournalDay>;
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char] ?? char));

const dateLabel = (key: string) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
};

export function journalPdfHtml(data: JournalData): string {
  const entries = Object.entries(data.jours)
    .filter(([, day]) => day.prise || day.symptomatique || day.symptomes?.length || day.note || day.rdvMedecin || day.rdvHeure)
    .sort(([a], [b]) => b.localeCompare(a));
  const profile = data.profile;
  const details = [
    ['Traitement', profile.nom],
    ['Allergène', profile.allergene],
    ['Dose prescrite', profile.dose],
    ['Heure habituelle', profile.heure],
    ['Médecin prescripteur', profile.medecin],
    ['Téléphone du médecin', profile.telephone ?? ''],
    ['Courriel du médecin', profile.email ?? ''],
    ['Adresse du cabinet', profile.adresse ?? ''],
  ].filter(([, value]) => !!value);
  const rows = entries.map(([key, day]) => `
    <section class="day">
      <h2>${escapeHtml(dateLabel(key))}</h2>
      <p><strong>Prise :</strong> ${day.prise === 'faite' ? 'effectuée' : day.prise === 'oubliée' ? 'oubliée' : 'non renseignée'}</p>
      <p><strong>Traitement symptomatique :</strong> ${day.symptomatique ? 'pris' : 'non renseigné'}</p>
      <p><strong>Symptômes :</strong> ${day.symptomes?.length ? escapeHtml(day.symptomes.join(', ')) : 'non renseignés'}</p>
      ${day.rdvMedecin || day.rdvHeure ? `<p><strong>Rendez-vous :</strong> ${escapeHtml([day.rdvMedecin, day.rdvHeure].filter(Boolean).join(' — '))}</p>` : ''}
      ${day.note ? `<p class="note"><strong>Notes :</strong><br>${escapeHtml(day.note)}</p>` : ''}
    </section>`).join('');

  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
    @page { size: A4; margin: 18mm; }
    body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #19304D; font-size: 11pt; line-height: 1.4; }
    h1 { font-size: 22pt; margin: 0 0 4mm; color: #1479A8; }
    h2 { font-size: 13pt; margin: 0 0 2mm; }
    .meta { color: #607183; margin-bottom: 8mm; }
    .profile { background: #E8F6FB; padding: 5mm; border-radius: 3mm; margin-bottom: 7mm; }
    .profile p, .day p { margin: 1.5mm 0; }
    .day { border-top: 1px solid #D9E5EB; padding: 4mm 0; break-inside: avoid; page-break-inside: avoid; }
    .note { white-space: pre-wrap; }
    .footer { color: #607183; font-size: 9pt; margin-top: 7mm; }
  </style></head><body>
    <h1>Mon journal de traitement</h1>
    <p class="meta">Exporté le ${escapeHtml(new Date().toLocaleDateString('fr-FR'))} · ${entries.length} journée${entries.length > 1 ? 's' : ''} renseignée${entries.length > 1 ? 's' : ''}</p>
    ${details.length ? `<div class="profile">${details.map(([label, value]) => `<p><strong>${label} :</strong> ${escapeHtml(value)}</p>`).join('')}</div>` : ''}
    ${rows}
    <p class="footer">Ce document reprend les informations saisies dans l'application. Une absence de saisie ne signifie pas une absence de traitement ou de symptômes.</p>
  </body></html>`;
}
