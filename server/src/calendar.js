const escapeText = text => String(text || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
const localStamp = date => `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}${String(date.getMinutes()).padStart(2, '0')}00`;

function appointmentFeed(data) {
  const events = Object.entries(data.jours || {}).flatMap(([date, day]) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !day || !/^([01]\d|2[0-3]):[0-5]\d$/.test(day.rdvHeure || '')) return [];
    const [year, month, dateNumber] = date.split('-').map(Number);
    const [hour, minute] = day.rdvHeure.split(':').map(Number);
    const start = new Date(year, month - 1, dateNumber, hour, minute);
    const end = new Date(start.getTime() + 30 * 60_000);
    const doctor = day.rdvMedecin || data.profile?.medecin || '';
    return [
      'BEGIN:VEVENT',
      `UID:rdv-${date}-${day.rdvHeure.replace(':', '')}@suiviallergies`,
      `DTSTAMP:${date.replace(/-/g, '')}T000000Z`,
      `DTSTART:${localStamp(start)}`,
      `DTEND:${localStamp(end)}`,
      `SUMMARY:${escapeText(`Rendez-vous médical${doctor ? ` - ${doctor}` : ''}`)}`,
      `LOCATION:${escapeText(data.profile?.adresse || '')}`,
      'END:VEVENT',
    ];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Suivi Allergies//Rendez-vous//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Mes rendez-vous médicaux', ...events, 'END:VCALENDAR', ''].join('\r\n');
}

module.exports = { appointmentFeed };
